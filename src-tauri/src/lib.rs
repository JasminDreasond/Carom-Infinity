//! The desktop window around the client in `src/web/`.
//!
//! Everything the game does lives in the bundle Vite produces; this crate only
//! opens a window, loads it and exposes the few commands the browser cannot
//! answer on its own. Add a command here and register it in `invoke_handler`.

use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Emitter, Manager};

mod cli;

use cli::CliBridge;

/// Name of the archive the client plays.
///
/// The builder writes it (`npm run build`). An AppImage keeps it next to the
/// `.AppImage` file; every other installation keeps it in the per-user
/// configuration folder of the application.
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

/// Folder that holds the archive of this installation.
///
/// - **AppImage**: the folder the `.AppImage` file lives in (`$APPIMAGE`).
/// - **Anything else**: the per-user configuration folder of the application
///   (`~/.config/com.jasmindreasond.carom-infinity` on Linux).
fn dump_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(appimage) = std::env::var_os("APPIMAGE") {
        if !appimage.is_empty() {
            let path = PathBuf::from(appimage);
            let path = if path.is_absolute() {
                path
            } else {
                std::env::current_dir()
                    .map_err(|error| format!("Could not resolve the current directory: {error}"))?
                    .join(path)
            };

            return Ok(match path.parent() {
                Some(parent) if !parent.as_os_str().is_empty() => parent.to_path_buf(),
                _ => PathBuf::from("."),
            });
        }
    }

    app.path()
        .app_config_dir()
        .map_err(|error| format!("Could not resolve the configuration directory: {error}"))
}

/// The archive of this installation, when it is already on disk.
fn dump_path(app: &AppHandle) -> Option<PathBuf> {
    let path = dump_dir(app).ok()?.join(DUMP_FILE);

    path.is_file().then_some(path)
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
/// `None` means the archive has not been built yet.
///
/// Resolving the path touches the file system, so it runs on the blocking pool
/// instead of stalling the window while the answer is on its way.
#[tauri::command]
async fn dump_file(app: AppHandle) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        Some(dump_path(&app)?.to_string_lossy().into_owned())
    })
    .await
    .ok()
    .flatten()
}

/// Answers the folder the archive is read from, whether it exists or not.
///
/// The "Game data not found" panel shows it so the player knows where to put
/// `r-dump.dat` (or where the build will write it).
///
/// Resolving the folder can touch the file system, so it runs on the blocking
/// pool instead of stalling the window while the answer is on its way.
#[tauri::command]
async fn dump_directory(app: AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || Ok(dump_dir(&app)?.to_string_lossy().into_owned()))
        .await
        .map_err(|error| error.to_string())?
}

/// Reads the archive.
///
/// The bytes go back as a binary IPC response and never as JSON: the archive is
/// hundreds of megabytes, and the client only ever hands it to the ZIP reader.
///
/// The read happens on the blocking pool: reading hundreds of megabytes on the
/// main thread freezes the window until the file is in memory.
#[tauri::command]
async fn read_dump(app: AppHandle) -> Result<tauri::ipc::Response, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let path = dump_path(&app).ok_or_else(|| match dump_dir(&app) {
            Ok(folder) => format!("{DUMP_FILE} was not found in {}.", folder.display()),
            Err(_) => format!("{DUMP_FILE} was not found."),
        })?;

        std::fs::read(&path).map_err(|error| format!("{}: {error}", path.display()))
    })
    .await
    .map_err(|error| error.to_string())??;

    Ok(tauri::ipc::Response::new(bytes))
}

/// Tells the webview whether the executable was started as a CLI.
///
/// `tauri-plugin-cli` is deliberately not used here: it parses a fixed set of
/// application flags (and handles `--help` itself), while `--cli` has to
/// forward arbitrary sub-commands and flags to the JavaScript CLI verbatim.
#[tauri::command]
fn cli_mode() -> Option<cli::CliInvocation> {
    cli::invocation()
}

/// Tells the bridge the webview is ready to receive `cli://run` events.
#[tauri::command]
fn cli_ready(app: AppHandle, bridge: tauri::State<'_, CliBridge>) {
    bridge.ready(&app);
}

/// Writes to the standard streams of a `--cli` run.
#[tauri::command]
fn cli_write(bridge: tauri::State<'_, CliBridge>, id: u64, text: String, error: bool) {
    bridge.write(id, &text, error);
}

/// Finishes the client that asked for `id`.
#[tauri::command]
fn cli_exit(bridge: tauri::State<'_, CliBridge>, id: u64, code: i32) {
    bridge.exit(id, code);
}

/// Builds the archive of a game folder, streaming the output to the client.
///
/// The build is the CLI of the project (`src/builders/index.js`), which needs a
/// `node` on the `PATH`. When Node.js is not installed the client falls back to
/// the browser builder, which reads the folder and writes the archive through
/// the Tauri file system plugin.
#[tauri::command]
async fn build_dump(app: AppHandle, game: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || run_build(&app, Path::new(&game)))
        .await
        .map_err(|error| error.to_string())?
}

/// Name of the Node.js executable on this platform.
#[cfg(target_os = "windows")]
const NODE_BINARY: &str = "node.exe";

/// Name of the Node.js executable on this platform.
#[cfg(not(target_os = "windows"))]
const NODE_BINARY: &str = "node";

/// Finds a file in `PATH`, the way the shell would.
fn find_in_path(name: &str) -> Option<PathBuf> {
    let paths = std::env::var_os("PATH")?;

    std::env::split_paths(&paths)
        .map(|folder| folder.join(name))
        .find(|candidate| candidate.is_file())
}

/// Asks the login shell where `node` is.
///
/// A window opened from the desktop does not load the shell profile, so a
/// version manager (`nvm`, `fnm`, `volta`, ...) that only edited `PATH` in
/// `~/.bashrc` or `~/.zshrc` is invisible to it.
#[cfg(not(target_os = "windows"))]
fn find_node_in_shell() -> Option<PathBuf> {
    let shell = std::env::var_os("SHELL").unwrap_or_else(|| "/bin/sh".into());

    // `-l` loads the profile and `-i` loads the rc file (`nvm` and friends
    // usually live in one of the two), so try both.
    for flag in ["-lc", "-ic"] {
        let Ok(output) = Command::new(&shell)
            .args([flag, "command -v node"])
            .output()
        else {
            continue;
        };

        if !output.status.success() {
            continue;
        }

        let stdout = String::from_utf8_lossy(&output.stdout);
        if let Some(path) = stdout
            .lines()
            .rev()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .map(PathBuf::from)
            .find(|path| path.is_file())
        {
            return Some(path);
        }
    }

    None
}

/// Looks for `node` in the folders version managers install it into.
fn find_node_in_common_locations() -> Option<PathBuf> {
    let mut candidates = Vec::new();

    if let Some(home) = std::env::var_os("HOME") {
        let home = PathBuf::from(home);

        // nvm keeps every version in its own folder; pick the newest one.
        let nvm = home.join(".nvm/versions/node");
        if let Ok(entries) = std::fs::read_dir(&nvm) {
            let mut versions: Vec<PathBuf> = entries
                .filter_map(|entry| entry.ok().map(|entry| entry.path()))
                .collect();
            versions.sort();
            versions.reverse();

            for version in versions {
                candidates.push(version.join("bin/node"));
            }
        }

        candidates.push(home.join(".volta/bin/node"));
        candidates.push(home.join(".local/share/fnm/aliases/default/bin/node"));
        candidates.push(home.join(".asdf/shims/node"));
        candidates.push(home.join(".local/bin/node"));
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(program_files) = std::env::var_os("ProgramFiles") {
            candidates.push(PathBuf::from(program_files).join("nodejs/node.exe"));
        }
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            candidates.push(PathBuf::from(local).join("Programs/nodejs/node.exe"));
        }
    }

    candidates.push(PathBuf::from("/usr/local/bin/node"));
    candidates.push(PathBuf::from("/usr/bin/node"));

    candidates.into_iter().find(|path| path.is_file())
}

/// Resolves the Node.js executable used to run the builder.
fn find_node() -> Option<PathBuf> {
    for key in ["CAROM_NODE", "NODE"] {
        if let Some(value) = std::env::var_os(key) {
            let candidate = PathBuf::from(value);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    if let Some(path) = find_in_path(NODE_BINARY) {
        return Some(path);
    }

    #[cfg(not(target_os = "windows"))]
    if let Some(path) = find_node_in_shell() {
        return Some(path);
    }

    find_node_in_common_locations()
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

    if !game.is_dir() {
        return Err(format!(
            "The game folder does not exist or is not a directory: {}",
            game.display()
        ));
    }

    let node = find_node().ok_or_else(|| {
        "Node.js was not found. Install Node.js or set CAROM_NODE to the node executable."
            .to_string()
    })?;

    let folder = dump_dir(app)?;
    std::fs::create_dir_all(&folder).map_err(|error| format!("{}: {error}", folder.display()))?;

    let archive = folder.join(DUMP_FILE);

    let mut child = Command::new(&node)
        .current_dir(&root)
        .arg("src/builders/index.js")
        .arg("--game")
        .arg(game)
        .arg("--zip")
        .arg(&archive)
        .arg("--mode")
        .arg("production")
        .arg("--app-data")
        .arg("--no-color")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("{}: {error}", node.display()))?;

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

/// Whether the main window has already been shown.
static WINDOW_SHOWN: AtomicBool = AtomicBool::new(false);

/// Shows the main window and gives it focus, once.
fn show_main_window(window: &tauri::WebviewWindow) {
    if WINDOW_SHOWN.swap(true, Ordering::SeqCst) {
        return;
    }

    let _ = window.show();
    let _ = window.set_focus();
}

/// Docks the developer tools on the right side of the window on Linux.
///
/// WebKitGTK attaches the inspector below the web view by default. The
/// `attach` signal is emitted before that happens, so taking over it and
/// packing both widgets in a horizontal `GtkPaned` gives the console the right
/// side of the window instead.
#[cfg(target_os = "linux")]
fn dock_devtools_right(webview: webkit2gtk::WebView) {
    use gtk::prelude::*;
    use webkit2gtk::{WebInspectorExt, WebViewExt};

    let Some(inspector) = webview.inspector() else {
        return;
    };

    // Weak references: the inspector is owned by the webview, so a strong
    // reference inside these handlers would leak both on every window.
    let attached = webview.downgrade();
    inspector.connect_attach(move |inspector| {
        let Some(attached) = attached.upgrade() else {
            return false;
        };

        let Some(inspector_view) = inspector.web_view() else {
            return false;
        };

        // Already docked: swap the inspector view for the new one.
        if let Some(paned) = attached
            .parent()
            .and_then(|parent| parent.downcast::<gtk::Paned>().ok())
        {
            if let Some(old) = paned.child2() {
                paned.remove(&old);
            }

            paned.pack2(&inspector_view, false, false);
            inspector_view.show_all();
            return true;
        }

        let Some(parent) = attached.parent() else {
            return false;
        };

        let Some(container) = parent.downcast_ref::<gtk::Box>() else {
            return false;
        };

        let paned = gtk::Paned::new(gtk::Orientation::Horizontal);

        container.remove(&attached);
        paned.pack1(&attached, true, false);
        paned.pack2(&inspector_view, false, false);
        paned.set_position(640);
        container.pack_start(&paned, true, true, 0);
        paned.show_all();

        true
    });

    let attached = webview.downgrade();
    inspector.connect_closed(move |_| {
        let Some(attached) = attached.upgrade() else {
            return;
        };

        if let Some(paned) = attached
            .parent()
            .and_then(|parent| parent.downcast::<gtk::Paned>().ok())
        {
            if let Some(child) = paned.child2() {
                paned.remove(&child);
            }
        }
    });
}

/// Opens or closes the developer tools of the main window.
#[tauri::command]
fn toggle_devtools(window: tauri::WebviewWindow) {
    if window.is_devtools_open() {
        window.close_devtools();
    } else {
        window.open_devtools();
    }
}

/// Shows the main window once the client finished loading the game.
///
/// The window starts hidden (`visible: false` in `tauri.conf.json`) so the
/// player never sees a frozen frame while `boot` runs `locateDump` and
/// `openGame`.
#[tauri::command]
fn app_ready(app: AppHandle) {
    if cli::invocation().is_some() {
        return;
    }

    if let Some(window) = app.get_webview_window("main") {
        show_main_window(&window);
    }
}

/// Keeps GStreamer from rescanning every plugin on each AppImage launch.
///
/// The AppImage is mounted at a random `/tmp/.mount_*` directory every time,
/// so the plugin paths stored in the GStreamer registry never match and the
/// webview rescans all ~260 plugins on its UI thread the first time it plays a
/// sound, freezing the window for several seconds. Pointing GStreamer at a
/// stable symlink and registry file makes the cache survive between runs.
#[cfg(target_os = "linux")]
fn stabilize_gstreamer_registry() {
    use std::os::unix::fs::symlink;

    if std::env::var_os("APPIMAGE").is_none() {
        return;
    }

    let Ok(executable) = std::env::current_exe() else {
        return;
    };

    let Some(root) = executable
        .parent()
        .and_then(Path::parent)
        .and_then(Path::parent)
    else {
        return;
    };

    let plugins = root.join("usr/lib/gstreamer-1.0");
    if !plugins.is_dir() {
        return;
    }

    let cache = std::env::var_os("XDG_CACHE_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".cache")))
        .unwrap_or_else(std::env::temp_dir)
        .join("carom-infinity");

    if std::fs::create_dir_all(&cache).is_err() {
        return;
    }

    let stable = cache.join("gstreamer-1.0");
    let _ = std::fs::remove_file(&stable);

    if symlink(&plugins, &stable).is_err() {
        return;
    }

    let registry = cache.join("gstreamer-registry.bin");

    // SAFETY: called at the very start of `run`, before any thread is spawned.
    unsafe {
        std::env::set_var("GST_REGISTRY", &registry);
        std::env::set_var("GST_REGISTRY_1_0", &registry);
        std::env::set_var("GST_PLUGIN_SYSTEM_PATH_1_0", &stable);
        std::env::set_var("GST_PLUGIN_PATH_1_0", &stable);
    }
}

/// Works around the WebKitGTK DMA-BUF renderer crashing on NVIDIA.
///
/// The web process segfaults inside `libnvidia-eglcore` when a thread exits
/// (`__call_tls_dtors`), which takes the window down with it. The shared
/// memory renderer is the documented fallback for the proprietary driver.
#[cfg(target_os = "linux")]
fn stabilize_webkit_renderer() {
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_some() {
        return;
    }

    if Path::new("/proc/driver/nvidia/version").exists() {
        // SAFETY: called at the very start of `run`, before any thread is spawned.
        unsafe {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
    }
}

/// Runs the application.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    {
        stabilize_gstreamer_registry();
        stabilize_webkit_renderer();
    }

    let initial_cli = cli::invocation();

    // If the game (or a previous `--cli` host) is already running, the whole
    // command runs there and this process only streams its output and exits.
    if let Some(invocation) = &initial_cli {
        if let Some(code) = cli::forward(&invocation.args, &invocation.cwd) {
            std::process::exit(code);
        }
    }

    // `--cli` runs the JavaScript CLI in a hidden webview and never shows the
    // game window: the window-state plugin would restore and focus it, so it is
    // only registered for the normal desktop run.
    let cli = initial_cli.is_some();
    let bridge = CliBridge::new();
    let bridge_for_setup = bridge.clone();

    let mut builder = tauri::Builder::default();

    if !cli {
        // Remembers the window position and size between runs.
        builder = builder.plugin(tauri_plugin_window_state::Builder::default().build());
    }

    builder
        .manage(bridge)
        .setup(move |app| {
            let handle = app.handle().clone();
            let server = bridge_for_setup.clone();

            std::thread::spawn(move || {
                if let Err(error) = server.start(handle) {
                    eprintln!("cli: {error}");
                }
            });

            if let Some(invocation) = initial_cli {
                std::thread::spawn(move || loop {
                    if let Some(code) = cli::forward(&invocation.args, &invocation.cwd) {
                        std::process::exit(code);
                    }

                    std::thread::sleep(std::time::Duration::from_millis(50));
                });
            }

            if cli {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }

                return Ok(());
            }

            #[cfg(target_os = "linux")]
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.with_webview(|webview| dock_devtools_right(webview.inner()));
            }

            Ok(())
        })
        // Must be the first plugin registered. A second launch asks the running
        // instance to focus its window instead of opening a duplicate one.
        .plugin(tauri_plugin_single_instance::init(move |app, _args, _cwd| {
            if cli {
                return;
            }

            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        // The folder picker of the "build the game" panel: a webview cannot
        // read a folder of the disk, and the player should not type a path.
        .plugin(tauri_plugin_dialog::init())
        // Reading the game folder and writing the archive from the browser
        // builder when Node.js is not installed.
        .plugin(tauri_plugin_fs::init())
        // Host details the Developer CLI needs to behave like the Node one.
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_shell::init())
        // The level server only answers the retail game agent, which a webview
        // is not allowed to send. The HTTP plugin hands the request to Rust,
        // so `src/builders/catalog/transport.browser.js` gets its
        // `User-Agent` back (and, unlike `fetch`, is not subject to CORS).
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![
            app_ready,
            build_dump,
            cli_exit,
            cli_mode,
            cli_ready,
            cli_write,
            dump_directory,
            dump_file,
            read_dump,
            toggle_devtools
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
