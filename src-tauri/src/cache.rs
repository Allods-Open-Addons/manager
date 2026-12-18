use crate::{store, trust::hash};
use anyhow::{Result, ensure};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::time::Duration;
const MB: i64 = 1024 * 1024;
pub const MAX_BUNDLE: usize = 45 * 1024 * 1024;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
pub struct Limit {
    pub amount: i64,
    pub unit: Unit,
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
pub enum Unit {
    MB,
    GB,
}
impl Limit {
    pub(crate) fn bytes(self) -> Result<i64> {
        let multiplier = match self.unit {
            Unit::MB => MB,
            Unit::GB => 1024 * MB,
        };
        ensure!(
            self.amount > 0 && self.amount <= i64::MAX / multiplier,
            "Invalid limit"
        );
        Ok(self.amount * multiplier)
    }
}
#[derive(Serialize)]
pub struct Status {
    limit: Limit,
    used: i64,
}

pub struct Cache(Connection);
impl Cache {
    pub fn open() -> Result<Self> {
        let dir = store::home()?.join("cache");
        std::fs::create_dir_all(&dir)?;
        Self::init(Connection::open(dir.join("resources.sqlite"))?)
    }
    fn init(db: Connection) -> Result<Self> {
        db.busy_timeout(Duration::from_secs(5))?;
        db.execute_batch("PRAGMA auto_vacuum=FULL;
   CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY, amount INTEGER, unit TEXT, generation INTEGER);
   INSERT OR IGNORE INTO config VALUES(1,250,'MB',0);
   CREATE TABLE IF NOT EXISTS statistics(id INTEGER PRIMARY KEY CHECK(id=1), fetched INTEGER, data BLOB NOT NULL);
   CREATE TABLE IF NOT EXISTS bundles(digest TEXT PRIMARY KEY, data BLOB NOT NULL, touched INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS recent ON bundles(touched);")?;
        Ok(Self(db))
    }
    fn status(&self) -> Result<Status> {
        Ok(self.0.query_row("SELECT amount,unit,(SELECT coalesce(sum(length(data)),0) FROM bundles)+coalesce((SELECT length(data) FROM statistics WHERE id=1),0) FROM config WHERE id=1",[],|r|Ok(Status{limit:Limit{amount:r.get(0)?,unit:if r.get::<_,String>(1)?=="GB"{Unit::GB}else{Unit::MB}},used:r.get(2)?}))?)
    }
    pub fn statistics(&self) -> Result<Option<(i64, Vec<u8>)>> {
        Ok(self
            .0
            .query_row(
                "SELECT fetched,data FROM statistics WHERE id=1 AND length(data)<=524288",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?)
    }
    pub fn save_statistics(&self, generation: i64, now: i64, data: &[u8]) -> Result<()> {
        let tx = rusqlite::Transaction::new_unchecked(
            &self.0,
            rusqlite::TransactionBehavior::Immediate,
        )?;
        if self.generation()? == generation && data.len() <= 524288 {
            tx.execute(
                "INSERT OR REPLACE INTO statistics VALUES(1,?1,?2)",
                params![now, data],
            )?;
            self.trim(self.status()?.limit.bytes()?)?;
        }
        tx.commit()?;
        Ok(())
    }
    pub fn generation(&self) -> Result<i64> {
        Ok(self
            .0
            .query_row("SELECT generation FROM config WHERE id=1", [], |r| r.get(0))?)
    }
    fn trim(&self, limit: i64) -> Result<()> {
        let mut used = self.status()?.used;
        while used > limit {
            let bytes:i64=self.0.query_row("DELETE FROM bundles WHERE rowid=(SELECT rowid FROM bundles ORDER BY touched LIMIT 1) RETURNING length(data)",[],|r|r.get(0))?;
            used -= bytes;
        }
        Ok(())
    }
    fn update(&self, limit: Option<Limit>, clear: bool) -> Result<Status> {
        let tx = rusqlite::Transaction::new_unchecked(
            &self.0,
            rusqlite::TransactionBehavior::Immediate,
        )?;
        if let Some(l) = limit {
            let bytes = l.bytes()?;
            tx.execute(
                "UPDATE config SET amount=?1, unit=?2 WHERE id=1",
                params![
                    l.amount,
                    match l.unit {
                        Unit::GB => "GB",
                        Unit::MB => "MB",
                    }
                ],
            )?;
            self.trim(bytes)?;
        }
        if clear {
            tx.execute_batch(
                "DELETE FROM bundles; DELETE FROM statistics; UPDATE config SET generation=generation+1 WHERE id=1;",
            )?;
        }
        let s = self.status()?;
        tx.commit()?;
        Ok(s)
    }
    pub fn read(&self, key: &str) -> Result<Option<Vec<u8>>> {
        let bytes: Option<Vec<u8>> = self
            .0
            .query_row(
                "SELECT data FROM bundles WHERE digest=?1 AND length(data)<=?2",
                params![key, MAX_BUNDLE as i64],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(raw) = &bytes {
            if hash(raw) != key {
                self.0
                    .execute("DELETE FROM bundles WHERE digest=?1", [key])?;
                return Ok(None);
            }
            self.0.execute(
                "UPDATE bundles SET touched=(SELECT max(touched)+1 FROM bundles) WHERE digest=?1",
                [key],
            )?;
        }
        Ok(bytes)
    }
    pub fn write(&self, key: &str, raw: &[u8], generation: i64) -> Result<()> {
        ensure!(
            raw.len() <= MAX_BUNDLE && hash(raw) == key,
            "Invalid resource"
        );
        let tx = rusqlite::Transaction::new_unchecked(
            &self.0,
            rusqlite::TransactionBehavior::Immediate,
        )?;
        let limit = self.status()?.limit.bytes()?;
        if raw.len() as i64 <= limit && self.generation()? == generation {
            tx.execute("INSERT OR IGNORE INTO bundles VALUES(?1,?2,(SELECT coalesce(max(touched),0)+1 FROM bundles))",params![key,raw])?;
            self.trim(limit)?;
        }
        tx.commit()?;
        Ok(())
    }
}

pub fn current_limit() -> Result<Limit> {
    Ok(Cache::open()?.status()?.limit)
}
pub fn restore_limit(limit: Limit) -> Result<()> {
    Cache::open()?.update(Some(limit), false)?;
    Ok(())
}

#[tauri::command]
pub async fn cache_settings(limit: Option<Limit>, clear: bool) -> Result<Status, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Status> {
        static GATE: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _guard = GATE.lock().unwrap();
        let db = Cache::open()?;
        if let Some(new) = limit {
            let old = db.status()?.limit;
            store::save_limit(new)?;
            if let Err(e) = db.update(limit, clear) {
                store::save_limit(old)?;
                return Err(e);
            }
            return db.status();
        }
        db.update(None, clear)
    })
    .await
    .map_err(|_| "Unavailable")?
    .map_err(|_| "Cache unavailable".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn persist_and_clear() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let file = dir.path().join("test.db");
        let open = || Cache::init(Connection::open(&file)?);
        let cache = open()?;
        assert_eq!(cache.status()?.limit.amount, 250);
        let limit = Limit {
            amount: 2,
            unit: Unit::GB,
        };
        cache.update(Some(limit), false)?;
        assert_eq!(open()?.status()?.limit.bytes()?, 2048 * MB);
        let raw = b"verified";
        cache.write(&hash(raw), raw, 0)?;
        assert_eq!(cache.status()?.used, 8);
        cache.save_statistics(0, 123, b"abc")?;
        assert_eq!(cache.status()?.used, 11);
        assert_eq!(cache.statistics()?, Some((123, b"abc".to_vec())));
        assert_eq!(cache.update(None, true)?.used, 0);
        cache.save_statistics(0, 124, b"abc")?;
        assert!(cache.statistics()?.is_none());
        cache.write(&hash(raw), raw, 0)?;
        assert_eq!(cache.status()?.used, 0);
        assert_eq!(cache.status()?.limit, limit);
        assert!(
            cache
                .update(
                    Some(Limit {
                        amount: 0,
                        unit: Unit::MB
                    }),
                    false
                )
                .is_err()
        );
        assert_eq!(cache.status()?.limit, limit);
        Ok(())
    }
    #[test]
    fn verified_lru() -> Result<()> {
        let c = Cache::init(Connection::open_in_memory()?)?;
        let a = vec![1; 600000];
        let b = vec![2; 600000];
        c.write(&hash(&a), &a, 0)?;
        c.write(&hash(&b), &b, 0)?;
        assert!(c.read(&hash(&a))?.is_some());
        c.update(
            Some(Limit {
                amount: 1,
                unit: Unit::MB,
            }),
            false,
        )?;
        assert!(c.read(&hash(&b))?.is_none());
        assert_eq!(c.status()?.used, 600000);
        c.0.execute("UPDATE bundles SET data=?1", [b])?;
        assert!(c.read(&hash(&a))?.is_none());
        assert_eq!(c.status()?.used, 0);
        let huge = vec![3; 1100000];
        c.write(&hash(&huge), &huge, 0)?;
        assert_eq!(c.status()?.used, 0);
        Ok(())
    }
}
