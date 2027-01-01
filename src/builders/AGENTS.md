# `src/builders/` — build pipeline & CLI

Everything the `carom-infinity-builder` binary runs lives here. The entry point
is [`index.js`](index.js); the pipeline itself lives in
[`pipeline.js`](pipeline.js) so the browser build can run it too, and
everything else is either a builder, a codec or a sub-command.

## Running in the window (no Node.js)

When Node.js is not installed, the Tauri window builds the archive itself with
the same pipeline. `src/builders/browser/` holds the pieces that only exist for
that path:

- `vfs.js` — file system backed by the Origin Private File System through
  `TinyOPFSFileSystem` (`tiny-essentials/libs/fs/plugins/OPFS`), exposed as
  `node:fs` / `node:fs/promises` by the shims in `fs/`. Game files are mounted
  lazily; everything the build produces is stored in OPFS.
- `sharp.js` — the two image operations the builder needs, on top of a canvas.
- `child-process.js` / `module.js` — explicit failures for the steps the
  browser build skips. `child-process.js` also answers the Windows registry
  reads of the licence gate from the snapshot the `@tauri-apps/plugin-shell`
  takes before a command runs.
- `os.js` — `node:os` shim that reports the host platform and home directory.
- `index.js` — mounts the folder, runs `buildProject()` and returns the ZIP.
- `cli.js` — runs the whole CLI (`parseCli()` and every sub-command) against the
  virtual file system, used by the Developer CLI of the desktop window.
- `parse-args.js` — fallback for `util.parseArgs`, which the browser `util`
  polyfill does not ship.

`vite.config.ts` wires those modules into Vite with `vite-plugin-node-polyfills`.
Keep the `fs/` folder layout: the plugin appends `/promises` to the `fs`
override, so `fs/promises.js` is what `node:fs/promises` resolves to.

## Entry point (`index.js`)

`main()` parses the CLI and dispatches to one of two things:

1. **A standalone sub-command** — `mods`, `scc`, `stats`, `levelsets`,
   `ricochet`, `levels`, `catalog`. Each one is fully handled by its `run*()`
   function and returns early.
2. **The build pipeline** — `runBuild(cli)`:
   1. `resolveConfig(cli)` + `assertConfig(config)` ([`config.js`](config.js)).
   2. `extractGameData()` ([`utils/extract.js`](utils/extract.js)) unless
      `--assets` / `RI_ASSETS` / `assets` is set (`config.shouldExtract`).
   3. `verifyDump()` ([`utils/dump-guard.js`](utils/dump-guard.js)) deletes
      every extracted file whose digest is not in `hashes.js`, so no foreign
      file ever reaches `dump/`.
   4. For every builder in `BUILDERS`: `run(config)` → `writeManifestTree()` →
      `writeManifestIndex()` ([`utils/tree.js`](utils/tree.js)).
   5. `reportValidation()` ([`utils/validate.js`](utils/validate.js)).
   6. `reportTypes()` ([`utils/typecheck.js`](utils/typecheck.js)) type-checks
      every document the builders wrote against `src/types/`. The generated
      modules live in a `mkdtemp()` folder, never in `dump/`.
   7. In production, `finalizeProduction()` zips `dump/` into `r-dump.dat`.

### The `BUILDERS` registry

```js
{ name: 'sprites', aliases: [], dir: 'sprites', run: buildSprites }
```

- `name` / `aliases` — accepted by `--only`.
- `dir` — folder under `dump/data/` that receives one JSON file per entry.
- `run(config)` — async, returns a `Record<key, value>` manifest.

To add a builder: implement `run(config)` in `json/`, import it, and append an
entry to `BUILDERS`. The tree writer and the validator pick it up automatically.

## Files

| File                  | Responsibility                                                                                                                       |
| :-------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| `index.js`            | CLI dispatch to the standalone sub-commands or the build pipeline.                                                                   |
| `pipeline.js`         | `BUILDERS` registry, `runBuild()`, validation/typecheck and the production zip.                                                      |
| `browser/`            | Shims that run the same pipeline inside the Tauri window without Node.js.                                                            |
| `cli.js`              | `parseCli()` wrappers, `USAGE`, `CliOptions` typedef.                                                                                |
| `config.js`           | `resolveConfig()` (CLI > env > `ricochet.config.json`), `assertConfig()`.                                                            |
| `hashes.js`           | SHA-256 allow-list of a valid installation (see `utils/dump-guard.js`).                                                              |
| `utils/typecheck.js`  | `tsc`-backed JSON type checker shared by the build and `mods check`.                                                                 |
| `json/`               | One module per manifest builder. See [`json/AGENTS.md`](json/AGENTS.md).                                                             |
| `utils/`              | Binary codecs + helpers. See [`utils/AGENTS.md`](utils/AGENTS.md).                                                                   |
| `utils/app-config.js` | Reads/writes `catalog.json` (project `.carominfinity/` for CLIs, app data for the game) and extracts `Catalog URL` from `data2.dat`. |
| `image/`              | CFrame image-stream decoder (`image-stream.js`, sharp-backed).                                                                       |
| `zip/`                | Dependency-free ZIP reader/writer. See [`zip/AGENTS.md`](zip/AGENTS.md).                                                             |
| `mods/`               | `.red` mod archives. See [`mods/AGENTS.md`](mods/AGENTS.md).                                                                         |
| `ricochet/`           | `ricochet decode` / `ricochet encode` command.                                                                                       |
| `levels/`             | `levels` editor (list/show/metadata/edit/add/remove/thumbnails) and its API.                                                         |
| `stats/`              | `stats decode` / `stats encode` command.                                                                                             |
| `levelsets/`          | `levelsets decode` / `levelsets encode` command.                                                                                     |
| `scc/`                | `scc` command (decode-only).                                                                                                         |
| `catalog/`            | `catalog` command: level server client. See [`../../docs/catalog.md`](../../docs/catalog.md).                                        |
| `catalog/store.js`    | Browser-safe `data2.dat` parser and in-memory catalog URL store.                                                                     |
| `catalog/client.js`   | The gateway requests (catalog, downloads, ratings and thumbnails), with no runtime of its own.                                       |
| `catalog/transport.*` | `send()` over `node:https` or `fetch`; `package.json` picks one.                                                                     |
| `catalog/schema.js`   | Schema of the catalog (header + columns) and the validator built on it.                                                              |
| `catalog/dates.js`    | Publication-date filters (`--date`, `--from`, `--year`, …) shared by `list` and `download`.                                          |

## Config resolution (`config.js`)

`resolveConfig(cli)` returns a `BuildConfig` (see the typedef at the top of the
file). Precedence for every value is **CLI flag > `RI_*` env var >
`ricochet.config.json` > default**. Key derived paths:

- `assetsDir` — `<extracted>/assets` (or `--assets`).
- `outDir` — `<dump>/assets`.
- `dataDir` — `<dump>/data`.
- `gameOutDir` — `<extracted>/game`.

`mode` is `production` by default. It can be set with `--development`,
`--mode development`, `RI_MODE`, `NODE_ENV` or the `mode` config key. In
production the default `dump` and `extracted` folders live under the hidden
`.carominfinity/` directory (`.carominfinity/dump` and
`.carominfinity/extracted`); development keeps `dump/` and `extracted/` at the
project root. Only a non-production mode keeps `dump/` on disk (production zips
it into `r-dump.dat` and deletes `dump/` + `extracted/`). Persistent caches
such as the catalog session live in `.carominfinity/cache/`.

## The catalog transport

`catalog/client.js` is universal: it imports `send()` from
`#builders/catalog/transport`, and the `imports` field of `package.json`
resolves that specifier to `transport.node.js` (over `node:https`, so the IP
family can be pinned and the game `User-Agent` sent) or to
`transport.browser.js` (over `fetch`), depending on the runtime. The specifier
has no extension on purpose — `#builders/catalog/transport.js`, with the
extension, is the module that holds what both share (the limits, the byte
helpers, the error a non-2xx response throws). `src/api/Catalog.js` is the
consumer, so the same client serves the CLI and the game in a tab.

The browser transport has one branch of its own. A tab cannot set `User-Agent`
(it is a forbidden header), so inside Tauri the request goes through
`@tauri-apps/plugin-http`, which hands it to Rust and gets the header back.
The branch is `isTauri()`, so the plugin is a chunk of its own that a tab never
downloads. The plugin is registered in `src-tauri/src/lib.rs` and scoped in
`src-tauri/capabilities/default.json`, so a new level server has to be
reachable by both `http` and `https`.

## Level editor (`levels/`)

`src/builders/levels/index.js` is the programmatic API for `.RicochetI`,
`.RicochetLW` and `.Ricochet` files. It validates every file through
`readLevelFile()` (`ricochetToJson`) before returning data or writing a file,
and preserves the original compression when it re-encodes. The exported
operations are:

- `listLevels` / `getLevel` — summaries or the full parsed level.
- `getLevelPackMetadata` / `updateLevelPackMetadata` — top-level pack metadata.
- `updateLevel` — patch arbitrary fields on one level.
- `addLevel` / `removeLevel` — keep `Round List.Item Count` and single-item
  shape in sync.
- `extractThumbnail` / `extractThumbnails` / `setLevelThumbnail` — decode or
  replace `Compressed Thumbnail` blocks through
  [`utils/thumbnail.js`](utils/thumbnail.js).

The CLI in `levels/commands/levels.js` is a thin wrapper over that API.
`--set key=value` and `--unset key` are repeatable, values are parsed as JSON
when possible, and `--json` is for the level metadata, not the raw file JSON
(use `ricochet decode` for the raw document). `src/builders/browser/cli.js`
must dispatch every new sub-command too, because the window runs the same CLI.

## Adding a sub-command

1. Create `src/builders/<name>/commands/<name>.js` exporting `run<Name>(cli)`.
2. Add the command to `parseCli()` in [`cli.js`](cli.js) (and `USAGE`).
3. Dispatch it from `main()` in [`index.js`](index.js).
4. Document it in `docs/` and add a round-trip test under `test/` if it can
   write a binary format.

## Golden rules

- Format human-readable byte sizes with `formatBytes` from
  `tiny-essentials/basics/simpleMath`; never hand-roll `/ 1024` or hardcode
  `KB`/`MB`/`KiB`/`MiB` in a builder or CLI command.
- Builders **never** call `process.exit()`; throw and let `main()` handle it.
- Builders **never** write outside `config.outDir` / `config.dataDir`.
- The build must be idempotent: running it twice produces the same tree.
- **Keep the `.red` mod pipeline working.** The builder produces the manifests
  and assets that `src/api/Mods.js` overlays in memory; do not change a dump
  path, manifest shape or asset extension without updating the mod overlay and
  its tests (`src/builders/mods/AGENTS.md`). A `.red` must keep round-tripping
  and must never be unpacked into the installation.
- **Type the document you emit.** Use the interface from
  [`src/types/`](../types/AGENTS.md) in the builder's JSDoc (`@returns`,
  `@type`) instead of `any` / `Record<string, any>`. `src/types/` is only for
  the original game files; builder-internal shapes stay in the builder with
  JSDoc. If the document shape changes, update the matching `*.d.ts`,
  `DUMP_TYPES` / `EXPECTED_TYPES` in `src/builders/utils/typecheck.js` and, for
  vocabulary changes, `src/builders/utils/schema.js` in the same change.
