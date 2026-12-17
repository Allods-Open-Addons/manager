use crate::{
    store,
    trust::{self, Accepted, hash},
};
use anyhow::{Context, Result, ensure};
use chrono::{DateTime, Utc};
use futures_util::{StreamExt, TryStreamExt, stream};
use std::sync::Arc;
const DOWNLOADS: usize = 3;
use reqwest::{Client, redirect::Policy};

use serde_json::{Value as V, json};
use std::{
    collections::{HashMap, HashSet},
    fs,
    time::Duration,
};

const RELEASES: &str = "https://github.com/Allods-Open-Addons/registry/releases";
const MB: usize = 1024 * 1024;
struct Source {
    client: Client,
    serial: u64,
}
impl Source {
    async fn request(&self, name: &str, max: usize) -> Result<Option<Vec<u8>>> {
        let mut res = self
            .client
            .get(format!(
                "{RELEASES}/download/catalog-{}/{name}",
                self.serial
            ))
            .send()
            .await?;
        if res.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(None);
        }
        ensure!(
            res.status().is_success(),
            "HTTP {} for {name}",
            res.status()
        );
        let mut data = Vec::new();
        while let Some(chunk) = res.chunk().await? {
            ensure!(data.len() + chunk.len() <= max, "Size limit");
            data.extend_from_slice(&chunk);
        }
        Ok(Some(data))
    }
    async fn get(&self, name: &str, max: usize) -> Result<Vec<u8>> {
        self.request(name, max)
            .await?
            .with_context(|| format!("Missing {name}"))
    }
    async fn roots(&self, dir: &std::path::Path) -> Result<u64> {
        fs::write(dir.join("1.root.json"), trust::ROOT)?;
        for n in 2..=257 {
            let name = format!("{n}.root.json");
            let Some(raw) = self.request(&name, MB).await? else {
                return Ok(n - 1);
            };
            ensure!(n <= 256, "Too many roots");
            fs::write(dir.join(name), raw)?;
        }
        anyhow::bail!("Root limit")
    }
}
#[derive(Clone, Debug)]
pub struct Version {
    pub id: String,
    pub name: String,
    pub version: String,
    pub pak: bool,
    pub files: HashMap<String, String>,
}
#[derive(Default)]
pub struct Inventory {
    pub expires: i64,
    pub versions: Vec<Version>,
}
fn text(v: &V) -> Result<&str> {
    v.as_str().context("Invalid field")
}
fn hex(v: &str) -> bool {
    v.bytes()
        .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}
fn digest(v: &V) -> Result<&str> {
    let h = text(v)?;
    ensure!(
        h.len() == 71 && h.starts_with("sha256:") && hex(&h[7..]),
        "Invalid hash"
    );
    Ok(h)
}
fn date(v: &V) -> Result<i64> {
    Ok(DateTime::parse_from_rfc3339(text(v)?)?.timestamp())
}
fn list(v: &V) -> Result<&Vec<V>> {
    v.as_array().context("Expected array")
}
fn card(a: &V, data: &V, blocked: &HashSet<String>, inventory: &mut Inventory) -> Result<V> {
    let m = &a["manifest"];
    let r = &a["release"];
    let id = text(&a["id"])?;
    let name = text(&m["name"])?;
    let install = m["installName"].as_str().unwrap_or(name);
    let desc = text(&m["description"]["short"]["ru"])?;
    let authors = list(&m["authors"])?
        .iter()
        .map(|x| text(&x["name"]))
        .collect::<Result<Vec<_>>>()?;
    let tags = list(&m["tags"])?
        .iter()
        .map(|x| text(&x["ru"]))
        .collect::<Result<Vec<_>>>()?;
    ensure!(
        !authors.is_empty()
            && m["schema"]["version"] == "1.0.0"
            && a["enabled"] == true
            && !blocked.contains(digest(&r["digest"])?),
        "Invalid or revoked addon"
    );
    for (rel, files) in std::iter::once((r, &data["fileHashes"])).chain(
        data["history"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|h| (h, &h["fileHashes"])),
    ) {
        if blocked.contains(digest(&rel["digest"])?) {
            continue;
        }
        inventory.versions.push(Version {
            id: id.into(),
            name: install.into(),
            version: text(&rel["version"])?.into(),
            pak: text(&rel["asset"])?.ends_with(".pak"),
            files: serde_json::from_value(files.clone())?,
        });
    }
    let img = &m["assets"]["images"];
    let image = |key: &V| {
        Some(format!(
            "data:image/png;base64,{}",
            data["images"].get(key.as_str()?)?.as_str()?
        ))
    };
    let readme = m["description"]["full"]["ru"]
        .as_str()
        .and_then(|s| data["docs"][s].as_str())
        .or_else(|| {
            data["docs"][m["assets"]["docs"]["readme"]
                .as_str()
                .unwrap_or("README.md")]
            .as_str()
        })
        .unwrap_or(desc);
    Ok(
        json!({"i":id,"installName":install,"name":name,"v":text(&r["version"])?,"desc":desc,"author":authors.join(", "),"tags":tags,"downloads":r["downloads"],"addedAt":text(&a["addedAt"])?.get(..10),"updatedAt":text(&r["updatedAt"])?.get(..10),"color":"#904edb,#6533af","icon256x256":image(&img["icon"]),"preview":image(&img["main"]),"showreel":img["carousel"].as_array().into_iter().flatten().filter_map(image).collect::<Vec<_>>(),"readme":readme}),
    )
}

pub async fn refresh() -> Result<(V, Inventory)> {
    let last = tokio::task::spawn_blocking(store::previous).await??;
    let client = Client::builder()
        .user_agent("Allods-Open-Addons-Manager")
        .timeout(Duration::from_secs(30))
        .https_only(true)
        .redirect(Policy::custom(|attempt| {
            let u = attempt.url();
            if attempt.previous().len() <= 3
                && matches!(
                    u.host_str(),
                    Some(
                        "github.com"
                            | "release-assets.githubusercontent.com"
                            | "objects.githubusercontent.com"
                    )
                )
                && u.port().is_none()
                && u.username().is_empty()
                && u.password().is_none()
            {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()?;
    let response = client
        .head(format!("{RELEASES}/latest"))
        .send()
        .await?
        .error_for_status()?;
    let serial = response
        .url()
        .as_str()
        .strip_prefix(&format!("{RELEASES}/tag/catalog-"))
        .context("Wrong release")?
        .parse::<u64>()?;
    ensure!(serial > 0, "Invalid release");
    let src = Source { client, serial };
    let stage = tempfile::tempdir()?;
    let (roots, stamp, snap, targets) = tokio::try_join!(
        src.roots(stage.path()),
        src.get("timestamp.json", MB),
        src.get("snapshot.json", 16 * MB),
        src.get("targets.json", 16 * MB)
    )?;
    for (name, bytes) in [
        ("timestamp.json", stamp),
        ("snapshot.json", snap),
        ("targets.json", targets),
    ] {
        fs::write(stage.path().join(name), bytes)?;
    }
    let repo = trust::verify(stage.path(), roots, serial, last.as_ref()).await?;
    let raw = src.get("index.json", 16 * MB).await?;
    trust::target(&repo, "index.json", &raw)?;
    let sum = hash(&raw);
    if let Some(prev) = last {
        ensure!(
            prev.serial != serial || prev.digest == sum,
            "Replaced catalog"
        )
    }
    let index: V = serde_json::from_slice(&raw)?;
    let expires = validate_index(&index, serial, Utc::now().timestamp())?;
    let blocked = list(&index["revoked"])?
        .iter()
        .map(|v| digest(&v["digest"]).map(String::from))
        .collect::<Result<HashSet<_>>>()?;
    let mut inventory = Inventory {
        expires,
        versions: vec![],
    };
    let mut items = vec![];
    let mut ids = HashSet::new();
    for a in list(&index["addons"])? {
        let id = text(&a["id"])?;
        let uuid = uuid::Uuid::parse_str(id)?;
        ensure!(
            uuid.get_version_num() == 5 && uuid.to_string() == id && ids.insert(id),
            "Invalid addon ID"
        );
    }
    let repo = Arc::new(repo);
    let blocked = Arc::new(blocked);
    let src = Arc::new(src);
    let jobs = list(&index["addons"])?.clone().into_iter().map(|a| {
        let src = src.clone();
        let repo = repo.clone();
        let blocked = blocked.clone();
        async move {
            let name = format!("resources-{}.json", text(&a["id"])?);
            let raw = src.get(&name, 45 * MB).await?;
            tokio::task::spawn_blocking(move || -> Result<_> {
                trust::target(&repo, &name, &raw)?;
                ensure!(
                    format!("sha256:{}", hash(&raw)) == a["resources"],
                    "Resource mismatch"
                );
                let mut approved = Inventory::default();
                let view = card(&a, &serde_json::from_slice(&raw)?, &blocked, &mut approved)?;
                Ok((view, approved.versions))
            })
            .await?
        }
    });
    // Preserve the signed order while bounding network requests and JSON parsing.
    let mut resources = stream::iter(jobs).buffered(DOWNLOADS);
    while let Some((view, versions)) = resources.try_next().await? {
        items.push(view);
        inventory.versions.extend(versions);
    }
    let accepted = Accepted {
        serial,
        digest: sum,
        root_version: roots,
        root_digest: hash(&fs::read(stage.path().join(format!("{roots}.root.json")))?),
    };
    tokio::task::spawn_blocking(move || store::set("accepted", &serde_json::to_vec(&accepted)?))
        .await??;
    let mut response = json!({"serial":serial});
    response["items"] = V::Array(items);
    Ok((response, inventory))
}

fn validate_index(index: &V, serial: u64, now: i64) -> Result<i64> {
    let rev = text(&index["revision"])?;
    let expires = date(&index["expires"])?;
    ensure!(
        index["schema"] == 1
            && index["serial"] == serial
            && matches!(rev.len(), 40 | 64)
            && hex(rev)
            && date(&index["created"])? <= now
            && now < expires,
        "Invalid or expired index"
    );

    Ok(expires)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn expiration_and_revision() {
        let index: V =
            serde_json::from_slice(include_bytes!("../../tests/fixtures/index.json")).unwrap();
        let created = date(&index["created"]).unwrap();
        let expires = date(&index["expires"]).unwrap();
        assert!(validate_index(&index, 6, created).is_ok());
        assert!(validate_index(&index, 6, expires).is_err());
        assert!(validate_index(&index, 6, created - 1).is_err());
        assert!(validate_index(&index, 7, created).is_err());
    }
    #[test]
    fn signed_history_and_revocations() -> Result<()> {
        let old = format!("sha256:{}", hash(b"old"));
        let current = format!("sha256:{}", hash(b"new"));
        let entry = json!({"id":"example","enabled":true,"addedAt":"2026-01-01","release":{"asset":"Notes.zip","digest":current,"version":"2","updatedAt":"2026-10-01"},"manifest":{"schema":{"version":"1.0.0"},"name":"Notes","authors":[{"name":"Author"}],"tags":[{"ru":"chat"}],"description":{"short":{"ru":"Notes"}}}});
        let resource = json!({"fileHashes":{},"docs":{"README.md":"Hello"},"history":[{"fileHashes":{},"digest":old,"version":"1","asset":"Notes.pak"}]});
        let mut library = Inventory::default();
        let c = card(&entry, &resource, &HashSet::new(), &mut library)?;
        assert_eq!(c["readme"], "Hello");
        assert_eq!(c["tags"][0], "chat");
        assert_eq!(library.versions.len(), 2);
        assert!(library.versions[1].pak);
        let mut filtered = Inventory::default();
        card(&entry, &resource, &HashSet::from([old]), &mut filtered)?;
        assert_eq!(filtered.versions.len(), 1);
        assert!(card(&entry, &resource, &HashSet::from([current]), &mut filtered).is_err());
        Ok(())
    }
}
