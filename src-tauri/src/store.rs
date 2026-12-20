use crate::trust::{Accepted, hash};
use anyhow::{Result, ensure};
use rusqlite::{Connection, OptionalExtension};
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
use crate::cache::{Limit, Unit};
use serde::{Deserialize, Serialize};
use std::{io::Write, path::Path, sync::Mutex};
static WRITE: Mutex<()> = Mutex::new(());

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct Interface {
    language: String,
    theme: String,
    scale: u16,
}
impl Interface {
    fn validate(&self) -> Result<()> {
        ensure!(
            matches!(self.language.as_str(), "en" | "ru")
                && matches!(self.theme.as_str(), "dark" | "light")
                && matches!(self.scale, 80 | 90 | 100 | 110 | 125 | 150),
            "Invalid interface settings"
        );
        Ok(())
    }
}
#[derive(Default, Serialize, Deserialize)]
struct Game {
    directory: Option<PathBuf>,
}
#[derive(Serialize, Deserialize)]
struct Settings {
    #[serde(default, rename = "closeToTray")]
    close_to_tray: bool,
    #[serde(default, rename = "autoUpdateAddons")]
    auto_update: bool,
    #[cfg(feature = "demo")]
    #[serde(default, rename = "demoStartup")]
    demo_startup: bool,
    interface: Interface,
    game: Game,
    cache: Limit,
}

fn write_json(path: &Path, value: &impl Serialize) -> Result<()> {
    let parent = path.parent().unwrap();
    fs::create_dir_all(parent)?;
    let mut file = tempfile::NamedTempFile::new_in(parent)?;
    serde_json::to_writer_pretty(&mut file, value)?;
    file.write_all(b"\n")?;
    file.as_file().sync_all()?;
    file.persist(path)?;
    Ok(())
}
fn legacy(home: &Path, key: &str) -> Result<Option<Vec<u8>>> {
    let db = home.join("manager.sqlite");
    if !db.try_exists()? {
        return Ok(None);
    }
    let conn = Connection::open_with_flags(db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    Ok(conn
        .query_row("SELECT data FROM state WHERE key=?1", [key], |row| {
            row.get(0)
        })
        .optional()?)
}
fn old_folder(home: &Path) -> Result<Option<PathBuf>> {
    if let Some(bytes) = legacy(home, "folder")? {
        return Ok(serde_json::from_slice(&bytes)?);
    }
    let path = home.join("game.json");
    if !path.try_exists()? {
        return Ok(None);
    }
    let value: Value = serde_json::from_slice(&fs::read(path)?)?;
    Ok(serde_json::from_value(value["folder"].clone())?)
}
fn settings(home: &Path) -> Result<Settings> {
    let s: Settings = serde_json::from_slice(&fs::read(home.join("settings.json"))?)?;
    s.interface.validate()?;
    s.cache.bytes()?;
    Ok(s)
}
fn edit_at(home: &Path, change: impl FnOnce(&mut Settings)) -> Result<()> {
    let _lock = WRITE.lock().unwrap();
    let mut s = settings(home)?;
    change(&mut s);
    s.interface.validate()?;
    s.cache.bytes()?;
    write_json(&home.join("settings.json"), &s)
}
fn initialize(home: &Path, defaults: Interface, limit: Limit) -> Result<Settings> {
    let _lock = WRITE.lock().unwrap();
    let path = home.join("settings.json");
    if path.try_exists()? {
        return settings(home);
    }
    defaults.validate()?;
    limit.bytes()?;
    let initial = Settings {
        close_to_tray: false,
        auto_update: false,
        #[cfg(feature = "demo")]
        demo_startup: false,
        interface: defaults,
        game: Game {
            directory: old_folder(home)?,
        },
        cache: limit,
    };
    write_json(&path, &initial)?;
    Ok(initial)
}
#[tauri::command]
pub fn interface_settings(defaults: Interface, save: bool) -> Result<Interface, String> {
    fn run(defaults: Interface, save: bool) -> Result<Interface> {
        let home = home()?;
        if save {
            edit_at(&home, |s| s.interface = defaults.clone())?;
            return Ok(defaults);
        }
        let existing = crate::cache::current_limit().unwrap_or(Limit {
            amount: 250,
            unit: Unit::MB,
        });
        let s = initialize(&home, defaults, existing)?;
        if existing != s.cache {
            crate::cache::restore_limit(s.cache)?
        }
        Ok(s.interface)
    }
    run(defaults, save).map_err(|_| "Unable to read or save settings".into())
}
pub fn save_limit(limit: Limit) -> Result<()> {
    edit_at(&home()?, |s| s.cache = limit)
}
pub fn save_folder(directory: PathBuf) -> Result<()> {
    edit_at(&home()?, |s| s.game.directory = Some(directory))
}
pub fn folder() -> Result<Option<PathBuf>> {
    Ok(settings(&home()?)?.game.directory)
}

fn previous_at(home: &Path) -> Result<Option<Accepted>> {
    let path = home.join("registry/accepted.json");
    // Import SQLite once. The older JSON file can predate the SQLite state.
    let current = home.join("registry/trusted.json");
    if current.try_exists()? {
        return Ok(Some(serde_json::from_slice(&fs::read(current)?)?));
    }
    let accepted: Accepted = if let Some(bytes) = legacy(home, "accepted")? {
        serde_json::from_slice(&bytes)?
    } else if path.try_exists()? {
        let bytes = fs::read(path)?;
        let old: Accepted = serde_json::from_slice(&bytes)?;
        let raw: Value = serde_json::from_slice(&bytes)?;
        ensure!(
            old.serial > 0
                && old.root_version > 0
                && old.digest == hash(raw["index"].as_str().unwrap_or_default().as_bytes()),
            "Invalid previous catalog"
        );
        old
    } else {
        return Ok(None);
    };
    write_json(&current, &accepted)?;
    Ok(Some(accepted))
}
pub fn previous() -> Result<Option<Accepted>> {
    previous_at(&home()?)
}
pub fn accept(value: &Accepted) -> Result<()> {
    write_json(&home()?.join("registry/trusted.json"), value)
}

pub fn close_to_tray(enabled: Option<bool>) -> Result<bool> {
    let root = home()?;
    if let Some(value) = enabled {
        edit_at(&root, |s| s.close_to_tray = value)?;
    }
    Ok(settings(&root)?.close_to_tray)
}

pub fn auto_update(enabled: Option<bool>) -> Result<bool> {
    let root = home()?;
    if let Some(value) = enabled {
        edit_at(&root, |s| s.auto_update = value)?
    }
    Ok(settings(&root)?.auto_update)
}
pub fn demo_startup(enabled: Option<bool>) -> Result<bool> {
    #[cfg(feature = "demo")]
    {
        let root = home()?;
        if let Some(value) = enabled {
            edit_at(&root, |s| s.demo_startup = value)?
        }
        Ok(settings(&root)?.demo_startup)
    }
    #[cfg(not(feature = "demo"))]
    {
        let _ = enabled;
        unreachable!()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn migrate_once_and_preserve_state() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let root = dir.path();
        let db = Connection::open(root.join("manager.sqlite"))?;
        db.execute_batch("CREATE TABLE state(key TEXT PRIMARY KEY,data BLOB NOT NULL)")?;
        let accepted = Accepted {
            serial: 42,
            digest: hash(b"index"),
            root_version: 2,
            root_digest: hash(b"root"),
        };
        db.execute(
            "INSERT INTO state VALUES('folder',?1),('accepted',?2)",
            rusqlite::params![serde_json::to_vec("game")?, serde_json::to_vec(&accepted)?],
        )?;
        let defaults = Interface {
            language: "en".into(),
            theme: "dark".into(),
            scale: 125,
        };
        let limit = Limit {
            amount: 1,
            unit: Unit::GB,
        };
        initialize(root, defaults.clone(), limit)?;
        assert_eq!(previous_at(root)?.unwrap().serial, 42);
        assert_eq!(settings(root)?.game.directory, Some(PathBuf::from("game")));
        edit_at(root, |s| s.game.directory = Some("changed".into()))?;
        let again = initialize(
            root,
            defaults.clone(),
            Limit {
                amount: 250,
                unit: Unit::MB,
            },
        )?;
        assert_eq!(again.interface, defaults);
        assert_eq!(again.cache, limit);
        assert_eq!(again.game.directory, Some("changed".into()));
        assert_eq!(
            legacy(root, "folder")?.unwrap(),
            serde_json::to_vec("game")?
        );
        fs::write(root.join("settings.json"), b"{")?;
        assert!(edit_at(root, |_| {}).is_err());
        assert_eq!(fs::read(root.join("settings.json"))?, b"{");
        assert_eq!(previous_at(root)?.unwrap().serial, 42);
        Ok(())
    }
}
