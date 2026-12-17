use crate::catalog::Version;
use anyhow::{Result, ensure};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{Cursor, Read},
    path::{Path, PathBuf},
    time::Instant,
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, ERROR_NO_MORE_FILES, GetLastError, INVALID_HANDLE_VALUE},
    System::Diagnostics::ToolHelp::*,
};

pub fn state() -> &'static str {
    // SAFETY: the snapshot stays open during enumeration. PROCESSENTRY32W contains a fixed UTF-16 array.
    unsafe {
        let h = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if h == INVALID_HANDLE_VALUE {
            return "unknown";
        }
        let mut entry = std::mem::zeroed::<PROCESSENTRY32W>();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut result = "unknown";
        if Process32FirstW(h, &mut entry) != 0 {
            loop {
                let len = entry
                    .szExeFile
                    .iter()
                    .position(|x| *x == 0)
                    .unwrap_or(entry.szExeFile.len());
                if String::from_utf16_lossy(&entry.szExeFile[..len])
                    .eq_ignore_ascii_case("AOgame.exe")
                {
                    result = "running";
                    break;
                }
                if Process32NextW(h, &mut entry) == 0 {
                    if GetLastError() == ERROR_NO_MORE_FILES {
                        result = "closed"
                    }
                    break;
                }
            }
        }
        CloseHandle(h);
        result
    }
}
pub fn guard(status: &str) -> Result<()> {
    match status {
        "closed" => Ok(()),
        "running" => anyhow::bail!("RUNNING"),
        _ => anyhow::bail!("UNKNOWN"),
    }
}
const MB: u64 = 1024 * 1024;
struct Scan<'a> {
    candidates: Vec<&'a Version>,
    hashes: HashMap<String, String>,
    total: u64,
    last: Instant,
    probe: fn() -> &'static str,
}
impl Scan<'_> {
    fn check(&mut self) -> Result<()> {
        if self.last.elapsed().as_millis() > 500 {
            guard((self.probe)())?;
            self.last = Instant::now()
        }
        Ok(())
    }
    fn file(&mut self, key: &str, size: u64, mut input: impl Read) -> Result<()> {
        self.check()?;
        ensure!(
            size <= 16 * MB
                && self.total + size <= 150 * MB
                && self.hashes.len() < 10000
                && !self.hashes.contains_key(key)
                && self.candidates.iter().any(|c| c.files.contains_key(key)),
            "Unexpected file"
        );
        self.total += size;
        let mut left = size;
        let mut hasher = Sha256::new();
        let mut buf = [0; 65536];
        loop {
            self.check()?;
            let n = input.read(&mut buf)?;
            if n == 0 {
                break;
            }
            ensure!(n as u64 <= left, "Size mismatch");
            left -= n as u64;
            hasher.update(&buf[..n]);
        }
        ensure!(left == 0, "Truncated file");
        let sum = format!("sha256:{:x}", hasher.finalize());
        self.candidates.retain(|c| c.files.get(key) == Some(&sum));
        ensure!(!self.candidates.is_empty(), "Unknown content");
        self.hashes.insert(key.into(), sum);
        Ok(())
    }
    fn folder(&mut self, dir: &Path, prefix: &str) -> Result<()> {
        for item in fs::read_dir(dir)? {
            self.check()?;
            let item = item?;
            let meta = fs::symlink_metadata(item.path())?;
            safe(&meta)?;
            let key = format!(
                "{}{}",
                prefix,
                item.file_name()
                    .into_string()
                    .map_err(|_| anyhow::anyhow!("Invalid path"))?
            );
            if meta.is_dir() {
                let nested = format!("{key}/");
                ensure!(
                    self.candidates
                        .iter()
                        .any(|c| c.files.keys().any(|k| k.starts_with(&nested))),
                    "Unexpected directory"
                );
                self.folder(&item.path(), &nested)?;
            } else {
                ensure!(meta.is_file(), "Invalid file");
                self.file(&key, meta.len(), fs::File::open(item.path())?)?;
            }
        }
        Ok(())
    }
    fn pak(&mut self, path: &Path) -> Result<()> {
        let f = fs::File::open(path)?;
        ensure!(f.metadata()?.len() <= 50 * MB, "Large archive");
        let mut bytes = vec![];
        f.take(50 * MB + 1).read_to_end(&mut bytes)?;
        ensure!(bytes.len() as u64 <= 50 * MB, "Large archive");
        let mut z = zip::ZipArchive::new(Cursor::new(bytes))?;
        ensure!(z.len() <= 10000, "Too many entries");
        let root = format!("Mods/Addons/{}/", self.candidates[0].name);
        let mut seen = HashSet::new();
        for i in 0..z.len() {
            self.check()?;
            let f = z.by_index(i)?;
            let name = f.name().to_owned();
            ensure!(
                !f.encrypted()
                    && !f.is_symlink()
                    && !name.contains('\\')
                    && f.enclosed_name().is_some()
                    && seen.insert(name.trim_end_matches('/').to_lowercase()),
                "Invalid member"
            );
            if f.is_dir() {
                ensure!(
                    f.size() == 0 && (root.starts_with(&name) || name.starts_with(&root)),
                    "Foreign directory"
                );
                continue;
            }
            let rel = name
                .strip_prefix(&root)
                .ok_or_else(|| anyhow::anyhow!("Foreign file"))?;
            self.file(rel, f.size(), f)?;
        }
        Ok(())
    }
}
fn safe(meta: &fs::Metadata) -> Result<()> {
    use std::os::windows::fs::MetadataExt;
    ensure!(meta.file_attributes() & 0x400 == 0, "Reparse point");
    Ok(())
}
pub fn scan(
    mut folder: PathBuf,
    versions: &[Version],
    probe: fn() -> &'static str,
) -> Result<Value> {
    guard(probe())?;
    for suffix in ["data/Mods/Addons", "data/Mods", "data"] {
        let mut parent = folder.as_path();
        if suffix.split('/').rev().all(|part| {
            if parent
                .file_name()
                .is_some_and(|s| s.eq_ignore_ascii_case(part))
            {
                parent = parent.parent().unwrap();
                true
            } else {
                false
            }
        }) {
            folder = parent.to_owned();
            break;
        }
    }
    let mut dir = folder.clone();
    for part in ["data", "Mods", "Addons"] {
        dir.push(part);
        safe(&fs::symlink_metadata(&dir)?)?;
    }
    let mut items = vec![];
    for file in fs::read_dir(dir)? {
        let file = file?;
        let meta = fs::symlink_metadata(file.path())?;
        if safe(&meta).is_err() {
            continue;
        }
        let name = file.file_name();
        let candidates: Vec<_> = versions
            .iter()
            .filter(|v| {
                let expected = if v.pak {
                    format!("{}.pak", v.name)
                } else {
                    v.name.clone()
                };
                v.pak == meta.is_file()
                    && name.eq_ignore_ascii_case(expected)
                    && v.files.contains_key("AddonDesc.(UIAddon).xdb")
                    && ["json", "yaml", "yml"]
                        .iter()
                        .filter(|ext| v.files.contains_key(&format!("addon-manifest.{ext}")))
                        .count()
                        == 1
            })
            .collect();
        if candidates.is_empty() {
            continue;
        }
        guard(probe())?;
        let mut check = Scan {
            candidates,
            hashes: HashMap::new(),
            total: 0,
            last: Instant::now(),
            probe,
        };
        let result = if meta.is_dir() {
            check.folder(&file.path(), "")
        } else {
            check.pak(&file.path())
        };
        if let Err(e) = result {
            if matches!(e.to_string().as_str(), "UNKNOWN" | "RUNNING") {
                return Err(e);
            }
            continue;
        }
        check.candidates.retain(|v| v.files == check.hashes);
        if let [v] = check.candidates.as_slice() {
            items.push(json!({"id":v.id,"name":v.name,"version":v.version}))
        }
    }
    guard(probe())?;
    items.sort_by_key(|i| i["name"].as_str().unwrap_or_default().to_lowercase());
    Ok(json!({"folder":folder,"items":items}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    #[test]
    fn closed_only() {
        for status in ["unknown", "running"] {
            assert!(guard(status).is_err())
        }
        assert!(guard("closed").is_ok());
        assert_eq!(
            scan(PathBuf::new(), &[], || "running")
                .unwrap_err()
                .to_string(),
            "RUNNING"
        );
    }
    #[test]
    fn verify_both_formats() -> Result<()> {
        let t = tempfile::tempdir()?;
        let dir = t.path().join("data/Mods/Addons");
        let folder = dir.join("Demo");
        fs::create_dir_all(&folder)?;
        let mut v = Version {
            id: "demo".into(),
            name: "Demo".into(),
            version: "1".into(),
            pak: false,
            files: HashMap::new(),
        };
        let files = [
            ("addon-manifest.yml", "name: Demo"),
            ("AddonDesc.(UIAddon).xdb", "xml"),
            ("main.lua", "-- demo"),
        ];
        for (key, val) in files {
            fs::write(folder.join(key), val)?;
            v.files.insert(
                key.into(),
                format!("sha256:{}", crate::trust::hash(val.as_bytes())),
            );
        }
        let count = |v: &Version| -> Result<usize> {
            Ok(
                scan(dir.clone(), std::slice::from_ref(v), || "closed")?["items"]
                    .as_array()
                    .unwrap()
                    .len(),
            )
        };
        assert_eq!(count(&v)?, 1);
        fs::write(folder.join("main.lua"), "other")?;
        assert_eq!(count(&v)?, 0);
        v.pak = true;
        for mode in 0..5 {
            let mut zip = zip::ZipWriter::new(fs::File::create(dir.join("Demo.pak"))?);
            let options =
                zip::write::SimpleFileOptions::default().compression_method(if mode == 1 {
                    zip::CompressionMethod::Stored
                } else {
                    zip::CompressionMethod::Deflated
                });
            for (k, val) in files {
                if mode == 3 && k.contains("manifest") {
                    continue;
                }
                zip.start_file(format!("Mods/Addons/Demo/{k}"), options)?;
                zip.write_all(if mode == 2 && k == "main.lua" {
                    b"changed"
                } else {
                    val.as_bytes()
                })?;
            }
            if mode == 4 {
                zip.start_file("Mods/Addons/Demo/extra.lua", options)?;
            }
            zip.finish()?;
            assert_eq!(count(&v)?, usize::from(mode < 2));
        }
        Ok(())
    }
}
