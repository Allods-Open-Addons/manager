use crate::{
    catalog::{self, Inventory, Version},
    library, store, trust,
};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use std::{
    collections::HashSet,
    fs,
    io::{Cursor, Read},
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
    old: &'a Version,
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
    fn apply(&self, folder: &Path, backups: &Path, bytes: &[u8]) -> Result<()> {
        self.guard()?;
        let (old, new) = (self.old, self.new);
        ensure!(
            old.id == new.id
                && old.name == new.name
                && old.pak == new.pak
                && semver::Version::parse(&new.version)? > semver::Version::parse(&old.version)?,
            "Unsupported change"
        );
        component(&new.name)?;
        ensure!(
            bytes.len() <= 50 * MB as usize
                && self.entry["release"]["digest"] == format!("sha256:{}", trust::hash(bytes)),
            "Invalid release"
        );
        let (_, addons) = library::locations(folder.to_owned())?;
        let mods = addons.parent().context("No Mods")?;
        let pak = format!("{}.pak", new.name);
        let (name, other) = if new.pak {
            (&pak, &new.name)
        } else {
            (&new.name, &pak)
        };
        let live = addons.join(name);
        ensure!(!addons.join(other).try_exists()?, "Conflict");
        let stage = tempfile::Builder::new().prefix(".aoa-").tempdir_in(mods)?;
        let incoming = stage.path().join("incoming");
        prepare(bytes, new, &incoming, self.probe)?;
        library::verify_path(&live, old, self.probe)?;
        fs::create_dir_all(backups)?;
        check_dir(backups)?;
        ensure!(
            !backups.canonicalize()?.starts_with(mods.canonicalize()?),
            "Backup inside Mods"
        );
        let snapshot = tempfile::Builder::new()
            .prefix(&format!("{}-", new.name))
            .tempdir_in(backups)?;
        let copy = snapshot.path().join(name);
        copy_tree(&live, &copy, self.probe)?;
        library::verify_path(&copy, old, self.probe)?;
        let configs = mods.join("Configs");
        let mut saved = Vec::new();
        let dirs = self.entry["manifest"]["configs"]
            .as_array()
            .context("Invalid configs")?;
        ensure!(dirs.len() <= 10, "Config limit");
        if !dirs.is_empty() && configs.try_exists()? {
            check_dir(&configs)?;
            let to = snapshot.path().join("Configs");
            fs::create_dir(&to)?;
            for dir in dirs {
                let key = dir.as_str().context("Invalid config")?;
                component(key)?;
                if configs.join(key).try_exists()? {
                    copy_tree(&configs.join(key), &to.join(key), self.probe)?;
                    saved.push(key);
                }
            }
        }
        let manifest = json!({"id":old.id,"name":old.name,"version":old.version,"to":new.version,"created":chrono::Utc::now().to_rfc3339(),"configs":saved});
        fs::write(
            snapshot.path().join("backup.json"),
            serde_json::to_vec_pretty(&manifest)?,
        )?;
        self.guard()?;
        library::verify_path(&live, old, self.probe)?;
        self.guard()?;
        let previous = stage.path().join("previous");
        let _saved = snapshot.keep();
        // Keep the original outside automatic cleanup until the swap succeeds.
        let work = stage.keep();
        fs::rename(&live, &previous)?;
        let result = (|| -> Result<()> {
            library::guard((self.probe)())?;
            ensure!(!addons.join(other).try_exists()?, "Conflict");
            fs::rename(&incoming, &live)?;
            Ok(())
        })();
        if let Err(error) = result {
            fs::rename(&previous, &live)
                .context("Rollback failed; original preserved in staging")?;
            return Err(error);
        }
        if old.pak {
            let _ = fs::remove_file(previous);
        } else {
            let _ = fs::remove_dir_all(previous);
        }
        let _ = fs::remove_dir(work);
        Ok(())
    }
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
// Wait for each batch to be applied and dropped before fetching more packages.
fn batches<'a, T, U, F: Future<Output = Result<U>>>(
    jobs: &'a [T],
    fetch: impl Fn(&'a T) -> F,
    mut apply: impl FnMut(&T, Result<U>) -> Result<bool>,
) -> Result<()> {
    for batch in jobs.chunks(catalog::DOWNLOADS) {
        let results = tauri::async_runtime::block_on(futures_util::future::join_all(
            batch.iter().map(&fetch),
        ));
        for (job, result) in batch.iter().zip(results) {
            if !apply(job, result)? {
                return Ok(());
            }
        }
    }
    Ok(())
}

pub fn update(inv: &Inventory, versions: &[Version], mut result: Value) -> Result<Value> {
    let folder = PathBuf::from(result["folder"].as_str().context("Missing path")?);
    let backups = std::env::current_exe()?.with_file_name("backups");
    let mut updated = 0;
    let mut failed = 0;
    let rows = result["items"].as_array_mut().context("Invalid list")?;
    let mut jobs = Vec::new();
    for (index, row) in rows.iter().enumerate() {
        let Some(new) = inv.versions.iter().find(|v| v.id == row["id"]) else {
            continue;
        };
        if row["version"] == new.version {
            continue;
        }
        let entry = &inv.entries[&new.id];
        let attempt = (|| -> Result<Job<'_>> {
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
            Ok(Job {
                old,
                new: target,
                entry,
                expires: inv.expires,
                probe: library::state,
                enabled: || store::auto_update(None).unwrap_or(false),
            })
        })();
        match attempt {
            Ok(job) => jobs.push((index, job)),
            Err(_) => failed += 1,
        }
    }
    if !jobs.is_empty() {
        let client = catalog::github_client(90)?;
        batches(
            &jobs,
            |(_, job)| async {
                job.guard()?;
                download(&client, job.entry).await
            },
            |(index, job), bytes| {
                library::guard(library::state())?;
                if !store::auto_update(None)? {
                    return Ok(false);
                }
                if bytes
                    .and_then(|data| job.apply(&folder, &backups, &data))
                    .is_ok()
                {
                    rows[*index]["version"] = job.new.version.clone().into();
                    updated += 1;
                } else {
                    failed += 1;
                }
                library::guard(library::state())?;
                store::auto_update(None)
            },
        )?;
    }
    result["updated"] = updated.into();
    result["failed"] = failed.into();
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    #[test]
    fn batches_bound_downloads_and_isolate_errors() -> Result<()> {
        use std::cell::Cell;
        let jobs: Vec<_> = (0..400).collect();
        let started = Cell::new(0);
        let applied = Cell::new(0);
        let active = Cell::new(0);
        let peak = Cell::new(0);
        batches(
            &jobs,
            |id| async {
                let id = *id;
                assert_eq!(applied.get(), id / 3 * 3);
                started.set(started.get() + 1);
                active.set(active.get() + 1);
                peak.set(peak.get().max(active.get()));
                tokio::task::yield_now().await;
                active.set(active.get() - 1);
                ensure!(id != 4, "Simulated failure");
                Ok(id)
            },
            |&id, result| {
                assert_eq!(active.get(), 0);
                assert_eq!(result.ok(), (id != 4).then_some(id));
                assert_eq!(applied.get(), id);
                applied.set(id + 1);
                Ok(true)
            },
        )?;
        assert_eq!((started.get(), applied.get(), peak.get()), (400, 400, 3));
        started.set(0);
        batches(
            &jobs,
            |_| async {
                started.set(started.get() + 1);
                Ok(())
            },
            |_, _| Ok(false),
        )?;
        assert_eq!(started.get(), 3);
        Ok(())
    }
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
                old: &old,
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
    fn reject_unsafe_paths() {
        for s in ["", "..", "a/b", "C:", "a\\b", "CON.txt", "LPT1", "name."] {
            assert!(component(s).is_err())
        }
    }
}
