# `src/builders/zip/` — dependency-free ZIP

A tiny ZIP implementation, because the project must not pull a ZIP dependency
just to read `data.dat` and write `.red` mods / the production archive.

## Files

| File            | Responsibility                                                             |
| :-------------- | :------------------------------------------------------------------------- |
| `zip.js`        | **Reader.** `listZipEntries()`, `readZipEntry()`, `restoreZipSignature()`. |
| `zip-writer.js` | **Writer.** `createZip(inputs, { compression, mtime })`.                   |
| `archive.js`    | High-level `zipDirectory(sourceDir, targetFile)` used by the build.        |

## The patched signature

`data.dat` is a normal ZIP whose End Of Central Directory signature was patched
from `PK\x05\x06` to `RE\x05\x06`. **Always** call `restoreZipSignature()`
before `listZipEntries()` on a raw game archive.

`listZipEntries()` also supports ZIP archives appended after a prefix (a stub,
executable or another archive): the EOCD is used to calculate the archive
offset and every local-header offset is rebased automatically.

## Writer defaults

- `compression: 'stored'` by default — the retail `.red` mods are stored, and
  mirroring that keeps repacked mods byte-identical.
- `deflate` is available for the production `r-dump.dat` (see
  `finalizeProduction()` in `../index.js`).
- Timestamps default to the DOS epoch (`1980-01-01`) so output is reproducible.

## Golden rules

- No `node:zlib` streaming assumptions beyond `inflateRawSync`/`deflateRawSync`.
- Never follow paths outside the target directory (see `assertSafeEntry()` in
  `../utils/extract.js`).
- Keep the reader tolerant: some `.red` files are 0-byte placeholders.
