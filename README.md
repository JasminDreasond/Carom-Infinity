# Carom-Infinity

Asset & level extractor for **Ricochet Infinity**. It reads a retail game
installation, unpacks the data, decodes every proprietary texture, and emits
web-ready PNGs plus JSON manifests into `public/assets`.

> **This repository contains no game assets.** You must own an original copy of
> Ricochet Infinity. See [NOTICE.md](NOTICE.md).

## ⚠️ Legal notice — read before you start

**You must own a legitimate, original copy of Ricochet Infinity to use this
project.** This tool does not include, ship, bundle, download or distribute any
asset from the game — no textures, sprites, sounds, music, fonts, levels or any
other copyrighted material. It only contains code.

Everything this project produces is generated locally, on your machine, from a
game installation **you** already own. Because of that:

- **No copyrighted files are stored in this repository.** If you are looking for
  game assets here, there are none — you have to supply your own copy.
- **Do not commit the generated output.** The `extracted/` and `public/assets/`
  folders contain copyrighted data and are git-ignored on purpose.
- **Do not redistribute the generated assets.** They remain the property of their
  respective rights holders (Reflexive Entertainment / the current IP owners).
- This project is unaffiliated with, and not endorsed or supported by, the
  original authors or rights holders of Ricochet Infinity.

Use it only with content you are legally allowed to use.

## Usage

```sh
npm install
npm run build --game "/path/to/game"
```

Or copy `ricochet.config.example.json` to `ricochet.config.json` and set `game`
once, then just run `npm run build`.

When installed as a dependency, the same CLI is exposed as the
`carom-infinity-builder` binary:

```sh
npx carom-infinity-builder --game "/path/to/game"
```

### Options

| Flag                 | Description                                               |
| :------------------- | :-------------------------------------------------------- |
| `--game <path>`      | Game install folder (contains `data.dat`).                |
| `--extracted <path>` | Where to unpack the game (default: `extracted`).          |
| `--assets <path>`    | Use a pre-extracted `assets` folder, skipping `data.dat`. |
| `--out <path>`       | Asset output directory (default: `public/assets`).        |
| `--data <path>`      | JSON manifest directory (default: `public/data`).         |
| `--root <path>`      | Project root (default: current working directory).        |
| `--only <list>`      | Comma-separated builders to run. Default: all.            |
| `--force`            | Re-extract the game even when a cache exists.             |
| `--clean`            | Delete `extracted/` when the build finishes (default).    |
| `--no-clean`         | Keep `extracted/` after the build.                        |
| `--no-color`         | Disable ANSI colors in the console output.                |
| `--list`             | Print the available builder names and exit.               |
| `-h`, `--help`       | Show help.                                                |

Environment variables `RI_ROOT`, `RI_GAME`, `RI_EXTRACTED`, `RI_ASSETS`,
`RI_OUT`, `RI_DATA` and `RI_CLEAN` are honoured. Precedence is CLI > environment > `ricochet.config.json`

Colors are enabled automatically when stdout is a TTY. Set `NO_COLOR=1` (or pass
`--no-color`) to disable them, or `FORCE_COLOR=1` (or `--color`) to keep them
when piping the output.

## Managing mods

`.red` files are plain ZIP archives that the game overlays on top of its own
assets. The CLI can list, unpack and repack them.

```sh
# List every mod in a folder, with file counts and sizes.
npx carom-infinity-builder mods list "/path/to/game"

# Unpack a mod so you can edit it.
npx carom-infinity-builder mods extract MyMod.red -o MyMod

# Repack it once you are done.
npx carom-infinity-builder mods pack MyMod -o MyMod.red --force
```

| Command               | Description                                                                                            |
| :-------------------- | :----------------------------------------------------------------------------------------------------- |
| `mods list [dir]`     | List the `.red` files in a folder. Defaults to the configured game folder, then the current directory. |
| `mods extract <file>` | Unpack a `.red` into a folder.                                                                         |
| `mods pack <dir>`     | Pack a folder into a `.red`.                                                                           |

| Option               | Description                                      |
| :------------------- | :----------------------------------------------- |
| `-o`, `--out <path>` | Output file or directory.                        |
| `--compression <m>`  | `stored` (default, matches retail) or `deflate`. |
| `--force`            | Overwrite the output when it already exists.     |
| `--json`             | Print machine-readable JSON (`mods list` only).  |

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

## Pipeline

1. **extract** — materialises the whole game into `extracted/` (cached; use
   `--force` to redo it):
   - `extracted/assets` — contents of `data.dat`, after repairing its patched
     ZIP End Of Central Directory signature.
   - `extracted/game` — the loose installation files (`data.dat` and the
     regenerable `GLCache` are skipped).
   - `extracted/mods` — every `.red` archive, unpacked into its own folder.
2. **sprites** — decodes the `CFrame` texture streams (`Mode 0` JPEG + delta
   alpha, `Mode 1` planar delta RGBA) into `public/assets/sprites/**/*.png` and
   writes `data/sprites.json`.
3. **bricks** — parses `*.BrickStyleSheet` into `data/brick_styles.json`.
4. **backgrounds** — parses `*.Background` into `data/backgrounds.json`.
5. **powerups** — parses `*.PowerUp` into `data/powerups.json`.
6. **ships** — parses `*.PlayerShipStyleSheet.txt` into `data/ships.json`.
7. **levels** — parses `*.Quest.txt` and `*.RicochetI` level packs into
   `data/quests.json` plus one `data/levels/<slug>.json` per pack.
8. **audio** — copies `Music/`, `Sounds/` and the TTF fonts, and writes
   `data/audio.json`.
9. **movies** — copies the `Movies/*.swf` intro/outro reels into
   `public/assets/movies/` and writes `data/movies.json`.
10. **misc** — parses the loose `Credits.txt` / `Affiliate.txt` files into
    `data/misc.json`.
11. **scc** — decodes every `vssver2.scc` source-control index into
    `data/scc.json` (see below).

Every remaining Reflexive text format is exposed by a catch-all builder that
parses the document with the shared Reflexive parser and emits it as JSON,
keyed by its path relative to `Resources/`:

| Builder            | Files                        | Output                        |
| :----------------- | :--------------------------- | :---------------------------- |
| `overlays`         | `*.foo`                      | `data/overlays.json`          |
| `particles`        | `*.PGen`                     | `data/particles.json`         |
| `particle-systems` | `*.ParticleSystem.txt`       | `data/particle_systems.json`  |
| `window-skins`     | `*.JWindowSkin`              | `data/window_skins.json`      |
| `achievements`     | `*.Achievement.txt`          | `data/achievements.json`      |
| `mascot`           | `*.Animation.txt`            | `data/mascot_animations.json` |
| `audio-groups`     | `*.Audio.txt`                | `data/audio_groups.json`      |
| `fonts`            | `*.font.txt`                 | `data/fonts.json`             |
| `game-types`       | `*.GameType.txt`             | `data/game_types.json`        |
| `tutorials`        | `*.Tutorial.txt`             | `data/tutorials.json`         |
| `ship-controls`    | `*.ShipControlMethod.txt`    | `data/ship_controls.json`     |
| `ui-options`       | `*.Object.txt`               | `data/ui_options.json`        |
| `textures`         | `*.txt` (`CStandAloneFrame`) | `data/textures.json`          |
| `modules`          | `*.modinfo`, `*.modDB`       | `data/modules.json`           |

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
    "Music Tracks": { "__class__": "CMusicMixerData", "Num Seconds To Switch": 3 }
  }
}
```

`data/levels/<slug>.json` follows the same rule: `rounds` is the raw list of
`CBrickLayout` objects, so every brick, plug-in and note is preserved.

## Validation

After every builder finishes, the CLI cross-checks the generated manifests
against the files on disk and prints a report:

- **Broken references** — every `assets/...` URL in `public/data/**/*.json` that
  does not resolve to an existing file.
- **Orphans** — every file under `public/assets` that is not referenced by any
  manifest, with the total count.
- **Coverage** — every file in `extracted/assets` is matched against the file the
  builders should have produced in `public/assets` (`Cache/*.Frame` →
  `sprites/*.png`, `Music/` → `music/`, `Sounds/` → `sounds/`, `Movies/` →
  `movies/`, `Resources/Fonts/` → `fonts/`). A source file that no builder ever
  emitted is reported by name.
- **Levels** — how many level packs and levels live under `public/data/levels`.
- **Items** — how many entries every JSON manifest in `public/data` registers.

A clean build ends with:

```
Validated 3236 asset reference(s) across 61 JSON file(s).
All asset references resolve to an existing file.
Every file in public/assets is referenced by a manifest.
All 1508 file(s) in extracted/assets were converted into public/assets.
Levels: 38 pack(s), 378 level(s) in data/levels.
Items registered per manifest (23 file(s)):
  achievements.json    28
  audio.json           685
  ...
```

## Output

```
extracted/
  assets/        Contents of data.dat
  game/          Loose game installation files
  mods/          Every .red archive, unpacked

public/assets/
  sprites/       Decoded PNG atlases
  music/         Music tracks
  sounds/        Sound effects
  fonts/         TTF fonts
  movies/        Intro/outro SWF reels

public/data/
  *.json         JSON manifests (sprites, bricks, levels, overlays, ...)
  levels/        One JSON file per level pack
```

Because `extracted/` is only a scratch folder, the build deletes it once every
builder has finished. Pass `--no-clean` (or set `"clean": false` in
`ricochet.config.json`) to keep it around for inspection.

Everything under `public/assets` is derived from your own game installation and
is therefore **copyrighted material that must not be committed or redistributed**.
Both `public/` and `extracted/` are already listed in `.gitignore` — keep it that
way.

## Community guidelines

Be excellent to each other and to the people who made the game and its mods.
Read [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) before opening an issue, a pull
request or a discussion.

## License & legal

The source code of this project is released under the GNU AGPL-3.0 (see
[`LICENSE`](LICENSE)). That license covers **only the code in this repository**.
It does **not** grant you any rights over Ricochet Infinity or its assets.

- This project contains **zero** files from the original game.
- You must own an original copy of Ricochet Infinity to use it.
- Generated assets are for personal use only and must not be distributed.
- Ricochet Infinity and all related assets are trademarks and copyright of their
  respective owners. This project is not affiliated with or endorsed by them.
