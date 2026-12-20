use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{fs, path::Path};
use tough::{Repository, RepositoryLoader, TargetName};
use tough::{Transport, TransportError, TransportErrorKind, TransportStream};
use url::Url;

// Keep the native directory outside the URL. tough 0.24 treats percent-encoded
// Windows directory names as literal paths when using FilesystemTransport.
#[derive(Debug, Clone)]
struct Stage(std::path::PathBuf);

#[tough::async_trait]
impl Transport for Stage {
    async fn fetch(&self, url: Url) -> Result<TransportStream, TransportError> {
        let name = url.path().strip_prefix('/').unwrap_or_default();
        let root = name
            .strip_suffix(".root.json")
            .and_then(|s| s.parse::<u64>().ok());
        if !matches!(name, "timestamp.json" | "snapshot.json" | "targets.json") && root.is_none() {
            return Err(TransportError::new(TransportErrorKind::Other, url));
        }
        let bytes = tokio::fs::read(self.0.join(name)).await.map_err(|error| {
            let kind = if error.kind() == std::io::ErrorKind::NotFound {
                TransportErrorKind::FileNotFound
            } else {
                TransportErrorKind::Other
            };
            TransportError::new_with_cause(kind, url, error)
        })?;
        Ok(Box::pin(futures_util::stream::once(async move {
            Ok(tough::Bytes::from(bytes))
        })))
    }
}

pub const ROOT: &[u8] = include_bytes!("../../trust/1.root.json");
const PIN: &str = "1a2182ffc5eb8e34e1284421f25513a609dcfd89162bad297608b3e1ce571951";
pub fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Accepted {
    pub serial: u64,
    pub digest: String,
    pub root_version: u64,
    pub root_digest: String,
}

pub async fn verify(
    dir: &Path,
    roots: u64,
    serial: u64,
    last: Option<&Accepted>,
) -> Result<Repository> {
    ensure!(
        hash(ROOT) == PIN
            && (1..=256).contains(&roots)
            && fs::read(dir.join("1.root.json"))? == ROOT,
        "Root mismatch"
    );
    if let Some(prev) = last {
        ensure!(
            serial >= prev.serial && roots >= prev.root_version,
            "Rollback"
        );
        ensure!(
            hash(&fs::read(
                dir.join(format!("{}.root.json", prev.root_version))
            )?) == prev.root_digest,
            "Root changed"
        );
    }
    let base = Url::parse("file:///")?;
    let loader = RepositoryLoader::new(&ROOT, base.clone(), base).transport(Stage(dir.to_owned()));
    // The immutable test release has a fixed expiration date. Production always checks expiration.
    #[cfg(test)]
    let loader = loader.expiration_enforcement(tough::ExpirationEnforcement::Unsafe);
    let repo = loader.load().await?;
    ensure!(
        repo.root().signed.version.get() == roots
            && repo.targets().signed.version.get() == serial
            && repo.snapshot().signed.version.get() == serial
            && repo.timestamp().signed.version.get() == serial,
        "Release mismatch"
    );
    Ok(repo)
}
pub fn target(repo: &Repository, name: &str, data: &[u8]) -> Result<()> {
    let info = repo
        .targets()
        .signed
        .targets
        .get(&TargetName::new(name)?)
        .context("Unknown target")?;
    ensure!(
        info.length == data.len() as u64
            && &info.hashes.sha256[..] == Sha256::digest(data).as_slice(),
        "Target mismatch"
    );
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn stage_with_spaces_and_unicode() -> Result<()> {
        let stage = tempfile::Builder::new()
            .prefix("Аллоды # 100% ")
            .tempdir()?;
        let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures");
        for name in [
            "1.root.json",
            "timestamp.json",
            "snapshot.json",
            "targets.json",
        ] {
            fs::copy(fixtures.join(name), stage.path().join(name))?;
        }
        let repo = verify(stage.path(), 1, 6, None).await?;
        target(&repo, "index.json", &fs::read(fixtures.join("index.json"))?)?;
        Ok(())
    }

    #[tokio::test]
    async fn signed_release() -> Result<()> {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../tests/fixtures")
            .canonicalize()?;
        let repo = verify(&dir, 1, 6, None).await?;
        target(&repo, "index.json", &fs::read(dir.join("index.json"))?)?;
        assert!(target(&repo, "index.json", b"{}").is_err());
        let last = Accepted {
            serial: 7,
            digest: String::new(),
            root_version: 1,
            root_digest: PIN.into(),
        };
        assert!(verify(&dir, 1, 6, Some(&last)).await.is_err());
        for role in ["targets", "snapshot", "timestamp"] {
            let stage = tempfile::tempdir()?;
            for f in fs::read_dir(&dir)? {
                let f = f?;
                fs::copy(f.path(), stage.path().join(f.file_name()))?;
            }
            let file = stage.path().join(format!("{role}.json"));
            let mut m: serde_json::Value = serde_json::from_slice(&fs::read(&file)?)?;
            m["signatures"][0]["sig"] = "0".repeat(128).into();
            fs::write(file, serde_json::to_vec(&m)?)?;
            assert!(verify(stage.path(), 1, 6, None).await.is_err());
        }
        Ok(())
    }
}
