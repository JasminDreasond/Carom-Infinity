# Test environments — Carom Infinity builder

Reusable, self-contained test harnesses for the parts of the builder that are
sensitive to byte-level details (the Reflexive container, the text codec, the
level/quest parser and the `stats`/`levelsets`/`ricochet`/`levels` CLIs).

Run these whenever you touch `src/builders/utils/reflexive.js`,
`src/builders/utils/reflexive-container.js`, `src/builders/utils/ricochet.js`,
`src/builders/utils/stats.js`, `src/builders/utils/levelsets.js`,
`src/builders/utils/coerce.js` or the `ricochet`/`levels`/`stats`/`levelsets`
commands.

## Golden rules

1. **Never write test fixtures by hand.** The source of truth is the real game
   installation, pointed at by `ricochet.config.json` (never committed).
2. **`temp/` is the sandbox.** Every script builds its own environment under
   `temp/` and deletes it when it finishes. Never write to `extracted/`,
   `dump/` or `src/`. The runner empties `temp/` before and after the suite
   (including on `Ctrl+C`), and every scratch folder carries the process id, so
   two suites can run at the same time.
3. **Tests must be idempotent.** They may be run at any time and must clean up
   after themselves (or overwrite their own scratch files in `temp/`).
4. **Exit code matters.** Every script must `process.exit(1)` when a check
   fails so it can be chained in CI.

## The sandbox

[`lib/sandbox.mjs`](lib/sandbox.mjs) builds a throw-away tree from the game
folder on every run and removes it afterwards:

```
temp/sandbox-<pid>/
  extracted/
    assets/            data.dat, unpacked by the regular build pipeline
    game/              Rounds/ + Stats.dat + Levelsets.dat (what the CLI reads)
  mods/<name>/         every .red archive, unpacked
```

`createSandbox()` calls the real `extractGameData()`, so the tests exercise the
same extraction path (including the `extracted/game` allow-list) as a build.
`disposeSandbox()` deletes the whole tree, whatever the outcome.

Every scratch folder under `temp/` carries the process id, so two suites can run
at the same time (a watcher plus a manual run, two terminals, a CI matrix on the
same checkout) without deleting each other's files.

## Layout

```
test/
  AGENTS.md               This file.
  lib/report.mjs          Console reporter built on top of src/utils/logger.js.
  lib/sandbox.mjs         Builds/removes the temp/sandbox tree.
  lib/console.mjs         Captures console/process.stdout for the output tests.
  lib/env.mjs             --require-dump and RI_REQUIRE_DUMP.
  lib/temp.mjs            temp/ and the per-process scratch folders.
  api.mjs                 Runs the src/api/ layer over the real dump.
  hash.mjs                Exercises the shared hash layer (no game data).
  audio.mjs               Parses every CAudio* node from .Audio.txt fixtures.
  cli.mjs                 parseCli() and the config resolver (no game data).
  scc.mjs                 vssver2.scc parser and command (no game data).
  image-stream.mjs        CFrame image decoder, modes 0 and 1 (no game data).
  zip.mjs                 ZIP writer/reader, manifest tree, fs-utils (no game data).
  build.mjs               CLI dispatch, asset validator, mod type checker (no game data).
  browser-builder.mjs     Virtual file system of the browser builder (no game data).
  browser-build.mjs       Runs the browser build in headless Chromium and compares
                          every generated file, including decoded PNG pixels,
                          with the Node build (needs the game install and a
                          Chromium/Chrome binary).
  browser-cli.mjs         Runs the CLI in headless Chromium against real save
                          files (needs the game install and a browser).
  browser-codecs.mjs      Compares catalog, levels, stats, levelsets and mods
                          encode/decode between Node.js and the browser.
  game.mjs                The game model and the real dump, end to end.
  parse-args.mjs          The browser fallback of util.parseArgs (no game data).
  catalog-client.mjs      Level-server client and session cache (local HTTP server).
  catalog-command.mjs     The 12 `catalog` sub-commands (local HTTP server).
  catalog-dates.mjs       Publication-date filters of the catalog (no game data).
  levels-command.mjs      levels list/show/metadata/edit/add/remove/thumbnails (no game data).
  mods-command.mjs        mods list/extract/pack/check (no game data).
  mods-overlay.mjs        runtime .red overlay: UI API, TGA fallback, protected paths.
  logger.mjs              Console formatting (no game data).
  schemas.mjs             The two JSON Schemas in the repository root.
  dev-guard.mjs           Validates extracted/ and dump/ before the dev server or a production build starts.
  docs.mjs                Links, anchors and npm scripts of the docs.
  drm.mjs                 Licence gate for the shops that sold the game.
  export-hashes.mjs       scripts/export-hashes.mjs (no game data).
  dump-guard.mjs          Exercises the dump allow-list (no game data).
  robustness.mjs          --only, I/O failures and concurrent extraction.
  web.mjs                 The browser shell and its test hooks (bundled by Vite).
  roundtrip-ricochet.mjs  decode→encode every level file and compare bytes.
  roundtrip-stats.mjs     decode→encode Stats.dat and compare the content.
  roundtrip-mods.mjs      extract --editable → pack every .red and compare entries.
  roundtrip-catalog.mjs   Decode/encode the cached catalog and compare entries.
  catalog-schema.mjs      Schema and validator of the level catalog (no game data).
  build-fresh.mjs         Run the build and compare it with the reference dump.
  dump.mjs                Run every src/data/ reader over every dump/data/ document.
  types.mjs               Type-check every dump/data JSON against src/types/.
  run-all.mjs             Run every check and print a summary.
```

## What each test does

### `hash.mjs`

Self-contained check of [`src/builders/utils/hash.js`](../src/builders/utils/hash.js):
known SHA-256 vectors, buffer/string/file comparison and the `shortHash()`
helper. It needs no game data, so it runs everywhere (including CI) and is the
first check in `run-all.mjs`. The module is built only on the Web Crypto API
(`crypto.subtle`), so every helper is `async` and must be awaited.

### `cli.mjs`

Exercises `parseCli()` for every command (`build`, `mods`, `scc`, `stats`,
`levelsets`, `ricochet`, `levels`, `catalog`), the aliases and flags,
including repeatable `levels --set/--unset` options, the error paths, `USAGE`
and `LEGAL_NOTICE`, and the `resolveConfig()` precedence (`CLI > env > file >
default`) plus `assertConfig()`. It needs no game data.

### `scc.mjs`

Builds synthetic `vssver2.scc` buffers and checks `isScc()`/`parseScc()`
(header, GUID, entries, truncated table, empty index) and the `scc` command
(single file, directory, missing path, bad magic).

### `image-stream.mjs`

Builds mode 0 (JPEG + delta alpha) and mode 1 (planar delta) streams in memory
and checks the decoded pixels and the error paths of `decodeImageStream()`.

### `zip.mjs`

Round-trips `createZip`/`listZipEntries`/`readZipEntry` (stored and deflate),
`restoreZipSignature`, `zipDirectory`, the manifest tree writer
(`sanitizeSegment`, `writeManifestTree`, `writeManifestIndex`) and the
filesystem helpers in `fs-utils.js`.

### `build.mjs`

Runs the CLI as a subprocess (`--help`, `--list`), checks `version.mjs`, the
`mods check` suffix mapping (`modTypeOf`, `groupByType`), `extractGameData`
over a synthetic `data.dat`, and `validateAssets()` over a synthetic `dump/`
(broken reference, orphan, `hash.json`).

### `levels-command.mjs`

Builds synthetic `.RicochetI` and `.Ricochet` files in memory and drives the
`levels` CLI end to end: JSON listing, full level lookup, pack metadata
updates, field edits, add/clone/remove, single and bulk thumbnail extraction,
PNG→JPEG thumbnail replacement, invalid image rejection and the last-level
safeguard. Needs no game data.

### `catalog-client.mjs`

Starts a throw-away HTTP server and exercises `fetchCatalog`,
`downloadLevelSet` (redirect), `submitLevelSet`, `syncRatings`, the pure
helpers and the on-disk session cache (`readSession`, `requireSession`,
`writeSession`, corrupt cache).

### `catalog-command.mjs`

Drives every `catalog` sub-command through `runCatalog()` against a throw-away
project root and a local HTTP server: `fetch` (plain, `--json`, `--out`), `list`
(filters, `--limit`, `--json`), `show`, `image`, `download` (redirect),
`submit`, `rate`, `session`, `decode`/`encode` round-trip, `schema` and
`validate` (valid, broken, no cache). The session cache is written to a
temporary root, never to the repository.

### `mods-command.mjs`

Builds a `.red` in memory and covers `mods list` (table, `--json`, empty
folder, unreadable archive), `extract` (with and without `--force`), `pack`
(rebuild, unknown compression) and `check` (empty archive, missing path,
unreadable archive). Needs no game data.

### `mods-overlay.mjs`

Builds a small `.red` in memory and checks the runtime overlay: document and
audio mapping, `.Frame`/`.Sequence`/TGA sprite decoding, the `UI/menu.json`
API, protected main-menu paths and `ModdedSource` merging/listing.

### `logger.mjs`

Captures `console` and `process.stdout` (see `lib/console.mjs`) and asserts the
exact text every helper in `src/utils/logger.js` produces: frame widths, glyphs,
`logStep` optional fields, `logSummary` truncation, the catalog table alignment
and the empty-input early returns.

### `schemas.mjs`

Validates `ricochet.config.schema.json` and `dump.schema.json`: every `$ref`
resolves, every definition and property is documented, the example config and
the repository's own config validate, and every key `src/builders/config.js`
reads from the file is declared in the schema. This is what keeps the editor
autocomplete from drifting away from the code.

### `dev-guard.mjs`

Builds a minimal `extracted/` + `dump/` fixture and checks that the Vite dev
guard accepts it, then rejects a modified file, an extra file and a missing
tree.

### `docs.mjs`

Reads the Markdown files listed in `DOCUMENTS` and checks that every relative
link resolves, every `#anchor` matches a heading (including across documents),
every `npm run <script>` exists in `package.json`, every fence is closed and
every file ends with a newline. It also asserts that `docs/test-report.md`
mentions every `test/*.mjs`, so the report cannot go stale.

### `drm.mjs`

Runs the licence gate of [`src/drm/`](../src/drm/AGENTS.md) over throw-away
folders. The test registers a shop of its own (one file: paid or not) and
drives the whole contract through it — unknown copy, trial, purchase, first
match wins, the error message, the platform gate — so no store is named and no
fixture of a real one ships with the project. The Wine registry is read from a
synthetic `user.reg`, so the check runs on any platform.

### `export-hashes.mjs`

Spawns `scripts/export-hashes.mjs` and checks the two output files (disjoint,
sorted, `scc`/non-`scc`), the empty manifest, a missing `size`, the
case-insensitive `.scc` match and every error path (`--help`, missing input,
invalid JSON, bad shape, unknown argument, missing flag value).

### `robustness.mjs`

Three groups: `--only` (unknown name, empty list, alias, comma-separated),
I/O failures (a read-only destination must surface `EACCES`, not `ENOENT`) and
concurrent `extractGameData()` calls (which must share one extraction instead
of deleting each other's files).

### `web.mjs`

Bundles [`src/web/`](../src/web/AGENTS.md) with Vite (the same build the client
uses) and drives the result with a fake `window`, so the check covers the code
that ships:

- a build without the hooks does not contain them, and a build with them does
  (`__TEST_API__` is a constant, so the chunk is either there or it is not);
- the browser build folder picker is only present when `__BROWSER_BUILD__` is
  enabled (`browser_build: true`);
- `window.carom.catalog` is the API itself: `open()` downloads a catalog from a
  local HTTP server and answers `size`/`find` from the `Catalog` model, and
  installing twice keeps the first object. The same hooks expose the live
  `game`, `loading` (boot screen), `save` (profile reset) and `unlock`
  (ship/ball/story debug) namespaces, plus `cli`, `build` and `mobile`.

### `build-fresh.mjs`

The only check that runs the build. It builds `misc` and `brick-styles` into a
temporary folder and compares every document with `dump/data/`, then compares
the whole `dump/hash.json` and runs the build a second time to prove the output
is deterministic. Skipped when `extracted/assets` is missing (use
`--require-dump` to fail instead).

### `dump-guard.mjs`

Exhaustive check of every safety net in the dump pipeline. Each case builds a
throw-away tree under `temp/` and never touches the real `extracted/` or
`dump/`:

| Group                  | Cases                                                                                                                                                                                                                                                                                             |
| :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `verifyDump()`         | unknown file rejected **and deleted**, ignored entries carry hash + size + reason, empty file handled, nested folders walked, empty tree does not throw, `missing` lists every unused hash, a real game file is accepted, a corrupted real file is rejected, mixed tree keeps only the known file |
| `assertDumpComplete()` | rejects a dump with no match, wipes `dump/` **and** `extracted/`, accepts a partial dump, accepts a complete dump                                                                                                                                                                                 |
| `writeHashManifest()`  | hashes every extracted file, records path + size, never hashes `dump/data/`                                                                                                                                                                                                                       |

When `extracted/assets` is present it copies a real game file into the sandbox
to exercise the happy path and corrupts a copy to prove the digest check works.
Without the game it still runs every structural case.

### `roundtrip-ricochet.mjs`

Builds the sandbox and then round-trips **two** sources:

1. **Levels** - every `*.Ricochet`, `*.RicochetI` and `*.RicochetLW` under
   `temp/sandbox/extracted/game/Rounds`:
   1. `ricochet decode <file> -o <sandbox>/out.json`
   2. `ricochet encode <sandbox>/out.json -o <sandbox>/back.bin --no-compress`
   3. Assert the decoded text matches the source.
2. **Mods** - every Reflexive document unpacked from a `.red` archive under
   `temp/sandbox/mods`. Community archives mix single- and multi-document
   files, so the contract is **stability**: decoding the text, re-encoding it
   and decoding again must yield the same tree.

### `roundtrip-stats.mjs`

1. `stats decode <sandbox>/game/Stats.dat -o <sandbox>/stats.json`
2. `stats encode <sandbox>/stats.json -o <sandbox>/stats_rt.dat`
3. Inflate both files and assert the **decompressed text is identical**.

`Levelsets.dat` uses the same container and the same contract through the
`levelsets decode` / `levelsets encode` commands (`SaveGame` in `src/api/`
round-trips both files together).

The zlib stream itself is not compared: the retail file was produced by a
2007-era zlib and no modern `deflate` level reproduces it bit-for-bit. The
contract is that the _content_ survives the round-trip, which is what matters
for editing a profile or the level set cache.

### `roundtrip-mods.mjs`

Exercises the editable mod pipeline on every `.red` archive of the installation:

1. `mods extract <file> -o <sandbox>/mod --editable --force`
2. `mods pack <sandbox>/mod -o <sandbox>/back.red --force`
3. Assert every entry of the repacked archive matches the original (matched by
   name, not position). Binaries must be **byte-identical**; Reflexive
   documents are compared **after decoding**, because no modern deflate level
   reproduces the 2007-era zlib stream bit for bit (same caveat as
   `roundtrip-stats.mjs`).

`--editable` turns Reflexive documents into JSON and renames known binaries to
carry their real extension, so this is the check that proves the manifest can
rebuild what the game expects. Whole-archive equality is reported as an extra
signal but not enforced: the ZIP envelope (compression, extra fields) is not
part of the game's contract.

### `catalog-schema.mjs`

Exercises the schema and the validator of the level catalog
([`src/builders/catalog/schema.js`](../src/builders/catalog/schema.js)). The
fixture is built in memory, so it runs everywhere:

1. **The schema itself** — every field has a unique key, a known type and a
   description, and the `REQUIRED_*` lists agree with the `required` flags.
2. **The validator** — a well-formed document passes, and every class of
   corruption (missing field, wrong type, out-of-range rating, malformed date
   or id list, duplicated id, missing column) is reported with the right
   severity. Unknown columns and header fields are warnings, not errors.

### `dump.mjs`

Proves that **every** module in `src/data/` works against the real game files.
The check starts from `dump/hash.json` — the manifest of every game file the
builder read — and then walks `src/data/`, one module at a time. There are no
hand-written fixtures: every assertion is fed by a real `dump/data/` document,
and the pure modules are driven by the nodes the real levels carry.

Each module owns an entry in `VALIDATED` that starts `false` and is only
flipped to `true` once its validator finished. A module that throws goes back
to `false`, the report marks it, and `run()` throws at the end, so a
regression is never silent:

```text
  ✔ src/data/Ship.js           28 files       2 ms
  ✖ src/data/Vector.js         cached         0 ms
      the board is not 800x600

  ────────────────────────────────────────────────────────────
  modules  30 checked   29 passed   1 failed
  dump     2455 files   873 read (35.6%)
  result   1 of 30 modules failed
```

The per-module line shows how many dump files the validator was the first to
read (`cached` means every document it needed was already parsed by an earlier
validator) and how long it took. The summary counts the `src/data` modules
checked, the dump files the build wrote, and how many of them were read.

The check also fails when:

- a `src/data/*.js` has no entry in `VALIDATED` or no validator;
- a validator exists for a file that no longer exists;
- `dump/hash.json` is missing (there is no "not built, pass" path).

Every validator consumes the documents the builder wrote: `Achievement` walks
every `.Achievement.txt`, `BrickStyle` every `.BrickStyleSheet`, `PowerUp`
every `.PowerUp`, `LevelPack` every `.Ricochet*`, and so on. The pure modules
are driven by the real graph the levels carry: `Expression` evaluates every
`CExpression*` node, `Strategy` every `C*OrbitSpeed`/`C*Scale`/`CFaceAngle*`,
`FrameSelector` every `C*FrameSelector`, `Scenery` every `CDecorationSet`,
`Music` every round's `Music To Play` and every background track, `Lottery`
every round that declares a table, `Projectile` every power-up that fires, and
`Vector` every brick position. `Catalog` reads the real server capture in
`.carominfinity/cache/catalog-session.json`, and `Frame` measures a real `CFrameInfo` from
the sprite manifest.

#### The class phase

The same run has a second phase that goes one level deeper. `test/lib/classes.mjs`
exports `CLASS_VALIDATORS`, one entry per class in `src/data/` (the 48 classes
listed by the task, plus the `Expression` and `Strategy` helpers). Each entry
calls **every** getter and **every** method of the class and asserts the shape
of the result, using the same real fixtures the module phase built. A class is
only green when all of its members behave, and the report names the class that
broke:

```text
  classes
  ✔ Achievement                          0 ms
  ✔ AchievementHistory                   0 ms
  ...
  ✖ Vector                               0 ms
      intentional class failure

  ────────────────────────────────────────────────────────────
  classes  50 checked   49 passed   1 failed
  dump     2455 files   906 read (36.9%)
  result   1 of 80 checks failed
```

`CLASS_NAMES` is the source of truth for the expected list; `assertCoverage()`
fails when a class is added to `src/data/` without a validator (or the other
way around), so the two can never drift.

#### Changing `src/data/` changes these two files

`test/dump.mjs` and `test/lib/classes.mjs` are the contract that keeps
`src/data/` honest. Any change to a module, class, method, getter or export
under `src/data/` **must** be mirrored here in the same change:

| Change in `src/data/`                               | Update                                       |
| :-------------------------------------------------- | :------------------------------------------- |
| Add/rename/remove a class, method, getter or export | `CLASS_VALIDATORS` in `test/lib/classes.mjs` |
| Add/rename/remove a class                           | `CLASS_NAMES` in `test/lib/classes.mjs`      |
| Change what a module reads from `dump/`             | the matching validator in `test/dump.mjs`    |
| Add a class                                         | both `CLASS_NAMES` and `CLASS_VALIDATORS`    |

The suite fails when the two sides drift, and the fix is always to **extend
the validator**, never to delete the entry or weaken the assertion. This is
enforced by the golden rule in the root [`AGENTS.md`](../AGENTS.md).

### `api.mjs`

Four things beyond the loader assertions:

1. **Every export of `src/api/`** is exercised member by member by
   `API_VALIDATORS` / `API_HELPERS` in [`lib/api.mjs`](lib/api.mjs). The
   fixtures are built from the real `dump/`, so the phase is skipped (not
   failed) when the game is not installed.
2. **Every level pack is loaded and played.** `checkLevels()` opens every pack
   with `Game#pack`, walks every round and every brick, and runs a short
   headless `Simulation` over each round. Every planet of every campaign also
   has to resolve through `Game#packOf`. A pack that fails to load, a round
   with no brick, or a simulation that throws fails the run and names the pack
   (and the round) that broke. The report ends with
   `levels 14 pack(s) 216 round(s) 34812 brick(s) simulated`.
   **Community levels are covered too**: `checkCommunityLevels()` scans
   `<game>/Rounds` and `extracted/game/Rounds`, decodes every
   `.RicochetI` / `.Ricochet` / `.RicochetLW` with the project's own
   `ricochetToJson`, and runs the same walk and simulation on them. A player
   who drops a pack in the game folder sees it tested without touching the
   suite:
   `community 59 file(s) 2060 round(s) 287275 brick(s) simulated`.
3. **Every file in `dump/hash.json` is loadable.** `checkHashCoverage()` walks
   the hash manifest and classifies each file as a **document** (loaded
   through `Dump#entry`), a **level** (parsed from `extracted/` with the same
   codec, for the files the campaign does not reference: main-menu brick
   patterns, the editor template, …), an **asset** (audio, served through
   `Dump#audio`), or a **skip** documented in `HASH_SKIPPED` with a reason. A
   document the API cannot parse, a level that does not parse, or a skip that
   no longer matches a file, fails the check.
4. **`src/api/` is connected to `src/data/`.** `checkDataConnection()` parses
   the `#data/` imports of `src/api/` and requires every export of
   `src/data/` to be one of:

   - **direct** — imported by `src/api/` (23 today);
   - **transitive** — returned by an API member (`DATA_TRANSITIVE`, 13 today);
   - **out of scope** — documented in `DATA_NOT_CONSUMED` with a reason
     (35 today).

   A new export in `src/data/` fails the check until it is classified, and a
   name in either map that no longer exists fails as stale. A failure names the
   module and line the export is declared on, so the report is enough to know
   what to open:

   ```text
   ✖ [data] Catalog <- src/data/Catalog.js:35 (not imported by src/api/: use it
     there, or classify it in DATA_TRANSITIVE (reached through a return value) or
     in DATA_NOT_CONSUMED (out of scope) in test/lib/api.mjs)
   ```

   Every name in `DATA_NOT_CONSUMED` **also** has a functional check in
   `DATA_CHECKS`: `Frame` is scaled, `evaluate` is called, `isBrick` is fed a
   brick, `orbitAngle` is measured, and so on. The `data` layer therefore has
   no skips — the 35 exports the API does not consume are still proven to
   work, they are just proven in isolation instead of through the API.

`API_NAMES` is the source of truth for the class list; `assertApiCoverage()`
fails when a class has no validator (or the other way around).

The same file also covers the story rules: quests are sorted by `Sort Rank`
and name, `Number Of Playable Locked Planets` is read from the dump,
`Episode 2` stays locked while `Ricochet Infinity` is incomplete, and the
ship/ball list keeps its explicit starter when a ranked option is selected.

#### The live report

All three layers write to the same `Report` (`lib/registry.mjs`). Every file
is printed as it is tested, with the layer it belongs to and the path the game
registered it under (`dump/hash.json`), and the run ends with a per-layer
summary plus the list of failures and skips:

```text
  ✔ [builders] Delta Cup.Achievement.txt <- Resources/Achievements/Delta Cup.Achievement.txt
  ✔ [data] Achievement
  ✔ [api] Game
  ○ [builders] Template.Ricochet <- Resources/Rounds/Template.Ricochet (the editor template, not a playable pack)

  api       23 checked   23 passed   0 failed   0 skipped
  data      71 checked   37 passed   0 failed   34 skipped
  builders  2455 checked   2430 passed   0 failed   25 skipped
  ────────────────────────────────────────────────────────────
  total     2549 checked   2490 passed   0 failed   59 skipped   1.03 s
```

The flags work on `node test/api.mjs` and `node test/dump.mjs` (and are
forwarded by `npm test -- <flag>`):

| Flag              | What it does                                                    |
| :---------------- | :-------------------------------------------------------------- |
| `--no-pass`       | Hide the `✔` lines; keep failures and skips.                    |
| `--failures-only` | Alias for `--no-pass`.                                          |
| `--quiet`         | Hide every per-file line (same as `QUIET=1`); keep the summary. |
| `--no-color`      | Disable ANSI colours (also honours `NO_COLOR`).                 |

`--no-pass` is the one to reach for while iterating: a green suite prints
only the summary, and a red one prints exactly the failing and skipped files
with their registered paths, which is what makes a 2 500-line run readable.

A failure prints the layer, the file, its registered path and the error, so a
red run is enough to know what broke and where to look.

### `types.mjs`

Turns `dump/data/` into a compile-time contract for `src/types/`.

For every builder folder it writes a `.ts` module under `temp/types/` that
imports each JSON file and assigns it to the interface that is supposed to
describe it, then runs `tsc --noEmit` over the result. A field that changes type
(or a folder without an interface) fails the suite, so the `.d.ts` files can no
longer drift away from what the builders actually write.

```
dump/data/backgrounds/Environments/Space/Space.Background.json
  -> const value0: Widen<Background> = entry0;
```

The `Widen<T>` helper exists because `resolveJsonModule` widens every string
literal, so `"type": "sequence"` arrives as `string`. `Widen` puts the literals
back, which keeps the rest of the interface checked field by field.

`levels` and `misc` are mapped to `null` and skipped: they mix several shapes in
one folder (a level pack, the `_quests` index and the `_packs` summary), so
there is no single interface to assert against.

#### Checking the installed mods

`--mods` also unpacks every `.red` of the installation with
`mods extract --editable` into `temp/types-mods/` and checks the documents it
finds there. A mod is stored as text, so `12` is still the string `"12"`; the
script runs the same `coerceTree()` the builders use before writing the module
back, which is what makes a mod and a `dump/data` entry comparable.

```sh
node test/types.mjs                       # dump/data only
node test/types.mjs --mods                # also every .red of the install
node test/types.mjs --only=sprites,ships  # only these folders
node test/types.mjs --mods --only=PowerUp # both flags combine
```

`--only` matches the `dump/data` folder name and the TypeScript type of a mod
(`PowerUp`, `BrickStyle`, ...), so the same flag narrows both sources.

## Usage

```sh
npm test                       # runs every check with a summary
npm test -- --no-pass          # same, but only failures and skips are printed
npm test -- --require-dump     # fail (instead of skip) when dump/ is missing
npm run test:unit              # only the checks that need no game data
npm run test:coverage          # the whole suite plus the coverage gate
npm run test:build             # just the fresh-build comparison
# or individually
node test/hash.mjs
node test/cli.mjs
node test/scc.mjs
node test/image-stream.mjs
node test/zip.mjs
node test/build.mjs
node test/catalog-client.mjs
node test/catalog-command.mjs
node test/mods-command.mjs
node test/mods-overlay.mjs
node test/logger.mjs
node test/schemas.mjs
node test/docs.mjs
node test/drm.mjs
node test/export-hashes.mjs
node test/dump-guard.mjs
node test/robustness.mjs
node test/roundtrip-ricochet.mjs
node test/roundtrip-stats.mjs
node test/roundtrip-mods.mjs
node test/dump.mjs --no-pass
node test/api.mjs --no-pass
node test/types.mjs
node test/build-fresh.mjs
```

Pass `--no-color` to disable ANSI colors (also honours `NO_COLOR`) and
`--no-pass` to hide the successful lines while keeping the failures and the
skips.

`--require-dump` (or `RI_REQUIRE_DUMP=1`) is what a CI job that just built the
project should use: without it, a missing `dump/` is a skip, not a failure.

Every scratch folder goes through `tempDir()` (`lib/temp.mjs`), which removes it
when the process exits, so a check that throws or is interrupted never leaves a
`carom-*` folder in the OS temp directory.

`npm run test:coverage` runs `scripts/coverage.mjs`, which aggregates the V8
coverage of every process and enforces the floors in that file. Use
`--min=<pct>` to override the global floor and `--json` for a machine-readable
report.

## Checking the build itself

`build-fresh.mjs` is the only check that runs the build. It builds `misc` and
`brick-styles` into a temporary folder, compares every document with
`dump/data/`, compares the whole `dump/hash.json` and runs twice to prove the
output is deterministic. It is skipped when `extracted/assets` is missing.

## Mods are part of the contract

Any change to loading, serialization, assets, settings or the build pipeline
must keep `.red` mods working. Run the relevant mod checks (`node
test/mods-command.mjs`, `node test/web.mjs`, `node test/roundtrip-mods.mjs`
when available) and extend them when you add a new moddable format or menu
asset. A refactor that breaks the `Mods.js` overlay, the Mods tab or Safe mode
is not done.

## Adding a new check

1. Create `test/<name>.mjs` that exports an **async** `run()` returning
   `{ title, passed, failed, elapsed }` and reads from `extracted/` while
   writing to `temp/`. The runner `await`s every check, so it may be sync or
   async.
2. Use the helpers in `test/lib/report.mjs` (`printSection`, `printField`,
   `printResult`, `c`, `glyph`, ...) so the output stays consistent. The
   reporter is a thin layer over `src/utils/logger.js` (and therefore over the
   project's `tiny-essentials` `TinyDebugger`), so every line is prefixed and
   colored exactly like the builder output.
3. `process.exit(1)` from the `import.meta.url` guard when anything failed.
4. Register it in the `CHECKS` array of `run-all.mjs`.
5. Document it in this file.
