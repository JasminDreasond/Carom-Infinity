# Builder

Asset & level extractor for **Ricochet Infinity**. It reads the game
installation, unpacks the data, decodes every proprietary texture, and dumps
everything as PNGs plus JSON manifests under `dump/` — a self-contained snapshot
of the game's assets that is never meant to be served as-is.

- [Configuration](configuration.md) — every `ricochet.config.json` key and env var.
- [Managing mods](mods.md) — list, extract and repack `.red` mods.
- [Back to the README](../README.md)

## Usage

```sh
npm install
npm run build --game "/path/to/game"
```

The `movies` builder shells out to [`ffmpeg`](https://ffmpeg.org/) to turn the
intro/outro `.swf` reels into MP4 files. Install it and make sure it is on your
`PATH` (or point `FFMPEG_PATH` at the binary) before running the build.

Or copy `ricochet.config.example.json` to `ricochet.config.json` and set `game`
once, then just run `npm run build`.

When installed as a dependency, the same CLI is exposed as the
`carom-infinity-builder` binary:

```sh
npx carom-infinity-builder --game "/path/to/game"
```

### Options

| Flag                 | Description                                                                                               |
| :------------------- | :-------------------------------------------------------------------------------------------------------- |
| `--game <path>`      | Game install folder (contains `data.dat`).                                                                |
| `--extracted <path>` | Where to unpack the game (default: `.carominfinity/extracted` in production, `extracted` in development). |
| `--assets <path>`    | Use a pre-extracted `assets` folder, skipping `data.dat`.                                                 |
| `--dump <path>`      | Dump folder (default: `.carominfinity/dump` in production, `dump` in development).                        |
| `--out <path>`       | Asset output directory (default: `<dump>/assets`).                                                        |
| `--data <path>`      | JSON manifest directory (default: `<dump>/data`).                                                         |
| `--zip <path>`       | Production archive (default: `r-dump.dat`).                                                               |
| `--root <path>`      | Project root (default: current working directory).                                                        |
| `--only <list>`      | Comma-separated builders to run. Default: all.                                                            |
| `--mode <name>`      | `production` (default) or `development`.                                                                  |
| `--production`       | Shorthand for `--mode production` (default).                                                              |
| `--development`      | Shorthand for `--mode development` (keeps `dump/` on disk).                                               |
| `--skip-movies`      | Create an empty `movies/` folder, skipping the SWF → MP4 conversion.                                      |
| `--force`            | Re-extract the game even when a cache exists.                                                             |
| `--clean`            | Delete `extracted/` when the build finishes (default).                                                    |
| `--no-clean`         | Keep `extracted/` after the build.                                                                        |
| `--no-color`         | Disable ANSI colors in the console output.                                                                |
| `--list`             | Print the available builder names and exit.                                                               |
| `-h`, `--help`       | Show help.                                                                                                |

Environment variables `RI_ROOT`, `RI_GAME`, `RI_EXTRACTED`, `RI_ASSETS`,
`RI_DUMP`, `RI_OUT`, `RI_DATA`, `RI_ZIP`, `RI_MODE` and `RI_CLEAN` are honoured.
Precedence is CLI > environment > `ricochet.config.json`.

### Build modes

The build runs in **production** mode unless told otherwise. The mode can be set
with `--mode <name>`, `--production` / `--development`, the `RI_MODE`
environment variable, `NODE_ENV`, or the `mode` key of `ricochet.config.json`.

| Mode          | Behaviour                                                                                                                                                                                                                                                                      |
| :------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `production`  | The whole `.carominfinity/dump/` folder is packed into a single standard ZIP archive (`r-dump.dat` by default) that any ZIP library can open. Every JSON manifest is minified. `.carominfinity/dump/` and `.carominfinity/extracted/` are deleted once the archive is written. |
| `development` | The `dump/` folder is kept on disk, with pretty-printed JSON, so it can be inspected and diffed.                                                                                                                                                                               |

Production builds keep every generated folder under `.carominfinity/` (including
the persistent cache in `.carominfinity/cache/`), so the project root stays
clean. Development builds keep the historical `dump/` and `extracted/` folders.

Colors are enabled automatically when stdout is a TTY. Set `NO_COLOR=1` (or pass
`--no-color`) to disable them, or `FORCE_COLOR=1` (or `--color`) to keep them
when piping the output.

## Decoding `.scc` files

Some asset folders ship a `vssver2.scc` file. Despite the extension they are
not Visual SourceSafe databases: they are a tiny little-endian index with the
original source-control root (`$/Ricochet Infinity/Game/Data/...`) followed by
one entry per file that used to live in that folder. The `scc` builder decodes
them into `data/scc.json`, and the same parser is exposed as a standalone
command:

> **Not every edition of the game ships these files.** Depending on where you
> bought the game the `vssver2.scc` indexes may be missing entirely. That is
> expected: the build prints a warning and writes an empty `data/scc.json`
> instead of failing.

```sh
# Decode a single file and print it as JSON.
npx carom-infinity-builder scc extracted/assets/Music/Alien/vssver2.scc

# Decode every .scc below a folder into one JSON file.
npx carom-infinity-builder scc extracted/assets --out scc.json
```

```text
0x00  u16    magic      0x1234
0x02  u16    version    always 1
0x04  u32    signature  0x7e259eae
0x08  u8[12] guid
0x14  u32    unknown
0x18  u32    unknown
0x1c  u32    count      number of entries
0x20  Entry[count]      count * 16 bytes (id, hash1, hash2, flags)
      string root       NUL-terminated latin1
      string names[]    count * NUL-terminated latin1
```

## Converting `Stats.dat` and `Levelsets.dat`

The player profile (`Stats.dat`) and the level set cache (`Levelsets.dat`) are
tiny containers around a zlib stream that holds the same hierarchical
`Key=Value` text used by every other Reflexive document. The `stats` and
`levelsets` commands convert them to JSON and back, so a save or cache can be
inspected, diffed or edited with any text editor. They are standalone commands
and are **not** part of the build pipeline.

```sh
# Decode a profile into JSON (stdout by default).
npx carom-infinity-builder stats decode "extracted/game/Stats.dat" -o stats.json

# Rebuild the binary profile from the JSON.
npx carom-infinity-builder stats encode stats.json -o Stats.dat

# Decode and rebuild the level set cache.
npx carom-infinity-builder levelsets decode "extracted/game/Levelsets.dat" -o levelsets.json
npx carom-infinity-builder levelsets encode levelsets.json -o Levelsets.dat
```

```text
0x00  u8     version       always 1
0x01  u32    compressed    size of the zlib stream, in bytes
0x05  u32    uncompressed  size after inflating
0x09  u8[]   body          zlib stream with the Reflexive object text
```

> The JSON mirrors the shape used by the other builders: nested objects keep
> their `__class__`, repeated keys become arrays and numeric values are converted
> to numbers. Integers that would lose precision as a double (such as the saved
> `Start Time`) are kept as strings.

## Converting `.RicochetI` / `.Ricochet` / `.RicochetLW` levels

Level packs (`.RicochetI`), single rounds (`.Ricochet`) and Lost Worlds
exports (`.RicochetLW`) use the same container as `Stats.dat`: a 9-byte
header followed by a zlib stream with the hierarchical `Key=Value` text.
Some files ship as plain text instead, and the command detects both
transparently.

```sh
# Decode a level pack into JSON (stdout by default).
npx carom-infinity-builder ricochet decode "extracted/game/Rounds/Choices.RicochetI" -o choices.json

# Rebuild the binary level pack from the JSON.
npx carom-infinity-builder ricochet encode choices.json -o Choices.RicochetI

# Emit plain text instead of a compressed container.
npx carom-infinity-builder ricochet encode choices.json -o Choices.RicochetI --no-compress
```

> The JSON mirrors the shape used by the other builders: nested objects keep
> their `__class__`, repeated keys become arrays and numeric values are converted
> to numbers. Integers that would lose precision as a double are kept as strings.

### One file, two roots

The three extensions share a container but **not** a root:

| Extension     | Root                | Where it lives                                     |
| :------------ | :------------------ | :------------------------------------------------- |
| `.RicochetI`  | `CRoundSetUserMade` | level packs, one file per campaign episode         |
| `.RicochetLW` | `CRoundSetUserMade` | level packs exported by the Lost Worlds editor     |
| `.Ricochet`   | `CBrickLayout`      | one bare round — `Resources/Rounds/**` (main menu) |

A `.Ricochet` file is therefore **not** a pack with one round: it _is_ the
round, with no `Round List` around it. `LevelDocument` is the union of the two,
and it is what a decoder should use when it does not control the extension.

The `.Ricochet` files in `Resources/Rounds` are the main-menu brick patterns.
They are ordinary rounds with `Skip Brick Layer` set, which is how the game
tells the editor not to expose them as playable levels.

### What a level looks like

A level file is the most structured document the game ships, so it is the only
one with a full type map: see [`src/types/level.d.ts`](../src/types/level.d.ts)
(and the `level-*.d.ts` files next to it) for the annotated version. The short
version:

```
CRoundSetUserMade          one .RicochetI / .RicochetLW file
├── Author, Description
└── Round List                  (a .Ricochet file starts here)
    └── Round              one CBrickLayout (a playable round)
        ├── Display Name, Background Type, Music To Play, ...
        ├── DecorationSet  vector background
        └── Bricks
            └── Brick      a CBrickNormal, CBrickCoin, ... (32 classes)
                └── PlugIns
                    └── ... the behaviour tree of the brick
```

Four rules explain almost every surprise:

- **`__class__` is the discriminant.** Every object names its C++ class, so the
  type of a node is a union keyed on it.
- **A list is not an array.** A list is
  `{ __class__: "Array", "Item Count"?: number, <Item>: T | T[] }`. The count
  is only written when there are two or more items, so a missing count means
  "exactly one item", never "empty".
- **Fields left at their default are not written.** Everything but a handful of
  editor-mandatory keys is optional.
- **The board is 800x600**, so a position is a `[x, y]` pixel offset from the
  top-left corner, not a grid cell.

## Editing level files and thumbnails

The `levels` command works on `.RicochetI`, `.RicochetLW` and `.Ricochet`
files directly. It lists every round with its metadata and can extract or
replace the embedded `Compressed Thumbnail` of a specific round.

```sh
# List every level in the file (index, name, author, brick count, thumbnail).
npx carom-infinity-builder levels list "Rounds/Choices.RicochetI"

# Machine-readable JSON list of the levels.
npx carom-infinity-builder levels list "Rounds/Choices.RicochetI" --json

# Extract every thumbnail to a folder.
npx carom-infinity-builder levels thumbnails "Rounds/Choices.RicochetI" -o ./thumbnails

# Extract one thumbnail by zero-based index or level name.
npx carom-infinity-builder levels thumbnail "Rounds/Choices.RicochetI" 0 -o welcome.jpg
npx carom-infinity-builder levels thumbnail "Rounds/Choices.RicochetI" "Welcome" -o welcome.jpg

# Replace the thumbnail of one level and write the file back in place.
npx carom-infinity-builder levels set-thumbnail \
  "Rounds/Choices.RicochetI" 0 ./new-thumbnail.jpg

# Or write the updated level file somewhere else.
npx carom-infinity-builder levels set-thumbnail \
  "Rounds/Choices.RicochetI" "Welcome" ./new-thumbnail.jpg -o Choices.updated.RicochetI

# Inspect and edit the pack metadata.
npx carom-infinity-builder levels metadata "Rounds/Choices.RicochetI"
npx carom-infinity-builder levels metadata "Rounds/Choices.RicochetI" \
  --set "Display Name=My Pack" --set "Author=Ada"

# Inspect or edit one level.
npx carom-infinity-builder levels show "Rounds/Choices.RicochetI" 0
npx carom-infinity-builder levels edit "Rounds/Choices.RicochetI" 0 \
  --set "Display Name=Welcome Back" --set "Author=Ada" --unset "Note 1"

# Add a level (empty or cloned from another level) and remove one.
npx carom-infinity-builder levels add "Rounds/Choices.RicochetI" --name "New Level"
npx carom-infinity-builder levels add "Rounds/Choices.RicochetI" --from 0 --name "Copy"
npx carom-infinity-builder levels remove "Rounds/Choices.RicochetI" 3
```

`--json` works with `list`, `show`, `metadata`, `edit`, `add`, `remove`,
`thumbnail` and `set-thumbnail`. Level selectors accept a zero-based index or a
case-insensitive level name; names only need to be unique. `--set key=value` and
`--unset key` are repeatable, and values are parsed as JSON when possible.
Images that are not JPEG are converted to JPEG before being embedded.

## Pipeline

1. **extract** — materialises the whole game into `extracted/` (cached; use
   `--force` to redo it):
   - `extracted/assets` — contents of `data.dat`, after repairing its patched
     ZIP End Of Central Directory signature.
   - `extracted/game` — only the loose files the CLI reads: `Rounds/`
     (community level packs), `Stats.dat` (the player profile) and
     `Levelsets.dat` (the level set cache). Everything
     else is either unpacked from `data.dat` into `extracted/assets` or not
     used at all, so it is never copied.

   > `.red` mods are **not** unpacked by the build. Use the standalone
   > [`mods`](mods.md) command (`carom-infinity-builder mods`) to list,
   > extract and repack them.

2. **sprites** — decodes the `CFrame` texture streams (`Mode 0` JPEG + delta
   alpha, `Mode 1` planar delta RGBA) into `dump/assets/sprites/**/*.png` and
   writes one `data/sprites/<key>.json` per sprite. A `.Sequence` keeps its
   decoded `CSequence` / `CSequenceFrameInfoList` metadata tree verbatim under
   `metadata` (the same shape as every other Reflexive document), while a
   `.Frame` keeps its 8-byte `hotspot`.
3. **bricks** — parses `*.BrickStyleSheet` into `data/brick_styles/`.
4. **backgrounds** — parses `*.Background` into `data/backgrounds/`.
5. **powerups** — parses `*.PowerUp` into `data/powerups/`.
6. **ships** — parses `*.PlayerShipStyleSheet.txt` into `data/ships/`.
7. **levels** — parses the `*.Quest.txt` files and, for every `Round Set`
   they reference, writes the matching official `*.RicochetI` / `*.Ricochet` /
   `*.RicochetLW` pack to `data/levels/<Round Set>.json` (the path comes from
   the quest itself), plus the `_quests.json` and `_packs.json` indexes. Only
   the official campaign levels are written here; community packs are handled
   exclusively by the `ricochet` command.
8. **audio** — copies `Music/` and `Sounds/` and writes one
   `data/audio/<Music|Sounds>/<path>.json` per file. The key already carries the
   location, so the same relative path can live under both `Music/` and
   `Sounds/` without colliding.
9. **fonts** — copies the TTF files and writes `data/fonts/<name>.json` for
   each one (holding its `assets/fonts/*.ttf` URL), next to the `*.font.txt`
   `CFont` definitions.
10. **movies** — transcodes the `Movies/*.swf` intro/outro reels into
    H.264/AAC `dump/assets/movies/*.mp4` (via `ffmpeg`) and
    writes `data/movies/`. Empty placeholders such as `!none.swf` are
    skipped, and a movie is only re-encoded when its `.swf` is newer than the
    `.mp4`. Pass `--skip-movies` to create an empty `movies/` folder instead
    (no `ffmpeg` required).
11. **misc** — parses the loose `Credits.txt` / `Affiliate.txt` files into
    `data/misc/`.
12. **scc** — decodes every `vssver2.scc` source-control index into
    `data/scc/` (see below).

Every remaining Reflexive text format is exposed by a catch-all builder that
parses the document with the shared Reflexive parser and emits it as JSON,
keyed by its path relative to `Resources/`:

| Builder            | Files                        | Output folder             |
| :----------------- | :--------------------------- | :------------------------ |
| `overlays`         | `*.foo`                      | `data/overlays/`          |
| `particles`        | `*.PGen`                     | `data/particles/`         |
| `particle-systems` | `*.ParticleSystem.txt`       | `data/particle_systems/`  |
| `window-skins`     | `*.JWindowSkin`              | `data/window_skins/`      |
| `achievements`     | `*.Achievement.txt`          | `data/achievements/`      |
| `mascot`           | `*.Animation.txt`            | `data/mascot_animations/` |
| `audio-groups`     | `*.Audio.txt`                | `data/audio_groups/`      |
| `fonts`            | `*.font.txt`                 | `data/fonts/`             |
| `game-types`       | `*.GameType.txt`             | `data/game_types/`        |
| `tutorials`        | `*.Tutorial.txt`             | `data/tutorials/`         |
| `ship-controls`    | `*.ShipControlMethod.txt`    | `data/ship_controls/`     |
| `ui-options`       | `*.Object.txt`               | `data/ui_options/`        |
| `textures`         | `*.txt` (`CStandAloneFrame`) | `data/textures/`          |
| `modules`          | `*.modinfo`, `*.modDB`       | `data/modules/`           |

### Output layout

Every builder writes **one file per entry**, mirroring the entry key as a folder
path. A background stored under `Environments/Alien/Alien` therefore becomes
`data/backgrounds/Environments/Alien/Alien.json`, and a level pack named
`Rounds/Planets/Standard Pack 1` becomes
`data/levels/rounds_planets_standard_pack_1.json`. This keeps every folder small
and makes the dump diff-friendly.

Next to each folder, the build writes an **index file** with the same name as the
folder (`data/backgrounds.json`, `data/levels.json`, …). It maps every manifest
key to the file that holds it, so a consumer can resolve a key to a path without
walking the tree:

```jsonc
// dump/data/backgrounds.json
{
  "Environments/Alien/Alien": "Environments/Alien/Alien.json",
  "Environments/Space/Space": "Environments/Space/Space.json",
}
```

Index files whose name starts with `_` (for example `data/levels/_quests.json`)
are not entries: they group related documents (the parsed `.Quest.txt` files and
the pack summaries) next to the data they describe.

The `overlays` builder also reports every splash screen it finds. Which splash
screens exist depends on the platform/storefront the game was bought.

### JSON shape

Every builder that reads a Reflexive text file emits the **raw tree**, not a
hand-picked subset of fields:

- keys keep their original name, casing and order, so the JSON can be diffed
  against the source file;
- the class name is stored under `__class__`;
- only values that are unambiguously typed are converted: `12` and `-1.5`
  become numbers and `1, 2, 3` becomes `[1, 2, 3]`;
- everything else (including empty strings and identifiers such as `007`) is
  kept verbatim.

```jsonc
{
  "Environments/!None": {
    "__class__": "CBackgroundDefinition",
    "Shadow Offset": [10, 10],
    "Background Image": "!None",
    "Music Tracks": { "__class__": "CMusicMixerData", "Num Seconds To Switch": 3 },
  },
}
```

`data/levels/<slug>.json` follows the same rule: the whole level file is kept
verbatim (the `Round List` of `CBrickLayout` objects, or a single `CBrickLayout`
for a bare `.Ricochet`), so every brick, plug-in and note is preserved. The
`_packs.json` index lists the pack summaries and `_quests.json` holds the parsed
`.Quest.txt` files.

Because each entry lives in its own file, the path already tells you where it
came from: `data/backgrounds/Environments/Alien/Alien.json` holds the
`Environments/Alien/Alien` background, and its content is the raw tree shown
above (without the outer key).

## Validation

After every builder finishes, the CLI cross-checks the generated manifests
against the files on disk and prints a report:

- **Broken references** — every `assets/...` URL in `dump/data/**/*.json` that
  does not resolve to an existing file. Every JSON file is walked, so the check
  covers the whole `data/<builder>/...` tree.
- **Orphans** — every file under `dump/assets` that is not referenced by any
  manifest, with the total count.
- **Coverage** — every file in `extracted/assets` is matched against the file the
  builders should have produced in `dump/assets` (`Cache/*.Frame` →
  `sprites/*.png`, `Music/` → `music/`, `Sounds/` → `sounds/`, `Movies/` →
  `movies/`, `Resources/Fonts/` → `fonts/`). A source file that no builder ever
  emitted is reported by name.
- **Hash** — the folders that are copied verbatim (`Music/`, `Sounds/` and
  `Resources/Fonts/`) are compared byte-for-byte through their SHA-256 digest,
  and every decoded sprite is checked for a valid PNG header, so a truncated or
  corrupted output is reported even when the file exists. Every comparison goes
  through [`src/builders/utils/hash.js`](../src/builders/utils/hash.js), which is
  built exclusively on the Web Crypto API (`crypto.subtle`).
- **Hash manifest** — `dump/hash.json` lists the SHA-256 digest and size of
  every file under `extracted/assets`. Because it lives inside `dump/`, it is
  packed into the production `r-dump.dat` archive together with the files it
  describes. A production build writes it minified (a single line); a
  development build keeps it indented for reading:

  ```json
  {
    "algorithm": "sha256",
    "count": 3963,
    "files": [{ "file": "assets/fonts/Infinity.ttf", "hash": "f76f…", "size": 231652 }]
  }
  ```

  To get flat arrays with only the digests (useful for CI caches or an
  integrity check), run `npm run hashes`. It reads `dump/hash.json` and writes
  two **disjoint** sorted `string[]` files next to it in `dump/` (both
  git-ignored):

  - `hashes.json` — every digest **except** the `.scc` ones.
  - `hashes.scc.json` — only the `.scc` digests, so the source-control indexes
    can be validated on their own.

  A digest appears in exactly one of the two files.

  ```sh
  npm run hashes
  # or, for another manifest (writes other.json and other.scc.json):
  npm run hashes -- --input other/hash.json --output other.json
  ```

### Dump integrity check

[`src/builders/hashes.js`](../src/builders/hashes.js) ships the SHA-256 digest
of every file a valid **Reflexive** installation produces. The guard runs
**before** the builders, so a foreign file never reaches `dump/`:

- **Unknown files are rejected.** Every extracted file is hashed; when the
  digest is not in the allow-list the file is deleted from `extracted/assets/`
  and listed under **Dump integrity** in the report. Neither `dump/assets/` nor
  the JSON decoded into `dump/data/` is ever produced for it. Each entry shows
  the relative path, the full `sha256:` digest, the size and the reason the file
  was rejected (`Windows thumbnail cache`, `macOS folder settings`, ...), and the
  list ends with a per-reason count.
- **Other distributions are supported.** The reference list is the Reflexive
  build. Other editions ship a subset of those files, so every digest that was
  **not** shipped is printed one per line under
  `N known hash(es) not shipped by this version:` and does not fail the build.
  The digests are sorted, so two builds can be diffed directly.
- **A dump with no match at all is rejected.** When nothing matches, `dump/`
  and `extracted/` are deleted and the build fails with a single
  `The dump is corrupted` error.
- **`.scc` indexes are accepted by structure.** The `vssver2.scc` files are
  generated per installation (they embed the source-control root of the machine
  the game was built on), so no two copies share a digest and a hash allow-list
  can never match them. They are validated with `isScc()` instead and reported
  as `N .scc index(es) accepted by structure`, so the `scc` builder can decode
  them into `data/scc/`.

- **Levels** — how many level packs and levels live under `dump/data/levels`.
- **Items** — how many files every `dump/data/<builder>/` folder holds (one per
  entry). Files whose name starts with `_` are indexes and are not counted.

### Type check

Once every manifest is on disk, the whole `dump/data/` tree is type-checked
against the ambient interfaces in [`src/types/`](../src/types/AGENTS.md):

- every folder is mapped to the interface that describes one entry of it
  (`DUMP_TYPES` in
  [`src/builders/utils/typecheck.js`](../src/builders/utils/typecheck.js));
- one `.ts` module per interface is generated, importing each JSON file and
  assigning it to that interface;
- `tsc --noEmit` runs over the result, so a field that changes type fails the
  build instead of reaching the game.

The generated modules are scratch files: they are written to a temporary folder
under the OS temp directory and deleted before the build continues, so they are
never hashed into `dump/hash.json` nor packed into `r-dump.dat`. `tsc` is
resolved from the local `typescript` dependency (never from `npx`), so the check
works offline.

The same engine backs `mods check` and `mods pack`, so a document is validated
the same way whether it came from the installation or from a community archive.
A green check also reports which interfaces were exercised; an interface that no
builder produced is printed as a warning (some editions ship a different subset
of the files, so it is not an error).

A clean build ends with:

```
Validation
  • 1732 asset reference(s) to 1506 file(s) across 2815 JSON file(s)
  ✔ All asset references resolve to a file
  ✔ Every file in dump/assets is referenced
  ✔ All 1506 file(s) in extracted/assets were converted into dump/assets
  • Levels: 38 pack(s), 378 level(s)
Items per manifest
  achievements       14
  audio              458
  ...
```

## Output

The build writes everything into a single `dump/` folder at the project root
(override it with `--out` / `--data`). Treat it as a disposable dump of your own
installation: it is regenerated from scratch and never committed.

```
extracted/
  assets/        Contents of data.dat
  game/          Loose game installation files

dump/assets/
  sprites/       Decoded PNG atlases
  music/         Music tracks
  sounds/        Sound effects
  fonts/         TTF fonts
  movies/        Intro/outro reels (MP4, H.264/AAC)

dump/data/
  sprites/       One JSON file per sprite
  sprites.json   Index: manifest key -> file (one per builder folder)
  backgrounds/   One JSON file per background
  backgrounds.json
  levels/        One JSON file per level pack (+ _quests.json, _packs.json)
  levels.json
  ...            One folder + one index file per builder
```

In **production** (the default) the layout above is only temporary: once every
builder has finished, the whole `dump/` folder is packed into a single standard
ZIP archive (`r-dump.dat` by default, override it with `--zip` / `RI_ZIP`), every
JSON manifest is minified, and both `dump/` and `extracted/` are deleted. The
resulting archive can be opened by any ZIP library.

In **development** (`--development`) the `dump/` folder is kept on disk with
pretty-printed JSON so it can be inspected and diffed. Because `extracted/` is
only a scratch folder, the build still deletes it once every builder has
finished; pass `--no-clean` (or set `"clean": false` in `ricochet.config.json`)
to keep it around for inspection.

Everything under `dump/` (and the production archive) is derived from your own
game installation and is therefore **copyrighted material that must not be
committed or redistributed**. `dump/`, `extracted/` and `r-dump.dat` are already
listed in `.gitignore` — keep it that way.
