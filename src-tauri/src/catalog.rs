use crate::{
    store,
    trust::{self, Accepted, hash},
};
use anyhow::{Context, Result, ensure};
use chrono::{DateTime, Utc};
use reqwest::{Client, redirect::Policy};
use serde::Deserialize;
use serde_json::{Value as V, json};
use std::{
    collections::{HashMap, HashSet},
    fs,
    time::Duration,
};

const API: &str = "https://api.github.com/repos/Allods-Open-Addons/registry/releases";
const MB: usize = 1024 * 1024;
#[derive(Deserialize)]
struct Asset {
    name: String,
    id: u64,
    size: usize,
}
#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    assets: Vec<Asset>,
}
struct Source {
    client: Client,
    assets: HashMap<String, Asset>,
}
async fn download(client: &Client, path: &str, max: usize) -> Result<Vec<u8>> {
    let mut res = client
        .get(format!("{API}/{path}"))
        .header(
            "Accept",
            if path == "latest" {
                "application/vnd.github+json"
            } else {
                "application/octet-stream"
            },
        )
        .send()
        .await?
        .error_for_status()?;
    ensure!(res.status().is_success(), "Redirect refused");
    let mut data = Vec::new();
    while let Some(chunk) = res.chunk().await? {
        ensure!(data.len() + chunk.len() <= max, "Size limit");
        data.extend_from_slice(&chunk);
    }
    Ok(data)
}
impl Source {
    async fn get(&self, name: &str, max: usize) -> Result<Vec<u8>> {
        let a = self
            .assets
            .get(name)
            .with_context(|| format!("Missing {name}"))?;
        ensure!(a.size > 0 && a.size <= max, "Asset size");
        let bytes = download(&self.client, &format!("assets/{}", a.id), a.size).await?;
        ensure!(bytes.len() == a.size, "Truncated asset");
        Ok(bytes)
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
    let last = store::previous()?;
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
                        "api.github.com"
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
    let release: Release = serde_json::from_slice(&download(&client, "latest", 4 * MB).await?)?;
    let serial = release
        .tag_name
        .strip_prefix("catalog-")
        .context("Wrong release")?
        .parse::<u64>()?;
    ensure!(
        !release.draft && !release.prerelease && serial > 0,
        "Invalid release"
    );
    let mut assets = HashMap::new();
    for a in release.assets {
        ensure!(
            assets.insert(a.name.clone(), a).is_none(),
            "Duplicate asset"
        )
    }
    let roots = assets.keys().filter(|n| n.ends_with(".root.json")).count() as u64;
    ensure!((1..=256).contains(&roots), "Invalid root count");
    let src = Source { client, assets };
    let stage = tempfile::tempdir()?;
    for name in (1..=roots)
        .map(|n| format!("{n}.root.json"))
        .chain(["timestamp.json", "snapshot.json", "targets.json"].map(String::from))
    {
        fs::write(stage.path().join(&name), src.get(&name, 16 * MB).await?)?;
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
    let rev = text(&index["revision"])?;
    let now = Utc::now().timestamp();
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
        let name = format!("resources-{id}.json");
        let raw = src.get(&name, 45 * MB).await?;
        trust::target(&repo, &name, &raw)?;
        ensure!(
            format!("sha256:{}", hash(&raw)) == a["resources"],
            "Resource mismatch"
        );
        items.push(card(
            a,
            &serde_json::from_slice(&raw)?,
            &blocked,
            &mut inventory,
        )?);
    }
    let accepted = Accepted {
        serial,
        digest: sum,
        root_version: roots,
        root_digest: hash(&fs::read(stage.path().join(format!("{roots}.root.json")))?),
    };
    store::set("accepted", &serde_json::to_vec(&accepted)?)?;
    Ok((json!({"serial":serial,"items":items}), inventory))
}
