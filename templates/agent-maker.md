# AGENTS.md — Data Validation Ecosystem Playbook

> **What this is.** A complete, project-agnostic blueprint for building a
> professional data-validation layer around a pipeline that ingests untrusted or
> third-party data and emits a derived artifact (a build, an export, a dump, a
> cache, a bundle). It is written so an agent can reproduce the whole ecosystem
> in a new repository from scratch.
>
> **When to use it.** Any time the answer to _"is the output correct?"_ is
> currently _"it ran without throwing"_. That covers asset extractors, ETL jobs,
> static-site generators, package builders, migration scripts and anything else
> that turns inputs you do not control into files you ship.

---

## 0. The core idea

A single `try/catch` around a pipeline proves one thing: the process did not
crash. It says nothing about whether the output is _correct_. A professional
validation layer replaces that hope with **six independent layers**, each of
which can fail on its own and each of which produces an actionable message when
it does.

```
  untrusted input
        │
   ①    ▼  input allow-list / gate          (is this ours?)
        │
   ②    ▼  decode / transform
        │
   ③    ▼  output coverage                  (did everything land?)
        │
   ④    ▼  manifest of record               (what did we ship?)
        │
   ⑤    ▼  schema + type check              (is the shape right?)
        │
   ⑥    ▼  round-trip tests                 (is it lossless?)
        │
        ▼  artifact
```

The layers are ordered by **cost of failure**. Layer ① is cheap and runs first
so garbage never reaches the expensive layers. Layer ⑥ is slow and runs in CI so
a regression is caught before merge, not at runtime.

Two rules govern the whole design:

1. **Every layer must be able to explain itself.** A failure that does not name
   the file, the reason and the expected value is a bug in the validator.
2. **A layer never trusts the layer above it.** The output validator re-reads
   from disk; the type checker re-parses the JSON; the round-trip test decodes
   with a fresh process.

---

## 1. Layer ① — The input gate (allow-list)

**Problem.** The pipeline happily processes whatever is on disk. A stray
`Thumbs.db`, a half-downloaded file or a completely different game build flows
through and produces a corrupt artifact that is only noticed in production.

**Contract.** Before any transformation runs, every input file is hashed and
compared against a committed allow-list. Unknown files are **deleted from the
working tree** and reported. The build never sees them.

```js
// src/lib/gate.js
export async function verifyInputs(config) {
  const allowed = new Set(knownHashes);
  const used = new Set();
  let structural = 0;
  const rejected = [];

  for (const file of walkFiles(config.inputDir)) {
    const data = await readFile(file);
    const digest = await hashBuffer(data);

    if (allowed.has(digest)) {
      used.add(digest);
      continue;
    }

    // Structural exception — see below.
    if (isTrustedByStructure(file, data)) {
      structural += 1;
      continue;
    }

    const { size } = await stat(file);
    await unlink(file);
    rejected.push({ file: toPosixRelative(config.inputDir, file), digest, size });
  }

  return { total: used.size + rejected.length, accepted: used.size, structural, rejected };
}
```

### 1.1 The three rules that make a gate usable

**Rule 1 — Reject by default, but never fail on a partial distribution.**
The allow-list is generated from one reference build. Other distributions ship a
_subset_ of those files. So a missing hash is expected and must be reported as
information, not as an error. The build only aborts when **nothing** matched —
that is the only signal that the input is not the thing you think it is.

```js
export async function assertInputsComplete(config, report) {
  if (report.accepted > 0) return;

  await rm(config.outputDir, { recursive: true, force: true });
  await rm(config.scratchDir, { recursive: true, force: true });

  throw new Error(
    'The input is corrupted: none of the files match a known hash.\n' +
      'Both the output and the scratch folder were deleted.',
  );
}
```

**Rule 2 — Some files can only be validated structurally.**
A file that embeds a machine-specific path, a timestamp, a GUID or a
build-machine name will never have a stable digest. Do **not** add it to the
allow-list and do **not** silently ignore it. Give it a named, documented,
structural validator and count it separately.

```js
/**
 * Files accepted by shape instead of digest.
 *
 * `vssver2.scc` embeds the source-control root of the machine that built the
 * game, so no two installations share a digest. It is still safe to accept:
 * `isScc()` checks the magic and the header, and the decoder re-parses every
 * entry before writing it.
 */
function isTrustedByStructure(file, data) {
  return file.toLowerCase().endsWith('.scc') && isScc(data);
}
```

**Rule 3 — Every rejection carries a reason.**
A wall of digests is not a report. Classify the known noise so the operator can
tell "my antivirus touched the folder" from "I pointed at the wrong directory".

```js
const KNOWN_NOISE = [
  { pattern: /(^|\/)Thumbs\.db$/i, reason: 'Windows thumbnail cache' },
  { pattern: /(^|\/)desktop\.ini$/i, reason: 'Windows folder settings' },
  { pattern: /(^|\/)\.DS_Store$/, reason: 'macOS folder settings' },
  { pattern: /(^|\/)\._/, reason: 'macOS resource fork' },
  { pattern: /(^|\/)\.git(\/|$)/, reason: 'version control metadata' },
];

function describeIgnored(file) {
  for (const { pattern, reason } of KNOWN_NOISE) {
    if (pattern.test(file)) return reason;
  }
  return 'not part of the reference build';
}
```

**Checklist**

- [ ] The gate runs **before** any transformation.
- [ ] Unknown files are removed from the working tree, not just logged.
- [ ] A partial distribution builds successfully.
- [ ] An empty match aborts and cleans up.
- [ ] Every rejection has `{ file, digest, size, reason }`.
- [ ] Structural exceptions are named, documented and counted apart.

---

## 2. Layer ② — Decode with integrity, not with faith

**Problem.** The decoder trusts its input. A truncated header, a patched magic
number or a size field that disagrees with the payload produces silent
corruption instead of an error.

**Contract.** Every binary format gets a small, pure codec module that validates
its own invariants and throws a `FunctionName: message` error on violation.

```js
// src/lib/container.js
export const HEADER_SIZE = 9;

export function readContainer(buffer, offset = 0, label = 'file') {
  if (!Buffer.isBuffer(buffer)) {
    throw new TypeError('readContainer: "buffer" must be a Buffer.');
  }
  if (offset + HEADER_SIZE > buffer.length) {
    throw new Error(`readContainer: ${label} has a truncated header at byte ${offset}.`);
  }

  const version = buffer.readUInt8(offset);
  const compressed = buffer.readUInt32LE(offset + 1);
  const size = buffer.readUInt32LE(offset + 5);
  const start = offset + HEADER_SIZE;
  const end = start + compressed;

  if (compressed === 0 || end > buffer.length) {
    throw new Error(`readContainer: ${label} has a corrupt container at byte ${offset}.`);
  }

  return { version, body: buffer.subarray(start, end), size, tail: buffer.subarray(end) };
}
```

**The multi-record trap.** Many formats are "a header plus a stream" but actually
hold _several_ records back to back. A decoder that returns only the first one
silently truncates the file. Always return the `tail` so the caller can decide.

**The patched-magic trap.** Some archives ship with a deliberately corrupted
signature. Repair it explicitly, in one place, with a comment that says so:

```js
/** The retail archive ships with a patched EOCD signature. */
export function restoreZipSignature(buffer) {
  if (buffer.lastIndexOf(EOCD_REAL) !== -1) return buffer;

  const patched = buffer.lastIndexOf(EOCD_PATCHED);
  if (patched === -1) {
    throw new RangeError('Not a ZIP archive: End Of Central Directory record not found.');
  }

  EOCD_REAL.copy(buffer, patched);
  return buffer;
}
```

**Checklist**

- [ ] Codecs are pure: `Buffer` in, data out, no I/O.
- [ ] Every size field is validated against the real length.
- [ ] Multi-record formats expose the remaining bytes.
- [ ] Errors are prefixed with the function name.

---

## 3. Layer ③ — Output coverage

**Problem.** The build succeeds, the artifact exists, and it is missing a third
of the files. Nothing noticed, because nothing was looking at the _source_ tree.

**Contract.** Walk the source tree and assert that every input produced an
output. This is the mirror image of the input gate: the gate asks _"is this
ours?"_, coverage asks _"did we use all of it?"_.

```js
/**
 * Each rule maps a source folder to the folder the builder writes to.
 *
 * `verify` decides how the output is checked once it exists:
 * - 'hash'   — byte-for-byte copy, digests must match
 * - 'png'    — decoded image, only the signature is checked
 * - 'exists' — re-encoded (video), only presence is checked
 */
const RULES = [
  {
    label: 'sprites',
    source: 'Cache',
    output: 'sprites',
    ext: ['.frame', '.sequence'],
    map: toPng,
    verify: 'png',
  },
  {
    label: 'music',
    source: 'Music',
    output: 'music',
    ext: ['.ogg', '.wav'],
    map: samePath,
    verify: 'hash',
  },
  {
    label: 'movies',
    source: 'Movies',
    output: 'movies',
    ext: ['.swf'],
    map: toMp4,
    verify: 'exists',
    skipEmpty: true,
  },
];

async function checkCoverage(config) {
  const groups = [];

  for (const rule of RULES) {
    const files = walkFiles(join(config.inputDir, rule.source)).filter((f) =>
      rule.ext.includes(extname(f).toLowerCase()),
    );
    if (files.length === 0) continue;

    const missing = [];
    const mismatched = [];
    let considered = 0;

    for (const file of files) {
      // Empty placeholders have nothing to convert.
      if (rule.skipEmpty === true && (await isEmptyFile(file))) continue;
      considered += 1;

      const relative = toPosixRelative(join(config.inputDir, rule.source), file);
      const expected = join(config.outputDir, rule.output, rule.map(relative));

      if (!(await fileExists(expected))) {
        missing.push(relative);
      } else if (!(await isValidOutput(rule, file, expected))) {
        mismatched.push(relative);
      }
    }

    groups.push({ label: rule.label, total: considered, missing, mismatched });
  }

  return groups;
}
```

**Why three verification strategies.** A copied file must be byte-identical. A
decoded image must _not_ be (the encoder is not the decoder), so only the magic
bytes are checked. A transcoded video is not comparable at all, so only its
existence is asserted. Encoding this in the rule keeps the loop honest instead of
weakening every check to the lowest common denominator.

**Checklist**

- [ ] The source tree is walked, not the output tree.
- [ ] Each rule declares how its output is verified.
- [ ] Empty placeholder files are handled explicitly.
- [ ] A missing output is reported by name, grouped by rule.

---

## 4. Layer ④ — The manifest of record

**Problem.** Downstream consumers re-hash the artifact on every run, or worse,
trust it blindly.

**Contract.** The build emits a manifest describing every file it produced, and
that manifest is itself part of the artifact.

```json
{
  "algorithm": "sha256",
  "count": 3963,
  "files": [{ "file": "assets/fonts/Infinity.ttf", "hash": "f76c…", "size": 231652 }]
}
```

```js
export async function writeHashManifest(config, algorithm = 'sha256', options = {}) {
  const entries = [];

  for (const file of walkFiles(config.sourceDir)) {
    const data = await readFile(file);
    entries.push({
      file: toPosixRelative(config.sourceDir, file),
      hash: await hashBuffer(data, algorithm),
      size: data.length,
    });
  }

  entries.sort((a, b) => a.file.localeCompare(b.file));

  const manifest = { algorithm, count: entries.length, files: entries };
  const json = options.minify ? JSON.stringify(manifest) : JSON.stringify(manifest, null, 2);

  await writeFile(join(config.outputDir, 'hash.json'), `${json}\n`, 'utf8');
  return manifest;
}
```

**Rules**

- The manifest is written **inside** the artifact so it ships with it.
- It is minified in production and pretty-printed in development.
- It never hashes itself (write it last, or exclude it by name).
- A companion script can flatten it into plain arrays for CI caches.

---

## 5. Layer ⑤ — Schema and type checking

This is the highest-leverage layer and the one most projects skip. It has two
halves.

### 5.1 JSON Schema for the artifact

Ship a schema next to the data so editors autocomplete it and consumers can
validate it without reading your source.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "My dump",
  "anyOf": [{ "$ref": "#/definitions/spriteEntry" }, { "$ref": "#/definitions/documentEntry" }],
  "definitions": {
    "spriteEntry": {
      "type": "object",
      "required": ["type", "key"],
      "properties": {
        "type": { "enum": ["frame", "sequence"] },
        "key": { "type": "string" },
        "url": { "type": ["string", "null"] }
      }
    }
  }
}
```

### 5.2 Type-check the data with the real compiler

**The trick.** You do not need a runtime validator. Generate a `.ts` module per
interface, import the JSON, assign it, and let `tsc` do the work. A field that
changes type fails the build; a folder with no interface is a compile error you
chose to allow explicitly.

```js
// src/lib/typecheck.js

/** folder under the output dir -> TypeScript type of one entry */
export const DUMP_TYPES = Object.freeze({
  backgrounds: 'Background',
  powerups: 'PowerUp',
  ships: 'Ship',
  // A folder that mixes shapes resolves per file.
  levels: (file) => {
    const name = file.slice(file.lastIndexOf('/') + 1);
    if (name === '_packs.json') return 'LevelPackSummary[]';
    if (name === '_quests.json') return 'Record<string, Quest>';
    return 'LevelPack';
  },
  // `null` = nothing to type yet, skip it on purpose.
  misc: null,
});

/** Every interface the build is expected to exercise. */
export const EXPECTED_TYPES = Object.freeze([
  'Background',
  'LevelPack',
  'LevelPackSummary[]',
  'PowerUp',
  'Record<string, Quest>',
  'Ship',
]);

function writeModules(outDir, groups) {
  for (const { label, type, files } of groups) {
    const lines = [
      '// Generated by the type checker — do not edit.',
      `// ${files.length} file(s) -> ${type}`,
      '',
      // `resolveJsonModule` widens every literal, so `"type": "sequence"`
      // arrives as `string`. `Widen` puts the literals back so the rest of the
      // interface is still checked field by field.
      'type Widen<T> = T extends string',
      '  ? string',
      '  : T extends readonly (infer U)[]',
      '    ? Widen<U>[]',
      '    : T extends object',
      '      ? { [K in keyof T]: Widen<T[K]> }',
      '      : T;',
      '',
    ];

    files.forEach((file, index) => {
      const specifier = relative(outDir, file).split('\\').join('/');
      lines.push(
        `import entry${index} from ${JSON.stringify(`./${specifier}`)} with { type: 'json' };`,
      );
    });

    lines.push('');

    files.forEach((file, index) => {
      lines.push(`const value${index}: Widen<${type}> = entry${index};`);
      lines.push(`void value${index}; // ${relative(outDir, file)}`);
    });

    const slug = `${label}-${type}`.replace(/[^A-Za-z0-9]+/g, '-');
    writeFileSync(join(outDir, `${slug}.ts`), lines.join('\n'), 'utf8');
  }
}
```

**The scratch-directory rule.** The generated modules are an implementation
detail. They go to `mkdtemp()` under the OS temp directory and are deleted in a
`finally`. They must **never** live inside the artifact directory: that folder is
hashed, zipped and shipped, and a stray `.ts` file will end up in the release.

```js
export function checkTypes(groups, options) {
  const outDir = options.outDir ?? mkdtempSync(join(tmpdir(), 'typecheck-'));

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  try {
    writeModules(outDir, groups);

    // The generated folder lives outside the project, so it needs its own
    // module type: without it `tsc` treats the files as CommonJS and rejects
    // the JSON import attributes.
    writeFileSync(join(outDir, 'package.json'), '{"type":"module"}\n', 'utf8');
    writeFileSync(
      join(outDir, 'tsconfig.json'),
      JSON.stringify(
        {
          compilerOptions: {
            target: 'ESNext',
            module: 'NodeNext',
            moduleResolution: 'NodeNext',
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            resolveJsonModule: true,
            allowSyntheticDefaultImports: true,
            types: [], // no ambient types needed; also stops @types lookups here
          },
          include: [join(options.typesDir, '**/*.d.ts').split('\\').join('/'), './*.ts'],
        },
        null,
        2,
      ),
      'utf8',
    );

    let errors = [];
    try {
      const tsc = resolveTsc(options.cwd);
      execFileSync(tsc.command, [...tsc.args, '--noEmit', '-p', join(outDir, 'tsconfig.json')], {
        cwd: options.cwd,
        stdio: 'pipe',
        encoding: 'utf8',
      });
    } catch (error) {
      errors = String(error.stdout ?? error)
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
    }

    return { files: groups.reduce((n, g) => n + g.files.length, 0), groups, errors };
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}
```

**Resolve the compiler, never `npx`.** `npx` may hit the network, prompt, or
pick a different version than the one in `package.json`. Resolve the local
binary and fall back to `PATH`:

```js
function resolveTsc(cwd) {
  try {
    const require = createRequire(join(cwd, 'package.json'));
    // `typescript/bin/tsc` is not an exported subpath, so derive it from the
    // package location instead of resolving it directly.
    const manifest = require.resolve('typescript/package.json');
    const binary = join(dirname(manifest), 'bin', 'tsc');
    if (existsSync(binary)) return { command: process.execPath, args: [binary] };
  } catch {
    // Fall through to the PATH lookup.
  }
  return { command: 'tsc', args: [] };
}
```

**Coverage of the interfaces themselves.** A green type check only proves the
documents you produced are valid. It says nothing about the interface no builder
wrote. Track that separately and warn — never fail — because a partial
distribution is legitimate:

```js
export function typeCoverage(types) {
  const seen = new Set(types);
  return {
    covered: EXPECTED_TYPES.filter((type) => seen.has(type)),
    missing: EXPECTED_TYPES.filter((type) => !seen.has(type)),
  };
}
```

**Checklist**

- [ ] One `.d.ts` per shape, ambient and global.
- [ ] `DUMP_TYPES` maps every output folder to its interface, or to `null`.
- [ ] `EXPECTED_TYPES` lists every interface the build should exercise.
- [ ] Generated modules go to `mkdtemp()`, never into the artifact.
- [ ] `tsc` is resolved from `node_modules`, not from `npx`.
- [ ] The same engine backs the build **and** the "check a user file" command.

---

## 6. Layer ⑥ — Round-trip tests

**Problem.** The decoder and the encoder drift apart. Each is individually
plausible; together they lose data.

**Contract.** For every format you both read and write, a test decodes and
re-encodes the real data and compares.

```js
// test/roundtrip.mjs
export async function run() {
  const failures = [];

  for (const file of walkFiles(join(ROOT, 'fixtures'))) {
    const original = await readFile(file);
    const decoded = decode(original);
    const encoded = encode(decoded);

    // Binaries must match byte for byte. Formats that go through a compressor
    // are compared after decoding, because no modern zlib reproduces a
    // 2007-era stream bit for bit.
    const ok = isBinary(file)
      ? original.equals(encoded)
      : (await hashBuffer(decode(encoded))) === (await hashBuffer(decoded));

    if (!ok) failures.push(relative(ROOT, file));
  }

  return { title: 'roundtrip', passed: failures.length === 0 ? 1 : 0, failed: failures.length };
}
```

**Rules**

- Tests never write outside `temp/` (git-ignored) and clean up after themselves.
- Tests are idempotent and can run at any time.
- A test that cannot find its fixture **skips**, it does not fail.
- Every script exits non-zero on failure so it chains in CI.
- A single runner aggregates the results and prints one summary.

---

## 7. Layer ⑦ — Reporting

The report is a feature. A validator that cannot be acted on is a validator that
gets `--no-verify`'d.

```
Dump integrity
  • 3 .scc index(es) accepted by structure
  ⚠ 2 of 3965 file(s) ignored (unknown hash):
      Resources/Thumbs.db        sha256:9f2c…  12.0 KB  Windows thumbnail cache
      Resources/notes.txt        sha256:1a4b…   1.2 KB  not part of the reference build
      ↳ 1 × Windows thumbnail cache, 1 × not part of the reference build

Validation
  • 1732 asset reference(s) to 1506 file(s) across 2815 JSON file(s)
  ✔ All asset references resolve to a file
  ✔ Every file in dump/assets is referenced
  ✔ All 1506 file(s) in extracted/assets were converted into dump/assets
  • Levels: 38 pack(s), 378 level(s)

Types
  Background   412
  PowerUp       18
  ✔ 2430 document(s) match src/types
  ✔ All 23 interface(s) were exercised
```

**Rules**

- `✔` success, `⚠` warning, `✖` error, `•` information. Never mix them.
- Group by reason, then show the count. A hundred identical lines is one line.
- Pad the columns so the output is scannable.
- A warning never fails the build; an error always does.
- Print the _path_, not the object. The operator has a terminal, not a debugger.

---

## 8. Cross-cutting rules

### 8.1 Configuration precedence

One resolver, one order, documented once:

```
CLI flag  >  environment variable  >  config file  >  default
```

```js
export function resolveConfig(cli) {
  const file = loadConfigFile(cli.root);
  return {
    mode: cli.mode ?? process.env.APP_MODE ?? file.mode ?? 'production',
    outDir: resolve(cli.root, cli.out ?? process.env.APP_OUT ?? file.out ?? 'dist'),
  };
}
```

Validate the config file against a JSON Schema so the editor autocompletes it and
a typo is a red squiggle, not a runtime surprise.

### 8.2 Error discipline

- Libraries throw, the entry point catches. Never `process.exit()` below `main()`.
- Every error message is `FunctionName: what went wrong`.
- An error that deletes the user's work says so, and says what was deleted.

### 8.3 Filesystem discipline

- The build writes **only** to its configured output and scratch directories.
- Scratch directories are git-ignored and recreated from scratch.
- The artifact directory is treated as read-only by everything except the
  finalizer.

### 8.4 Idempotency

Running the pipeline twice produces the same tree. The second run is a no-op, not
a duplicate. Test it.

---

## 9. Adoption playbook

Do not build all six layers at once. Each step is independently valuable and
unblocks the next.

| Step | Ship                                   | Unlocks                   |
| :--- | :------------------------------------- | :------------------------ |
| 1    | Input gate with a generated allow-list | Trustworthy inputs        |
| 2    | Output coverage with a single rule     | "Did everything land?"    |
| 3    | `hash.json` manifest                   | Reproducible artifacts    |
| 4    | JSON Schema for the artifact           | Consumer autocomplete     |
| 5    | `typecheck.js` + one interface         | Shape regressions fail CI |
| 6    | Round-trip tests for every codec       | Refactor without fear     |

### Generating the allow-list

```js
// scripts/export-hashes.mjs
const hashes = [];
for (const file of walkFiles(join(ROOT, 'reference-input'))) {
  hashes.push(await hashFile(file));
}
hashes.sort();
await writeFile(
  join(ROOT, 'src/hashes.js'),
  `// Generated from a known-good installation. Do not edit by hand.\n` +
    `export const knownHashes = [\n${hashes.map((h) => `  '${h}',`).join('\n')}\n];\n`,
);
```

Commit the generated file. Regenerate it deliberately, in its own commit, so the
diff is reviewable.

---

## 10. Review checklist

Copy this into the pull request.

**Input gate**

- [ ] Runs before any transformation.
- [ ] Deletes unknown files from the working tree.
- [ ] A partial distribution still builds.
- [ ] An empty match aborts and cleans up.
- [ ] Every rejection has `{ file, digest, size, reason }`.
- [ ] Structural exceptions are named, documented and counted apart.

**Decoding**

- [ ] Codecs are pure and validate every size field.
- [ ] Multi-record formats expose the remaining bytes.
- [ ] Patched magics are repaired in exactly one place.

**Coverage**

- [ ] The source tree is walked, not the output tree.
- [ ] Each rule declares how its output is verified.
- [ ] Missing outputs are reported by name.

**Manifest**

- [ ] Written inside the artifact, last, excluding itself.
- [ ] Minified in production, pretty in development.

**Types**

- [ ] Every output folder is mapped or explicitly `null`.
- [ ] `EXPECTED_TYPES` is up to date.
- [ ] Generated modules live in `mkdtemp()`, never in the artifact.
- [ ] `tsc` is resolved from `node_modules`.
- [ ] The build and the "check a user file" command share one engine.

**Tests**

- [ ] Every codec has a round-trip test.
- [ ] Tests write only to `temp/` and clean up.
- [ ] A missing fixture skips instead of failing.
- [ ] The runner exits non-zero on failure.

**Reporting**

- [ ] Success, warning, error and info are visually distinct.
- [ ] Rejections are grouped by reason with a count.
- [ ] Warnings never fail the build; errors always do.

---

## 11. Anti-patterns

| Anti-pattern                        | Why it hurts                      | Do this instead                       |
| :---------------------------------- | :-------------------------------- | :------------------------------------ |
| `try { build() } catch {}`          | Proves nothing                    | Six explicit layers                   |
| Failing on a missing hash           | Breaks every partial distribution | Warn; abort only when nothing matched |
| Silently skipping unknown files     | Corrupt artifact                  | Delete and report                     |
| `npx tsc` in a build                | Network, version drift            | Resolve from `node_modules`           |
| Generated files inside the artifact | Ships in the release              | `mkdtemp()` + `finally`               |
| `process.exit()` in a library       | Untestable                        | Throw; exit in `main()`               |
| A wall of digests                   | Nobody reads it                   | Group by reason, show a count         |
| Validating the output only          | Misses the input that produced it | Walk the source tree                  |
| One giant `validate()`              | Cannot tell what failed           | One function per layer                |

---

## 12. File layout

```
src/
  lib/
    gate.js          ← input allow-list (layer ①)
    container.js     ← binary codec (layer ②)
    coverage.js      ← output coverage (layer ③)
    manifest.js      ← hash manifest (layer ④)
    typecheck.js     ← tsc-backed data checker (layer ⑤)
    report.js        ← console output
  types/             ← ambient .d.ts, one per shape
  hashes.js          ← generated allow-list, committed
scripts/
  export-hashes.mjs  ← regenerates hashes.js
test/
  roundtrip-*.mjs    ← one per codec (layer ⑥)
  run-all.mjs        ← aggregates and exits non-zero
dump.schema.json     ← JSON Schema for the artifact
```
