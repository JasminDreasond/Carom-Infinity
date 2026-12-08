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

| Command               | Description                                                                                            |
| :-------------------- | :----------------------------------------------------------------------------------------------------- |
| `mods list [dir]`     | List the `.red` files in a folder. Defaults to the configured game folder, then the current directory. |
| `mods extract <file>` | Unpack a `.red` into a folder.                                                                         |
| `mods pack <dir>`     | Pack a folder into a `.red`.                                                                           |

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
# ...edit MyMod/Levels/*.json...
npx carom-infinity-builder mods pack MyMod -o MyMod.red --force
```

Every entry is converted according to its **magic number**, never its name:

| Detected           | Extracted as        | Restored as                 |
| :----------------- | :------------------ | :-------------------------- |
| Reflexive document | `<name>.json`       | Original text, recompressed |
| PNG/JPEG/OGG/...   | `<name>.<ext>`      | Original bytes              |
| Anything else      | `<name>` (verbatim) | Original bytes              |

A `.carom-mod.json` manifest is written next to the files. It records the
original entry name, the on-disk path and how each file was encoded, so
`mods pack` can rebuild the archive the game expects. The manifest is what makes
the round-trip lossless: `pack` restores the Reflexive documents (recompressing
them into the original container) and renames the binaries back to their real
entry names.

Without `--editable`, `extract` and `pack` are byte-for-byte pass-throughs and
no manifest is written.
