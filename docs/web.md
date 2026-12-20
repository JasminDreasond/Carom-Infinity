# Web client

The game, running from the dump the builder produces — in a browser tab or in a
desktop window. It is the top of the stack described in
[`src/AGENTS.md`](../src/AGENTS.md): it renders what `src/api/` loaded, with the
engine in `src/canvas/`, and it is the only place that touches the DOM.

- [Builder](build.md) — how to produce the `dump/` it plays.
- [Back to the README](../README.md)

## Running it

The client needs a dump: run `npm run build` (or
`npm run build -- --development` to keep `dump/` on disk) first.

```sh
npm install
npm run dev          # http://localhost:1420
```

The desktop window is the same bundle inside Tauri:

```sh
npm run tauri -- dev
```

Both watch the sources; a change to `src/web/` or `src/canvas/` reloads the
page, and a change to `src/data/` or `src/api/` does too.

## The layers behind it

| #   | Layer                            | Lives in                                     |
| :-- | :------------------------------- | :------------------------------------------- |
| 6   | Vite + Tauri                     | `vite.config.ts`, `index.html`, `src-tauri/` |
| 5   | Browser/desktop shell            | [`src/web/`](../src/web/AGENTS.md)           |
| 4   | Renderer (one folder per engine) | [`src/canvas/`](../src/canvas/AGENTS.md)     |
| 3   | Loader (`Game`, `Dump`, …)       | [`src/api/`](../src/api/AGENTS.md)           |
| 2   | Game model                       | [`src/data/`](../src/data/AGENTS.md)         |
| 1   | Asset & level extractor          | [`src/builders/`](../src/builders/AGENTS.md) |

Nothing above imports anything above itself: the shell may use the renderer and
the loader, the renderer may read the model, and the model knows nothing about
any of it.

## Adding a renderer

1. Create `src/canvas/<engine>/` next to [`vanilla/`](../src/canvas/vanilla/AGENTS.md)
   with the same entry points.
2. Import it from `src/web/` instead of the current engine — that import is the
   only place the choice exists.
3. Keep the game rules out of it: if the new engine needs to know whether a
   brick broke, the answer belongs in `src/data/`.

## Build output

`npm run build:vite` type-checks the whole `src/` tree (`tsc --noEmit`) and
writes the static bundle to `dist/`, which is what `src-tauri/` packs into the
desktop application. Neither `dist/` nor `src-tauri/target/` is committed.

## Desktop identity

The window, the installer and the bundle metadata live in
[`src-tauri/tauri.conf.json`](../src-tauri/tauri.conf.json); the crate that
wraps them is [`src-tauri/Cargo.toml`](../src-tauri/Cargo.toml). The version is
declared in three places and they must agree, because the installer, the crate
and the npm package are shipped together:

| File                        | Key       |
| :-------------------------- | :-------- |
| `package.json`              | `version` |
| `src-tauri/Cargo.toml`      | `version` |
| `src-tauri/tauri.conf.json` | `version` |

The application identifier is `com.jasmindreasond.carom-infinity` and must never
change: the operating system uses it to find the save data of an installed
copy.
