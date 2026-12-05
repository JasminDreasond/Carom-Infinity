# Carom-Infinity

Asset & level compiler for **Ricochet Infinity**. It reads a retail game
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
node src/index.js --game "/path/to/game"
```

Or copy `ricochet.config.example.json` to `ricochet.config.json` and set `game`
once, then just run `npm run build`.

### Options

| Flag | Description |
| :--- | :--- |
| `--game <path>` | Game install folder (contains `data.dat`). |
| `--extracted <path>` | Where to unpack `data.dat` (default: `extracted`). |
| `--assets <path>` | Use a pre-extracted `assets` folder, skipping `data.dat`. |
| `--out <path>` | Output directory (default: `public/assets`). |
| `--root <path>` | Project root (default: current working directory). |
| `--only <list>` | Comma-separated builders to run. Default: all. |
| `--force` | Re-extract `data.dat` even when a cache exists. |
| `--list` | Print the available builder names and exit. |
| `-h`, `--help` | Show help. |

Environment variables `RI_ROOT`, `RI_GAME`, `RI_EXTRACTED`, `RI_ASSETS` and
`RI_OUT` are honoured. Precedence is CLI > environment > `ricochet.config.json`
> defaults.

## Pipeline

1. **extract** — repairs the patched ZIP End Of Central Directory signature in
   `data.dat` and unpacks it to `extracted/assets` (cached; use `--force` to
   redo it).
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

## Output

```
public/assets/
  data/          JSON manifests (sprites, bricks, levels, ...)
  sprites/       Decoded PNG atlases
  music/         Music tracks
  sounds/        Sound effects
  fonts/         TTF fonts
```

Everything under `public/assets` is derived from your own game installation and
is therefore **copyrighted material that must not be committed or redistributed**.
Both `public/` and `extracted/` are already listed in `.gitignore` — keep it that
way.

## License & legal

The source code of this project is released under the GNU AGPL-3.0 (see
[`LICENSE`](LICENSE)). That license covers **only the code in this repository**.
It does **not** grant you any rights over Ricochet Infinity or its assets.

- This project contains **zero** files from the original game.
- You must own an original copy of Ricochet Infinity to use it.
- Generated assets are for personal use only and must not be distributed.
- Ricochet Infinity and all related assets are trademarks and copyright of their
  respective owners. This project is not affiliated with or endorsed by them.
