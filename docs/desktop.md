# Desktop window

The Tauri window around the client. Everything it shows is the same bundle
`npm run dev` serves, so a bug is almost never here: this is the shell, its
permissions and the few things a webview cannot do on its own.

```sh
npm run tauri dev     # the window, against the dev server
npm run tauri build   # the installer, in src-tauri/target/release/bundle
```

- [Back to the README](../README.md)

## Linux: the audio backend

The window is a WebKitGTK webview, and WebKitGTK plays **every** sound through
GStreamer — including the error chime of the client. Without the plugins,
starting the window prints this and plays nothing:

```text
GStreamer element appsink not found. Please install it.
GStreamer element autoaudiosink not found. Please install it.
(WebKitWebProcess): GLib-GObject-CRITICAL **: invalid (NULL) pointer instance
```

Nothing is broken: the client catches the failure, says so once and stays
silent (see `src/web/ui/sound.ts`). To get the sound back, install the plugins
of the distribution:

```sh
# Debian, Ubuntu and friends
sudo apt install gstreamer1.0-plugins-base gstreamer1.0-plugins-good

# Fedora
sudo dnf install gstreamer1-plugins-base gstreamer1-plugins-good

# Arch
sudo pacman -S gst-plugins-base gst-plugins-good
```

The `.deb` the build produces already depends on both, so an installation that
came from it is fine; a binary copied by hand, or an AppImage, is not.

## Commands

The window answers the same questions a browser does, plus a few commands the
webview cannot implement itself, all in [`src/lib.rs`](../src-tauri/src/lib.rs):

| Command          | Answers                                                     |
| :--------------- | ----------------------------------------------------------- |
| `dump_file`      | Where the archive of the game is, if it is anywhere.        |
| `dump_directory` | The folder the archive is read from, whether it exists yet. |
| `read_dump`      | The archive, as bytes.                                      |
| `build_dump`     | Runs the builder on a folder, streaming its output back.    |

The archive is looked up in the folder of the `.AppImage` when the app runs
from one (`$APPIMAGE`), and in the per-user configuration folder of the
application otherwise (`~/.config/com.jasmindreasond.carom-infinity` on Linux).
The "Game data not found" panel shows the folder it is looking in.

`build_dump` is what the "Game data not found" panel calls: it spawns
`node src/builders/index.js --game <folder> --zip <archive> --mode production`
and forwards every line to the window as a `dump://line` event. The archive is
written straight to the folder the client reads it from.

When the desktop window itself runs the build, the `Catalog URL` from the
game's `data2.dat` is written to `catalog.json` in the application config
folder (`~/.config/com.jasmindreasond.carom-infinity/catalog.json` on Linux).
A build started through any CLI (terminal or the in-app Developer CLI) writes
to `.carominfinity/catalog.json` instead, so it cannot overwrite the catalog
URL used by the normal desktop game. The value is used as the default catalog
URL for the desktop client, the Developer CLI, the `--cli` mode and the
terminal CLI whenever `catalog_url` / `--url` / `RI_CATALOG_URL` are not set.

When Node.js is not installed, `build_dump` fails with `Node.js was not found`
and the window falls back to the same pipeline bundled for the browser
(`src/builders/browser/`). The game folder is read through the
[`@tauri-apps/plugin-fs`](https://v2.tauri.app/plugin/file-system/) plugin, the
build runs with the Node built-ins polyfilled by `vite-plugin-node-polyfills`,
and its files live in the Origin Private File System through
`tiny-essentials`' `TinyOPFSFileSystem`. The resulting `r-dump.dat` is written
back with the same plugin. The movie transcode (`ffmpeg`) and the `tsc` type
check are skipped in that mode.

`npm run test:browser` (also part of `npm test`) builds the same game folder
with Node and in headless Chromium and compares every generated file between the
two runs: non-image files must match byte for byte, and every PNG is decoded and
compared by dimensions and pixel data. It skips when the game folder or a
Chromium/Chrome binary is not available; set `CHROMIUM_PATH` (or `CHROME_PATH`)
to point at a browser that is not on the `PATH`.

## Developer CLI

Press <kbd>F10</kbd> in the desktop window to open the **Developer CLI**. It
runs the same `carom-infinity-builder` commands as the Node CLI in the
webview: `build`, `mods`, `scc`, `stats`, `levelsets`, `ricochet` and
`catalog`, with the same flags. Files added to the workspace live under
`/workspace` and are stored in OPFS. The console also understands a few
sandboxed commands of its own: `cd`, `ls`, `mkdir`, `rmdir` and `clear` (run
`--help` inside it for the full list). The official Tauri plugins fill the gaps
a webview has: `plugin-os` reports the real platform, `plugin-shell` reads the
Windows registry for the licence gate and `plugin-process` closes the window,
so the DRM check behaves exactly like the Node build.

### `--cli` (unrestricted mode)

The desktop executable also accepts the whole CLI as a regular command line
argument:

```sh
carom-infinity --cli --help
carom-infinity --cli stats decode /path/to/Stats.dat
carom-infinity --cli mods list "/path/to/game"
carom-infinity --cli --game "/path/to/game" --dump /tmp/dump --mode development
```

In this mode the host file system is mounted at `/` instead of the OPFS
workspace, so any path on the computer can be read or written and the exit code
is the one of the command, just like the Node.js CLI. The window is never
shown.

When the game (or another `--cli` host) is already running, the new process
forwards the command to it over a loopback port and streams the output back, so
the game window is reused instead of opening and closing another one. Commands
are queued and run one at a time.

```text
> --help
> stats decode /workspace/Stats.dat
> mods list /workspace
> build --game /workspace/game --mode development --skip-movies
```
