# AGENTS.md — Carom Infinity builder

Guidance for AI agents and contributors working in this repository. Read this
first, then the `AGENTS.md` of the folder you are about to touch.

## What this project is

A **Node.js (ESM) asset & level extractor for Ricochet Infinity**. It reads a
local game installation, unpacks `data.dat`, decodes every proprietary format
and dumps everything as PNGs plus JSON manifests under `dump/`.

> **No game assets live in this repo.** Every byte it produces is derived from
> the user's own installation. Never commit `extracted/`, `dump/` or `r-dump.dat`.

## Quick start

```sh
npm install
npm run build -- --game "/path/to/Ricochet Infinity"   # production: packs r-dump.dat
npm run build -- --development                          # keeps dump/ on disk
npm test                                                # round-trip test suite
```

## Where things live

```
src/
  builders/
    index.js                CLI entry point + builder registry (see below).
    cli.js                  Argument parsing (parseCli) and USAGE text.
    config.js               resolveConfig(): merges CLI > env > ricochet.config.json.
    hashes.js               SHA-256 allow-list of a valid installation.
    json/                   One module per manifest builder (sprites, levels, ...).
    utils/                  Binary codecs and helpers (the sensitive part).
                            hash.js is the single content-comparison layer.
    image/                  CFrame image-stream decoder (sharp-backed).
    zip/                    Dependency-free ZIP reader/writer.
    mods/                   `.red` mods (list/extract/pack, --editable).
    ricochet/ stats/ scc/   Standalone sub-commands (no nested guide).
    catalog/                Level server client (`catalog` command).
  types/                    Global `.d.ts` ambient types (JSDoc, checked by tsc).
  utils/                    Small shared helpers.
    logger.js               Shared console output (TinyDebugger-backed).
    version.mjs             Reads the package version.

scripts/export-hashes.mjs   `npm run hashes`: dump/hash.json -> flat arrays.
test/                       Round-trip test suite (see test/AGENTS.md).
docs/                       User-facing documentation.
```

## The two pipelines

1. **Build pipeline** (`npm run build`) — `src/builders/index.js` runs every
   builder in `BUILDERS`, writing one JSON file per entry under `dump/data/`.
   See [`src/builders/AGENTS.md`](src/builders/AGENTS.md).
2. **Standalone commands** — `ricochet`, `stats`, `scc`, `mods`. They never run
   as part of a build; they are invoked explicitly and are the only place that
   round-trips data back to a binary format.

## Golden rules

- **The Reflexive text format is the source of truth.** Builders keep the raw
  tree (key order, casing, values). Only `coerce.js` may convert scalars, and
  only when the value is unambiguous. See `src/builders/utils/AGENTS.md`.
- **Round-trips must be lossless.** If you touch anything under
  `src/builders/utils/`, run `npm test` — it decodes and re-encodes every level
  file and the player profile and asserts the bytes/content survive.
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
- **The build type-checks its own output.** After the builders run,
  [`src/builders/utils/typecheck.js`](src/builders/utils/typecheck.js) assigns
  every file in `dump/data/` to the interface in `src/types/` that describes it
  and runs `tsc` over the result. The generated modules are scratch files in the
  OS temp dir (never inside `dump/`, which is hashed and zipped). A new builder
  needs an entry in `DUMP_TYPES` and, if it introduces an interface, in
  `EXPECTED_TYPES`.
- **Match the surrounding style**: 2 spaces, single quotes, trailing commas,
  100-col lines (see `.prettierrc.json`). Run `npm run prettier` before committing.

## Conventions

- ESM only (`"type": "module"`). Use `node:` prefixed built-ins.
- **Import through the aliases, never through `../..`.** The `imports` field of
  `package.json` maps one alias per folder under `src/`:

  | Specifier    | Folder          |
  | :----------- | :-------------- |
  | `#api/`      | `src/api/`      |
  | `#builders/` | `src/builders/` |
  | `#data/`     | `src/data/`     |
  | `#types/`    | `src/types/`    |
  | `#utils/`    | `src/utils/`    |

  So a file in `src/api/` writes `import { Ship } from '#data/Ship.js'`
  instead of `'../data/Ship.js'`. The alias is the whole path below `src/`
  (`#builders/utils/hash.js` is `src/builders/utils/hash.js`), the `.js`
  extension is mandatory, and it works in `import`, `export … from` and in the
  `import('…')` of a JSDoc type, because Node, `tsc` and Vite all read the same
  field. There is no build step and no path mapping to keep in sync: a new
  folder under `src/` gets an entry there and nowhere else.

- Every exported function has a JSDoc block with `@param`/`@returns`; the code is
  type-checked with `checkJs`.
- Errors are thrown with a `FunctionName: message` prefix.
- Log through `src/utils/logger.js` (`blogger`, `style`, `symbols`), never `console.log`
  in `src/` (tests may use the reporter in `test/lib/report.mjs`).

## Folder guides

| Path                  | Guide                                                    |
| :-------------------- | :------------------------------------------------------- |
| `src/builders/`       | Build pipeline, CLI, config resolution.                  |
| `src/builders/utils/` | Binary codecs (Reflexive container, level/stats/coerce). |
| `src/builders/json/`  | Per-format manifest builders.                            |
| `src/builders/image/` | CFrame image-stream decoder (sharp-backed).              |
| `src/builders/zip/`   | ZIP reader/writer.                                       |
| `src/builders/mods/`  | `.red` mod archives.                                     |
| `src/types/`          | Ambient type declarations.                               |
| `test/`               | Round-trip test suite.                                   |
