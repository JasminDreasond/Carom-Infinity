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
   data, already extracted in the repo:
   - `extracted/` — the unpacked game (`extracted/assets`, `extracted/game`).
   - `dump/` — the last build output (`dump/data`, `dump/assets`).
   - `Stats.dat` lives in the game install folder (see `ricochet.config.json`).
2. **`/temp` is the sandbox.** Every script must read from `extracted/` (or the
   game install) and write only inside `temp/`. Never write to `extracted/`,
   `dump/` or `src/`.
3. **Tests must be idempotent.** They may be run at any time and must clean up
   after themselves (or overwrite their own scratch files in `temp/`).
4. **Exit code matters.** Every script must `process.exit(1)` when a check
   fails so it can be chained in CI.

## Layout

```
test/
  AGENTS.md            This file.
  roundtrip-ricochet.mjs  decode→encode every level file and compare bytes.
  roundtrip-stats.mjs     decode→encode Stats.dat and compare the content.
  run-all.mjs             Run every check and print a summary.
```

## What each test does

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
contract is that the *content* survives the round-trip, which is what matters
for editing a profile.

## Usage

```sh
node test/run-all.mjs
# or individually
node test/roundtrip-ricochet.mjs
node test/roundtrip-stats.mjs
```

## Adding a new check

1. Create `test/<name>.mjs` that reads from `extracted/` and writes to `temp/`.
2. Print one line per failure and a final `N passed, M failed`.
3. `process.exit(1)` when anything failed.
4. Import it from `run-all.mjs` (or run it as a child process).
5. Document it in this file.
