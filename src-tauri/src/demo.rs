use super::*;
use std::{
    fs,
    io::Write,
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
};
static FIRST: AtomicBool = AtomicBool::new(true);
pub fn benchmark() -> bool {
    std::env::args().any(|a| a == "--load-test")
}
pub fn dir() -> Result<PathBuf> {
    let base = std::env::current_exe()?.parent().unwrap().to_owned();
    Ok(base.join(if std::env::args().any(|a| a == "--full") {
        "full"
    } else {
        "data"
    }))
}
pub fn empty() -> bool {
    benchmark() && FIRST.swap(false, Ordering::SeqCst)
}
pub fn library(state: &Inventory) -> Value {
    static UPDATED: AtomicBool = AtomicBool::new(false);
    let automatic = !benchmark() && !smoke() && store::auto_update(None).unwrap_or(false);
    let changed = automatic && !state.versions.is_empty() && !UPDATED.swap(true, Ordering::SeqCst);
    let updated = UPDATED.load(Ordering::SeqCst);
    let items: Vec<_> = state
        .versions
        .iter()
        .take(20)
        .enumerate()
        .map(|(i, v)| json!({"id":v.id,"name":v.name,"version":if !updated&&i%3==0{"0.9.0"}else{&v.version}}))
        .collect();
    json!({"items":items,"folder":"Demo","updated":if changed{items.len().div_ceil(3)}else{0}})
}
fn log(label: &str) {
    if let Ok(mut file) = fs::OpenOptions::new().append(true).create(true).open(
        std::env::current_exe()
            .unwrap()
            .with_file_name("events.txt"),
    ) {
        let _ = writeln!(
            &mut file,
            "{} {}",
            chrono::Utc::now().timestamp_millis(),
            label
        );
    }
}
pub fn phase(app: tauri::AppHandle, label: String) {
    if !benchmark() {
        return;
    }
    log(&label);
    if label == "minimize" {
        let w = app.get_webview_window("main").unwrap();
        std::thread::spawn(move || {
            w.minimize().unwrap();
            std::thread::sleep(std::time::Duration::from_millis(600));
            if !w.is_minimized().unwrap() {
                log("error-minimize");
                app.exit(4);
                return;
            }
            log("minimized");
            std::thread::sleep(std::time::Duration::from_secs(20));
            w.unminimize().unwrap();
            std::thread::sleep(std::time::Duration::from_millis(300));
            if w.is_minimized().unwrap() {
                log("error-restore");
                app.exit(5);
                return;
            }
            log("restored");
            std::thread::sleep(std::time::Duration::from_secs(8));
            log("done");
            app.exit(0);
        });
        return;
    }
    if label.starts_with("error") {
        app.exit(3)
    }
}
pub fn start(app: &tauri::AppHandle) {
    static STARTED: AtomicBool = AtomicBool::new(false);
    if benchmark() && !STARTED.swap(true, Ordering::SeqCst) {
        let _ = app
            .get_webview_window("main")
            .unwrap()
            .set_title("Allods Open Addons - Automated load test");
        app.get_webview_window("main")
            .unwrap()
            .eval(include_str!("../../tests/load/load.js"))
            .unwrap();
    }
}
