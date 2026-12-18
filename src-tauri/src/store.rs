use crate::trust::{Accepted, hash};
use anyhow::{Result, ensure};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::Value;
use std::{fs, path::PathBuf};
pub fn home() -> Result<PathBuf> {
    let p = PathBuf::from(
        std::env::var_os("LOCALAPPDATA").ok_or_else(|| anyhow::anyhow!("No LocalAppData"))?,
    )
    .join(if cfg!(feature = "demo") {
        if std::env::args().any(|a| a == "--load-test") {
            "Allods Open Addons Benchmark"
        } else {
            "Allods Open Addons Demo"
        }
    } else {
        "Allods Open Addons"
    });
    fs::create_dir_all(&p)?;
    Ok(p)
}
fn open() -> Result<Connection> {
    let db = Connection::open(home()?.join("manager.sqlite"))?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, data BLOB NOT NULL)",
    )?;
    Ok(db)
}
pub fn set(key: &str, data: &[u8]) -> Result<()> {
    open()?.execute(
        "INSERT OR REPLACE INTO state VALUES(?1,?2)",
        params![key, data],
    )?;
    Ok(())
}
fn get(key: &str) -> Result<Option<Vec<u8>>> {
    Ok(open()?
        .query_row("SELECT data FROM state WHERE key=?1", [key], |r| r.get(0))
        .optional()?)
}
pub fn folder() -> Result<Option<PathBuf>> {
    if let Some(data) = get("folder")? {
        return Ok(Some(serde_json::from_slice(&data)?));
    }
    let path = home()?.join("game.json");
    if !path.try_exists()? {
        return Ok(None);
    }
    let value: Value = serde_json::from_slice(&fs::read(path)?)?;
    Ok(Some(serde_json::from_value(value["folder"].clone())?))
}
pub fn previous() -> Result<Option<Accepted>> {
    if let Some(data) = get("accepted")? {
        return Ok(Some(serde_json::from_slice(&data)?));
    }
    let path = home()?.join("registry/accepted.json");
    if !path.try_exists()? {
        return Ok(None);
    }
    let bytes = fs::read(path)?;
    let old: Accepted = serde_json::from_slice(&bytes)?;
    let raw: Value = serde_json::from_slice(&bytes)?;
    ensure!(
        old.serial > 0
            && old.root_version > 0
            && old.digest == hash(raw["index"].as_str().unwrap_or_default().as_bytes()),
        "Invalid previous catalog"
    );
    Ok(Some(old))
}
