# `src/builders/utils/` — binary codecs & helpers

This is the most sensitive folder in the project. Nothing here writes to the
console or calls `process.exit`, and the codecs are covered by the round-trip
suite in `test/`. The `extract`/`tree`/`validate` helpers are the only modules
that touch the filesystem; the codecs themselves are pure.

## The Reflexive text format

Ricochet Infinity stores almost everything as a hierarchical `Key=Value` text:

```
CClassName
{
    Key=Value
    Child=SubClass
    {
        Nested=1
    }
}
```

- [`reflexive.js`](reflexive.js) — `parseReflexiveObjectText()` and
  `stringifyReflexiveObjectText()` are exact inverses. They preserve key order,
  casing, trailing whitespace and opaque `N bytes of binary in ASCII esc`
  blocks. **Do not trim values** — a trailing space is significant.
- [`reflexive-container.js`](reflexive-container.js) — the 9-byte header
  (`u8 version`, `u32 compressed`, `u32 uncompressed`) + zlib stream shared by
  `Stats.dat`, `.RicochetI`, `.Ricochet` and `.RicochetLW`.
- [`coerce.js`](coerce.js) — the **only** place allowed to turn strings into
  numbers. `coerceTree()` is lossy on purpose (e.g. `290.000000,215.000000` →
  `[290, 215]`), so the lossless CLIs pass `{ coerce: false }`.
- [`ricochet.js`](ricochet.js) — codec for level files. `ricochetToJson()`
  accepts `{ coerce }`; the `ricochet` command disables it.
- [`stats.js`](stats.js) — codec for `Stats.dat`. Same `{ coerce }` switch.
- [`scc.js`](scc.js) — parser for `vssver2.scc` source-control indexes.
- [`extract.js`](extract.js) — unpacks `data.dat`, copies the game folder and
  unpacks `.red` mods into `extracted/`.
- [`tree.js`](tree.js) — turns a manifest `Record<key, value>` into one JSON
  file per entry, mirroring the key as a path.
- [`validate.js`](validate.js) — cross-checks manifests against `dump/assets`
  and prints the validation report.
- [`fs-utils.js`](fs-utils.js) — `walkFiles`, `fileExists`, `toPosixRelative`,
  `stripExtension`.

## The `coerce` contract

```js
ricochetToJson(buffer, label); // coerced (build pipeline)
ricochetToJson(buffer, label, { coerce: false }); // lossless (CLI round-trip)
```

- **Build pipeline** wants typed values → leave `coerce` on.
- **`ricochet` / `stats` CLIs** must reproduce the source bytes → pass
  `{ coerce: false }`.

## Binary blocks

A value like `Compressed Thumbnail=4806 bytes of binary in ASCII esc` is
followed by a `{ ... }` block that must be preserved verbatim. The parser stores
it as `{ __class__: '<n> bytes of binary in ASCII esc', __binary__: string[] }`
and `coerceTree()` leaves it untouched. `0 bytes of binary in ASCII esc` has
**no** block — handle that case.

## Golden rules

- **Never break the round-trip.** After any change run `npm test`; it decodes
  and re-encodes every level file (byte-identical) and the player profile
  (content-identical).
- **No I/O in the codecs.** `reflexive*.js`, `coerce.js`, `ricochet.js` and
  `stats.js` take/return Buffers and strings only.
- **Preserve order.** Never sort object keys; the game relies on file order.
- **Keep the `{ coerce }` switch.** It is the difference between a lossy build
  tree and a lossless CLI.

## Testing a codec change

```sh
npm test                              # full suite
node test/roundtrip-ricochet.mjs      # just the level files
node test/roundtrip-stats.mjs         # just the profile
```
