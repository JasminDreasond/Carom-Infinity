# `src/builders/json/` — manifest builders

Each module exports a single `build<Thing>(config)` function that returns a
`Record<key, value>`. The pipeline in [`../pipeline.js`](../pipeline.js) writes
one JSON file per entry (see [`../utils/tree.js`](../utils/tree.js)).

## The contract

```js
/**
 * @param {BuildConfig} config
 * @returns {Promise<Record<string, SomeType>>}
 */
export async function buildSomething(config) { ... }
```

- **Pure-ish**: read from `config.assetsDir` / `config.gameDir`, return data.
  The only side effects allowed are copying/decoding files into `config.outDir`
  (sprites, audio, movies, fonts).
- **Key = output path.** A key `Environments/Alien/Alien` becomes
  `dump/data/backgrounds/Environments/Alien/Alien.Background.json`: the
  extension of the game file the entry was built from is kept before `.json`,
  so every file in the dump can be traced back to its source. A builder that
  mixes formats passes a function instead of a string (see
  `Builder.extension` in [`../pipeline.js`](../pipeline.js)).
- **Keep the raw tree.** Most builders just `coerceTree(parseReflexiveObjectText(
text))` and return it untouched. Do not hand-pick fields — see the root
  `AGENTS.md` golden rules.

## Builders

| Module            | Source                           | Notes                                                                              |
| :---------------- | :------------------------------- | :--------------------------------------------------------------------------------- |
| `sprites.js`      | `Cache/**/*.Frame`, `*.Sequence` | Decodes PNGs; `.Sequence` keeps its `metadata` tree, `.Frame` keeps its `hotspot`. |
| `levels.js`       | `Resources/Rounds/**`            | **Only** the official `Round Set`s referenced by the quest files. See below.       |
| `brick-styles.js` | `*.BrickStyleSheet`              | Raw tree.                                                                          |
| `backgrounds.js`  | `*.Background`                   | Raw tree.                                                                          |
| `powerups.js`     | `*.PowerUp`                      | Raw tree.                                                                          |
| `ships.js`        | `*.PlayerShipStyleSheet.txt`     | Raw tree.                                                                          |
| `documents.js`    | many `*.txt`/`*.pgen`/...        | Table-driven catch-all (`DOCUMENT_TYPES`).                                         |
| `fonts.js`        | `*.font.txt` + `*.ttf`           | Wraps `documents.js` and copies the TTFs.                                          |
| `audio.js`        | `Music/`, `Sounds/`              | Copies files, returns URL map.                                                     |
| `movies.js`       | `Movies/*.swf`                   | Transcodes to MP4 via `ffmpeg`.                                                    |
| `misc.js`         | `Credits.txt`, `Affiliate.txt`   | Loose metadata.                                                                    |
| `profile.js`      | `Stats.dat`, `Levelsets.dat`     | Parses the player profile and level set cache (both optional).                     |
| `scc.js`          | `**/vssver2.scc`                 | Decodes source-control indexes.                                                    |

## `levels.js` in detail

The quest files (`*.Quest.txt`) are the source of truth. Every planet points at
a `Round Set` (a level path). `buildQuestsAndLevels()`:

1. Parses every quest file into `_quests`.
2. Collects every `Round Set` value — these are the **only** official levels.
3. For each one, finds the matching `*.RicochetI` / `*.Ricochet` /
   `*.RicochetLW` under `Resources/Rounds` and writes it verbatim to
   `data/levels/<Round Set>.<ext>.json`.
4. Emits `_quests` (the parsed `.Quest.txt` files) and `_packs` (summaries).
   The leading underscore keeps both indexes out of the per-folder item count.

Community packs are **never** written to `dump/`; use the `ricochet` command for
those. See [`../utils/AGENTS.md`](../utils/AGENTS.md).

## Adding a builder

1. Create `my-thing.js` exporting `buildMyThing(config)`.
2. Add it to `BUILDERS` in [`../pipeline.js`](../pipeline.js) with a `dir`.
3. Add a matching `interface` in `src/types/` if it is not a raw tree.
4. Run `npm run build -- --only my-thing --development` and inspect `dump/`.
