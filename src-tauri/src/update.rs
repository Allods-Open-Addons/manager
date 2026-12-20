use crate::{catalog::github_client, trust::hash};
use base64::{Engine, engine::general_purpose::STANDARD};
use ring::signature::{ED25519, UnparsedPublicKey};
use semver::Version;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{fs, io::Write, path::Path};
use tokio::sync::Mutex;

const BASE: &str = "https://github.com/Allods-Open-Addons/manager/releases";
const KEY: &str = include_str!("../../trust/manager.pub");
const CURRENT: &str = env!("CARGO_PKG_VERSION");
type Reply<T> = Result<T, &'static str>;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Release {
    version: String,
    sha256: String,
    signature: String,
}
impl Release {
    fn verify(&self, key: &str) -> Reply<Version> {
        let version = Version::parse(&self.version).map_err(|_| "invalid")?;
        if !version.pre.is_empty()
            || !version.build.is_empty()
            || self.sha256.len() != 64
            || !self.sha256.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err("invalid");
        }
        let payload = format!(
            "aoa-manager/windows-x64/v1\n{}\n{}\n",
            self.version, self.sha256
        );
        let signature = STANDARD.decode(&self.signature).map_err(|_| "invalid")?;
        let public = STANDARD.decode(key.trim()).map_err(|_| "unconfigured")?;
        if public.len() != 32 {
            return Err("unconfigured");
        }
        UnparsedPublicKey::new(&ED25519, public)
            .verify(payload.as_bytes(), &signature)
            .map_err(|_| "invalid")?;
        Ok(version)
    }
}

async fn fetch(client: &reqwest::Client, path: &str, limit: usize) -> Reply<Vec<u8>> {
    let mut res = client
        .get(format!("{BASE}/{path}"))
        .send()
        .await
        .map_err(|_| "network")?;
    if res.status() == reqwest::StatusCode::NOT_FOUND {
        return Err("unavailable");
    }
    if !res.status().is_success() {
        return Err("network");
    }
    let mut bytes = Vec::new();
    while let Some(data) = res.chunk().await.map_err(|_| "network")? {
        if bytes.len() + data.len() > limit {
            return Err("invalid");
        }
        bytes.extend_from_slice(&data)
    }
    Ok(bytes)
}

// Stage the verified binary on the same volume before moving the running executable.
static INSTALLED: Mutex<Option<String>> = Mutex::const_new(None);

// Exact release hashes from the GitHub assets produced by the old updater.
const LEGACY: &[(&str, &str)] = &[
    (
        "0.4.0",
        "a28bb3e4833d2eba8dbbabbec7245a04518d9fefbe6dadf3a689011dd36a45eb",
    ),
    (
        "0.4.0-rc.1",
        "fd89e8b6fa0e35ed2b931ee973f3019f28de35e985654f1f516d37e265a388cd",
    ),
    (
        "0.3.0",
        "b22a1a8485b8282dde2157245ee85b3f930a25f5b1bec6f60d24d2b060357906",
    ),
    (
        "0.2.3",
        "50a94e5ce0d447fcece624646fed9307f7c4e114aedee475875a4e4927f4e079",
    ),
    (
        "0.2.2",
        "f088391501c9cc22e314eb5101ad417cdbea93b0b8d437aad7f565e128e6b18d",
    ),
    (
        "0.2.1",
        "384bb640f42636ee424b30e1c6c0c2cd4839fca44e6c039ce0fbaa25aeb1ae02",
    ),
    (
        "0.2.0",
        "11280a5d47c2bc53bf08bf6907a6236356d1014ab827feabdf22d5e24d7fcbea",
    ),
];

fn matches_file(path: &Path, digest: &str) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| {
        m.is_file() && m.len() <= 128 * 1024 * 1024 && crate::library::safe(&m).is_ok()
    }) && fs::read(path).is_ok_and(|b| hash(&b) == digest)
}

fn retain(src: &Path, updates: &Path, digest: &str) -> anyhow::Result<()> {
    let mut temp = tempfile::NamedTempFile::new_in(updates)?;
    std::io::copy(&mut fs::File::open(src)?, temp.as_file_mut())?;
    temp.as_file().sync_all()?;
    anyhow::ensure!(matches_file(temp.path(), digest), "Copy changed");
    temp.persist(updates.join("previous.exe"))?;
    Ok(())
}

fn cleanup(exe: &Path, updates: &Path, legacy: &[(&str, &str)]) -> anyhow::Result<()> {
    fs::create_dir_all(updates)?;
    crate::library::safe(&fs::symlink_metadata(updates)?)?;
    anyhow::ensure!(
        exe.parent().unwrap().canonicalize()? != updates.canonicalize()?,
        "Cannot update a rollback copy"
    );
    let marker = updates.join("pending.json");
    let mut retained = false;
    if marker.try_exists()? {
        let (old, new): (String, String) = serde_json::from_slice(&fs::read(&marker)?)?;
        if !matches_file(exe, &new) {
            return Ok(());
        }
        let local = updates.join("pending.exe");
        let src = if local.try_exists()? {
            local
        } else {
            exe.with_extension("aoa-pending.exe")
        };
        if matches_file(&src, &old) {
            retain(&src, updates, &old)?;
            fs::remove_file(src)?;
            retained = true;
        } else if src.try_exists()? {
            return Ok(());
        }
        fs::remove_file(marker)?;
    }
    for (version, digest) in legacy {
        let path = exe.with_extension(format!("v{version}.previous.exe"));
        if !matches_file(&path, digest) {
            continue;
        }
        if !retained {
            retain(&path, updates, digest)?;
            retained = true;
        }
        fs::remove_file(path)?;
    }
    Ok(())
}

pub fn on_ready() -> anyhow::Result<()> {
    let installed = INSTALLED.blocking_lock();
    if installed.is_some() {
        return Ok(());
    }
    let exe = std::env::current_exe()?;
    let home = crate::store::home()?;
    let result = cleanup(&exe, &home.join("updates"), LEGACY);
    crate::addons::migrate_backups(exe.parent().unwrap(), &home)?;
    result
}

fn replace(exe: &Path, bytes: &[u8], expected: &str, updates: &Path) -> anyhow::Result<()> {
    let dir = exe
        .parent()
        .ok_or_else(|| anyhow::anyhow!("Missing executable directory"))?;
    let mut tmp = tempfile::Builder::new().suffix(".exe").tempfile_in(dir)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    if hash(&fs::read(tmp.path())?) != expected {
        anyhow::bail!("Invalid update");
    }
    fs::create_dir_all(updates)?;
    crate::library::safe(&fs::symlink_metadata(updates)?)?;
    anyhow::ensure!(
        exe.parent().unwrap().canonicalize()? != updates.canonicalize()?,
        "Cannot update a rollback copy"
    );
    let marker = updates.join("pending.json");
    let data = serde_json::to_vec(&(hash(&fs::read(exe)?), expected))?;
    let mut receipt = tempfile::NamedTempFile::new_in(updates)?;
    receipt.write_all(&data)?;
    receipt.as_file().sync_all()?;
    receipt.persist_noclobber(&marker)?;
    let mut backup = updates.join("pending.exe");
    let mut moved = crate::addons::move_new(exe, &backup);
    if moved
        .as_ref()
        .err()
        .and_then(|e| e.downcast_ref::<std::io::Error>())
        .and_then(|e| e.raw_os_error())
        == Some(17)
    {
        backup = exe.with_extension("aoa-pending.exe");
        moved = crate::addons::move_new(exe, &backup);
    }
    if let Err(e) = moved {
        fs::remove_file(marker)?;
        return Err(e);
    }
    if let Err(e) = tmp.persist_noclobber(exe) {
        crate::addons::move_new(&backup, exe)?;
        fs::remove_file(marker)?;
        return Err(e.error.into());
    }
    Ok(())
}

#[tauri::command]
pub async fn manager_update(install: bool, version: String, startup: bool) -> Reply<Value> {
    if startup {
        if install {
            return Err("invalid");
        }
        if cfg!(feature = "demo") || crate::smoke() {
            return Ok(json!({"status":"skipped"}));
        }
    }

    let mut installed = INSTALLED.try_lock().map_err(|_| "failed")?;
    if let Some(v) = installed.as_ref() {
        return Ok(json!({"status":"installed","version":v}));
    }
    let current = Version::parse(CURRENT).map_err(|_| "invalid")?;
    if cfg!(feature = "demo") {
        tokio::time::sleep(std::time::Duration::from_millis(850)).await;
        let next = format!("{}.{}.{}", current.major, current.minor, current.patch + 1);
        return Ok(json!({"status":if install{"simulated"}else{"available"},"version":next}));
    }
    let client = github_client(if startup { 15 } else { 120 }).map_err(|_| "network")?;
    let raw = fetch(&client, "latest/download/manager-windows-x64.json", 16384).await?;
    let release: Release = serde_json::from_slice(&raw).map_err(|_| "invalid")?;
    let next = release.verify(KEY)?;
    if next <= current {
        return Ok(json!({"status":"current","version":CURRENT}));
    }
    if !install || version != release.version {
        return Ok(json!({"status":"available","version":release.version}));
    }
    let path = format!("download/v{next}/manager-windows-x64.exe");
    let bytes = fetch(&client, &path, 128 * 1024 * 1024)
        .await
        .map_err(|_| "download")?;
    if hash(&bytes) != release.sha256 || !bytes.starts_with(b"MZ") {
        return Err("invalid");
    }
    let exe = std::env::current_exe().map_err(|_| "failed")?;
    tokio::task::spawn_blocking(move || {
        replace(
            &exe,
            &bytes,
            &release.sha256,
            &crate::store::home()?.join("updates"),
        )
    })
    .await
    .map_err(|_| "failed")?
    .map_err(|_| "failed")?;
    *installed = Some(version.clone());
    Ok(json!({"status":"installed","version":version}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::signature::{Ed25519KeyPair, KeyPair};

    #[test]
    fn node_signer_compatibility() {
        let release:Release=serde_json::from_str(r#"{"version":"1.2.3","sha256":"d20ddd75a42c4db549cd1fa807dd9fbaaa30d2c02391587a2ea6d27d2950795d","signature":"zB7e2Jsu8FbAAKTzDYmgWIn4wQgFdS6ZSdoYy/3LO9nufApaZWPmBuJblyouHo1JpP9Zhdz5em2gs6QaPLhDBQ=="}"#).unwrap();
        assert_eq!(
            release
                .verify("ADsV3Wdi0Ul8B//WtTWRhMAPaz1yN/kXfgwUARRwjIE=")
                .unwrap()
                .to_string(),
            "1.2.3"
        );
    }
    #[test]
    fn signed_release() {
        let key = Ed25519KeyPair::from_seed_unchecked(&[42; 32]).unwrap();
        let public = STANDARD.encode(key.public_key());
        let sha256 = hash(b"MZexample");
        let signature = STANDARD
            .encode(key.sign(format!("aoa-manager/windows-x64/v1\n1.2.3\n{sha256}\n").as_bytes()));
        let mut release = Release {
            version: "1.2.3".into(),
            sha256,
            signature,
        };
        assert!(release.verify("").is_err());
        assert!(release.verify(&public).is_ok());
        let stable_signature = release.signature.clone();
        release.version = "1.2.4-rc.1".into();
        release.signature = STANDARD.encode(
            key.sign(
                format!(
                    "aoa-manager/windows-x64/v1\n1.2.4-rc.1\n{}\n",
                    release.sha256
                )
                .as_bytes(),
            )
            .as_ref(),
        );
        assert!(release.verify(&public).is_err());
        release.signature = stable_signature;
        release.version = "1.2.4".into();
        assert!(release.verify(&public).is_err());
        release.version = "1.2.3".into();
        release.sha256 = hash(b"substitution");
        assert!(release.verify(&public).is_err());
    }
    #[test]
    fn staged_replacement() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let exe = dir.path().join("Manager.exe");
        fs::write(&exe, b"original")?;
        let updates = dir.path().join("updates");
        assert!(replace(&exe, b"bad", &hash(b"new"), &updates).is_err());
        assert_eq!(fs::read(&exe)?, b"original");
        replace(&exe, b"new", &hash(b"new"), &updates)?;
        assert_eq!(fs::read(&exe)?, b"new");
        assert_eq!(fs::read(updates.join("pending.exe"))?, b"original");
        assert!(replace(&exe, b"other", &hash(b"other"), &updates).is_err());
        assert_eq!(fs::read(&exe)?, b"new");
        cleanup(&exe, &updates, LEGACY)?;
        let prev = updates.join("previous.exe");
        assert_eq!(fs::read(&prev)?, b"original");
        replace(&exe, b"other", &hash(b"other"), &updates)?;
        cleanup(&exe, &updates, LEGACY)?;
        assert_eq!(fs::read(&prev)?, b"new");
        assert_eq!(fs::read_dir(&updates)?.count(), 1);
        Ok(())
    }
    #[test]
    fn migrate_known_binaries_only() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let exe = dir.path().join("Manager.exe");
        let updates = dir.path().join("updates");
        let old = |v: &str| exe.with_extension(format!("v{v}.previous.exe"));
        fs::write(old("3"), "foreign")?;
        fs::write(old("2"), "two")?;
        fs::write(old("1"), "one")?;
        cleanup(
            &exe,
            &updates,
            &[
                ("3", &hash(b"three")),
                ("2", &hash(b"two")),
                ("1", &hash(b"one")),
            ],
        )?;
        assert_eq!(fs::read(updates.join("previous.exe"))?, b"two");
        assert_eq!(fs::read(old("3"))?, b"foreign");
        assert!(!old("1").exists() && !old("2").exists());
        Ok(())
    }
}
