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
fn replace(exe: &Path, bytes: &[u8], expected: &str) -> std::io::Result<()> {
    let dir = exe.parent().ok_or(std::io::ErrorKind::InvalidInput)?;
    let mut tmp = tempfile::Builder::new().suffix(".exe").tempfile_in(dir)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    if hash(&fs::read(tmp.path())?) != expected {
        return Err(std::io::ErrorKind::InvalidData.into());
    }
    let backup = exe.with_extension(format!("v{CURRENT}.previous.exe"));
    if backup.try_exists()? {
        return Err(std::io::ErrorKind::AlreadyExists.into());
    }
    fs::rename(exe, &backup)?;
    if let Err(e) = tmp.persist_noclobber(exe) {
        fs::rename(backup, exe)?;
        return Err(e.error);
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
    static INSTALLED: Mutex<Option<String>> = Mutex::const_new(None);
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
    tokio::task::spawn_blocking(move || replace(&exe, &bytes, &release.sha256))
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
    fn staged_replacement() -> std::io::Result<()> {
        let dir = tempfile::tempdir()?;
        let exe = dir.path().join("Manager.exe");
        fs::write(&exe, b"original")?;
        assert!(replace(&exe, b"bad", &hash(b"new")).is_err());
        assert_eq!(fs::read(&exe)?, b"original");
        replace(&exe, b"new", &hash(b"new"))?;
        assert_eq!(fs::read(&exe)?, b"new");
        assert_eq!(
            fs::read(exe.with_extension(format!("v{CURRENT}.previous.exe")))?,
            b"original"
        );
        assert!(replace(&exe, b"other", &hash(b"other")).is_err());
        assert_eq!(fs::read(&exe)?, b"new");
        Ok(())
    }
}
