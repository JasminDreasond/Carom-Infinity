# `src/builders/mods/` — `.red` mod archives

A `.red` file is a plain ZIP archive that the retail game overlays on top of its
own assets. This folder implements the `mods` sub-command.

## Files

| File               | Responsibility                                                             |
| :----------------- | :------------------------------------------------------------------------- |
| `mods.js`          | Pure helpers: `findMods`, `readMod`, `extractMod`, `packMod`, `isZipFile`. |
| `commands/mods.js` | CLI wiring for `mods list                                                  | extract | pack`. |

## Commands

```sh
carom-infinity-builder mods list [dir]        # list .red files + entry counts
carom-infinity-builder mods extract <file>    # unpack a .red into a folder
carom-infinity-builder mods pack <dir>        # repack a folder into a .red
```

## Notes

- Some retail `.red` files are **0-byte placeholders**; every reader tolerates
  non-ZIP input instead of throwing (`isZipFile()` guards the fast path).
- Packing defaults to `stored` compression so repacked mods stay byte-identical
  to the originals (see [`../zip/AGENTS.md`](../zip/AGENTS.md)).
- The command falls back to the configured game folder (`resolveGameDir()`), so
  `mods list` works with no arguments once `ricochet.config.json` is set.
