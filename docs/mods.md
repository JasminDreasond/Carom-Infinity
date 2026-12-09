# Managing mods

`.red` files are plain ZIP archives that the game overlays on top of its own
assets. The CLI can list, unpack and repack them.

> Mod handling lives **only** in this command. `npm run build` no longer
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
| :------------------- | :----------------------------------------------------- |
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

| Entry in the archive | File on disk               |
| :------------------- | :------------------------- |
| `Levels/Intro.Sequence` | `Levels/Intro.Sequence.json` |
| `Sounds/Blip.ogg`    | `Sounds/Blip.ogg` (verbatim) |

Packing is the exact opposite: a `*.json` file becomes the entry named after it
without the suffix, and everything else is copied verbatim. **There is no
manifest** — the file name carries all the information, so a mod is a plain
folder you can move around, diff and commit.

### Which envelope is used on the way back?

Reflexive documents come in two flavours, and the extension picks the one the
game expects:

| Extension            | Written back as                  |
| :------------------- | :------------------------------- |
| `.Sequence`          | Compressed container (zlib)      |
| Anything else        | Plain text                       |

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
