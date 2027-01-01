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

The development server and production builds (`vite build` and Tauri) refuse
to start unless both `extracted/` and `dump/` exist and pass validation
(`dump/hash.json` must match every file in `extracted/assets/`, and
`dump/data/` + `dump/assets/` must be present). This keeps the browser
environment from being used to bypass the Node.js DRM checks. Run
`npm run build -- --development` to produce a valid pair.

## The level server

The client opens the catalog `catalog_url` names in `ricochet.config.json` —
the same file the builder reads. `vite.config.ts` injects it as
`__CATALOG_URL__`, and `main.ts` hands it to the API with
`setDefaultCatalogUrl()`, so `CatalogService.open()` needs no argument:

```ts
const catalog = await CatalogService.open(); // catalog_url
```

A build without a `ricochet.config.json` still works: `open()` throws until it
is given a URL.

## Building from the browser

The browser tab can also build `r-dump.dat` from a game folder. It is disabled
by default; enable it in `ricochet.config.json` and restart Vite:

```json
{ "browser_build": true }
```

The panel then offers **Build from the game folder…**. The selected folder is
read locally by the tab (nothing is uploaded), and the build runs with the DRM
gate in folder-only mode: because a browser cannot inspect the machine, only
the selected game folder is examined.

## Driving it from a test

`vite.config.ts` injects one constant into the bundle, and `main.ts` reads it
before anything else:

| Constant       | `vite` | `tauri dev` | `vite build` |
| :------------- | :----- | :---------- | :----------- |
| `__TEST_API__` | `true` | `true`      | `false`      |

When it is on, the client publishes the level server on `window.carom`:

```js
const catalog = await carom.catalog.open('https://<URL>/gateway/catalog.php');

catalog.size; // 4769
catalog.search('space').map((entry) => entry.name);

// Reset the selected profile to a new save (pass { reload: true } to reload).
await carom.save.reset();

// Unlock helpers for the selected profile.
await carom.unlock.unlockAll();
await carom.unlock.unlockStory();
await carom.unlock.unlockLevel('Rounds/Planets STANDARD Pack/1 Main 1 Ricochet Station', 0);
```

Because it is a compile-time constant, a release does not carry the hooks at
all — the branch and the chunk behind it are removed, so `window.carom` is
`undefined` for a player. `VITE_TEST_API=1` (or `0`) forces the answer either
way, which is what a build that has to be tested in a Tauri window uses:

```sh
npm run dev                       # window.carom, in the tab
npm run tauri -- dev              # window.carom, in the desktop window
VITE_TEST_API=0 npm run dev       # …and how to get a build without it
npm run build:vite                # no window.carom
```

Everything behind the object is the same code the game runs:
`carom.catalog.open()` is [`CatalogService.open()`](../src/api/Catalog.js) and
the entries are the [`Catalog`](../src/data/Catalog.js) model, so a test that
passes here passes against the real thing.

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

`npm run clean` deletes `dist/` (and does nothing when it is not there), which
is the quickest way to make sure a build is not being served a stale bundle.

## Icons and the web app manifest

The favicons in [`src/web/`](../src/web/AGENTS.md) and the icons in
[`src-tauri/icons/`](../src-tauri/icons) are generated from
[`images/logo.png`](../images/logo.png) — see
[`vector/README.md`](../vector/README.md) for the logo credits (the 3D letter
"C" is by JasminDreasond, the 3D character is an AI image generated with Google
Gemini from an edited "Tiny Wag" image, and the original 2D artwork is by artist Blujetink). That file is the only copy of the raster in the repository. Both
folders are git-ignored: `npm run dev` and `npm run build:vite` render them on
demand, so a fresh clone needs no extra step.

```sh
npm run icons     # re-renders both folders from images/logo.png
```

The manifest itself is not a file. [`scripts/manifest.mjs`](../scripts/manifest.mjs)
builds it from `package.json` (name, description, colours) and
`src-tauri/tauri.conf.json` (`productName`, the bundle metadata), and registers
as a Vite plugin, so `npm run dev` serves it and `npm run build:vite` emits it
into `dist/`:

| Served at               | Source                                       |
| :---------------------- | :------------------------------------------- |
| `/manifest.webmanifest` | `package.json` + `src-tauri/tauri.conf.json` |
| `/favicon.ico`          | `src/web/favicon.ico`                        |
| `/favicon-*.png`        | `src/web/favicon-*.png`                      |
| `/apple-touch-icon.png` | `src/web/apple-touch-icon.png`               |
| `/icon-*.png`           | `src/web/icon-*.png`                         |

The `<link>` and `<meta>` tags come from the same plugin, so `index.html` does
not mention the manifest at all. To see what it would emit:

```sh
npm run manifest
```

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
