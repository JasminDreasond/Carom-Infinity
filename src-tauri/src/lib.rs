//! The desktop window around the client in `src/web/`.
//!
//! Everything the game does lives in the bundle Vite produces; this crate only
//! opens a window, loads it and exposes the few commands the browser cannot
//! answer on its own. Add a command here and register it in `invoke_handler`.

use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use tauri::{AppHandle, Emitter};

/// Name of the archive the client plays.
///
/// The builder writes it (`npm run build`); the player drops it next to the
/// executable, which is the one folder a portable install can count on.
const DUMP_FILE: &str = "r-dump.dat";

/// Event the build writes a line of its output to.
const BUILD_LINE: &str = "dump://line";

/// Where the builder lives, when this checkout still has one.
///
/// A released installer ships the client, not the tool that builds a dump, so
/// this is `None` there and the client says so instead of failing to boot.
fn project_root() -> Option<PathBuf> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()?
        .to_path_buf();

    root.join("src/builders/index.js").is_file().then_some(root)
}

/// The archive of this installation, wherever it is allowed to be.
fn dump_path() -> Option<PathBuf> {
    let mut folders = Vec::new();

    if let Some(root) = project_root() {
        folders.push(root);
    }

    if let Ok(executable) = std::env::current_exe() {
        if let Some(folder) = executable.parent() {
            folders.push(folder.to_path_buf());
        }
    }

    folders
        .into_iter()
        .map(|folder| folder.join(DUMP_FILE))
        .find(|path| path.is_file())
}

/// One line of the build, as the client prints it.
#[derive(Clone, serde::Serialize)]
struct BuildLine {
    /// Text of the line, without its terminator.
    line: String,
    /// Whether the builder wrote it to its error stream.
    error: bool,
}

/// Answers the path of the archive, so the client can show it.
///
/// `None` means "put `r-dump.dat` next to the executable": the client says so
/// instead of failing to boot for no reason.
#[tauri::command]
fn dump_file() -> Option<String> {
    Some(dump_path()?.to_string_lossy().into_owned())
}

/// Reads the archive.
///
/// The bytes go back as a binary IPC response and never as JSON: the archive is
/// hundreds of megabytes, and the client only ever hands it to the ZIP reader.
///
/// The read happens on the blocking pool: reading hundreds of megabytes on the
/// main thread freezes the window until the file is in memory.
#[tauri::command]
async fn read_dump() -> Result<tauri::ipc::Response, String> {
    let path = dump_path().ok_or_else(|| format!("{DUMP_FILE} was not found next to the game."))?;

    let bytes = tauri::async_runtime::spawn_blocking(move || {
        std::fs::read(&path).map_err(|error| format!("{}: {error}", path.display()))
    })
    .await
    .map_err(|error| error.to_string())??;

    Ok(tauri::ipc::Response::new(bytes))
}

/// Builds the archive of a game folder, streaming the output to the client.
///
/// The build is the CLI of the project (`src/builders/index.js`), which needs a
/// `node` on the `PATH`: the window is a webview, and unpacking `data.dat` is
/// not something a webview can do.
#[tauri::command]
async fn build_dump(app: AppHandle, game: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || run_build(&app, Path::new(&game)))
        .await
        .map_err(|error| error.to_string())?
}

/// Runs the builder and waits for it.
///
/// @param app Window to stream the output to.
/// @param game Folder the game is installed in.
/// @returns `Err` when the build could not run or exited with an error.
fn run_build(app: &AppHandle, game: &Path) -> Result<(), String> {
    let root = project_root().ok_or_else(|| {
        "This copy of the client has no builder. Run `npm run build -- --game <folder>` and put the archive next to the game.".to_string()
    })?;

    let mut child = Command::new("node")
        .current_dir(&root)
        .arg("src/builders/index.js")
        .arg("--game")
        .arg(game)
        .arg("--mode")
        .arg("production")
        .arg("--no-color")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("node: {error}"))?;

    // The two streams are read at the same time on purpose: a builder that
    // fills the pipe of one while we read the other would deadlock.
    let errors = child.stderr.take().map(|stderr| {
        let app = app.clone();

        std::thread::spawn(move || stream(stderr, &app, true))
    });

    if let Some(stdout) = child.stdout.take() {
        stream(stdout, app, false);
    }

    if let Some(errors) = errors {
        let _ = errors.join();
    }

    let status = child.wait().map_err(|error| error.to_string())?;

    if status.success() {
        return Ok(());
    }

    Err(match status.code() {
        Some(code) => format!("The build failed with code {code}."),
        None => "The build was stopped.".to_string(),
    })
}

/// Forwards every line of a child stream to the client.
///
/// @param source Stream to read.
/// @param app Window to send the lines to.
/// @param error Whether the lines come from the error stream.
fn stream<R: Read>(source: R, app: &AppHandle, error: bool) {
    for line in BufReader::new(source).lines().map_while(Result::ok) {
        let _ = app.emit(BUILD_LINE, BuildLine { line, error });
    }
}

/// Runs the application.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        // The folder picker of the "build the game" panel: a webview cannot
        // read a folder of the disk, and the player should not type a path.
        .plugin(tauri_plugin_dialog::init())
        // The level server only answers the retail game agent, which a webview
        // is not allowed to send. The HTTP plugin hands the request to Rust,
        // so `src/builders/catalog/transport.browser.js` gets its
        // `User-Agent` back (and, unlike `fetch`, is not subject to CORS).
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![
            build_dump, dump_file, read_dump
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}