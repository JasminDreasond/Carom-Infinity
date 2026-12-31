# `src/builders/mods/` — `.red` mod archives

A `.red` file is a plain ZIP archive that the retail game overlays on top of its
own assets. This folder implements the `mods` sub-command.

## Files

| File               | Responsibility                                                                      |
| :----------------- | :---------------------------------------------------------------------------------- |
| `mods.js`          | Pure helpers: `findMods`, `readMod`, `extractMod`, `packMod`, `isZipFile`.          |
| `convert.js`       | `--editable` codec: Reflexive ⇄ JSON, name ⇄ entry mapping.                         |
| `overlay.js`       | Runtime overlay: maps retail `.red` paths to the dump's `data/**` and `assets/**`.  |
| `typecheck.js`     | `MOD_TYPES` (suffix -> interface) and `checkModTypes()` / `validateModDirectory()`. |
| `commands/mods.js` | CLI wiring for `mods list`, `extract`, `pack` and `check`.                          |

## Commands

```sh
carom-infinity-builder mods list [dir]        # list .red files + entry counts
carom-infinity-builder mods extract <file>    # unpack a .red into a folder
carom-infinity-builder mods pack <dir>        # repack a folder into a .red
carom-infinity-builder mods check <file...>   # type-check the documents of .red files
```

## Type checking a mod

`mods check` (and `mods pack`, before it writes anything) runs every Reflexive
document through the same engine the build uses
([`../utils/typecheck.js`](../utils/typecheck.js)), so a mod and a `dump/data`
entry are validated the same way:

1. the archive is unpacked with `--editable` into a throw-away folder;
2. every `*.json` is coerced with `coerceTree()` (a mod is stored as text, so
   `12` is still `"12"`);
3. `MOD_TYPES` maps the original extension to the interface that describes it
   (the longest suffix wins, so `.achievement.txt` beats `.txt`);
4. `checkTypes()` writes one `.ts` module per interface and runs `tsc`.

The generated modules live in the OS temp dir and are deleted afterwards, so a
check never writes inside the mod folder or the project.

## Editable round-trip

`extract --editable` runs every entry through `toEditable()`; `pack` runs every
`*.json` file back through `fromEditable()`. **There is no manifest** — the file
name is the whole contract:

- **The `.json` suffix is appended to the original name**, so
  `Levels/Intro.Sequence` becomes `Levels/Intro.Sequence.json`. Packing strips
  the suffix again, which is how the entry name is recovered.
- **The extension picks the envelope.** `COMPRESSED_EXTENSIONS` lists the
  extensions stored in the 9-byte + zlib container (only `.Sequence` in the
  retail data); everything else is written back as plain text.
- **Everything that is not a Reflexive document is copied verbatim**, so
  binaries keep their bytes and their names.
- **The conversion must be provably lossless.** `toEditable()` re-serialises the
  document and falls back to a verbatim copy when the text does not survive the
  trip, so an archive the parser cannot represent is never corrupted.
- **A `.Sequence` is several containers, not one.** The `CSequence` document is
  followed by one container per frame payload, concatenated back to back. Only
  the first one is text; the rest are opaque and are carried verbatim in the
  reserved `__containers__` key (base64) so `pack` can append them again. Use
  `splitReflexiveContainers()` from `../utils/reflexive-container.js` — reading
  only the first container silently truncates the animation to one frame.

`test/roundtrip-mods.mjs` enforces that every entry of every retail `.red`
survives `extract --editable` → `pack`. Binaries must match byte-for-byte;
Reflexive documents are compared **after decoding**, because no modern deflate
level reproduces the 2007-era zlib stream bit for bit. Entries are matched by
name, not by position: the archive is a name-keyed overlay, so ZIP entry order
is not part of the contract.

## Runtime mods

The client reads `.red` archives at runtime through
[`src/api/Mods.js`](../../api/Mods.js) and
[`src/web/utils/mods.ts`](../../web/utils/mods.ts): entries are validated and
loaded into memory, never extracted over the game, and can override JSON
documents or add menu music. The original main menu UI (`Interface/**`) is
owned by the client for widescreen/ultrawide support and is ignored when a mod
is read; ships, balls and the remaining manifests keep working. The supported
menu customisation API is `UI/menu.json` (see
[`src/api/ModUi.js`](../../api/ModUi.js) and `docs/mods.md`). Any change to the
archive format, entry names or manifest shape must keep that path, the Mods tab
and Safe mode working. If a task changes the official UI, update the
`ModUi` / `UI/menu.json` contract in the same change so the two sides never
drift apart. The sandbox rules (path traversal, entry/size limits, no
disk writes) apply to both the CLI and the client.

## Notes

- Some retail `.red` files are **0-byte placeholders**; every reader tolerates
  non-ZIP input instead of throwing (`readArchive()` reports `Empty file` and
  `Not a zip archive` instead of crashing).
- Packing defaults to `stored` compression so repacked mods stay byte-identical
  to the originals (see [`../zip/AGENTS.md`](../zip/AGENTS.md)).
- The command falls back to the configured game folder (`resolveGameDir()`), so
  `mods list` works with no arguments once `ricochet.config.json` is set.
