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

The window answers the same questions a browser does, plus two commands the
webview cannot implement itself, both in [`src/lib.rs`](../src-tauri/src/lib.rs):

| Command      | Answers                                                  |
| :----------- | :------------------------------------------------------- |
| `dump_file`  | Where the archive of the game is, if it is anywhere.     |
| `read_dump`  | The archive, as bytes.                                   |
| `build_dump` | Runs the builder on a folder, streaming its output back. |

`build_dump` is what the "Game data not found" panel calls: it spawns
`node src/builders/index.js --game <folder> --mode production` and forwards
every line to the window as a `dump://line` event.
