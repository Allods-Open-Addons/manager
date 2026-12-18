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
    #[serde(rename = "updatedAt")]
    updated_at: String,
}

fn parse(raw: &[u8]) -> Result<Counts> {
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
    Ok(feed.addons)
}

async fn fetch() -> Result<Vec<u8>> {
    let mut res = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(12))
        .build()?
        .get(URL)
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
    request: impl Future<Output = Result<Vec<u8>>>,
) -> Result<(Counts, Option<Vec<u8>>)> {
    let previous = cached.and_then(|(at, raw)| parse(&raw).ok().map(|counts| (at, counts)));
    if let Some((at, counts)) = &previous
        && (0..DAY).contains(&now.saturating_sub(*at))
    {
        return Ok((counts.clone(), None));
    }
    match request.await.and_then(|raw| Ok((parse(&raw)?, Some(raw)))) {
        Ok(update) => Ok(update),
        Err(e) => {
            tracing::warn!("Download statistics unavailable: {e}");
            previous.map(|(_, counts)| (counts, None)).ok_or(e)
        }
    }
}

#[tauri::command]
pub async fn download_statistics() -> Result<Counts, ()> {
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
    let (counts, raw) = refresh(previous, now, fetch()).await.map_err(|_| ())?;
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
    async fn cache_and_fallback() -> Result<()> {
        let old = || Some((1, data(12.into())));
        let (counts, saved) = refresh(old(), DAY, async { panic!("Unexpected request") }).await?;
        assert_eq!(counts[ID], 12);
        assert!(saved.is_none());
        let (counts, saved) = refresh(old(), DAY + 1, async { Ok(data(99.into())) }).await?;
        assert_eq!(counts[ID], 99);
        assert!(saved.is_some());
        for failed in [
            Err(anyhow::anyhow!("offline")),
            Ok(data((-1).into())),
            Ok(b"{}".to_vec()),
        ] {
            let (counts, saved) = refresh(old(), DAY + 1, async { failed }).await?;
            assert_eq!(counts[ID], 12);
            assert!(saved.is_none());
        }
        assert!(parse(&data("invalid".into())).is_err());
        assert!(parse(&vec![0; MAX + 1]).is_err());
        Ok(())
    }
}
