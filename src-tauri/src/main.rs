#![windows_subsystem = "windows"]
mod catalog;
mod library;
mod store;
mod trust;

use anyhow::{Result, ensure};
use catalog::Inventory;
use serde_json::{Value, json};
use std::sync::Arc;
use tauri::Manager;
use tokio::sync::Mutex;
type Shared = Arc<Mutex<Inventory>>;

fn smoke() -> bool {
    std::env::args().any(|a| a == "--smoke")
}
#[tauri::command]
fn ready(app: tauri::AppHandle, success: bool) {
    if smoke() {
        app.exit(if success { 0 } else { 1 });
    }
}
#[tauri::command]
fn game_state() -> &'static str {
    library::state()
}
#[tauri::command]
async fn catalog(app: tauri::AppHandle) -> Value {
    let state = app.state::<Shared>();
    let mut data = state.lock().await;
    match catalog::refresh().await {
        Ok((response, inventory)) => {
            *data = inventory;
            response
        }
        Err(e) => {
            tracing::warn!("Catalog rejected: {e}");
            *data = Inventory::default();
            json!({"error":true})
        }
    }
}
fn failure(e: anyhow::Error) -> Value {
    let code = match e.to_string().as_str() {
        "RUNNING" => "RUNNING",
        "UNKNOWN" => "UNKNOWN",
        _ => match e.downcast_ref::<std::io::Error>().map(|e| e.kind()) {
            Some(std::io::ErrorKind::NotFound) => "ENOENT",
            Some(std::io::ErrorKind::PermissionDenied) => "EACCES",
            _ => "ERROR",
        },
    };
    json!({"error":true,"code":code})
}
async fn scan(state: Shared, choose: bool) -> Result<Value> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Value> {
        let folder = if choose {
            library::guard(library::state())?;
            let Some(folder) = rfd::FileDialog::new()
                .set_title("Выберите папку Аллодов Онлайн")
                .pick_folder()
            else {
                return Ok(Value::Null);
            };
            folder
        } else if let Some(folder) = store::folder()? {
            folder
        } else {
            return Ok(json!({"items":[]}));
        };
        let inventory = state.blocking_lock();
        let versions = if inventory.expires > chrono::Utc::now().timestamp() {
            inventory.versions.as_slice()
        } else {
            &[]
        };
        let result = library::scan(folder, versions, library::state)?;
        if choose {
            store::set("folder", &serde_json::to_vec(&result["folder"])?)?;
        }
        Ok(result)
    })
    .await?
}
#[tauri::command]
async fn library(app: tauri::AppHandle) -> Value {
    let state = app.state::<Shared>();
    scan(state.inner().clone(), false)
        .await
        .unwrap_or_else(failure)
}
#[tauri::command]
async fn select_folder(app: tauri::AppHandle) -> Value {
    let state = app.state::<Shared>();
    scan(state.inner().clone(), true)
        .await
        .unwrap_or_else(failure)
}
#[tauri::command]
async fn export_log(content: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<()> {
        ensure!(content.len() <= 2_000_000, "Log too large");
        if let Some(path) = rfd::FileDialog::new()
            .add_filter("Текстовый файл", &["txt"])
            .set_file_name("Allods-Open-Addons.txt")
            .save_file()
        {
            ensure!(
                path.extension()
                    .is_some_and(|s| s.eq_ignore_ascii_case("txt")),
                "TXT required"
            );
            std::fs::write(path, content)?;
        }
        Ok(())
    })
    .await
    .map_err(|_| "Dialog failed")?
    .map_err(|_| "Export failed".into())
}

fn main() {
    tracing_subscriber::fmt().with_target(false).init();
    let test = smoke();
    let mut builder = tauri::Builder::default();
    if !test {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }));
    }
    builder
        .manage(Shared::default())
        .setup(move |app| {
            let window = app.get_webview_window("main").unwrap();
            if test {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(60));
                    handle.exit(2);
                });
            } else {
                window.show()?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            game_state,
            catalog,
            library,
            select_folder,
            export_log,
            ready
        ])
        .run(tauri::generate_context!())
        .expect("Cannot start Manager");
}
