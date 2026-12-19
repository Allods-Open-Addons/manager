use crate::catalog::Version;
use rayon::prelude::*;
use std::sync::LazyLock;
static WORKERS: LazyLock<rayon::ThreadPool> = LazyLock::new(|| {
    rayon::ThreadPoolBuilder::new()
        .num_threads(std::thread::available_parallelism().map_or(1, |n| n.get().min(2)))
        .thread_name(|n| format!("addon-scan-{n}"))
        .build()
        .expect("scan pool")
});
use anyhow::{Result, ensure};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{BufReader, Read},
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
// All workers in this scan share the same process snapshot deadline.
struct GameGate {
    probe: fn() -> &'static str,
    status: std::sync::Mutex<(Instant, &'static str)>,
}
impl GameGate {
    fn check(&self) -> Result<()> {
        let mut lock = self.status.lock().map_err(|_| anyhow::anyhow!("UNKNOWN"))?;
        if lock.1 == "closed" && lock.0.elapsed().as_millis() >= 250 {
            *lock = (Instant::now(), (self.probe)());
        }
        guard(lock.1)
    }
}
struct Scan<'a> {
    candidates: Vec<&'a Version>,
    hashes: HashMap<String, String>,
    total: u64,
    gate: &'a GameGate,
}
impl Scan<'_> {
    fn check(&self) -> Result<()> {
        self.gate.check()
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
        let mut z = zip::ZipArchive::new(BufReader::new(f))?;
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
pub(crate) fn verify_path(path: &Path, v: &Version, probe: fn() -> &'static str) -> Result<()> {
    guard(probe())?;
    let meta = fs::symlink_metadata(path)?;
    safe(&meta)?;
    ensure!(
        if v.pak { meta.is_file() } else { meta.is_dir() },
        "Format mismatch"
    );
    let gate = GameGate {
        probe,
        status: std::sync::Mutex::new((Instant::now(), "closed")),
    };
    let mut scan = Scan {
        candidates: vec![v],
        hashes: HashMap::new(),
        total: 0,
        gate: &gate,
    };
    if v.pak {
        scan.pak(path)?
    } else {
        scan.folder(path, "")?
    };
    ensure!(scan.hashes == v.files, "Incomplete addon");
    guard(probe())
}
pub(crate) fn safe(meta: &fs::Metadata) -> Result<()> {
    use std::os::windows::fs::MetadataExt;
    ensure!(meta.file_attributes() & 0x400 == 0, "Reparse point");
    Ok(())
}
pub(crate) fn locations(mut folder: PathBuf) -> Result<(PathBuf, PathBuf)> {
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
    Ok((folder, dir))
}
pub fn installed_names(folder: PathBuf) -> Result<std::collections::HashSet<String>> {
    guard(state())?;
    let (_, dir) = locations(folder)?;
    let mut names = std::collections::HashSet::new();
    for entry in fs::read_dir(dir)? {
        let name = entry?.file_name().to_string_lossy().to_ascii_lowercase();
        if let Some(stem) = name.strip_suffix(".pak") {
            names.insert(stem.into());
        }
        names.insert(name);
    }
    guard(state())?;
    Ok(names)
}
pub fn scan(folder: PathBuf, versions: &[Version], probe: fn() -> &'static str) -> Result<Value> {
    scan_with(&WORKERS, folder, versions, probe)
}
fn scan_with(
    pool: &rayon::ThreadPool,
    folder: PathBuf,
    versions: &[Version],
    probe: fn() -> &'static str,
) -> Result<Value> {
    guard(probe())?;
    let gate = GameGate {
        probe,
        status: std::sync::Mutex::new((Instant::now(), "closed")),
    };
    let (folder, dir) = locations(folder)?;
    let mut by_name: HashMap<String, Vec<&Version>> = HashMap::new();
    for v in versions {
        if v.files.contains_key("AddonDesc.(UIAddon).xdb")
            && ["json", "yaml", "yml"]
                .iter()
                .filter(|ext| v.files.contains_key(&format!("addon-manifest.{ext}")))
                .count()
                == 1
        {
            let suffix = if v.pak { ".pak" } else { "" };
            by_name
                .entry(format!("{}{suffix}", v.name.to_ascii_lowercase()))
                .or_default()
                .push(v);
        }
    }
    let mut occupied = HashSet::new();
    let mut jobs = vec![];
    for file in fs::read_dir(dir)? {
        gate.check()?;
        let file = file?;
        let key = file.file_name().to_string_lossy().to_ascii_lowercase();
        occupied.insert(key.clone());
        let Some(candidates) = by_name.get(&key) else {
            continue;
        };
        jobs.push((file, candidates));
    }
    let rows = pool.install(|| {
        jobs.into_par_iter()
            .map(|(file, entries)| -> Result<Option<Value>> {
                gate.check()?;
                let meta = fs::symlink_metadata(file.path())?;
                if safe(&meta).is_err() {
                    return Ok(None);
                }
                let candidates: Vec<_> = entries
                    .iter()
                    .copied()
                    .filter(|v| v.pak == meta.is_file())
                    .collect();
                if candidates.is_empty() {
                    return Ok(None);
                }
                let mut check = Scan {
                    candidates,
                    hashes: HashMap::new(),
                    total: 0,
                    gate: &gate,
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
                    return Ok(None);
                }
                check.candidates.retain(|v| v.files == check.hashes);
                Ok(match check.candidates.as_slice() {
                    [v] => Some(json!({"id":v.id,"name":v.name,"version":v.version})),
                    _ => None,
                })
            })
            .collect::<Result<Vec<_>>>()
    })?;
    let mut items = rows.into_iter().flatten().collect::<Vec<_>>();
    guard(probe())?;
    items.sort_by_key(|i| i["name"].as_str().unwrap_or_default().to_lowercase());
    let conflicts: HashSet<_> = versions
        .iter()
        .filter(|v| {
            let name = v.name.to_ascii_lowercase();
            let dir = occupied.contains(&name);
            let pak = occupied.contains(&format!("{name}.pak"));
            (dir || pak) && (dir && pak || !items.iter().any(|row| row["id"] == v.id))
        })
        .map(|v| v.id.as_str())
        .collect();
    let collisions: HashSet<_> = versions
        .iter()
        .filter(|v| {
            let name = v.name.to_ascii_lowercase();
            occupied.contains(&name) && occupied.contains(&format!("{name}.pak"))
        })
        .map(|v| v.id.as_str())
        .collect();
    Ok(json!({"folder":folder,"items":items,"conflicts":conflicts,"collisions":collisions}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    #[test]
    fn closed_only() {
        let gate = GameGate {
            probe: || "running",
            status: std::sync::Mutex::new((
                Instant::now() - std::time::Duration::from_secs(1),
                "closed",
            )),
        };
        assert!(gate.check().is_err());
        assert!(gate.check().is_err());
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
    #[ignore = "manual throughput comparison with 400 synthetic packages"]
    fn compare_scanners() -> Result<()> {
        let t = tempfile::tempdir()?;
        let dir = t.path().join("data/Mods/Addons");
        fs::create_dir_all(&dir)?;
        let mut versions = Vec::new();
        let script = "-- test content\n".repeat(16384);
        for i in 0..400 {
            let name = format!("Demo{i}");
            let mut zip = zip::ZipWriter::new(fs::File::create(dir.join(format!("{name}.pak")))?);
            let mut files = HashMap::new();
            for (key, val) in [
                ("addon-manifest.yml", "name: Demo"),
                ("AddonDesc.(UIAddon).xdb", "xml"),
                ("main.lua", script.as_str()),
            ] {
                zip.start_file(
                    format!("Mods/Addons/{name}/{key}"),
                    zip::write::SimpleFileOptions::default(),
                )?;
                zip.write_all(val.as_bytes())?;
                files.insert(
                    key.to_owned(),
                    format!("sha256:{}", crate::trust::hash(val.as_bytes())),
                );
            }
            zip.finish()?;
            versions.push(Version {
                id: name.clone(),
                name,
                version: "1".into(),
                pak: true,
                files,
            });
        }
        let one = rayon::ThreadPoolBuilder::new().num_threads(1).build()?;
        let two = rayon::ThreadPoolBuilder::new().num_threads(2).build()?;
        let mut baseline = None;
        for pool in [&one, &two, &two, &one, &one, &two] {
            let start = Instant::now();
            let result = scan_with(pool, dir.clone(), &versions, || "closed")?;
            println!(
                "{} workers: {} ms",
                pool.current_num_threads(),
                start.elapsed().as_millis()
            );
            assert_eq!(result["items"].as_array().unwrap().len(), 400);
            assert_eq!(&result, baseline.get_or_insert_with(|| result.clone()));
        }
        Ok(())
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
