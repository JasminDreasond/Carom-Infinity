# Mods

`.red` files are plain ZIP archives that the game overlays on top of its own
assets. The client reads them into memory at boot and never changes the
original archive; the same folder also ships a CLI to list, unpack, validate
and repack them.

- [How mods work in the game](#how-mods-work-in-the-game)
- [Where mods live](#where-mods-live)
- [Managing mods in the client](#managing-mods-in-the-client)
- [Safe mode](#safe-mode)
- [How a `.red` is loaded](#how-a-red-is-loaded)
- [Sandbox and limits](#sandbox-and-limits)
- [Adding menu music with a mod](#adding-menu-music-with-a-mod)
- [Adding or translating texts with a mod](#adding-or-translating-texts-with-a-mod)
- [Creating a mod](#creating-a-mod)
- [CLI reference](#cli-reference)
- [Editable extraction](#editable-extraction)
- [Checking a mod against `src/types`](#checking-a-mod-against-srctypes)
- [Troubleshooting](#troubleshooting)

## How mods work in the game

A `.red` mod is an **overlay**. The game keeps using the dump/archive it
already opened and overlays the files of every enabled mod on top of it, in
memory, while the game boots:

1. The client lists the `.red` files in the mods folder and skips the ones
   disabled by the player (and every mod when safe mode is on).
2. Each archive is validated and unpacked **into memory**. Nothing is written
   next to the game and the original `.red` stays untouched.
3. JSON and Reflexive documents are converted to the same JSON structure the
   builder produces for `dump/data/`.
4. The parsed documents and files are merged into the dump. When both the dump
   and a mod provide a JSON document, objects are merged recursively: a mod can
   add a new key or replace an existing one without rewriting the whole file.
   Arrays and scalar values are replaced by the mod.
5. The rest of the game only sees a normal `Source`/`Dump`/`Game`: it reads
   the modded data exactly as if it had always been part of the dump.

This means a mod can:

- add a new level, ship, ball, power-up or any other document the game reads
  from `dump/data/`;
- replace an existing document or asset (sprites, sounds, music, videos, …);
- add or override menu music (see
  [Adding menu music with a mod](#adding-menu-music-with-a-mod));
- add or translate any TinyI18 text (see
  [Adding or translating texts with a mod](#adding-or-translating-texts-with-a-mod));
- ship several of the above in the same archive.

The **main menu interface is owned by the client** and is not moddable. The
client is being updated for widescreen/ultrawide with a different UI API, so
entries under `Interface/`, `Resources/Interface/`, `Cache/Interface/` and
`Cache/Resources/Interface/` are ignored when a `.red` is read. Ships and
balls (for example `Resources/Player Ship/**`, `Resources/Power Ups/**`,
`Resources/Ball/**` and `Cache/Resources/Addon/**`) are unaffected and keep
showing up in **Select Ship / Ball**.

To customise the new responsive menu, use the dedicated
[`UI/` API](#theming-the-main-menu) instead.

If two mods touch the same file, the last one in load order wins. Load order
is alphabetical by file name; the Mods tab shows the same order.

The implementation lives in [`src/api/Mods.js`](../src/api/Mods.js) (archive
reading and the in-memory overlay) and [`src/web/utils/mods.ts`](../src/web/utils/mods.ts)
(storage, upload/delete/toggle and the mods folder).

## Where mods live

| Platform       | Location                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------- |
| Desktop window | `%APPDATA%\com.jasmindreasond.carom-infinity\mods` on Windows (`appConfigDir()/mods` on every OS) |
| Browser tab    | OPFS `/mods` (origin private file system)                                                         |

On the desktop you can also copy `.red` files directly into that folder and
reopen the game. In a browser tab use the **Mods** tab of the Options dialog:
the browser cannot read arbitrary folders, so uploads go to OPFS.

## Managing mods in the client

Open **Options → Mods**:

- **Open mods folder** (desktop window) — opens the mods folder directly in the
  system file manager.
- **Upload mods** — pick one or more `.red` files. Each archive is validated
  before it is stored, so a broken file is rejected immediately.
- **Enable / disable** — toggles a mod without deleting it. Disabled mods stay
  on disk and can be re-enabled later.
- **Delete** — removes the `.red` file and forgets its disabled state.
- **Load order** — drag a mod by its `☰` handle or use the ↑ / ↓ buttons to
  choose the order mods are loaded. The list is applied from top to bottom, so
  the mod lower in the list wins when two mods change the same file.

Every change shows a warning that **the game restarts when you close the
Options dialog** to apply the new mod list. This is intentional: the dump is
read once at boot, so the client reloads itself after you press **Back** (or
press Escape) to load the new list. The list itself updates in place while you
edit it, so the dialog does not jump back to the top.

The selected state is stored in `save/settings.json` (`disabledMods`), the load
order in `modOrder`, while the `.red` files themselves are never modified.

In **Options → Main Menu**, **Shuffle menu music** has a playlist section where
you can choose exactly which tracks (including tracks added by mods) the
shuffle is allowed to pick.

## Safe mode

If a mod breaks the game and it can no longer start, the error screen has a
**Start in safe mode** button. Safe mode:

- skips every mod, including enabled ones;
- keeps the rest of the game and the save files untouched;
- shows a notice in **Options → Mods** with a button to leave safe mode and
  restart normally.

Safe mode is intentionally independent of the game settings, so a corrupt
settings document cannot lock you out of the recovery path.

## How a `.red` is loaded

The loader in [`src/api/Mods.js`](../src/api/Mods.js) is deliberately small
and has no Node-only dependency:

1. Read the archive bytes and list the ZIP central directory.
2. Validate every entry name and the archive limits **before** reading its
   contents.
3. Decompress each entry into a `Uint8Array` in memory.
4. Try to parse the entry as JSON or as a Reflexive document
   (`decodeReflexiveBuffer` + `tryDecodeDocument`). If it is a document, keep
   the parsed object for merging; otherwise keep the raw bytes.
5. Translate the retail paths of the archive into the virtual files of the
   dump (`src/builders/mods/overlay.js`):
   - `Cache/Resources/**/*.Sequence` and `.Frame` are decoded to PNG and the
     matching `data/sprites/**.json` document is generated;
   - `Resources/Brick Style Sheets/**`, `Resources/Power Ups/**`,
     `Resources/Environments/**`, `Resources/Fonts/**` and the other Reflexive
     documents are wrapped in the same envelope the builder writes
     (`{ key, class, path, data }` when needed);
   - the main menu interface (`Interface/**`) is skipped: the client owns that
     UI and uses a different responsive API;
   - `Music/**` and `Sounds/**` are added to the audio manifest;
   - `Movies/**` is exposed as an intro movie replacement.
6. Build a `ModOverlay` and wrap the base source in a `ModdedSource`, which
   merges JSON documents and serves mod files before the dump.

The original `.red` is never extracted over the installation, and the game
never writes back to it. The CLI commands below use the same archive helpers,
so a mod that passes `mods check` is read the same way by the client.

## Sandbox and limits

Reading a mod is treated as untrusted input:

- paths are normalized to `/`; absolute paths, drive letters, null bytes and
  `..` segments are rejected;
- an archive may contain at most **4096** entries;
- a single entry may expand to at most **64 MiB**;
- an archive may expand to at most **256 MiB** in total;
- decompression happens in memory only — nothing is written to disk;
- a malformed or unreadable mod is skipped (and logged) instead of preventing
  the game from starting.

## Adding menu music with a mod

A mod can add tracks to **Options → Main Menu → Theme music** (including the
shuffle option). Add a `mod.json` at the root of the archive:

```json
{
  "name": "My Soundtrack",
  "menuMusic": [
    {
      "title": "Menu Theme (Remix)",
      "file": "Music/Menu Remix.ogg"
    }
  ]
}
```

Then include the audio file in the archive:

```text
MySoundtrack.red
├── mod.json
└── Music/
    └── Menu Remix.ogg
```

- `file` is relative to the root of the archive.
- Supported extensions: `.ogg`, `.mp3`, `.wav`, `.m4a`, `.flac` and `.opus`.
- If `mod.json` is omitted, every audio file under `Music/` is registered
  automatically using its file name as the title.
- The track is labelled `Title (Mod Name)` in the theme picker, and the
  player's selection is stored like any built-in theme.

## Adding or translating texts with a mod

Any mod can add or override TinyI18 values by shipping JSON files under
`i18n/<locale>.json`:

```text
PortugueseTranslation.red
└── i18n/
    ├── en.json
    └── pt-BR.json
```

```json
{
  "settings.title": "Opções",
  "dump.achievement.Brick%20Shooter.name": "Atirador de Tijolos",
  "dump.achievement.Brick%20Shooter.description": "Atire em 100 tijolos com laser ou míssil."
}
```

- The file name is the locale code: `en.json`, `pt-BR.json`, `es.json`, and so
  on. Locale matching is case-insensitive and accepts `_` or `-`.
- Keys are the same keys used by the client (`settings.*`, `menu.*`, `dump.*`,
  …). Nested JSON objects are also accepted and flattened by TinyI18.
- English (`en.json`) is the fallback. If a language does not define a key,
  the English value is used.
- This is the supported way to create fan translations, translate a mod that
  adds new `dump.*` keys, or override a single line without touching the
  original `.red`.
- When several mods provide the same locale, they are merged in load order and
  the last mod wins. Objects are merged recursively; strings and arrays are
  replaced.
- Only English and the currently selected language are loaded into TinyI18.
  Switching the language unloads the previous one and applies the mod
  dictionaries for the new language automatically.
- The files are read through the same sandboxed in-memory overlay as the rest
  of the `.red`: path validation, entry limits and Safe mode still apply.

## Theming the main menu

Our client exposes a small, versioned API for the responsive main menu. It is
separate from the original game's `Resources/Interface/**` files, which are
ignored for mods. Add `UI/menu.json` to a `.red`:

```text
MyTheme.red
└── UI/
    ├── menu.json
    ├── background.png
    └── frame.png
```

```json
{
  "version": 1,
  "background": "background.png",
  "frame": "frame.png",
  "font": "Fonts/InfinityMainMenu",
  "variables": {
    "--menu-accent": "#7fe9ff",
    "--menu-panel": "rgba(8, 32, 46, 0.9)",
    "--menu-panel-border": "rgba(98, 219, 255, 0.42)",
    "--menu-text": "#e9fbff",
    "--menu-muted": "rgba(233, 251, 255, 0.72)"
  },
  "layout": {
    "ships": [
      {
        "id": "S_00",
        "option": "Player Ship/Selectable Player Ships/Lightning",
        "x": 120,
        "y": 90,
        "width": 34,
        "height": 34
      }
    ],
    "balls": [{ "option": "Ball/Selectable Player Balls/Ball", "x": 360, "y": 430 }],
    "shipPreview": { "x": 400, "y": 280, "width": 180, "height": 120 },
    "ballPreview": { "x": 400, "y": 360 },
    "buttons": {
      "Continue": { "x": 320, "y": 440, "width": 160, "height": 32, "label": "Jogar" }
    }
  }
}
```

- `version` must be `1`.
- `background` and `frame` are images relative to `UI/` (PNG, JPEG, WebP, GIF,
  AVIF or SVG).
- `font` is a `CFont` key from the dump, for example
  `Fonts/InfinityMainMenu`.
- `variables` maps CSS custom properties declared in
  [`src/web/sass/_variables.scss`](../src/web/sass/_variables.scss) to CSS
  colours. It is the supported way to theme the client: any colour control
  must point at those variables instead of hardcoding a separate palette.
- `colors` is a legacy shorthand for the five `--menu-*` tokens (`accent`,
  `panel`, `panelBorder`, `text` and `muted`).
- `layout` is optional and gives mods the same freedom as the original menu
  layout. All coordinates are in the original `800x600` frame:
  - `ships` and `balls` replace the slots read from the dump when present.
    Each entry accepts `option` (the ship/ball path or name), `id`, `x`, `y`,
    `width`, `height`, `hidden`, `opacity`, `title`, `toolTip` and
    `sizeAutomatically`. Use an empty array to hide every slot or omit entries
    to remove them.
  - `shipPreview` and `ballPreview` accept `x`, `y`, `width`, `height`,
    `hidden`, `opacity`, `rotate` and `scale`.
  - `buttons` overrides existing buttons by id (`Continue`, `Stop`, `select`,
    `multiplayer`, `options`, …) with `x`, `y`, `width`, `height`, `hidden`,
    `opacity`, `label` and `toolTip`.
  - Every layout field is optional; omitted fields keep the dump/default
    value. Invalid values are ignored individually.
- Every field is optional. Unknown fields and unsupported versions are ignored
  so the manifest can grow without breaking older clients.
- `UI/` is merged in load order: if two mods provide `UI/menu.json`, the last
  one in the load order wins. Missing images or invalid values are ignored
  individually.

The client exposes the parsed theme through `Game#modUi()` (see
[`src/api/ModUi.js`](../src/api/ModUi.js)).

The Play Game flow (quest picker, planet picker, universal level picker,
resume dialog and the community level catalog) uses the same `--menu-*` and
`--color-*` tokens from `_variables.scss`, so a theme that overrides those
variables also themes every screen reached from **Play Game**.

## Replacing the intro movie

The retail game stores its opening reel as `Movies/REFLEXIVE.swf`; the dump
ships the converted version as `assets/movies/REFLEXIVE.mp4`. Both spellings
are treated as the same file, so a mod can ship either:

- `Movies/REFLEXIVE.mp4` (or `.webm`, `.ogv`, `.m4v`, `.mov`) replaces the
  intro with a browser-playable video;
- `Movies/REFLEXIVE.swf` is recognized as a legacy intro replacement. Since a
  webview cannot decode Flash, overriding the intro SWF — including tiny
  "skip intro" mods such as `Skip_Reflexive_intro_video.red` — skips the
  original intro instead of playing the old one;
- a mod may also add a different movie under `Movies/`; files whose name
  matches `intro`, `opening`, `reflexive`, `startup`, `splash` or `logo` are
  preferred when choosing the new intro.

The mod's video always wins over the dump's original intro.

## Creating a mod

A minimal workflow is:

```sh
# 1. Start from a folder (or extract an existing mod).
npx carom-infinity-builder mods extract MyMod.red -o MyMod --editable

# 2. Edit the files. Every Reflexive document is JSON with the original
#    extension preserved (for example Levels/Intro.Sequence.json).

# 3. Validate and repack.
npx carom-infinity-builder mods check MyMod.red
npx carom-infinity-builder mods pack MyMod -o MyMod.red --force
```

Drop the resulting `.red` into the mods folder (or upload it from **Options →
Mods**) and restart the game.

## CLI reference

> The CLI is the only thing that needs the builder. `npm run build` no longer
> unpacks `.red` files into `extracted/mods`; use the commands below instead.

- [Builder reference](build.md) — installation, CLI options and pipeline.
- [Back to the README](../README.md)

```sh
# List every mod in a folder, with file counts and sizes.
npx carom-infinity-builder mods list "/path/to/game"

# Unpack a mod so you can edit it (`--editable` turns Reflexive
# documents into JSON and gives binaries their real extension).
npx carom-infinity-builder mods extract MyMod.red -o MyMod --editable

# Repack it once you are done.
npx carom-infinity-builder mods pack MyMod -o MyMod.red --force
```

| Command                | Description                                                                                            |
| :--------------------- | :----------------------------------------------------------------------------------------------------- |
| `mods list [dir]`      | List the `.red` files in a folder. Defaults to the configured game folder, then the current directory. |
| `mods extract <file>`  | Unpack a `.red` into a folder.                                                                         |
| `mods pack <dir>`      | Pack a folder into a `.red`.                                                                           |
| `mods check <path...>` | Type-check the documents of one or more `.red` files against `src/types/`.                             |

| Option               | Description                                            |
| :------------------- | ------------------------------------------------------ |
| `-o`, `--out <path>` | Output file or directory.                              |
| `--compression <m>`  | `stored` (default, matches retail) or `deflate`.       |
| `--editable`         | Convert every entry to an editable format (see below). |
| `--force`            | Overwrite the output when it already exists.           |
| `--json`             | Print machine-readable JSON (`mods list` only).        |

## Editable extraction

Passing `--editable` to `mods extract` makes the archive human-editable:

```sh
npx carom-infinity-builder mods extract MyMod.red -o MyMod --editable
# ...edit MyMod/Levels/Intro.Sequence.json...
npx carom-infinity-builder mods pack MyMod -o MyMod.red --force
```

Every Reflexive document is written as JSON, and the original name is kept as
part of the file name — the `.json` suffix is simply appended to it:

| Entry in the archive    | File on disk                 |
| :---------------------- | :--------------------------- |
| `Levels/Intro.Sequence` | `Levels/Intro.Sequence.json` |
| `Sounds/Blip.ogg`       | `Sounds/Blip.ogg` (verbatim) |

Packing is the exact opposite: a `*.json` file becomes the entry named after it
without the suffix, and everything else is copied verbatim. **There is no
manifest** — the file name carries all the information, so a mod is a plain
folder you can move around, diff and commit.

### Which envelope is used on the way back?

Reflexive documents come in two flavours, and the extension picks the one the
game expects:

| Extension     | Written back as             |
| :------------ | --------------------------- |
| `.Sequence`   | Compressed container (zlib) |
| Anything else | Plain text                  |

This matches the retail data, where every `.Sequence` is a compressed container
and every other document is plain text. See `COMPRESSED_EXTENSIONS` in
[`src/builders/mods/convert.js`](../src/builders/mods/convert.js) to add a new
one.

### Multi-container files (`.Sequence`)

A `.Sequence` is **not** a single container. The `CSequence` document is
followed by one container per frame payload (the actual pixels), all
concatenated back to back:

```
[ header + zlib: CSequence text ][ header + zlib: frame data ][ ... ]
```

Only the first container is text. The remaining ones are opaque and are carried
verbatim in a reserved `__containers__` key (base64), which is stripped again on
pack:

```json
{
  "__class__": "CSequence",
  "Frames Per Second": "15",
  "__containers__": ["eJzs...", "eJzs..."]
}
```

Dropping that key would silently truncate the animation to its first frame, so
never delete it by hand. Files with a single container never get the key.

If a document cannot be represented as JSON without losing information (the
shared parser drops whitespace-only lines, for example), it is copied verbatim
instead, so `extract --editable` never corrupts an archive it does not
understand.

Without `--editable`, `extract` and `pack` are byte-for-byte pass-throughs.

## Checking a mod against `src/types`

`mods check` unpacks each archive with the same `--editable` pipeline and runs
the result through `tsc`, so a mod that drifts away from the interfaces in
[`src/types/`](../src/types/AGENTS.md) fails before it reaches the game.

```sh
# One file, several files or a whole folder (walked recursively).
npx carom-infinity-builder mods check MyMod.red
npx carom-infinity-builder mods check Mods/*.red
npx carom-infinity-builder mods check "/path/to/game"
```

A mod is stored as text, so `12` is still the string `"12"`. The command runs
the same `coerceTree()` the builders use before checking, which is what makes a
mod and a `dump/data` entry directly comparable.

The report lists how many documents of each interface were validated:

```
  Background         8
  BrickStyle         250
  FrameOverlay       1
  ParticleGenerator  1
  PowerUp            50
  ReflexiveObject    789
✔ 1 mod(s), 1099 document(s) match src/types.
```

The command exits with a non-zero status as soon as one document fails, so it
can gate a release in CI.

## Troubleshooting

| Symptom                                        | What to check                                                                                                                                           |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The game starts, but the mod has no effect     | Confirm the mod is enabled in **Options → Mods**, then close the dialog so the client restarts. Check the console for `mods: skipping <file>` messages. |
| The game does not start after installing a mod | Open the error screen and click **Start in safe mode**, then disable or delete the broken mod in **Options → Mods** and restart.                        |
| A menu track from a mod is missing             | Confirm the file is under `Music/` or listed in `mod.json` and uses a supported audio extension. Run `mods check` on the archive.                       |
| Changes to a `.red` are not applied            | The client reloads after closing Options, not immediately; make sure the reload finished. The original `.red` is never modified in place.               |
