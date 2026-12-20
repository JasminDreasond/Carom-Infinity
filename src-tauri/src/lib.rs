//! The desktop window around the client in `src/web/`.
//!
//! Everything the game does lives in the bundle Vite produces; this crate only
//! opens a window, loads it and exposes the few commands the browser cannot
//! answer on its own. Add a command here and register it in `invoke_handler`.

/// Runs the application.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}