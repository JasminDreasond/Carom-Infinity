# `src/builders/utils/` — binary codecs & helpers

This is the most sensitive folder in the project. Nothing here writes to the
console or calls `process.exit`, and the codecs are covered by the round-trip
suite in `test/`. `extract`, `tree`, `validate`, `dump-guard` and `fs-utils`
are the only modules that touch the filesystem; the codecs themselves are pure.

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
  **Nothing outside [`document.js`](document.js) may call them**: see below.
- [`schema.js`](schema.js) — the runtime mirror of `src/types/`. `validateDocument()`
  and `assertDocument()` check the class vocabulary, the `Item Count` of every
  list, the arity of the fixed-size numeric fields and the fields every brick
  must carry — everything `tsc` cannot see because `resolveJsonModule` widens
  JSON string literals to `string`.
- [`document.js`](document.js) — `decodeDocument()` / `encodeDocument()`, the
  only gateway to the format. Both validate, so an invalid document can neither
  reach a builder nor be written back. `test/schema.mjs` fails when a new file
  reaches for `reflexive.js` directly.
- [`reflexive-container.js`](reflexive-container.js) — the 9-byte header
  (`u8 version`, `u32 compressed`, `u32 uncompressed`) + zlib stream shared by
  `Stats.dat`, `.RicochetI`, `.Ricochet` and `.RicochetLW`.
- [`coerce.js`](coerce.js) — the **only** place allowed to turn strings into
  numbers. `coerceTree()` is lossy on purpose (e.g. `290.000000,215.000000` →
  `[290, 215]`), so the lossless CLIs pass `{ coerce: false }`.
- [`ricochet.js`](ricochet.js) — codec for level files. `ricochetToJson()`
  accepts `{ coerce }`; the `ricochet` command disables it.
- [`thumbnail.js`](thumbnail.js) — encodes and decodes the `Compressed
  Thumbnail` binary block of a level pack (the `ASCII esc` format), detects
  image MIME types from magic numbers and reads a round's thumbnail
  (`thumbnailFromRound`). It is shared by the catalog, the level picker and the
  `levels` command.
- [`stats.js`](stats.js) — codec for `Stats.dat`. Same `{ coerce }` switch.
- [`levelsets.js`](levelsets.js) — codec for `Levelsets.dat`, the level set
  cache. Same `{ coerce }` switch.
- [`scc.js`](scc.js) — parser for `vssver2.scc` source-control indexes.
- [`extract.js`](extract.js) — unpacks `data.dat` into `extracted/assets` and
  copies the loose game files the CLIs read (`Rounds/`, `Stats.dat`,
  `Levelsets.dat`) into `extracted/game`. `.red` mods are **not** unpacked
  here; that is the standalone `mods` command (see
  [`../mods/AGENTS.md`](../mods/AGENTS.md)).
- [`tree.js`](tree.js) — turns a manifest `Record<key, value>` into one JSON
  file per entry, mirroring the key as a path.
- [`validate.js`](validate.js) — cross-checks manifests against `dump/assets`
  and prints the validation report. The coverage pass validates every generated
  file: the folders copied verbatim (`Music/`, `Sounds/`, `Resources/Fonts/`)
  are compared through their SHA-256 digest, and the decoded sprites are checked
  for a valid PNG header. It then writes `dump/hash.json` with the digest of
  every file under `dump/` (see below).
- [`hash.js`](hash.js) — the **only** module allowed to hash data. Built
  exclusively on the **Web Crypto API** (`globalThis.crypto.subtle.digest`),
  with no `node:crypto` fallback, so the same code runs in Node and in the
  browser. Exposes `hashBuffer`, `hashText`, `hashFile`, `compareBuffers`,
  `compareText`, `compareFiles`, `buffersMatch`, `textsMatch`, `filesMatch` and
  `shortHash`. Every helper is `async`.
- [`dump-guard.js`](dump-guard.js) — enforces the allow-list in
  [`../hashes.js`](../hashes.js) **before** the builders run. `verifyDump()`
  hashes every extracted file and deletes the ones whose digest is unknown, so
  neither `dump/assets/` nor `dump/data/` ever sees a foreign file. The
  `vssver2.scc` indexes are the one exception: they are generated per
  installation (they embed the source-control root of the build machine), so no
  digest list can ever match them. They are accepted by structure instead
  (`isTrustedByStructure()` → `isScc()`) and counted separately in
  `DumpVerification.structural`. Every
  rejected file is reported as `{ file, hash, size, reason }`, so the report can
  name the path, the full digest, the size and why it was dropped.
  `reportDumpVerification()` prints one line per rejected file (plus a
  per-reason count) and lists every reference digest the installation did not
  ship, one per line. `assertDumpComplete()` wipes `dump/` and `extracted/`
  only when **nothing** matched (the reference list is the Reflexive build; and
  other distributions ship a subset and are accepted).
- [`fs-utils.js`](fs-utils.js) — `walkFiles`, `fileExists`, `toPosixRelative`,
  `stripExtension`.
- [`app-config.js`](app-config.js) — reads and writes the app data
  `catalog.json` and extracts the `Catalog URL` from the game's `data2.dat`.
- [`typecheck.js`](typecheck.js) — the type checker shared by the build and by
  `mods check`. `DUMP_TYPES` maps every `dump/data/<folder>/` to the interface in
  `src/types/` that describes one entry of it; `groupDumpByType()` builds the
  groups and `checkTypes()` writes one `.ts` module per group and runs `tsc`.
  The generated modules are **scratch files**: they go to a `mkdtemp()` folder
  under the OS temp dir and are deleted in a `finally`, so they are never hashed
  into `dump/hash.json` nor packed into `r-dump.dat`. `tsc` is resolved from the
  local `typescript` dependency (never `npx`, which can hit the network).
  `EXPECTED_TYPES` lists every interface the build is expected to exercise, so a
  folder that silently stops being produced is reported by `typeCoverage()`.

## The decode/encode gateway

`reflexive.js` is the only module that knows the syntax; `document.js` is the
only module allowed to call it. A builder asks for a **kind** and gets a tree
that has been validated against `src/types/`:

```js
import { decodeDocument } from '../utils/document.js';

const pack = decodeDocument('levelPack', text, { label: 'Choices.RicochetI' });
```

| Kind         | Source                                   |
| :----------- | :--------------------------------------- |
| `levelPack`  | `.RicochetI`, `.RicochetLW`              |
| `levelRound` | a bare `.Ricochet`                       |
| `brickStyle` | `.BrickStyleSheet`                       |
| `quest`      | `.Quest.txt`                             |
| `tutorial`   | `.Tutorial.txt`                          |
| `stats`      | `Stats.dat`                              |
| `levelsets`  | `Levelsets.dat`                          |
| `scc`        | `vssver2.scc`                            |
| `reflexive`  | every other document (`ReflexiveObject`) |

A kind may also be a function `(tree) => kind`, which is how
`ricochetToJson()` picks `levelPack` or `levelRound` from the root class without
parsing the text twice.

## The `coerce` contract

```js
ricochetToJson(buffer, label); // coerced (build pipeline)
ricochetToJson(buffer, label, { coerce: false }); // lossless (CLI round-trip)
```

- **Build pipeline** wants typed values → leave `coerce` on.
- **`ricochet` / `stats` / `levelsets` CLIs** must reproduce the source bytes
  → pass `{ coerce: false }`.

## Binary blocks

A value like `Compressed Thumbnail=4806 bytes of binary in ASCII esc` is
followed by a `{ ... }` block that must be preserved verbatim. The parser stores
it as `{ __class__: '<n> bytes of binary in ASCII esc', __binary__: string[] }`
and `coerceTree()` leaves it untouched. `0 bytes of binary in ASCII esc` has
**no** block — handle that case. [`thumbnail.js`](thumbnail.js) is the only
decoder for this payload; do not duplicate the escape table in a screen.

## Golden rules

- **Never break the round-trip.** After any change run `npm test`; it decodes
  and re-encodes every level file (byte-identical), the player profile
  (`Stats.dat`) and the level set cache (`Levelsets.dat`) (content-identical).
- **No I/O in the codecs.** `reflexive*.js`, `coerce.js`, `ricochet.js`,
  `stats.js` and `levelsets.js` take/return Buffers and strings only.
- **Preserve order.** Never sort object keys; the game relies on file order.
- **Keep the `{ coerce }` switch.** It is the difference between a lossy build
  tree and a lossless CLI.

## Hashing

Never call `node:crypto` directly. Import from [`hash.js`](hash.js) so the
project keeps a single implementation (and a single algorithm) for content
comparison. The module is built **only** on the Web Crypto API
(`globalThis.crypto.subtle`), so every helper is `async`:

```js
import { filesMatch, hashFile, shortHash } from './hash.js';

await filesMatch(a, b); // boolean, hashes both files
await hashFile(a); // hex digest (sha256 by default)
```

## The dump allow-list

[`../hashes.js`](../hashes.js) is the reference list of every file a valid
**Reflexive** installation ships. It is the only source of truth for the dump
guard:

- `verifyDump()` runs **before** the builders and deletes every extracted file
  whose digest is not in the list, so no foreign file ever reaches `dump/`.
- `assertDumpComplete()` only aborts when **nothing** matched. Other
  distributions ship a subset of the Reflexive files, so a
  missing hash is reported as `N known hash(es) not shipped by this version`
  and does not fail the build.

`validate.js` also writes `dump/hash.json` with the digest of every file under
`extracted/assets` (the manifest never hashes itself). Because it lives inside
`dump/`, it is packed into the production `r-dump.dat` archive automatically.
Run `npm run hashes` to export it as flat arrays (`hashes.json` +
`hashes.scc.json`).

## Testing a codec change

```sh
npm test                              # full suite
node test/hash.mjs                    # just the hash layer
node test/dump-guard.mjs              # just the dump allow-list
node test/roundtrip-ricochet.mjs      # just the level files
node test/roundtrip-stats.mjs         # just the profile
node test/roundtrip-mods.mjs          # just the .red archives
```
