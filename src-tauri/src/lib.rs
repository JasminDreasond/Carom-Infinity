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
        // The level server only answers the retail game agent, which a webview
        // is not allowed to send. The HTTP plugin hands the request to Rust,
        // so `src/builders/catalog/transport.browser.js` gets its
        // `User-Agent` back (and, unlike `fetch`, is not subject to CORS).
        .plugin(tauri_plugin_http::init())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}