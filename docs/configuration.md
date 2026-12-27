# Configuration

Every build option can be set in three places. This page documents the
`ricochet.config.json` file, but the same keys are also available as CLI flags
and environment variables (see the tables below).

- [Quick start](#quick-start)
- [Precedence](#precedence)
- [Keys](#keys)
- [Build modes](#build-modes)
- [Examples](#examples)
- [Environment variables](#environment-variables)

## Quick start

Copy the example file to the project root and edit it:

```sh
cp ricochet.config.example.json ricochet.config.json
```

```json
{
  "game": "/path/to/game",
  "mode": "production",
  "dump": "dump",
  "out": "dump/assets",
  "data": "dump/data",
  "zip": "r-dump.dat",
  "clean": true
}
```

With the file in place, `npm run build` (or `npx carom-infinity-builder`) picks
it up automatically — no flags required. The file is optional: without it the
CLI falls back to the defaults below.

> `ricochet.config.json` is listed in `.gitignore` because it usually contains
> machine-specific absolute paths. Commit `ricochet.config.example.json` instead.

The file is validated against [`ricochet.config.schema.json`](../ricochet.config.schema.json).
Editors that understand JSON Schema (VS Code, JetBrains, …) will autocomplete the
keys and flag typos as you type. To enable it in your own copy, point the
`$schema` key at the schema:

```json
{
  "$schema": "./ricochet.config.schema.json",
  "game": "/path/to/game"
}
```

## Precedence

When the same option is defined in more than one place, the first match wins:

1. **CLI flag** — e.g. `--game "/games/Ricochet"`
2. **Environment variable** — e.g. `RI_GAME="/games/Ricochet"`
3. **`ricochet.config.json`** — e.g. `{ "game": "/games/Ricochet" }`
4. **Built-in default** — shown in the tables below

Relative paths are resolved against the project root (the folder that contains
`ricochet.config.json`, or the value of `--root` / `RI_ROOT`).

## Keys

### `game`

- **Type:** `string`
- **Default:** `game`
- **CLI:** `--game <path>` · **Env:** `RI_GAME`

Path to the game installation folder (the one that contains `data.dat`).

```json
{ "game": "/home/me/Games/Ricochet Infinity" }
```

### `mode`

- **Type:** `"production" | "development"`
- **Default:** `production`
- **CLI:** `--mode <name>`, `--production`, `--development` · **Env:** `RI_MODE` (also reads `NODE_ENV`)

Controls whether the dump is packed into a single archive or kept on disk. See
[Build modes](#build-modes).

```json
{ "mode": "development" }
```

### `dump`

- **Type:** `string`
- **Default:** `.carominfinity/dump` in production, `dump` in development
- **CLI:** `--dump <path>` · **Env:** `RI_DUMP`

Root folder that receives the generated `assets/` and `data/` trees. It is
removed at the end of a production build once the archive is written.

```json
{ "dump": ".carominfinity/dump" }
```

### `out`

- **Type:** `string`
- **Default:** `<dump>/assets`
- **CLI:** `--out <path>` · **Env:** `RI_OUT`

Where the decoded assets (PNGs, audio, fonts, movies) are written.

```json
{ "out": "dump/assets" }
```

### `data`

- **Type:** `string`
- **Default:** `<dump>/data`
- **CLI:** `--data <path>` · **Env:** `RI_DATA`

Where the JSON manifests are written. In production they are minified; in
development they are pretty-printed.

```json
{ "data": "dump/data" }
```

### `zip`

- **Type:** `string`
- **Default:** `r-dump.dat`
- **CLI:** `--zip <path>` · **Env:** `RI_ZIP`

Path of the production archive. The file is a standard ZIP, so any ZIP library
can open it regardless of the extension.

```json
{ "zip": "r-dump.dat" }
```

### `extracted`

- **Type:** `string`
- **Default:** `.carominfinity/extracted` in production, `extracted` in development
- **CLI:** `--extracted <path>` · **Env:** `RI_EXTRACTED`

Scratch folder used while unpacking the game. It is deleted at the end of the
build unless `clean` is `false` in development mode.

```json
{ "extracted": ".carominfinity/extracted" }
```

### `assets`

- **Type:** `string`
- **Default:** `<extracted>/assets`
- **CLI:** `--assets <path>` · **Env:** `RI_ASSETS`

Use an already extracted `assets` folder and skip `data.dat` entirely. Handy
when you keep a decoded copy of the game around.

```json
{ "assets": "/mnt/dumps/ricochet/assets" }
```

### `catalog_url`

- **Type:** `string` (URL)
- **Default:** the `Catalog URL` extracted from the game's `data2.dat` during
  the build (`.carominfinity/catalog.json` for CLI builds, app data folder
  when the desktop window itself runs the build)
- **CLI:** `--url <url>` · **Env:** `RI_CATALOG_URL`

Level catalog endpoint used by the [`catalog`](catalog.md) command. There is no
built-in default: point it at the server you trust. When no explicit value is
set, the CLI and the desktop client fall back to the `Catalog URL` read from
`data2.dat` and stored by the build. CLI builds never write to the app data
folder, so they cannot overwrite the catalog URL of the normal desktop game.

```json
{ "catalog_url": "https://<URL>/gateway/catalog.php" }
```

### `browser_build`

- **Type:** `boolean`
- **Default:** `false`
- **CLI:** _none_ — build-time option read by Vite

Allows a regular browser tab to build `r-dump.dat` from a game folder selected
with the folder picker. It is disabled by default because reading a whole game
folder from the browser is a deliberate opt-in.

```json
{ "browser_build": true }
```

The browser build runs the DRM gate in folder-only mode: because the browser
cannot inspect the machine, only the selected game folder is examined.

### `clean`

- **Type:** `boolean`
- **Default:** `true`
- **CLI:** `--clean` / `--no-clean` · **Env:** `RI_CLEAN`

Whether the `extracted/` scratch folder is deleted once the build finishes.
Production always cleans up, so this only matters in development mode.

```json
{ "clean": false }
```

## Build modes

| Mode          | Output                                                                                                                                                             |
| :------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `production`  | Packs `.carominfinity/dump/` into a single ZIP archive (`zip`), minifies every JSON manifest, then deletes `.carominfinity/dump/` and `.carominfinity/extracted/`. |
| `development` | Keeps `dump/` on disk with pretty-printed JSON so it can be inspected and diffed. `extracted/` is removed unless `clean` is `false`.                               |

Persistent caches (the catalog session, for example) always live under
`.carominfinity/cache/`.

## Examples

**Production build into a custom archive** — everything else stays default:

```json
{
  "game": "/home/me/Games/Ricochet Infinity",
  "zip": "dist/ricochet.zip"
}
```

**Development build that keeps the scratch folder around:**

```json
{
  "game": "/home/me/Games/Ricochet Infinity",
  "mode": "development",
  "clean": false
}
```

**Reuse a pre-extracted assets folder** (skips `data.dat`):

```json
{
  "assets": "/mnt/dumps/ricochet/assets",
  "mode": "development"
}
```

## Environment variables

Every key has an environment variable equivalent, which is convenient for CI:

| Variable         | Key              |
| :--------------- | :--------------- |
| `RI_ROOT`        | — (project root) |
| `RI_GAME`        | `game`           |
| `RI_MODE`        | `mode`           |
| `RI_DUMP`        | `dump`           |
| `RI_OUT`         | `out`            |
| `RI_DATA`        | `data`           |
| `RI_ZIP`         | `zip`            |
| `RI_EXTRACTED`   | `extracted`      |
| `RI_ASSETS`      | `assets`         |
| `RI_CLEAN`       | `clean`          |
| `RI_CATALOG_URL` | `catalog_url`    |

```sh
RI_MODE=development RI_GAME="/games/Ricochet Infinity" npm run build
```

See [Builder](build.md) for the full pipeline and the meaning of every output
folder.
