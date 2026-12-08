# Test environments — Carom Infinity builder

Reusable, self-contained test harnesses for the parts of the builder that are
sensitive to byte-level details (the Reflexive container, the text codec, the
level/quest parser and the `stats`/`ricochet` CLIs).

Run these whenever you touch `src/builders/utils/reflexive.js`,
`src/builders/utils/reflexive-container.js`, `src/builders/utils/ricochet.js`,
`src/builders/utils/stats.js`, `src/builders/utils/coerce.js` or the
`ricochet`/`stats` commands.

## Golden rules

1. **Never write test fixtures by hand.** The source of truth is the real game
   data, already extracted locally (never committed):
   - `extracted/` — the unpacked game (`extracted/assets`, `extracted/game`).
   - `dump/` — the last build output (`dump/data`, `dump/assets`).
   - `Stats.dat` lives in the game install folder (see `ricochet.config.json`).
2. **`temp/` is the sandbox.** Every script must read from `extracted/` (or the
   game install) and write only inside `temp/`. Never write to `extracted/`,
   `dump/` or `src/`.
3. **Tests must be idempotent.** They may be run at any time and must clean up
   after themselves (or overwrite their own scratch files in `temp/`).
4. **Exit code matters.** Every script must `process.exit(1)` when a check
   fails so it can be chained in CI.

## Layout

```
test/
  AGENTS.md               This file.
  lib/report.mjs          Console reporter built on top of src/logger.js.
  hash.mjs                Exercises the shared hash layer (no game data).
  dump-guard.mjs          Exercises the dump allow-list (no game data).
  roundtrip-ricochet.mjs  decode→encode every level file and compare bytes.
  roundtrip-stats.mjs     decode→encode Stats.dat and compare the content.
  run-all.mjs             Run every check and print a summary.
```

## What each test does

### `hash.mjs`

Self-contained check of [`src/builders/utils/hash.js`](../src/builders/utils/hash.js):
known SHA-256 vectors, buffer/string/file comparison and the `shortHash()`
helper. It needs no game data, so it runs everywhere (including CI) and is the
first check in `run-all.mjs`. The module is built only on the Web Crypto API
(`crypto.subtle`), so every helper is `async` and must be awaited.

### `dump-guard.mjs`

Exhaustive check of every safety net in the dump pipeline. Each case builds a
throw-away tree under `temp/` and never touches the real `extracted/` or
`dump/`:

| Group | Cases |
| :--- | :--- |
| `verifyDump()` | unknown file rejected **and deleted**, empty file handled, nested folders walked, empty tree does not throw, `missing` lists every unused hash, a real game file is accepted, a corrupted real file is rejected, mixed tree keeps only the known file |
| `assertDumpComplete()` | rejects a dump with no match, wipes `dump/` **and** `extracted/`, accepts a partial dump, accepts a complete dump |
| `writeHashManifest()` | hashes every extracted file, records path + size, never hashes `dump/data/` |

When `extracted/assets` is present it copies a real game file into the sandbox
to exercise the happy path and corrupts a copy to prove the digest check works.
Without the game it still runs every structural case.

### `roundtrip-ricochet.mjs`

For every `*.Ricochet`, `*.RicochetI` and `*.RicochetLW` under
`extracted/assets/Resources/Rounds`:

1. `ricochet decode <file> -o temp/rt/out.json`
2. `ricochet encode temp/rt/out.json -o temp/rt/back.bin --no-compress`
3. Assert `back.bin` is **byte-for-byte identical** to the source file.

The `.Ricochet*` files ship as plain text, so a correct codec must reproduce
them exactly. This exercises the parser, the stringifier, the binary
(`Compressed Thumbnail`) block handling and the number-array formatting.

### `roundtrip-stats.mjs`

1. `stats decode <Stats.dat> -o temp/stats.json`
2. `stats encode temp/stats.json -o temp/stats_rt.dat`
3. Inflate both files and assert the **decompressed text is identical**.

The zlib stream itself is not compared: the retail file was produced by a
2007-era zlib and no modern `deflate` level reproduces it bit-for-bit. The
contract is that the _content_ survives the round-trip, which is what matters
for editing a profile.

## Usage

```sh
npm test                 # runs every check with a summary
# or individually
node test/roundtrip-ricochet.mjs
node test/roundtrip-stats.mjs
```

Pass `--no-color` to disable ANSI colors (also honours `NO_COLOR`).

## Adding a new check

1. Create `test/<name>.mjs` that exports an **async** `run()` returning
   `{ title, passed, failed, elapsed }` and reads from `extracted/` while
   writing to `temp/`. The runner `await`s every check, so it may be sync or
   async.
2. Use the helpers in `test/lib/report.mjs` (`printSection`, `printField`,
   `printResult`, `c`, `glyph`, ...) so the output stays consistent. The
   reporter is a thin layer over `src/logger.js` (and therefore over the
   project's `tiny-essentials` `TinyDebugger`), so every line is prefixed and
   colored exactly like the builder output.
3. `process.exit(1)` from the `import.meta.url` guard when anything failed.
4. Register it in the `CHECKS` array of `run-all.mjs`.
5. Document it in this file.
