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
