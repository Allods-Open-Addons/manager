use crate::store;
use anyhow::{Result, ensure};
use std::io::ErrorKind;
use winreg::{
    RegKey,
    enums::{HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE},
};

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const NAME: &str = "Allods Open Addons";

fn registration(key: &RegKey, command: &str, change: Option<bool>) -> Result<bool> {
    let old: Option<String> = match key.get_value(NAME) {
        Ok(v) => Some(v),
        Err(e) if e.kind() == ErrorKind::NotFound => None,
        Err(e) => return Err(e.into()),
    };
    let ours = old.as_deref() == Some(command);
    match change {
        Some(true) => {
            ensure!(command.encode_utf16().count() <= 260, "Long startup path");
            key.set_value(NAME, &command)?;
            Ok(true)
        }
        Some(false) if ours => {
            key.delete_value(NAME)?;
            Ok(false)
        }
        _ => Ok(ours),
    }
}
fn startup(change: Option<bool>) -> Result<bool> {
    if cfg!(feature = "demo") {
        return store::demo_startup(change);
    }
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let key = match change {
        Some(true) => hkcu.create_subkey(RUN)?.0,
        _ => match hkcu.open_subkey_with_flags(
            RUN,
            KEY_QUERY_VALUE | if change.is_some() { KEY_SET_VALUE } else { 0 },
        ) {
            Ok(k) => k,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false),
            Err(e) => return Err(e.into()),
        },
    };
    let exe = std::env::current_exe()?;
    let command = format!(
        "\"{}\"",
        exe.to_str()
            .ok_or_else(|| anyhow::anyhow!("Invalid path"))?
    );
    registration(&key, &command, change)
}
#[tauri::command]
pub fn automation(setting: String, enabled: Option<bool>) -> Result<bool, String> {
    match setting.as_str() {
        "startup" => startup(enabled),
        "tray" => store::close_to_tray(enabled),
        "addons" => store::auto_update(enabled),
        _ => Err(anyhow::anyhow!("Unknown setting")),
    }
    .map_err(|_| "Cannot access setting".into())
}
