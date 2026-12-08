# `src/builders/mods/` — `.red` mod archives

A `.red` file is a plain ZIP archive that the retail game overlays on top of its
own assets. This folder implements the `mods` sub-command.

## Files

| File               | Responsibility                                                                     |
| :----------------- | :--------------------------------------------------------------------------------- |
| `mods.js`          | Pure helpers: `findMods`, `readMod`, `extractMod`, `packMod`, `isZipFile`.         |
| `convert.js`       | `--editable` codec: magic-number detection, Reflexive ⇄ JSON, manifest read/write. |
| `commands/mods.js` | CLI wiring for `mods list`, `extract` and `pack`.                                  |

## Commands

```sh
carom-infinity-builder mods list [dir]        # list .red files + entry counts
carom-infinity-builder mods extract <file>    # unpack a .red into a folder
carom-infinity-builder mods pack <dir>        # repack a folder into a .red
```

## Editable round-trip

`extract --editable` runs every entry through `toEditable()` and writes a
`.carom-mod.json` manifest; `pack` reads that manifest and runs each file back
through `fromEditable()`. The split is deliberate:

- **Detection is by magic number only** (`detectFormat`). Extensions inside a
  `.red` are unreliable, so the name is never trusted.
- **Reflexive documents become JSON** (`reflexive-json`). The manifest records
  whether the source was a compressed container and its version byte, so `pack`
  can rebuild the exact envelope.
- **Everything else is copied verbatim** and only renamed to carry the detected
  extension, so a human can open it with the right tool.
- **No manifest, no conversion.** A folder without `.carom-mod.json` is packed
  verbatim, which keeps `extract` + `pack` a byte-for-byte pass-through.

`test/roundtrip-mods.mjs` enforces that every entry of every retail `.red`
survives `extract --editable` → `pack`. Binaries must match byte-for-byte;
Reflexive documents are compared **after decoding**, because no modern deflate
level reproduces the 2007-era zlib stream bit for bit.

## Notes

- Some retail `.red` files are **0-byte placeholders**; every reader tolerates
  non-ZIP input instead of throwing (`readArchive()` reports `Empty file` and
  `Not a ZIP archive` instead of crashing).
- Packing defaults to `stored` compression so repacked mods stay byte-identical
  to the originals (see [`../zip/AGENTS.md`](../zip/AGENTS.md)).
- The command falls back to the configured game folder (`resolveGameDir()`), so
  `mods list` works with no arguments once `ricochet.config.json` is set.
