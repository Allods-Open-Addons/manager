#![windows_subsystem = "windows"]
mod addons;
mod cache;
mod catalog;
#[cfg(feature = "demo")]
mod demo;
mod library;
mod startup;
mod statistics;
mod store;
mod trust;
mod update;

use anyhow::{Result, ensure};
use catalog::Inventory;
use serde_json::{Value, json};
use std::sync::Arc;
use tauri::Manager;
use tokio::sync::Mutex;
#[derive(Default)]
struct Runtime {
    refresh: Mutex<()>,
    scanner: Mutex<()>,
    current: Mutex<Arc<Inventory>>,
}
type Shared = Arc<Runtime>;

#[tauri::command]
fn set_ui_scale(window: tauri::WebviewWindow, percent: u16) -> Result<(), String> {
    if !(80..=150).contains(&percent) {
        return Err("Invalid scale".into());
    }
    window
        .set_zoom(f64::from(percent) / 100.0)
        .map_err(|e| e.to_string())
}

fn smoke() -> bool {
    std::env::args().any(|a| a == "--smoke")
}
#[tauri::command]
fn ready(app: tauri::AppHandle, success: bool, label: Option<String>) {
    #[cfg(feature = "demo")]
    {
        if let Some(label) = label {
            demo::phase(app, label);
            return;
        }
        demo::start(&app);
    }
    #[cfg(not(feature = "demo"))]
    let _ = label;
    if smoke() {
        app.exit(if success { 0 } else { 1 });
    } else if !cfg!(feature = "demo") {
        tauri::async_runtime::spawn_blocking(|| {
            if update::on_ready().is_err() {
                eprintln!("Manager data migration incomplete");
            }
        });
    }
}
#[tauri::command]
async fn game_state() -> &'static str {
    if cfg!(feature = "demo") {
        return "closed";
    }
    tauri::async_runtime::spawn_blocking(library::state)
        .await
        .unwrap_or("unknown")
}
#[tauri::command]
async fn catalog(app: tauri::AppHandle, progress: tauri::ipc::Channel<String>) -> Value {
    let state = app.state::<Shared>();
    let _permit = state.refresh.lock().await;
    let notify = |stage: &str| {
        let _ = progress.send(stage.to_owned());
    };
    let result = {
        #[cfg(feature = "demo")]
        {
            catalog::demo_catalog(notify).await
        }
        #[cfg(not(feature = "demo"))]
        {
            catalog::refresh(notify).await
        }
    };
    match result {
        Ok((response, inventory)) => {
            *state.current.lock().await = Arc::new(inventory);
            response
        }
        Err(e) => {
            tracing::warn!("Catalog rejected: {e}");
            *state.current.lock().await = Arc::default();
            json!({"error":true})
        }
    }
}
#[tauri::command]
async fn description(app: tauri::AppHandle, id: String) -> Result<Value, ()> {
    let inv = app.state::<Shared>().current.lock().await.clone();
    let (card, _) = inv.details(&id).await.map_err(|_| ())?;
    Ok(json!({"ru":card["readme"],"en":card["english"]["readme"]}))
}
fn failure(e: anyhow::Error) -> Value {
    let code = match e.to_string().as_str() {
        "RUNNING" => "RUNNING",
        "UNKNOWN" => "UNKNOWN",
        "CONFLICT" => "CONFLICT",
        "ROLLBACK" => "ROLLBACK",
        "BACKUP" => "BACKUP",
        _ => match e.downcast_ref::<std::io::Error>().map(|e| e.kind()) {
            Some(std::io::ErrorKind::NotFound) => "ENOENT",
            Some(std::io::ErrorKind::PermissionDenied) => "EACCES",
            _ => "ERROR",
        },
    };
    json!({"error":true,"code":code})
}
fn consistent_scan<T>(state: &Runtime, mut read: impl FnMut(&Inventory) -> Result<T>) -> Result<T> {
    loop {
        let snapshot = state.current.blocking_lock().clone();
        let value = read(&snapshot)?;
        if Arc::ptr_eq(&snapshot, &state.current.blocking_lock()) {
            return Ok(value);
        }
    }
}

#[cfg(test)]
#[test]
fn discard_stale_scan() {
    let state = Runtime::default();
    let mut reads = 0;
    let result = consistent_scan(&state, |snapshot| {
        reads += 1;
        if reads == 1 {
            *state.current.try_lock().unwrap() = Arc::new(Inventory {
                expires: 99,
                ..Default::default()
            });
        }
        Ok(snapshot.expires)
    })
    .unwrap();
    assert_eq!((reads, result), (2, 99));
}

async fn scan(state: Shared, choose: bool, english: bool) -> Result<Value> {
    #[cfg(feature = "demo")]
    if cfg!(feature = "demo") {
        let inv = state.current.lock().await;
        return Ok(demo::library(&inv));
    }
    let gate = state.clone();
    let _catalog = gate.refresh.lock().await;
    let _permit = gate.scanner.lock().await;
    tauri::async_runtime::spawn_blocking(move || -> Result<Value> {
        let folder = if choose {
            library::guard(library::state())?;
            let Some(folder) = rfd::FileDialog::new()
                .set_title(if english {
                    "Choose the Allods Online folder"
                } else {
                    "Выберите папку Аллодов Онлайн"
                })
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
        let result = consistent_scan(&state, |inventory| {
            let versions = if inventory.expires > chrono::Utc::now().timestamp() {
                tauri::async_runtime::block_on(
                    inventory.installed(library::installed_names(folder.clone())?),
                )?
            } else {
                Vec::new()
            };
            let result = library::scan(folder.clone(), &versions, library::state)?;
            if !choose && !smoke() && store::auto_update(None)? {
                return addons::update(inventory, &versions, result);
            }
            Ok(result)
        })?;
        if choose {
            store::save_folder(serde_json::from_value(result["folder"].clone())?)?;
        }
        Ok(result)
    })
    .await?
}
#[tauri::command]
async fn remove_addon(
    app: tauri::AppHandle,
    id: String,
    version: String,
    keep_settings: bool,
) -> Value {
    let state = app.state::<Shared>();
    let _catalog = state.refresh.lock().await;
    let _permit = state.scanner.lock().await;
    let inv = state.current.lock().await.clone();
    match addons::remove(&inv, id, version, keep_settings).await {
        Ok(()) => json!({"error":false}),
        Err(e) => failure(e),
    }
}
#[tauri::command]
async fn install_addon(
    app: tauri::AppHandle,
    id: String,
    version: String,
    from: Option<String>,
    replace: bool,
) -> Value {
    let state = app.state::<Shared>();
    let _catalog = state.refresh.lock().await;
    let _permit = state.scanner.lock().await;
    let inv = state.current.lock().await.clone();
    match addons::install(&inv, id, version, from, replace).await {
        Ok(()) => json!({"error":false}),
        Err(e) => failure(e),
    }
}
#[tauri::command]
async fn library(app: tauri::AppHandle) -> Value {
    let state = app.state::<Shared>();
    scan(state.inner().clone(), false, false)
        .await
        .unwrap_or_else(failure)
}
#[tauri::command]
async fn select_folder(app: tauri::AppHandle, language: String) -> Value {
    let state = app.state::<Shared>();
    scan(state.inner().clone(), true, language == "en")
        .await
        .unwrap_or_else(failure)
}
#[tauri::command]
async fn export_log(content: String, language: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<()> {
        ensure!(content.len() <= 2_000_000, "Log too large");
        if let Some(path) = rfd::FileDialog::new()
            .add_filter(
                if language == "en" {
                    "Text file"
                } else {
                    "Текстовый файл"
                },
                &["txt"],
            )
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

fn restore_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn setup_tray(app: &tauri::App) -> Result<()> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    let open = MenuItem::with_id(app, "open", "Открыть / Open", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Выход / Exit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    TrayIconBuilder::new()
        .icon(
            app.default_window_icon()
                .cloned()
                .ok_or_else(|| anyhow::anyhow!("Missing application icon"))?,
        )
        .tooltip("Allods Open Addons")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => restore_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                restore_window(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

fn main() {
    tracing_subscriber::fmt().with_target(false).init();
    let test = smoke();
    let mut builder = tauri::Builder::default();
    if !test {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            restore_window(app);
        }));
    }
    builder
        .manage(Shared::default())
        .register_asynchronous_uri_scheme_protocol("aoa", |ctx, req, responder| {
            let state = ctx.app_handle().state::<Shared>().inner().clone();
            tauri::async_runtime::spawn(async move {
                let inv = state.current.lock().await.clone();
                let response = match catalog::picture(inv, req.uri().path()).await {
                    Ok(data) => tauri::http::Response::builder()
                        .header("Content-Type", "image/png")
                        .header("Cache-Control", "no-store")
                        .header("X-Content-Type-Options", "nosniff")
                        .body(data),
                    Err(_) => tauri::http::Response::builder()
                        .status(404)
                        .body(Vec::new()),
                };
                responder.respond(response.unwrap());
            });
        })
        .setup(move |app| {
            let window = app.get_webview_window("main").unwrap();
            if test {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(60));
                    handle.exit(2);
                });
            } else {
                if cfg!(feature = "demo") {
                    window.set_title("Allods Open Addons · Demo")?;
                }
                if let Err(error) = setup_tray(app) {
                    tracing::warn!("Tray unavailable: {error}");
                } else {
                    let main = window.clone();
                    window.on_window_event(move |event| {
                        if let tauri::WindowEvent::CloseRequested { api, .. } = event
                            && store::close_to_tray(None).unwrap_or(false)
                            && main.hide().is_ok()
                        {
                            api.prevent_close();
                        }
                    });
                }
                window.show()?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            update::manager_update,
            startup::automation,
            store::interface_settings,
            set_ui_scale,
            cache::cache_settings,
            statistics::download_statistics,
            game_state,
            catalog,
            description,
            library,
            install_addon,
            remove_addon,
            select_folder,
            export_log,
            ready
        ])
        .run({
            let mut context = tauri::generate_context!();
            if cfg!(feature = "demo") {
                context.config_mut().identifier = if std::env::args().any(|a| a == "--load-test") {
                    "org.allodsopenaddons.benchmark"
                } else {
                    "org.allodsopenaddons.demo"
                }
                .into();
            }
            context
        })
        .expect("Cannot start Manager");
}
