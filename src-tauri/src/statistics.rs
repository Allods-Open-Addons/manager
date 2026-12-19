//! Unsigned counts only affect presentation. Never merge this file into Inventory.
use crate::cache::Cache;
use anyhow::{Result, ensure};
use chrono::Utc;
use serde::Deserialize;
use std::{collections::HashMap, time::Duration};
use tokio::sync::Mutex;

const URL: &str =
    "https://raw.githubusercontent.com/Allods-Open-Addons/registry/statistics/downloads.json";
const DAY: i64 = 86400;
const MAX: usize = 512 * 1024;
type Counts = HashMap<String, u64>;

#[derive(Deserialize)]
struct Feed {
    addons: Counts,
    #[serde(default)]
    versions: HashMap<String, String>,
    #[serde(rename = "updatedAt")]
    updated_at: String,
}

fn parse(raw: &[u8]) -> Result<Feed> {
    ensure!(raw.len() <= MAX, "Oversized statistics");
    let feed: Feed = serde_json::from_slice(raw)?;
    chrono::DateTime::parse_from_rfc3339(&feed.updated_at)?;
    for (id, n) in &feed.addons {
        let key = uuid::Uuid::parse_str(id)?;
        ensure!(
            key.get_version_num() == 5 && key.to_string() == *id && *n <= 9_007_199_254_740_991,
            "Invalid statistics"
        );
    }
    Ok(feed)
}

async fn fetch(now: i64) -> Result<Vec<u8>> {
    let mut res = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(12))
        .build()?
        .get(format!("{URL}?refresh={now}"))
        .send()
        .await?;
    ensure!(
        res.status() == reqwest::StatusCode::OK,
        "Statistics unavailable"
    );
    let mut data = Vec::new();
    while let Some(chunk) = res.chunk().await? {
        ensure!(data.len() + chunk.len() <= MAX, "Oversized statistics");
        data.extend_from_slice(&chunk);
    }
    Ok(data)
}

async fn refresh(
    cached: Option<(i64, Vec<u8>)>,
    now: i64,
    versions: &HashMap<String, String>,
    force: bool,
    request: impl Future<Output = Result<Vec<u8>>>,
) -> Result<(Counts, Option<Vec<u8>>)> {
    let previous = cached.and_then(|(at, raw)| parse(&raw).ok().map(|counts| (at, counts)));
    if !force
        && let Some((at, feed)) = &previous
        && versions
            .iter()
            .all(|(id, v)| feed.addons.contains_key(id) && feed.versions.get(id) == Some(v))
        && (0..DAY).contains(&now.saturating_sub(*at))
    {
        return Ok((feed.addons.clone(), None));
    }
    match request
        .await
        .and_then(|raw| Ok((parse(&raw)?.addons, Some(raw))))
    {
        Ok(update) => Ok(update),
        Err(e) => {
            tracing::warn!("Download statistics unavailable: {e}");
            previous.map(|(_, feed)| (feed.addons, None)).ok_or(e)
        }
    }
}

#[tauri::command]
pub async fn download_statistics(
    versions: HashMap<String, String>,
    force: bool,
) -> Result<Counts, ()> {
    static LOCK: Mutex<()> = Mutex::const_new(());
    if cfg!(feature = "demo") {
        return Ok(Counts::new());
    }
    let _guard = LOCK.lock().await;
    let cached = tokio::task::spawn_blocking(|| {
        let db = Cache::open()?;
        Ok::<_, anyhow::Error>((db.generation()?, db.statistics()?))
    })
    .await
    .ok()
    .and_then(Result::ok);
    let (generation, previous) = cached.map(|(g, data)| (Some(g), data)).unwrap_or_default();
    let now = Utc::now().timestamp();
    let (counts, raw) = refresh(previous, now, &versions, force, fetch(now))
        .await
        .map_err(|_| ())?;
    if let (Some(g), Some(raw)) = (generation, raw) {
        let _ =
            tokio::task::spawn_blocking(move || Cache::open()?.save_statistics(g, now, &raw)).await;
    }
    Ok(counts)
}

#[cfg(test)]
mod tests {
    use super::*;
    const ID: &str = "9544f3af-18de-525e-8e0e-073f2dc744b0";
    fn data(count: serde_json::Value) -> Vec<u8> {
        serde_json::to_vec(&serde_json::json!({"updatedAt":"2026-01-01T00:00:00Z","addons":{(ID):count},"release":{"url":"ignored"}})).unwrap()
    }
    #[tokio::test]
    async fn refresh_when_catalog_changes_or_user_requests_it() -> Result<()> {
        let raw = serde_json::to_vec(
            &serde_json::json!({"updatedAt":"2026-01-01T00:00:00Z","addons":{(ID):0},"versions":{(ID):"1"}}),
        )?;
        let old = || Some((1, raw.clone()));
        let versions = HashMap::from([(ID.to_owned(), "1".to_owned())]);
        let (counts, _) = refresh(old(), 2, &versions, false, async {
            panic!("Cache should include zero")
        })
        .await?;
        assert_eq!(counts[ID], 0);
        for (id, v, force) in [(ID, "1", true), (ID, "2", false), ("new", "1", false)] {
            let expected = HashMap::from([(id.to_owned(), v.to_owned())]);
            let (counts, saved) =
                refresh(old(), 2, &expected, force, async { Ok(data(33.into())) }).await?;
            assert_eq!(counts[ID], 33);
            assert!(saved.is_some());
        }
        let (counts, saved) = refresh(old(), 2, &versions, true, async {
            anyhow::bail!("offline")
        })
        .await?;
        assert_eq!(counts[ID], 0);
        assert!(saved.is_none());
        Ok(())
    }

    #[tokio::test]
    async fn cache_and_fallback() -> Result<()> {
        let old = || Some((1, data(12.into())));
        let (counts, saved) = refresh(old(), DAY, &HashMap::new(), false, async {
            panic!("Unexpected request")
        })
        .await?;
        assert_eq!(counts[ID], 12);
        assert!(saved.is_none());
        let (counts, saved) = refresh(old(), DAY + 1, &HashMap::new(), false, async {
            Ok(data(99.into()))
        })
        .await?;
        assert_eq!(counts[ID], 99);
        assert!(saved.is_some());
        for failed in [
            Err(anyhow::anyhow!("offline")),
            Ok(data((-1).into())),
            Ok(b"{}".to_vec()),
        ] {
            let (counts, saved) =
                refresh(old(), DAY + 1, &HashMap::new(), false, async { failed }).await?;
            assert_eq!(counts[ID], 12);
            assert!(saved.is_none());
        }
        assert!(parse(&data("invalid".into())).is_err());
        assert!(parse(&vec![0; MAX + 1]).is_err());
        Ok(())
    }
}
