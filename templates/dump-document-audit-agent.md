# AGENTS.md — Dump Fidelity & Maintenance Agent

> **What this is.** A reusable playbook for maintaining the client by treating
> the game dump as the source of truth. Use it for any task that reads,
> displays, animates, plays or mutates data decoded from the game files:
> sprites, sequences, overlays, fonts, audio, saves, cursors, menus and
> effects.
>
> **When to use it.** Whenever a screen, animation, control or loader is
> supposed to reflect the original game — or when a field exists in
> `dump/data/**` and nobody is sure whether the client is reading it. It is
> also the checklist for “why does this look/behave different from the game?”
> investigations.

---

## 0. Non-negotiable rules

1. **The dump is the source of truth.** Do not invent constants, frame sizes,
   offsets, FPS, labels, colors or paths. Read the real document from `dump/`
   with the project loader before changing code.
2. **Never leave a field behind.** If a document exposes a value, either the
   client consumes it or the agent explains why it is decode-time metadata.
   “The field exists but we ignore it” is a bug unless documented.
3. **Respect the layer boundaries.**
   - `src/builders/` decodes binary formats.
   - `src/data/` models documents with behaviour, no I/O.
   - `src/api/` loads a dump and exposes the model.
   - `src/canvas/` renders game state.
   - `src/web/` owns DOM, input, menus, audio and browser adaptation.
   - Original values stay in `data`/`api`; adaptation belongs to the client.
4. **One parser per format.** A document shape is parsed in exactly one place.
   For sprite/sequence documents that place is `src/web/utils/sprites.ts`.
   Do not copy `CSequenceFrameInfoList` parsing into a screen.
5. **Every object URL goes through `TinyMediaCache`.** Use
   `src/web/utils/media-cache.ts` (`cacheMedia`, `cacheMediaBytes`,
   `releaseMedia`). Never call `URL.createObjectURL()` or
   `URL.revokeObjectURL()` directly in `src/web/`.
6. **Tests move with the data layer.** Adding or changing a field in
   `src/data/` means updating `test/dump.mjs` and/or
   `test/lib/classes.mjs` in the same change.
7. **Keep the agents in sync.** If a convention, field, loading rule or
   workaround changes, update the relevant `AGENTS.md` in the same commit.
8. **Report evidence, not guesses.** Every audit claim should name the file,
   field, count and command that proved it.

---

## 1. Investigation workflow

### 1.1 Open the real dump first

Use the project loader; do not hand-parse a single file and assume it
represents the whole dump.

```bash
node --input-type=module -e "
import { load } from './src/api/index.js';
const game = await load('dump');

const keys = await game.keys('sprites');
console.log('sprites:', keys.length);
console.log(keys.slice(0, 10));
"
```

Inspect the exact document you are about to touch:

```bash
node --input-type=module -e "
import { load } from './src/api/index.js';
const game = await load('dump');
const doc = await game.document('sprites', 'Ball/Selectable Player Balls/Ball');
console.log(JSON.stringify(doc, null, 2));
"
```

### 1.2 Inventory every field, not just the first example

For every document family, collect the union of keys and the shape of each
nested object. Example for sprites:

- Top-level: `type`, `key`, `url`, `sheetW`, `sheetH`, `hotspot`,
  `metadata`.
- `metadata.CSequence`: `Frames Per Second`, `Blit Type`, `X Offset`,
  `Y Offset`, `Use Every`, `Always Include Last Frame`, `Center Hot Spot`,
  `Blended With Black`, `Crop Clor 0`, `Use 8 Bit Alpha`,
  `Run Length Encode`, `Do Dither`, `Loss Less 2`, `JPEG Quality 2`,
  `Dynamic Properties`.
- `metadata.CSequenceFrameInfoList`: `FPS`, `WasRLE`, `Flags`, `BlitType`,
  `Frame Infos.Item Count`, `Frame Infos.Frame Info`.
- Each frame: `Left`, `Top`, `Right`, `Bottom`, `UpperLeftXOffset`,
  `UpperLeftYOffset`.
- `.Frame` files: `hotspot: [x, y]`.

For overlays, inspect the actual keys of every item class:

- `CFrameOverlayOptions`: `Text Font`, `Frame To Preview On`.
- `CFrameOverlayFrameOverlay`: `Image`, `Position`, `Opacity`.
- `CFrameOverlaySequenceOverlay`: `ID`, `Sequence`, `Position`, `Scale`,
  `Rotate`, `Opacity`, `Tool Tip`.
- `CFrameOverlayTextOverlay`: `ID`, `Text String`, `Text Font`,
  `Text Bounds Left`, `Text Bounds Width`, `Text Bounds Height`,
  `Pixels Between Lines`, `Justification`, `m_CenterVertically`, `Opacity`.
- `CFrameOverlayButton`: `ID`, `Title`, `Tool Tip`, `Position`, `Size`,
  `Size Automatically`, `Hot Spot Justification`, `Text Justification`,
  `Skin Theme`, `Normal Image`, `Hover Image`, `Pressed Image`,
  `Get Position From Images`, `Is A Toggleable Check Box`,
  `Maximum Size`, `Opacity`.
- `CFrameOverlayPositionMarker`: `ID`, `Title`, `Tool Tip`, `Position`,
  `Size`, `Opacity`.

### 1.3 Find partial reads and silent fallbacks

Search for:

```bash
grep -rn "CSequence\|CSequenceFrameInfoList\|sheetW\|sheetH\|hotspot" src
grep -rn "createObjectURL\|revokeObjectURL" src
grep -rn "spriteUrl(\|spriteHotspot(\|spriteSequence(" src/web
grep -rn "TODO\|FIXME\|hardcod\|fallback" src/web
```

A field is suspicious when:

- the UI has a hardcoded `800`/`600`, `21`/`22`, `25`/`30`, `1.2`, `40`,
  `250`, etc. near a document value;
- a parser reads only `Position` but the document also has `Scale`,
  `Rotate`, `Opacity` or `Sequence`;
- a `.Frame` with non-zero `hotspot` is rendered with plain `spriteUrl()`;
- a `Cursor`/sequence reader duplicates metadata logic;
- a sequence is animated with raw CSS `steps()` when it has per-frame
  offsets, or vice versa;
- an overlay option is parsed but never read by `src/web/ui/**`.

### 1.4 Audit loop

Run an explicit second pass after implementing. The first pass finds missing
fields; the second finds **partial** reads, regressions and inconsistencies.
Report findings with severity, evidence and remaining risks. Do not claim
“all good” without naming what was inspected.

---

## 2. Sprite and sequence rules

### 2.1 `CSequence`

Honor every relevant field:

- `Frames Per Second`; fall back to `CSequenceFrameInfoList.FPS` if needed.
- `Use Every`: frame stride (`0, N, 2N, ...`).
- `Always Include Last Frame`: append the final frame when the stride skips it.
- `Center Hot Spot`: fallback for missing frame offsets (`-width / 2`,
  `-height / 2`).
- `X Offset` / `Y Offset`: sequence-space offset applied by one-shot effects.
- `Blit Type`, `Blended With Black`, `Crop Clor 0`, `Use 8 Bit Alpha`,
  `Run Length Encode`, `Do Dither`, `Loss Less 2`, `JPEG Quality 2`:
  expose as `codec` metadata; the builder already applied them when decoding
  the PNG.
- `Dynamic Properties.Sequence of Coordinates.Coordinates.Coordinate`:
  expose as `{ x, y }[]` (`coordinates`).

### 2.2 `CSequenceFrameInfoList`

- `Frame Info` may be an object or an array.
- Entries may be `""` or otherwise invalid; filter to objects before using
  them.
- `Frame Infos.Item Count` is a declared count. Log and surface a warning if it
  differs from the actual array length; do not silently trust it.
- `FPS`, `WasRLE`, `Flags` and `BlitType` are part of the document and must be
  exposed alongside the frames.

### 2.3 Native dimensions and hotspots

- Use `sheetW` / `sheetH` from the sprite document as the native sheet size.
- `.Frame` documents carry `hotspot: [x, y]`. Read it with
  `spriteHotspot()` and subtract it wherever the image is positioned by its
  hotspot.
- Never stretch a sheet with `background-size: 100% 100%`; keep the sheet at
  natural size and transform/fit it through the shared helpers.
- Use `Use Every` + FPS to compute timing. Do not hardcode animation speed.

### 2.4 Cursors are sequences too

`src/data/Cursor.js` must stay in parity with `src/web/utils/sprites.ts`:

- `FPS` fallback from `CSequenceFrameInfoList.FPS`.
- `Use Every` and `Always Include Last Frame`.
- `Center Hot Spot` fallback.
- `codec`, `coordinates`, `declaredFrameCount`, `wasRLE`, `flags`,
  `blitType`.

### 2.5 Overlay documents

Parse and use the full overlay model:

- `Text Font` and `Frame To Preview On` on `CFrameOverlayOptions`.
- `Opacity` on frame overlays.
- `Sequence`, `Scale`, `Rotate`, `Opacity` on sequence overlays.
- `Title`, `Tool Tip`, `Size Automatically`, `Opacity` on markers.
- All `CFrameOverlayButton` fields; render the skin when `Normal Image` is
  not `!None`, and fall back to a text button when it is.
- `MainMenu`, `MyStuff` and `ShipSpecialty` all receive `font` and
  `frameToPreview`.
- If a screen uses `Frame To Preview On`, actually load that frame; do not
  only store it in a `data-*` attribute.

---

## 3. Media and memory rules

- Every `Blob` exposed as a URL goes through
  `src/web/utils/media-cache.ts` (`TinyMediaCache`).
- Keys are prefixed by concern: `sprite:`, `audio:`, `sfx:`, `movie:`,
  `font:`, `cursor:`, `preload:`, `sound:`.
- One-shot assets (effects, splash, loading screen, movies, sounds) release
  their reference when they finish. Session-long assets (main menu, fonts,
  cursors) stay cached until unload.
- Never revoke a URL manually outside `media-cache.ts`.

---

## 4. Implementation checklist

1. **Read** the real dump and list every field and edge case.
2. **Model** the document in `src/data/` or `src/api/` without adapting values.
3. **Parse** sprites/sequences in `src/web/utils/sprites.ts`; do not duplicate.
4. **Adapt** in `src/web/` (CSS, percentages, canvas coordinates, labels).
5. **Use** every new field in the UI or document why it is metadata only.
6. **Tests**:
   - `test/dump.mjs` for real-dump data.
   - `test/lib/classes.mjs` for unit fixtures.
   - `test/web.mjs` for browser shell behavior.
7. **Agents**: update `AGENTS.md` and the folder guide in the same change.
8. **Audit** again after the change; report remaining gaps instead of hiding
   them.

---

## 5. Validation commands

```bash
npx tsc --noEmit -p tsconfig.json
node test/dump.mjs --no-pass
node test/web.mjs
npm run build:vite
```

Use `npm test -- --no-pass` while iterating when touching shared codecs or
data validators. Never weaken a validator to make a test pass.

---

## 6. Reporting format

When asked for an audit or for “what is still missing?”, answer with:

1. **Scope** — what was inspected.
2. **Findings** — grouped by severity, each with file/field evidence.
3. **What is already covered** — avoid a wall of false positives.
4. **Residual risks / decisions** — e.g. metadata-only codec fields,
   `.Frame` full-screen images that intentionally ignore hotspot.
5. **Validation** — exact commands and results.

Do not say “done” when a field is parsed but unused. State whether it is
displayed, used for behavior, or intentionally metadata-only.
