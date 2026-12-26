//! The `--cli` bridge.
//!
//! The first process (the game window or a hidden `--cli` host) listens on a
//! loopback port and announces itself through a small file in the temp folder.
//! Every later `--cli` invocation connects to that port, forwards its
//! arguments and streams the output back, so the game window is reused
//! instead of opening and closing another one.

use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

/// Event the webview listens to for a new CLI command.
const RUN_EVENT: &str = "cli://run";

/// Arguments of a `--cli` run of the executable.
#[derive(Clone, Serialize, Deserialize)]
pub struct CliInvocation {
    /// Arguments after `--cli`.
    pub args: Vec<String>,
    /// Working directory the executable was launched from.
    pub cwd: String,
}

/// First line sent by a client to the running instance.
#[derive(Deserialize)]
struct CliRequest {
    token: String,
    args: Vec<String>,
    cwd: String,
}

/// Message written back to the client.
#[derive(Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum CliMessage<'a> {
    Stdout { data: &'a str },
    Stderr { data: &'a str },
    Exit { code: i32 },
}

/// Payload of the `cli://run` event.
#[derive(Clone, Serialize)]
struct RunEvent {
    id: u64,
    args: Vec<String>,
    cwd: String,
}

/// Port file written by the running instance.
#[derive(Serialize, Deserialize)]
struct PortFile {
    port: u16,
    token: String,
}

#[derive(Default)]
struct Shared {
    next_id: AtomicU64,
    ready: AtomicBool,
    pending: Mutex<Vec<RunEvent>>,
    streams: Mutex<HashMap<u64, Arc<Mutex<TcpStream>>>>,
    done: Mutex<HashMap<u64, mpsc::Sender<()>>>,
}

/// Handle shared between the Tauri commands and the TCP server.
#[derive(Clone, Default)]
pub struct CliBridge {
    shared: Arc<Shared>,
    token: String,
}

impl CliBridge {
    /// Creates a new bridge with a random token.
    pub fn new() -> Self {
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        std::hash::Hash::hash(&std::time::SystemTime::now(), &mut hasher);
        std::hash::Hash::hash(&std::process::id(), &mut hasher);
        let token = format!("{:016x}", std::hash::Hasher::finish(&hasher));

        Self {
            shared: Arc::new(Shared::default()),
            token,
        }
    }

    /// Tells the server the webview is listening and flushes queued commands.
    pub fn ready(&self, app: &AppHandle) {
        self.shared.ready.store(true, Ordering::SeqCst);

        let pending = std::mem::take(&mut *self.shared.pending.lock().unwrap());

        for event in pending {
            let _ = app.emit(RUN_EVENT, event);
        }
    }

    /// Writes a chunk of output to the client that asked for `id`.
    pub fn write(&self, id: u64, text: &str, error: bool) {
        let Some(stream) = self.shared.streams.lock().unwrap().get(&id).cloned() else {
            return;
        };

        let message = if error {
            CliMessage::Stderr { data: text }
        } else {
            CliMessage::Stdout { data: text }
        };

        if let Ok(mut stream) = stream.lock() {
            let _ = serde_json::to_writer(&mut *stream, &message);
            let _ = stream.write_all(b"\n");
            let _ = stream.flush();
        }
    }

    /// Finishes the client that asked for `id`.
    pub fn exit(&self, id: u64, code: i32) {
        if let Some(stream) = self.shared.streams.lock().unwrap().remove(&id) {
            if let Ok(mut stream) = stream.lock() {
                let _ = serde_json::to_writer(&mut *stream, &CliMessage::Exit { code });
                let _ = stream.write_all(b"\n");
                let _ = stream.flush();
            }
        }

        if let Some(done) = self.shared.done.lock().unwrap().remove(&id) {
            let _ = done.send(());
        }
    }

    /// Starts the loopback server and writes the port file.
    ///
    /// Returns the port the server is listening on.
    pub fn start(&self, app: AppHandle) -> std::io::Result<u16> {
        let listener = TcpListener::bind("127.0.0.1:0")?;
        let port = listener.local_addr()?.port();
        let bridge = self.clone();

        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let bridge = bridge.clone();
                let app = app.clone();

                thread::spawn(move || bridge.serve(stream, app));
            }
        });

        let file = port_file();
        let payload = serde_json::to_vec(&PortFile {
            port,
            token: self.token.clone(),
        })
        .unwrap_or_default();

        fs::write(&file, payload)?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;

            let _ = fs::set_permissions(&file, fs::Permissions::from_mode(0o600));
        }

        Ok(port)
    }

    /// Handles one client connection.
    fn serve(&self, stream: TcpStream, app: AppHandle) {
        let Ok(reader_stream) = stream.try_clone() else {
            return;
        };
        let mut reader = BufReader::new(reader_stream);
        let mut line = String::new();

        if reader.read_line(&mut line).is_err() {
            return;
        }

        let Ok(request) = serde_json::from_str::<CliRequest>(line.trim()) else {
            return;
        };

        if request.token != self.token {
            return;
        }

        let id = self.shared.next_id.fetch_add(1, Ordering::Relaxed);
        let event = RunEvent {
            id,
            args: request.args,
            cwd: request.cwd,
        };

        let (done, wait) = mpsc::channel();

        self.shared
            .streams
            .lock()
            .unwrap()
            .insert(id, Arc::new(Mutex::new(stream)));
        self.shared.done.lock().unwrap().insert(id, done);

        if self.shared.ready.load(Ordering::SeqCst) {
            let _ = app.emit(RUN_EVENT, event);
        } else {
            self.shared.pending.lock().unwrap().push(event);
        }

        // The webview calls `cli_exit` when the command finishes. The timeout
        // keeps a dead client from leaking the thread forever.
        let _ = wait.recv_timeout(Duration::from_secs(30 * 60));
    }
}

/// Reads `--cli` from the process arguments, when present.
pub fn invocation() -> Option<CliInvocation> {
    let mut args = std::env::args().skip(1);

    if args.next().as_deref() != Some("--cli") {
        return None;
    }

    let cwd = std::env::current_dir()
        .map(|path| path.to_string_lossy().into_owned())
        .unwrap_or_else(|_| ".".to_string());

    Some(CliInvocation {
        args: args.collect(),
        cwd,
    })
}

/// Path of the port file shared by the running instance and its clients.
fn port_file() -> PathBuf {
    let user = std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .unwrap_or_default();
    let mut hash = 0xcbf29ce484222325u64;

    for byte in user.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }

    std::env::temp_dir().join(format!("carom-infinity-cli-{hash:016x}.json"))
}

/// Forwards a `--cli` invocation to the running instance.
///
/// Returns `None` when no instance is listening, so the caller can start one.
pub fn forward(args: &[String], cwd: &str) -> Option<i32> {
    let file = port_file();
    let raw = fs::read_to_string(&file).ok()?;
    let port: PortFile = serde_json::from_str(&raw).ok()?;
    let mut stream = TcpStream::connect(("127.0.0.1", port.port)).ok()?;

    let request = serde_json::json!({
        "token": port.token,
        "args": args,
        "cwd": cwd,
    });

    serde_json::to_writer(&mut stream, &request).ok()?;
    stream.write_all(b"\n").ok()?;
    stream.flush().ok()?;

    let reader = BufReader::new(stream);
    let mut code = 1;

    for line in reader.lines().map_while(Result::ok) {
        let Ok(value) = serde_json::from_str::<serde_json::Value>(&line) else {
            continue;
        };

        match value.get("type").and_then(|kind| kind.as_str()) {
            Some("stdout") => {
                print!("{}", value["data"].as_str().unwrap_or_default());
                let _ = std::io::stdout().flush();
            }
            Some("stderr") => {
                eprint!("{}", value["data"].as_str().unwrap_or_default());
                let _ = std::io::stderr().flush();
            }
            Some("exit") => {
                code = value["code"].as_i64().unwrap_or(1) as i32;
                break;
            }
            _ => {}
        }
    }

    Some(code)
}
