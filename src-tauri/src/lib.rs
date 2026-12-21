//! The desktop window around the client in `src/web/`.
//!
//! Everything the game does lives in the bundle Vite produces; this crate only
//! opens a window, loads it and exposes the few commands the browser cannot
//! answer on its own. Add a command here and register it in `invoke_handler`.

use std::path::PathBuf;

/// Name of the archive the client plays.
///
/// The builder writes it (`npm run build`); the player drops it next to the
/// executable, which is the one folder a portable install can count on.
const DUMP_FILE: &str = "r-dump.dat";

/// Where the archive of this installation lives.
///
/// `None` when the file is not next to the executable, which is the only case
/// the client has to explain to the player.
fn dump_path() -> Option<PathBuf> {
    let executable = std::env::current_exe().ok()?;
    let path = executable.parent()?.join(DUMP_FILE);

    path.is_file().then_some(path)
}

/// Answers the path of the archive, so the client can show it.
///
/// `None` means "put `r-dump.dat` next to the executable": the client says so,
/// with the folder it looked in, instead of failing to boot for no reason.
#[tauri::command]
fn dump_file() -> Option<String> {
    Some(dump_path()?.to_string_lossy().into_owned())
}

/// Reads the archive.
///
/// The bytes go back as a binary IPC response and never as JSON: the archive is
/// hundreds of megabytes, and the client only ever hands it to the ZIP reader.
#[tauri::command]
fn read_dump() -> Result<tauri::ipc::Response, String> {
    let path = dump_path().ok_or_else(|| format!("{DUMP_FILE} was not found next to the game."))?;
    let bytes = std::fs::read(&path).map_err(|error| format!("{}: {error}", path.display()))?;

    Ok(tauri::ipc::Response::new(bytes))
}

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
        .invoke_handler(tauri::generate_handler![dump_file, read_dump])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}