use crate::{
    catalog::{self, Inventory, Version},
    library, store, trust,
};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use std::{
    collections::HashSet,
    fs,
    io::{Cursor, Read, Write},
    path::{Path, PathBuf},
};
const MB: u64 = 1024 * 1024;

fn component(s: &str) -> Result<()> {
    let base = s.split('.').next().unwrap_or("").trim_end().to_uppercase();
    ensure!(
        !s.is_empty()
            && !s.ends_with(['.', ' '])
            && !s.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
            && !s.chars().any(char::is_control)
            && !matches!(
                base.as_str(),
                "CON" | "NUL" | "AUX" | "PRN" | "CONIN$" | "CONOUT$"
            )
            && !["COM", "LPT"]
                .iter()
                .any(|prefix| base
                    .strip_prefix(prefix)
                    .is_some_and(|n| n.len() == 1 && n.as_bytes()[0].is_ascii_digit()
                        || matches!(n, "¹" | "²" | "³"))),
        "Unsafe name"
    );
    Ok(())
}
fn check_dir(p: &Path) -> Result<()> {
    let m = fs::symlink_metadata(p)?;
    library::safe(&m)?;
    ensure!(m.is_dir(), "Expected directory");
    Ok(())
}
pub(crate) fn migrate_backups(dir: &Path, home: &Path) -> Result<()> {
    let source = dir.join("backups");
    let target = home.join("backups");
    if !occupied(&source)? {
        return Ok(());
    }
    check_dir(&source)?;
    fs::create_dir_all(&target)?;
    check_dir(&target)?;
    let from = source.canonicalize()?;
    let to = target.canonicalize()?;
    if from.starts_with(&to) || to.starts_with(&from) {
        return Ok(());
    }
    let mut moved = false;
    for item in fs::read_dir(&source)? {
        let item = item?;
        let p = item.path();
        let dst = target.join(item.file_name());
        if check_dir(&p).is_err() || occupied(&dst)? {
            continue;
        }
        let manifest = p.join("backup.json");
        let Ok(m) = fs::symlink_metadata(&manifest) else {
            continue;
        };
        if !m.is_file() || library::safe(&m).is_err() || m.len() > 65536 {
            continue;
        }
        let Ok(v) = serde_json::from_slice::<Value>(&fs::read(manifest)?) else {
            continue;
        };
        let Some(name) = v["name"].as_str() else {
            continue;
        };
        if !item
            .file_name()
            .to_string_lossy()
            .strip_prefix(&format!("{name}-"))
            .is_some_and(|s| s.len() == 6 && s.bytes().all(|b| b.is_ascii_alphanumeric()))
            || !v["id"]
                .as_str()
                .is_some_and(|s| uuid::Uuid::parse_str(s).is_ok())
            || !v["configs"].is_array()
            || !matches!(v["operation"].as_str(), Some("install" | "remove"))
        {
            continue;
        }
        if let Err(e) = move_new(&p, &dst) {
            if e.downcast_ref::<std::io::Error>()
                .and_then(|e| e.raw_os_error())
                != Some(17)
            {
                continue;
            }
            let stage = tempfile::tempdir_in(&target)?;
            let copy = stage.path().join("snapshot");
            copy_tree(&p, &copy, || "closed")?;
            compare_tree(&p, &copy, || "closed")?;
            move_new(&copy, &dst)?;
            compare_tree(&p, &dst, || "closed")?;
            fs::remove_dir_all(&p)?;
        }
        moved = true;
    }
    if moved {
        let _ = fs::remove_dir(source);
    }
    Ok(())
}

fn copy_tree(src: &Path, dst: &Path, probe: fn() -> &'static str) -> Result<()> {
    library::guard(probe())?;
    let meta = fs::symlink_metadata(src)?;
    library::safe(&meta)?;
    if meta.is_dir() {
        fs::create_dir(dst)?;
        for item in fs::read_dir(src)? {
            let item = item?;
            copy_tree(&item.path(), &dst.join(item.file_name()), probe)?;
        }
    } else {
        ensure!(
            meta.is_file() && fs::copy(src, dst)? == meta.len(),
            "Copy failed"
        );
        fs::File::options().write(true).open(dst)?.sync_all()?;
    }
    Ok(())
}
fn compare_tree(src: &Path, copy: &Path, probe: fn() -> &'static str) -> Result<()> {
    library::guard(probe())?;
    let a = fs::symlink_metadata(src)?;
    let b = fs::symlink_metadata(copy)?;
    library::safe(&a)?;
    library::safe(&b)?;
    ensure!(a.file_type() == b.file_type(), "Changed type");
    if a.is_dir() {
        let children = fs::read_dir(src)?.collect::<std::io::Result<Vec<_>>>()?;
        ensure!(
            children.len() == fs::read_dir(copy)?.count(),
            "Changed directory"
        );
        for child in children {
            compare_tree(&child.path(), &copy.join(child.file_name()), probe)?;
        }
    } else {
        use sha2::{Digest, Sha256};
        let hash = |p: &Path| -> Result<_> {
            let mut h = Sha256::new();
            std::io::copy(&mut fs::File::open(p)?, &mut h)?;
            Ok(h.finalize())
        };
        ensure!(a.is_file() && hash(src)? == hash(copy)?, "Changed file");
    }
    Ok(())
}
fn prepare(bytes: &[u8], v: &Version, target: &Path, probe: fn() -> &'static str) -> Result<()> {
    ensure!(
        v.files.contains_key("AddonDesc.(UIAddon).xdb")
            && ["json", "yml", "yaml"]
                .iter()
                .filter(|e| v.files.contains_key(&format!("addon-manifest.{e}")))
                .count()
                == 1,
        "Missing manifest"
    );
    if v.pak {
        fs::write(target, bytes)?
    } else {
        fs::create_dir(target)?;
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes))?;
        ensure!(zip.len() <= 10000, "Large package");
        let mut total = 0;
        let mut seen = HashSet::new();
        let prefix = format!("{}/", v.name);
        for i in 0..zip.len() {
            library::guard(probe())?;
            let f = zip.by_index(i)?;
            ensure!(
                !f.encrypted() && !f.is_symlink() && f.enclosed_name().is_some(),
                "Invalid entry"
            );
            if f.is_dir() {
                continue;
            }
            let name = f.name().strip_prefix(&prefix).context("Unexpected root")?;
            ensure!(
                v.files.contains_key(name) && seen.insert(name.to_lowercase()),
                "Unexpected member"
            );
            for part in name.split('/') {
                component(part)?
            }
            let out = target.join(name);
            fs::create_dir_all(out.parent().context("No parent")?)?;
            ensure!(f.size() <= 16 * MB, "File too large");
            total += f.size();
            ensure!(total <= 150 * MB, "Large package");
            let size = f.size();
            let mut file = fs::File::create_new(out)?;
            ensure!(
                std::io::copy(&mut f.take(size + 1), &mut file)? == size,
                "Bad length"
            );
        }
    }
    library::verify_path(target, v, probe)
}

struct Job<'a> {
    replace: Option<&'a [Version]>,
    old: Option<&'a Version>,
    new: &'a Version,
    entry: &'a Value,
    expires: i64,
    probe: fn() -> &'static str,
    enabled: fn() -> bool,
}
impl Job<'_> {
    fn guard(&self) -> Result<()> {
        library::guard((self.probe)())?;
        ensure!(
            (self.enabled)() && self.expires > chrono::Utc::now().timestamp(),
            "Expired or disabled"
        );
        Ok(())
    }
}
fn occupied(path: &Path) -> Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e.into()),
    }
}

// MoveFileExW with no flags does not replace an existing destination, even if a file appears after the scan.
pub(crate) fn move_new(from: &Path, to: &Path) -> Result<()> {
    use std::os::windows::ffi::OsStrExt;
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    let (src, dst) = (wide(from), wide(to));
    // SAFETY: Both paths are NUL-terminated and remain alive for the call.
    if unsafe {
        windows_sys::Win32::Storage::FileSystem::MoveFileExW(src.as_ptr(), dst.as_ptr(), 0)
    } == 0
    {
        return Err(std::io::Error::last_os_error().into());
    }
    Ok(())
}

impl Job<'_> {
    fn check_source(&self, live: &Path, other: &Path) -> Result<()> {
        self.guard()?;
        ensure!(!occupied(other)?, "CONFLICT");
        if let Some(known) = self.replace {
            let m = fs::symlink_metadata(live)?;
            library::safe(&m)?;
            let pak =
                live.file_name() == Some(std::ffi::OsStr::new(&format!("{}.pak", self.new.name)));
            ensure!(if pak { m.is_file() } else { m.is_dir() }, "CONFLICT");
            for v in known.iter().filter(|v| v.pak == pak) {
                ensure!(
                    library::verify_path(live, v, self.probe).is_err(),
                    "CONFLICT"
                );
                self.guard()?;
            }
        } else if let Some(old) = self.old {
            library::verify_path(live, old, self.probe)?;
        } else {
            ensure!(!occupied(live)?, "CONFLICT");
        }
        Ok(())
    }
    fn backup(
        &self,
        mods: &Path,
        backups: &Path,
        live: &Path,
        removing: bool,
    ) -> Result<Option<PathBuf>> {
        let configs = mods.join("Configs");
        let dirs = self.entry["manifest"]["configs"]
            .as_array()
            .context("Invalid configs")?;
        ensure!(dirs.len() <= 10, "Config limit");
        let mut saved = Vec::new();
        if !dirs.is_empty() && occupied(&configs)? {
            check_dir(&configs)?;
            for dir in dirs {
                let key = dir.as_str().context("Invalid config")?;
                component(key)?;
                if occupied(&configs.join(key))? {
                    saved.push(key);
                }
            }
        }
        if self.replace.is_none() && self.old.is_none() && saved.is_empty() {
            return Ok(None);
        }
        fs::create_dir_all(backups)?;
        check_dir(backups)?;
        ensure!(
            !backups.canonicalize()?.starts_with(mods.canonicalize()?),
            "Backup inside Mods"
        );
        let snapshot = tempfile::Builder::new()
            .prefix(&format!("{}-", self.new.name))
            .tempdir_in(backups)?;
        if self.old.is_some() || self.replace.is_some() {
            let copy = snapshot
                .path()
                .join(live.file_name().context("Missing name")?);
            copy_tree(live, &copy, self.probe)?;
            if let Some(old) = self.old {
                library::verify_path(&copy, old, self.probe)?;
            }
        }
        if !saved.is_empty() {
            let to = snapshot.path().join("Configs");
            fs::create_dir(&to)?;
            for key in &saved {
                copy_tree(&configs.join(key), &to.join(key), self.probe)?;
            }
        }
        let manifest = json!({"id":self.new.id,"name":self.new.name,"version":self.old.map(|v|&v.version),"to":(!removing).then_some(&self.new.version),"operation":if removing {"remove"} else {"install"},"created":chrono::Utc::now().to_rfc3339(),"configs":saved});
        let mut f = fs::File::create_new(snapshot.path().join("backup.json"))?;
        f.write_all(&serde_json::to_vec_pretty(&manifest)?)?;
        f.sync_all()?;
        Ok(Some(snapshot.keep()))
    }
    fn remove(&self, folder: &Path, backups: &Path, keep: bool) -> Result<()> {
        let old = self.old.context("Missing version")?;
        component(&old.name)?;
        self.guard()?;
        let (_, addons) = library::locations(folder.to_owned())?;
        let mods = addons.parent().context("No Mods")?;
        let pak = addons.join(format!("{}.pak", old.name));
        let dir = addons.join(&old.name);
        let (live, other) = if old.pak { (pak, dir) } else { (dir, pak) };
        self.check_source(&live, &other)?;
        let snapshot = self
            .backup(mods, backups, &live, true)
            .context("BACKUP")?
            .context("BACKUP")?;
        let mut paths = vec![(
            live.clone(),
            snapshot.join(live.file_name().context("Missing name")?),
        )];
        let configs = snapshot.join("Configs");
        if !keep && occupied(&configs)? {
            check_dir(&configs)?;
            for child in fs::read_dir(configs)? {
                let child = child?;
                let key = child.file_name();
                let name = key.to_str().context("Invalid config")?;
                component(name)?;
                ensure!(
                    self.entry["manifest"]["configs"]
                        .as_array()
                        .context("Configs")?
                        .iter()
                        .any(|x| x == name),
                    "CONFLICT"
                );
                paths.push((mods.join("Configs").join(key), child.path()));
            }
        }
        self.check_source(&live, &other)?;
        let stage = tempfile::Builder::new()
            .prefix(".aoa-remove-")
            .tempdir_in(mods)?
            .keep();
        let mut moved = Vec::new();
        let result = (|| -> Result<()> {
            for (i, (path, copy)) in paths.iter().enumerate() {
                self.guard()?;
                check_dir(path.parent().context("Missing parent")?)?;
                let tmp = stage.join(i.to_string());
                move_new(path, &tmp)?;
                moved.push((tmp.clone(), path));
                compare_tree(&tmp, copy, self.probe).context("BACKUP")?;
            }
            self.guard()
        })();
        if result.is_err() {
            let mut failed = false;
            for (tmp, path) in moved.into_iter().rev() {
                failed |= move_new(&tmp, path).is_err();
            }
            ensure!(!failed, "ROLLBACK");
        }
        fs::remove_dir_all(stage)?;
        result
    }
    fn apply(&self, folder: &Path, backups: &Path, bytes: &[u8]) -> Result<()> {
        self.guard()?;
        let new = self.new;
        if let Some(old) = self.old {
            ensure!(
                old.id == new.id
                    && old.name == new.name
                    && old.pak == new.pak
                    && (old.version == new.version
                        || semver::Version::parse(&new.version)?
                            > semver::Version::parse(&old.version)?),
                "Unsupported change"
            );
        }
        component(&new.name)?;
        ensure!(
            bytes.len() <= 50 * MB as usize
                && self.entry["release"]["digest"] == format!("sha256:{}", trust::hash(bytes)),
            "Invalid release"
        );
        let (_, addons) = library::locations(folder.to_owned())?;
        let mods = addons.parent().context("No Mods")?;
        let pak = addons.join(format!("{}.pak", new.name));
        let dir = addons.join(&new.name);
        let (live, other) = if new.pak { (pak, dir) } else { (dir, pak) };
        let (source, alternate) = if self.replace.is_some() && occupied(&other)? {
            (&other, &live)
        } else {
            (&live, &other)
        };
        self.check_source(source, alternate)?;
        let stage = tempfile::Builder::new().prefix(".aoa-").tempdir_in(mods)?;
        let incoming = stage.path().join("incoming");
        prepare(bytes, new, &incoming, self.probe)?;
        let snapshot = self
            .backup(mods, backups, source, false)
            .context("BACKUP")?;
        self.check_source(source, alternate)?;
        self.guard()?;
        let previous = stage.path().join("previous");
        let work = stage.keep();
        if snapshot.is_some() && (self.old.is_some() || self.replace.is_some()) {
            move_new(source, &previous)?;
        }
        let mut placed = false;
        let result = (|| -> Result<()> {
            self.guard()?;
            if self.replace.is_some() {
                let copy = snapshot
                    .context("BACKUP")?
                    .join(source.file_name().context("Missing source")?);
                compare_tree(&previous, &copy, self.probe).context("BACKUP")?;
                self.guard()?;
            }
            ensure!(!occupied(&other)?, "CONFLICT");
            move_new(&incoming, &live)?;
            placed = true;
            library::verify_path(&live, new, self.probe)?;
            ensure!(!occupied(&other)?, "CONFLICT");
            Ok(())
        })();
        if let Err(err) = result {
            if placed {
                move_new(&live, &incoming).context("ROLLBACK")?;
            }
            if self.old.is_some() || self.replace.is_some() {
                move_new(&previous, source).context("ROLLBACK")?;
            }
            let _ = fs::remove_dir_all(work);
            return Err(err);
        }
        let _ = fs::remove_dir_all(work);
        Ok(())
    }
}

pub async fn remove(inv: &Inventory, id: String, version: String, keep: bool) -> Result<()> {
    ensure!(!cfg!(feature = "demo") && inv.repo.is_some(), "Unavailable");
    let entry = inv.entries.get(&id).context("Unknown addon")?.clone();
    if !keep {
        let keys = entry["manifest"]["configs"].as_array().context("Configs")?;
        for (other, resource) in &inv.entries {
            if other == &id {
                continue;
            }
            for key in resource["manifest"]["configs"]
                .as_array()
                .into_iter()
                .flatten()
            {
                let name = key.as_str().context("Invalid config")?;
                ensure!(
                    !keys.iter().any(|x| x
                        .as_str()
                        .is_some_and(|s| s.to_lowercase() == name.to_lowercase())),
                    "CONFLICT"
                );
            }
        }
    }
    let (_, versions) = inv.details(&id).await?;
    let expires = inv.expires;
    tokio::task::spawn_blocking(move || {
        let folder = store::folder()?.context("No folder")?;
        let old = versions
            .iter()
            .find(|x| x.id == id && x.version == version)
            .context("Unknown version")?;
        let job = Job {
            old: Some(old),
            replace: None,
            new: old,
            entry: &entry,
            expires,
            probe: library::state,
            enabled: || true,
        };
        job.remove(&folder, &store::home()?.join("backups"), keep)
    })
    .await?
}

pub async fn install(
    inv: &Inventory,
    id: String,
    version: String,
    from: Option<String>,
    replace: bool,
) -> Result<()> {
    ensure!(!cfg!(feature = "demo") && inv.repo.is_some(), "Unavailable");
    let folder = tokio::task::spawn_blocking(|| {
        library::guard(library::state())?;
        store::folder()?.context("No folder")
    })
    .await??;
    let entry = inv.entries.get(&id).context("Unknown addon")?.clone();
    ensure!(entry["release"]["version"] == version, "Stale catalog");
    let (_, versions) = inv.details(&id).await?;
    let expires = inv.expires;
    let client = catalog::github_client(90)?;
    let bytes = download(&client, &entry).await?;
    tokio::task::spawn_blocking(move || {
        library::guard(library::state())?;
        ensure!(store::folder()?.as_ref() == Some(&folder), "Folder changed");
        let new = versions.first().context("Missing version")?;
        ensure!(new.version == version && new.id == id, "Unexpected release");
        ensure!(!replace || from.is_none(), "CONFLICT");
        let old = from
            .map(|v| {
                versions
                    .iter()
                    .find(|x| x.version == v)
                    .context("Unknown version")
            })
            .transpose()?;
        let job = Job {
            replace: replace.then_some(&versions),
            old,
            new,
            entry: &entry,
            expires,
            probe: library::state,
            enabled: || true,
        };
        job.apply(&folder, &store::home()?.join("backups"), &bytes)
    })
    .await?
}
async fn download(client: &reqwest::Client, entry: &Value) -> Result<Vec<u8>> {
    let url = entry["release"]["url"].as_str().context("No URL")?;
    ensure!(
        url.starts_with("https://github.com/") && url.contains("/releases/download/"),
        "Invalid URL"
    );
    let mut response = client.get(url).send().await?.error_for_status()?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        ensure!(
            bytes.len() + chunk.len() <= 50 * MB as usize,
            "Large download"
        );
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}
pub fn update(inv: &Inventory, versions: &[Version], mut result: Value) -> Result<Value> {
    let folder = PathBuf::from(result["folder"].as_str().context("Missing path")?);
    let backups = store::home()?.join("backups");
    let mut client = None;
    let mut updated = 0;
    let mut failed = 0;
    for row in result["items"].as_array_mut().context("Invalid list")? {
        let Some(new) = inv.versions.iter().find(|v| v.id == row["id"]) else {
            continue;
        };
        if row["version"] == new.version {
            continue;
        }
        let entry = &inv.entries[&new.id];
        let attempt = (|| -> Result<()> {
            let old = versions
                .iter()
                .find(|v| v.id == new.id && row["version"] == v.version)
                .context("Unknown version")?;
            let target = versions
                .iter()
                .find(|v| v.id == new.id && v.version == new.version)
                .context("No target")?;
            ensure!(
                semver::Version::parse(&target.version)? > semver::Version::parse(&old.version)?,
                "Downgrade"
            );
            let job = Job {
                replace: None,
                old: Some(old),
                new: target,
                entry,
                expires: inv.expires,
                probe: library::state,
                enabled: || store::auto_update(None).unwrap_or(false),
            };
            job.guard()?;
            let http = match &client {
                Some(http) => http,
                None => client.insert(catalog::github_client(90)?),
            };
            let bytes = tauri::async_runtime::block_on(download(http, entry))?;
            job.apply(&folder, &backups, &bytes)
        })();
        if attempt.is_ok() {
            row["version"] = new.version.clone().into();
            updated += 1
        } else {
            failed += 1
        }
        library::guard(library::state())?;
        if !store::auto_update(None)? {
            break;
        }
    }
    result["updated"] = updated.into();
    result["failed"] = failed.into();
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(pak: bool, version: &str) -> Result<(Version, Vec<u8>)> {
        let mut v = Version {
            id: "abc".into(),
            version: version.to_string(),
            name: "Sample".into(),
            pak,
            files: Default::default(),
        };
        let mut z = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, data) in [
            ("addon-manifest.yml", "name: Sample"),
            ("AddonDesc.(UIAddon).xdb", "xml"),
            ("src/main.lua", version),
        ] {
            let base = if pak { "Mods/Addons/Sample" } else { "Sample" };
            z.start_file(
                format!("{base}/{name}"),
                zip::write::SimpleFileOptions::default(),
            )?;
            z.write_all(data.as_bytes())?;
            v.files.insert(
                name.into(),
                format!("sha256:{}", trust::hash(data.as_bytes())),
            );
        }
        Ok((v, z.finish()?.into_inner()))
    }
    #[tokio::test]
    #[ignore = "Live Registry and GitHub releases. Use an isolated LOCALAPPDATA."]
    async fn live_catalog_install() -> Result<()> {
        let profile = store::home()?;
        ensure!(
            profile.parent().and_then(Path::file_name)
                == Some(std::ffi::OsStr::new("aoa-install-test")),
            "Set a dedicated test profile"
        );
        let root = tempfile::tempdir()?;
        let game = root.path().join("game");
        fs::create_dir_all(game.join("data/Mods/Addons"))?;
        let backups = root.path().join("backups");
        let (_, inv) = catalog::refresh(|_| {}).await?;
        let client = catalog::github_client(90)?;
        let mut current = Vec::new();
        for v in &inv.versions {
            let (_, versions) = inv.details(&v.id).await?;
            let new = &versions[0];
            let entry = &inv.entries[&new.id];
            let bytes = download(&client, entry).await?;
            let job = Job {
                replace: None,
                old: None,
                new,
                entry,
                expires: inv.expires,
                probe: || "closed",
                enabled: || true,
            };
            job.apply(&game, &backups, &bytes)?;
            println!("Installed {} {}", new.name, new.version);
            current.push(new.clone());
        }
        assert!(!current.is_empty());
        let scanned = library::scan(game, &current, || "closed")?;
        assert_eq!(scanned["items"].as_array().unwrap().len(), current.len());
        assert!(!backups.exists());
        Ok(())
    }

    #[test]
    fn clean_install_and_leftover_settings() -> Result<()> {
        for pak in [true, false] {
            let root = tempfile::tempdir()?;
            let mods = root.path().join("game/data/Mods");
            let folder = root.path().join("game");
            let addons = mods.join("Addons");
            fs::create_dir_all(&addons)?;
            let backups = root.path().join("backups");
            let (new, bytes) = fixture(pak, "1.2.0")?;
            let entry = json!({"release":{"digest":format!("sha256:{}",trust::hash(&bytes))},"manifest":{"configs":["Sample"]}});
            let job = Job {
                replace: None,
                old: None,
                new: &new,
                entry: &entry,
                expires: i64::MAX,
                probe: || "closed",
                enabled: || true,
            };
            let live = addons.join(if pak { "Sample.pak" } else { "Sample" });
            let other = addons.join(if pak { "Sample" } else { "Sample.pak" });
            fs::write(&other, "unknown")?;
            assert!(job.apply(&folder, &backups, &bytes).is_err());
            assert_eq!(fs::read(&other)?, b"unknown");
            fs::remove_file(&other)?;
            assert!(job.apply(&folder, &backups, b"corrupt").is_err());
            assert!(!live.exists());
            job.apply(&folder, &backups, &bytes)?;
            assert!(!backups.exists());
            library::verify_path(&live, &new, job.probe)?;
            assert!(job.apply(&folder, &backups, &bytes).is_err());
            fs::rename(&live, root.path().join("removed"))?;
            fs::create_dir_all(mods.join("Configs/Sample"))?;
            fs::write(mods.join("Configs/Sample/test.cfg"), "config")?;
            let denied = root.path().join("denied");
            fs::write(&denied, "file")?;
            assert!(job.apply(&folder, &denied, &bytes).is_err());
            assert!(!live.exists());
            job.apply(&folder, &backups, &bytes)?;
            let snapshot = fs::read_dir(&backups)?.next().unwrap()?.path();
            assert_eq!(
                fs::read(snapshot.join("Configs/Sample/test.cfg"))?,
                b"config"
            );
            let reinstall = Job {
                old: Some(&new),
                ..job
            };
            reinstall.apply(&folder, &backups, &bytes)?;
            assert_eq!(fs::read_dir(&backups)?.count(), 2);
            library::verify_path(&live, &new, job.probe)?;
        }
        Ok(())
    }
    #[test]
    fn guarded_updates() -> Result<()> {
        for pak in [true, false] {
            let dir = tempfile::tempdir()?;
            let game = dir.path().join("game");
            let mods = game.join("data/Mods");
            let addons = mods.join("Addons");
            fs::create_dir_all(&addons)?;
            fs::create_dir_all(mods.join("Configs/Sample"))?;
            let config = mods.join("Configs/Sample/user.cfg");
            fs::write(&config, b"settings")?;
            let (old, before) = fixture(pak, "1.0.0")?;
            let (new, after) = fixture(pak, "1.2.0")?;
            let name = if pak { "Sample.pak" } else { "Sample" };
            let live = addons.join(name);
            let backups = dir.path().join("backups");
            let closed = || "closed";
            prepare(&before, &old, &live, closed)?;
            let entry = json!({"release":{"digest":format!("sha256:{}",trust::hash(&after))},"manifest":{"configs":["Sample"]}});
            let mut job = Job {
                replace: None,
                old: Some(&old),
                new: &new,
                entry: &entry,
                expires: i64::MAX,
                probe: || "running",
                enabled: || true,
            };
            assert!(job.apply(&game, &backups, &after).is_err());
            job.probe = closed;
            assert!(job.apply(&game, &backups, &before).is_err());
            job.enabled = || false;
            assert!(job.apply(&game, &backups, &after).is_err());
            job.enabled = || true;
            let blocked = dir.path().join("blocked");
            fs::write(&blocked, b"not a folder")?;
            assert!(job.apply(&game, &blocked, &after).is_err());
            library::verify_path(&live, &old, closed)?;
            assert!(!backups.exists());
            job.apply(&game, &backups, &after)?;
            library::verify_path(&live, &new, closed)?;
            let snapshot = fs::read_dir(&backups)?.next().unwrap()?.path();
            library::verify_path(&snapshot.join(name), &old, closed)?;
            assert_eq!(
                fs::read(snapshot.join("Configs/Sample/user.cfg"))?,
                fs::read(config)?
            );
            assert!(job.apply(&game, &backups, &after).is_err());
            library::verify_path(&live, &new, closed)?;
        }
        Ok(())
    }
    #[test]
    fn replace_only_unknown() -> Result<()> {
        for pak in [true, false] {
            let root = tempfile::tempdir()?;
            let folder = root.path();
            let addons = folder.join("data/Mods/Addons");
            fs::create_dir_all(&addons)?;
            let backups = folder.join("backups");
            let (new, bytes) = fixture(pak, "1.2.0")?;
            let entry = json!({"release":{"digest":format!("sha256:{}",trust::hash(&bytes))},"manifest":{"configs":[]}});
            let job = Job {
                old: None,
                replace: Some(std::slice::from_ref(&new)),
                new: &new,
                entry: &entry,
                expires: i64::MAX,
                probe: || "closed",
                enabled: || true,
            };
            let dir = addons.join("Sample");
            let file = addons.join("Sample.pak");
            fs::create_dir(&dir)?;
            fs::write(dir.join("note"), "unknown")?;
            fs::write(&file, "unknown")?;
            assert!(job.apply(folder, &backups, &bytes).is_err());
            let name = if pak {
                fs::remove_file(&file)?;
                "Sample/note"
            } else {
                fs::remove_dir_all(&dir)?;
                "Sample.pak"
            };
            job.apply(folder, &backups, &bytes)?;
            assert_eq!(
                fs::read(fs::read_dir(&backups)?.next().unwrap()?.path().join(name))?,
                b"unknown"
            );
            assert!(job.apply(folder, &backups, &bytes).is_err());
        }
        Ok(())
    }
    #[test]
    fn game_launch_rolls_back_files() -> Result<()> {
        thread_local! {
            static LIVE:std::cell::RefCell<PathBuf>=std::cell::RefCell::default();
        }
        fn probe() -> &'static str {
            LIVE.with(|p| {
                if p.borrow().exists() {
                    "closed"
                } else {
                    "running"
                }
            })
        }
        for pak in [true, false] {
            let root = tempfile::tempdir()?;
            let folder = root.path();
            let addons = folder.join("data/Mods/Addons");
            fs::create_dir_all(&addons)?;
            let live = addons.join(if pak { "Sample.pak" } else { "Sample" });
            LIVE.with(|p| *p.borrow_mut() = live.clone());
            let (old, before) = fixture(pak, "1.0.0")?;
            let (new, bytes) = fixture(pak, "1.2.0")?;
            prepare(&before, &old, &live, || "closed")?;
            let entry = json!({"release":{"digest":format!("sha256:{}",trust::hash(&bytes))},"manifest":{"configs":[]}});
            let job = Job {
                old: Some(&old),
                replace: None,
                new: &new,
                entry: &entry,
                expires: i64::MAX,
                probe,
                enabled: || true,
            };
            let backups = folder.join("backups");
            assert_eq!(
                job.apply(folder, &backups, &bytes).unwrap_err().to_string(),
                "RUNNING"
            );
            library::verify_path(&live, &old, probe)?;
            assert!(job.remove(folder, &backups, false).is_err());
            library::verify_path(&live, &old, probe)?;
        }
        Ok(())
    }
    #[test]
    fn remove_verified_only() -> Result<()> {
        for pak in [true, false] {
            for keep in [true, false] {
                let root = tempfile::tempdir()?;
                let folder = root.path();
                let mods = folder.join("data/Mods");
                let addons = mods.join("Addons");
                fs::create_dir_all(&addons)?;
                let backups = folder.join("backups");
                let (old, bytes) = fixture(pak, "1.0.0")?;
                let entry = json!({"manifest":{"configs":["Sample"]}});
                let job = Job {
                    old: Some(&old),
                    replace: None,
                    new: &old,
                    entry: &entry,
                    expires: i64::MAX,
                    probe: || "closed",
                    enabled: || true,
                };
                let name = if pak { "Sample.pak" } else { "Sample" };
                let live = addons.join(name);
                fs::write(&live, "unknown")?;
                assert!(job.remove(folder, &backups, keep).is_err());
                assert_eq!(fs::read(&live)?, b"unknown");
                fs::remove_file(&live)?;
                prepare(&bytes, &old, &live, job.probe)?;
                let config = mods.join("Configs/Sample");
                fs::create_dir_all(&config)?;
                fs::write(config.join("prefs"), "test")?;
                fs::write(mods.join("Configs/Other"), "other")?;
                assert!(job.remove(folder, &mods, keep).is_err());
                assert!(live.exists() && config.exists());
                job.remove(folder, &backups, keep)?;
                assert!(!live.exists());
                assert_eq!(config.exists(), keep);
                assert_eq!(fs::read(mods.join("Configs/Other"))?, b"other");
                let copy = fs::read_dir(&backups)?.next().unwrap()?.path();
                library::verify_path(&copy.join(name), &old, job.probe)?;
                assert_eq!(fs::read(copy.join("Configs/Sample/prefs"))?, b"test");
            }
        }
        Ok(())
    }
    #[test]
    fn migrate_only_recognized_snapshots() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let home = dir.path().join("data");
        let src = dir.path().join("backups");
        let snap = src.join("Sample-123abc");
        fs::create_dir_all(&snap)?;
        fs::write(snap.join("backup.json"),json!({"operation":"install","name":"Sample","id":"3bde5705-525d-5893-8988-9a39dba20967","configs":[]}).to_string())?;
        fs::write(snap.join("prefs"), "config")?;
        fs::write(src.join("private"), "keep")?;
        migrate_backups(dir.path(), &home)?;
        migrate_backups(dir.path(), &home)?;
        assert!(!snap.exists());
        assert_eq!(
            fs::read(home.join("backups/Sample-123abc/prefs"))?,
            b"config"
        );
        assert!(src.join("private").exists());
        Ok(())
    }
    #[test]
    fn reject_unsafe_paths() {
        for s in ["", "..", "a/b", "C:", "a\\b", "CON.txt", "LPT1", "name."] {
            assert!(component(s).is_err())
        }
    }
}
