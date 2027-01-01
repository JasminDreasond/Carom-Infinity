# AGENTS.md — Carom Infinity builder

Guidance for AI agents and contributors working in this repository. Read this
first, then the `AGENTS.md` of the folder you are about to touch.

## What this project is

Two halves of the same preservation work:

1. A **Node.js (ESM) asset & level extractor for Ricochet Infinity**. It reads a
   local game installation, unpacks `data.dat`, decodes every proprietary
   format and dumps everything as PNGs plus JSON manifests under `dump/`.
2. A **client** that plays that dump back in a browser tab or a desktop window
   (Vite + Tauri), with the renderer written from scratch.

> **No game assets live in this repo.** Every byte it produces is derived from
> the user's own installation. Never commit `extracted/`, `dump/` or `r-dump.dat`.

## Quick start

```sh
npm install
npm run build -- --game "/path/to/Ricochet Infinity"   # production: packs r-dump.dat
npm run build -- --development                          # keeps dump/ on disk
npm test                                                # round-trip test suite
npm run dev                                             # the game, in a browser tab
npm run tauri -- dev                                    # the game, in a desktop window
```

## Where things live

```
src/
  builders/
    index.js                CLI entry point: parses the CLI and dispatches sub-commands.
    pipeline.js             BUILDERS registry, runBuild() and the build pipeline.
    browser/                Browser-build shims (fs, sharp, child_process, os, ...).
    cli.js                  Argument parsing (parseCli) and USAGE text.
    config.js               resolveConfig(): merges CLI > env > ricochet.config.json.
    hashes.js               SHA-256 allow-list of a valid installation.
    json/                   One module per manifest builder (sprites, levels, ...).
    utils/                  Binary codecs and helpers (the sensitive part).
                            hash.js is the single content-comparison layer.
    image/                  CFrame image-stream decoder (sharp-backed).
    zip/                    Dependency-free ZIP reader/writer.
    mods/                   `.red` mods (list/extract/pack, --editable).
    ricochet/ stats/        Standalone sub-commands (no nested guide).
    levels/                 Level file editor and API (`levels` command).
    levelsets/ scc/         Standalone sub-commands (no nested guide).
    catalog/                Level server client (`catalog` command).
  data/                     The game model: documents with behaviour (layer 2).
  api/                      The loader: a dump in, a Game out (layer 3).
  canvas/                   The renderer, one folder per engine (layer 4).
    vanilla/                Plain Canvas 2D, no third-party engine.
  web/                      The browser/Tauri shell: DOM, input, screens (layer 5).
  audio/                    Client-side audio assets (bundled by Vite).
  drm/                      Licence gate for the shops that sold the game.
    <service-name>/         One folder per shop (read its README first).
  types/                    Global `.d.ts` ambient types (JSDoc, checked by tsc).
  utils/                    Small shared helpers.
    logger.js               Shared console output (TinyDebugger-backed).
    version.mjs             Reads the package version.

index.html                  The document Vite serves; loads src/web/main.ts.
vite.config.ts              Dev server (port 1420) and the browser build.
src-tauri/                  The Tauri window around the same bundle (layer 6).
scripts/export-hashes.mjs   `npm run hashes`: dump/hash.json -> flat arrays.
test/                       Round-trip test suite (see test/AGENTS.md).
docs/                       User-facing documentation.
```

## The two pipelines

1. **Build pipeline** (`npm run build`) — `src/builders/pipeline.js` runs every
   builder in `BUILDERS`, writing one JSON file per entry under `dump/data/`.
   See [`src/builders/AGENTS.md`](src/builders/AGENTS.md).
2. **Standalone commands** — `ricochet`, `levels`, `stats`, `levelsets`, `scc`,
   `mods`, `catalog`.
   They never run as part of a build; they are invoked explicitly and are the
   only place that round-trips data back to a binary format. `Stats.dat` and
   `Levelsets.dat` are a pair: `SaveGame` joins them in `src/api/` and
   `game.importSave()` / `game.exportOriginalSave()` move between the original
   files and our save format.

## Story mode and unlocks

The campaign is data-driven; the client never hardcodes the list of planets,
levels, ships or balls:

- **Quests.** `game.quests()` returns the `.Quest.txt` campaigns sorted by
  `Sort Rank` and then by display name. `Quest` exposes `sortRank`, `questId`,
  `playableLockedPlanets` and its planets (`unlockAfter`, `difficulty`,
  `environments`, `image`).
- **Campaign gating.** A campaign may require another one to be finished.
  `Episode 2: The Delta Quadrant` only unlocks after every planet of
  `Ricochet Infinity` is complete; `game.story(name)` exposes the state as
  `unlocked` / `requires`. The quest picker disables locked campaigns and never
  opens their planet list.
- **Planet unlock.** A planet opens when the number of completed planets
  reaches its `Unlock After Completing`. `Story#planets[i].unlocked` and
  `.completed` are the single source of truth for the planet picker.
- **Level unlock.** Inside a planet, `Number Of Rounds Completed + 1` levels
  are available. `Last Selected Starting Round` is only the cursor and never
  skips a level. `src/web/utils/play.ts` owns the rule.
- **Ships and balls.** `game.selectables()` merges the rank table (sorted by
  `Experience Points`), the `PreUnlocked Ships` / `PreUnlocked Balls` lists
  and the explicit starter (`DEFAULT_SHIP` / `DEFAULT_BALL`). An option is
  unlocked when the profile has at least the rank's experience.

## The six layers

The source is a stack, and dependencies only ever point down:
`builders → data → api → canvas → web`, wrapped by the shell (Vite + Tauri)
that ships it. [`src/AGENTS.md`](src/AGENTS.md) has the diagram and the full
table; the short version:

| #   | Layer           | Answers                                                    |
| :-- | :-------------- | :--------------------------------------------------------- |
| 1   | `src/builders/` | What does the game ship, and what does it mean?            |
| 2   | `src/data/`     | What does this document mean, as an object with behaviour? |
| 3   | `src/api/`      | How do I load a game and play it?                          |
| 4   | `src/canvas/`   | How is the state drawn?                                    |
| 5   | `src/web/`      | How does it run in a browser or a desktop window?          |
| 6   | Vite + Tauri    | How is it built and shipped?                               |

## Mods are a first-class contract (`.red`)

Every feature must keep working when the game is loaded with `.red` mods. A mod
is a ZIP overlay read into memory at boot (`src/api/Mods.js`), never extracted
over the installation: it can add or override dump files, JSON/Reflexive
documents, assets and menu music. Mods live in `<appConfigDir>/mods` on the
desktop and in OPFS `/mods` in a tab, and **Safe mode** must always be able to
boot the game with every mod disabled.

Before opening a PR or finishing a task, verify that your change preserves mod
support:

- **Never bypass the `Source`/`Dump`/`Game` layer.** Do not read game files
  with `fetch`, `node:fs` or the Tauri FS plugin from `src/data/`,
  `src/canvas/` or `src/web/` screens: go through `Game`/`Dump`/`Source` so
  `ModdedSource` can overlay mod files. New manifests, assets, audio and
  documents must be reachable through that layer.
- **New data formats or fields must be overlay-friendly.** A `.red` may replace
  an existing file or add a new one, including JSON documents merged
  recursively (`src/api/Mods.js`, `mergeModValues`). If you add a document,
  asset folder, settings key or music list, make sure a mod can provide or
  extend it, and update `src/api/Mods.js` when the new format needs parsing.
- **Keep the sandbox safe.** Any new reader of `.red`/ZIP entries must keep
  path validation, entry-count/size limits and in-memory extraction. Never write
  archive entries to disk or trust entry names.
- **Never break Safe mode or the Mods tab.** `src/web/utils/mods.ts` owns
  upload/delete/toggle and the `disabledMods` setting; `src/web/utils/safe-mode.ts`
  owns the emergency boot without mods. The error screen must keep its
  **Start in safe mode** button.
- **Mods can extend menu music.** Preserve the `mod.json` (`menuMusic`) and
  `Music/` auto-discovery compatibility in `src/web/audio/music.ts` and
  `src/api/Mods.js`; new menu tracks must work in normal and shuffle modes.
- **Test the mod path when you touch loading, serialization or assets.** Run
  `npm run test:unit` and any relevant mod test (`node test/mods-command.mjs`,
  `node test/web.mjs`). If you add a new extension point, add a test or extend
  an existing one so a future refactor cannot silently drop `.red` support.

## Golden rules

- **`src/data/`, `src/types/` and `src/api/` keep the original values.**
  This is mandatory and non-negotiable: those layers read the dump and expose
  its numbers, strings, paths and identifiers exactly as the game ships them.
  Never translate, rename, rescale or otherwise adapt them there. Adapting
  those values to the modern client (pixels, percentages, CSS, canvas
  coordinates, DOM, formatting, display labels) is the job of `src/web/` and
  `src/canvas/` only. If a value needs a different shape for rendering, the
  conversion belongs in the client layer, never in the data model or the API.
- **All game text is mandatory TinyI18 — never hardcode user-facing strings.**
  Every visible or assistive string (labels, buttons, titles, tooltips,
  placeholders, `aria-label`, toasts, dialogs, errors, empty states, loading
  states, CLI/console copy, credits, help, etc.) must be written through
  `t()` from `src/web/i18n/index.ts`. Do not write raw text in components,
  HTML templates, `innerHTML`, attributes, `alert`/`confirm`, or SCSS content.
  Add the key to `src/web/i18n/locales/en.ts` and translate it in every other
  locale under `src/web/i18n/locales/` (`pt-BR.ts`, `es.ts`, …). English is the
  default and fallback locale. Other locales must stay lazy-loaded and the
  previous locale must be unloaded when switching. The language picker lives
  in **Options → Gameplay** and is persisted through the `language` setting.
- **Texts that originate from the dump stay in the dump, not in locale files.**
  Load them at runtime in English through `src/web/i18n/dump.ts`
  (`loadDumpStrings()` / `registerDumpStrings()`) and address them with the
  stable helpers from `src/web/i18n/dump-keys.ts` (`dumpKeys`). Never duplicate
  dump source strings in `en.ts` or any other translation file. Other languages
  may translate any `dump.*` key freely in their locale file; missing or empty
  translations must fall back to the English text loaded from the dump. See
  [`src/web/AGENTS.md`](src/web/AGENTS.md) for the full i18n rules.
- **The Reflexive text format is the source of truth.** Builders keep the raw
  tree (key order, casing, values). Only `coerce.js` may convert scalars, and
  only when the value is unambiguous. See `src/builders/utils/AGENTS.md`.
- **Use every official document field; never recompute or hardcode it.** If a
  document exposes `sheetW`/`sheetH`, `CSequence` (`Frames Per Second`,
  `Use Every`, `Always Include Last Frame`, `Center Hot Spot`, `X`/`Y Offset`)
  or frame rectangles, consume those values instead of guessing or deriving
  them again. `src/web/utils/sprites.ts` is the single reader for sprite
  sequences; a new field must be honoured there and documented in
  [`src/web/AGENTS.md`](src/web/AGENTS.md).
- **Round-trips must be lossless.** If you touch anything under
  `src/builders/utils/`, run `npm test` — it decodes and re-encodes every level
  file, the player profile (`Stats.dat`) and the level set cache
  (`Levelsets.dat`) and asserts the bytes/content survive.
- **Human-readable byte sizes come from `formatBytes`.** Import it from
  `tiny-essentials/basics/simpleMath` and render `${value} ${unit}` — never
  hand-roll `/ 1024` or hardcode `KB`/`MB`/`KiB`/`MiB` strings. This applies
  to the UI, CLI output, build logs and tests.
- **Every scrollbar goes through `src/web/utils/scrollbar.ts`.** The whole
  client, browser and desktop alike, mounts one `TinyScrollbar`
  (`tiny-essentials/libs/html/scroll/TinyScrollbar`) through
  `installGameScrollbars()` with the game's 12 px rail, 8 px cyan thumb and
  32 px minimum thumb. Do not add another scrollbar implementation, import
  `TinyScrollbar` directly from a screen, or style native scrollbars
  (`::-webkit-scrollbar`, `scrollbar-color`, `scrollbar-width`). The overlay
  must keep working for every scrollable panel, including the Credits tab.
- **Every toast goes through `src/web/utils/notify.ts`.** That module owns the
  single `TinyToastNotify` instance for the whole client. Import `notify` from
  `#web/utils/notify.js` and call `notify(message)`; never import
  `TinyToastNotify` directly from a screen, create a second instance or call
  `new TinyToastNotify(...)` outside `src/web/utils/notify.ts`.
- **Every sprite and sprite animation goes through `src/web/utils/sprites.ts`.**
  That file is the single owner of sprite lookup, metadata, painting and
  animation for `src/web`. Never create a parallel loader, RAF loop, sprite
  cache or CSS frame player in a screen, and never call `game.sprite()` or
  `URL.createObjectURL()` for sprites outside `sprites.ts`. Reuse its layers:
  `findSpriteKey` / `spriteUrl` / `spriteUrlByKey` for URLs,
  `spriteSequence` / `spriteFrameInfo` / `spriteHotspot` for metadata,
  `createAnimatedSprite` (including `responsive: true`) for the shared loop,
  `createAnimatedSpriteElement` for responsive animated sprites and
  `createSpriteImage` for static images. New sprite capabilities belong inside
  `sprites.ts`, documented in `src/web/AGENTS.md`.
- **Every colour token lives in `src/web/sass/_variables.scss`.** That file's
  `:root` block is the single source of truth for the palette (`--color-*`,
  `--menu-*` and the `*-rgb` channels). Never hardcode `#hex`, `rgb()` or
  `rgba()` values in another `.scss` file or in `src/web/` TypeScript/HTML
  (including inline styles and third-party theme objects such as
  `TinyScrollbar` in `src/web/utils/scrollbar.ts`): use the existing custom
  property, and when a new colour is genuinely needed add it to the `:root`
  block in `_variables.scss` first and consume it through `var(--color-*)` /
  `rgba(var(--color-*-rgb), alpha)`. `_main-menu.scss` only consumes those
  tokens. See [`src/web/AGENTS.md`](src/web/AGENTS.md#sass).
- **ModUi only themes through `_variables.scss`.** Any colour manipulation in
  `ModUi` (`src/api/ModUi.js` / `UI/menu.json`) must control the CSS custom
  properties declared in `src/web/sass/_variables.scss` (`--color-*`, `--menu-*`
  and the `*-rgb` channels). `ModUi` validates every key against that list and
  `src/web/ui/main-menu.ts` applies the overrides to `:root`; never add a
  separate colour channel or a palette outside `_variables.scss`.
- **Keep the official UI and `ModUi` in sync — mandatory.** Whenever a task
  adds, changes or removes anything in the official game UI (menu elements,
  screens, buttons, labels, slots, previews, layout, colours, fonts, images,
  animations, settings, etc.), update the `ModUi` / `UI/menu.json` API in the
  same change. At minimum verify `src/api/ModUi.js`, `src/web/ui/*`,
  `docs/mods.md`, `test/mods-overlay.mjs` and any affected mod tests. Never
  leave a new official UI feature unreachable through `ModUi`, and never let
  `ModUi` drift from the real UI.
- **Cursors come from the game's SASS list.** Every `cursor:` rule must use the
  `--cursor-*` variables (or `.cursor-*` classes) defined in
  `src/web/sass/_cursors.scss` — never raw keywords such as `grab`,
  `grabbing`, `pointer` or `default`. Before adding any `cursor:` declaration,
  check the table in [`src/web/AGENTS.md`](src/web/AGENTS.md#when-to-use-each-cursor)
  and reuse the matching game cursor.
- **One media cache.** Every `blob:` URL in `src/web/` goes through
  [`src/web/utils/media-cache.ts`](src/web/utils/media-cache.ts)
  (`TinyMediaCache`). Never call `URL.createObjectURL()` or
  `URL.revokeObjectURL()` directly: use `cacheMedia()` / `cacheMediaBytes()`
  and pair them with `releaseMedia()` (or `spriteUrl()` /
  `releaseSpriteUrl()` for sprites). See
  [`src/web/AGENTS.md`](src/web/AGENTS.md) for the key conventions.
- **One hash implementation.** Every content comparison (round-trip tests,
  coverage validation) goes through [`src/builders/utils/hash.js`](src/builders/utils/hash.js),
  which is built **only** on the Web Crypto API (`globalThis.crypto.subtle`) —
  there is no `node:crypto` fallback. Every helper is `async`. Never call
  `node:crypto` directly and never compare raw buffers with `Buffer#equals()` in
  new code. The build writes `dump/hash.json` with the digest of every file in
  `extracted/assets`, so it ships inside `r-dump.dat`.
- **The dump guard runs before the builders.**
  [`src/builders/hashes.js`](src/builders/hashes.js) is the reference list of a
  valid **Reflexive** installation. `verifyDump()` deletes every extracted file
  whose digest is unknown, so no foreign file reaches `dump/assets/` or
  `dump/data/`. Other distributions ship a subset and are
  accepted; only a dump where nothing matches is rejected. Regenerate the list
  from a clean `extracted/` tree when the reference build changes.
- **Never write outside the configured output dirs.** Builds write to `dump/`
  and `extracted/`; tests write to `temp/`. All three (plus `r-dump.dat`) are
  git-ignored.
- **The licence gate runs before the build, and only ever restricts known
  shops.** [`src/drm/`](src/drm/AGENTS.md) recognises the stores that shipped a
  try-before-you-buy copy and refuses to dump one that was never activated.
  Every other distribution is not detected and always builds. It never runs a
  game file, never writes anything and never stores a key: read
  [`src/drm/README.md`](src/drm/README.md) before touching the folder, and note
  that the name of a store never leaves `src/drm/`. A Windows copy installed in
  a Wine prefix is read from the prefix (`user.reg`/`system.reg`), so the gate
  works when the build runs on Linux.
- **Editing `src/data/` or `src/api/` means editing its tests in the same
  change.** Every export of `src/data/` is validated by
  [`test/dump.mjs`](test/dump.mjs) (one entry per module, reading the real
  dump) and by [`test/lib/classes.mjs`](test/lib/classes.mjs) (one entry per
  class, calling every getter and method). Every export of `src/api/` is
  validated by [`test/lib/api.mjs`](test/lib/api.mjs), which also requires each
  `src/data/` export to be consumed, reached through a return value
  (`DATA_TRANSITIVE`) or documented in `DATA_NOT_CONSUMED`. Adding, renaming,
  removing or changing the signature of a class, method, getter or export in
  either folder **must** be mirrored in those files in the same commit. A new
  class also needs its name in `CLASS_NAMES` (data) or `API_NAMES` (api). The
  suite fails otherwise, and the fix is never to weaken the test: update the
  validator to cover the new member. Run `npm test -- --no-pass` while you
  iterate: it prints only the failures and the skips, which is what makes the
  ~2 500-file report readable.
- **Types are JSDoc + `tsc --noEmit`.** There is no build step for the source;
  `npm run build` runs the CLI. Type-check with `npx tsc --noEmit -p tsconfig.json`.
  Every document the builders write is described in [`src/types/`](src/types/AGENTS.md);
  read that guide before adding a shape or touching a builder, a model class or
  an API method.
- **Never use `any` for game data.** If a type already exists in `src/types/`,
  use it. For open Reflexive trees use `ReflexiveObject` / `ReflexiveValue`;
  for untrusted input use `unknown` and narrow it; for a value with more than
  one valid shape use a union, a generic (`@template`) or a template literal
  type. `Record<string, any>` and `@type {any}` are only acceptable at a
  documented runtime boundary (for example `JSON.parse` or a third-party
  callback), never as a shortcut around our types. When a class name shadows
  the ambient interface (e.g. `BrickLayout`, `Achievement`, `PowerUp`), use
  `ReflexiveObject` or a type alias instead of `any`. When you change the
  shape of a document, update the matching `src/types/*.d.ts` (and
  `DUMP_TYPES` / `EXPECTED_TYPES` / `schema.js`) in the same change.
- **`src/types/` is only for original game files.** It describes the formats
  the game ships (`.RicochetI`, `.Sequence`, `Stats.dat`, `.PowerUp`, ...), not
  project concepts. Types for our own API, options, UI state, cache entries or
  helpers belong in the file that owns them, written in JSDoc (`@typedef`,
  `@template`, unions) with the same no-`any` rules. Do not add a project type
  to `src/types/` just to avoid defining it next to its consumer.
- **The build type-checks its own output.** After the builders run,
  [`src/builders/utils/typecheck.js`](src/builders/utils/typecheck.js) assigns
  every file in `dump/data/` to the interface in `src/types/` that describes it
  and runs `tsc` over the result. The generated modules are scratch files in the
  OS temp dir (never inside `dump/`, which is hashed and zipped). A new builder
  needs an entry in `DUMP_TYPES` and, if it introduces an interface, in
  `EXPECTED_TYPES`.
- **Match the surrounding style**: 2 spaces, single quotes, trailing commas,
  100-col lines (see `.prettierrc.json`). Run `npm run prettier` before committing.
- **Keep every `AGENTS.md` in sync.** A change to a standard feature, pattern,
  UI or file-loading rule in a folder must update that folder's `AGENTS.md` in
  the same change. In particular, every loading screen must reuse
  `src/web/ui/loading-screen.ts` (the boot-time mod gate in
  `src/web/ui/mod-boot-screen.ts` is the documented exception) — see
  [`src/web/AGENTS.md`](src/web/AGENTS.md) for the UI and loading conventions. Tiny Essentials integrations also have
  single owners there: `TinyGamepad` (`src/web/input/gamepad.ts`, keyboard,
  gamepad and mouse actions, configured from the Control Options tab),
  `TinyLevelUp` (`src/web/utils/level.ts`),
  `TinyUserActivationDetector`
  (`src/web/utils/activation.ts`) and `truncateText`
  (`src/web/utils/text.ts`); do not import those vendor modules directly from a
  screen.

## Conventions

- ESM only (`"type": "module"`). Use `node:` prefixed built-ins.
- **Import through the aliases, never through `../..`.** The `imports` field of
  `package.json` maps one alias per folder under `src/`:

  | Specifier    | Folder          |
  | :----------- | :-------------- |
  | `#api/`      | `src/api/`      |
  | `#builders/` | `src/builders/` |
  | `#canvas/`   | `src/canvas/`   |
  | `#data/`     | `src/data/`     |
  | `#types/`    | `src/types/`    |
  | `#utils/`    | `src/utils/`    |
  | `#web/`      | `src/web/`      |

  So a file in `src/api/` writes `import { Ship } from '#data/Ship.js'`
  instead of `'../data/Ship.js'`. The alias is the whole path below `src/`
  (`#builders/utils/hash.js` is `src/builders/utils/hash.js`), the specifier
  always ends in `.js` — even from `src/web/`, whose files are `.ts` — and it
  works in `import`, `export … from` and in the `import('…')` of a JSDoc type,
  because Node, `tsc` and Vite all read the same field. There is no build step
  and no path mapping to keep in sync: a new folder under `src/` gets an entry
  there and nowhere else.

- **JavaScript below the client, TypeScript in it.** Everything is `.js` with
  JSDoc types except `src/web/`, which is `.ts`: it is the only layer that
  talks to the DOM and the Tauri API, so it is the only one that gets a real
  type-aware file. Both are checked by the same
  `npx tsc --noEmit -p tsconfig.json`, so a document is described once, in
  `src/types/`, and the client consumes the same interfaces.

- Every exported function has a JSDoc block with `@param`/`@returns`; the code is
  type-checked with `checkJs`.
- Errors are thrown with a `FunctionName: message` prefix.
- Log through `src/utils/logger.js` (`blogger`, `style`, `symbols`), never `console.log`
  in `src/` (tests may use the reporter in `test/lib/report.mjs`).

## Folder guides

| Path                  | Guide                                                      |
| :-------------------- | :--------------------------------------------------------- |
| `src/builders/`       | Build pipeline, CLI, config resolution.                    |
| `src/builders/utils/` | Binary codecs (Reflexive container, level/stats/coerce).   |
| `src/builders/json/`  | Per-format manifest builders.                              |
| `src/builders/image/` | CFrame image-stream decoder (sharp-backed).                |
| `src/builders/zip/`   | ZIP reader/writer.                                         |
| `src/builders/mods/`  | `.red` mod archives.                                       |
| `src/data/`           | The game model (layer 2).                                  |
| `src/api/`            | The loader (layer 3).                                      |
| `src/canvas/`         | The renderer, one folder per engine (layer 4; reserved).   |
| `src/web/`            | The browser/Tauri shell (layer 5).                         |
| `src/drm/`            | Licence gate (one folder per shop; read its README first). |
| `src/types/`          | Ambient type declarations.                                 |
| `test/`               | Round-trip test suite.                                     |
