---
name: carom-game-decoder
description: Decode how Ricochet Infinity / Carom Infinity works from the dump and source code, following the real data (documents, sprites, sequences, and metadata) all the way to client rendering. Use when investigating animations, sprites, effects, menus, dump data, or any behavior that must match the original game.
metadata:
  version: '1'
---

# Decode the game (Carom Infinity)

Use this skill when you need to understand or fix something that depends on how
the original game behaves: sprites, sequences, animations, effects, menus, dump
data, or any screen that must reflect the real game.

The core principle is simple: **the dump is the source of truth**. Do not invent
constants, do not trust visual guesses, and do not patch a symptom in the wrong
layer. First understand the original data, then the model, then the rendering.

## Investigation flow

### 1. Find the right layer

The project is a stack:

```text
dump/ + extracted/  -> original data and assets
src/builders/       -> decodes the game into JSON/PNG
src/data/           -> model with behavior (no I/O)
src/api/            -> loads the dump and hands out the model
src/canvas/         -> canvas rendering
src/web/            -> DOM, menus, audio, and interaction
```

Golden rule: original values stay in `src/data/`, `src/types/`, and
`src/api/`. Any adaptation to DOM, CSS, pixels, labels, or animation belongs in
`src/web/` or `src/canvas/`.

### 2. Inspect the original data before touching the client

Use the project loader to explore the dump:

```bash
node --input-type=module -e "
import { load } from './src/api/index.js';
const game = await load('dump');
const keys = await game.keys('sprites');
console.log(keys.filter((key) => /Ball/i.test(key)).slice(0, 20));
"
```

For sprite/sequence documents:

```js
const doc = await game.document('sprites', 'Ball/Selectable Player Balls/Ball');
console.log(JSON.stringify(doc, null, 2));
```

Always check:

- `metadata.CSequence`: `Frames Per Second`, `Use Every`, offsets.
- `metadata.CSequenceFrameInfoList['Frame Infos']['Frame Info']`.
- Whether the field is an array or a single object.
- Whether the list starts with empty (`""`) or invalid entries.
- Real image dimensions with `sharp` when the sheet layout matters:

```bash
node --input-type=module -e "
import sharp from 'sharp';
import { load } from './src/api/index.js';
const game = await load('dump');
const bytes = await game.sprite('Ball/Selectable Player Balls/Ball');
console.log(await sharp(Buffer.from(bytes)).metadata());
"
```

### 2.1. Inspect overlays and effects with scripts

Many screens are described by overlay JSON files under `dump/data/overlays/`.
Start by reading the raw document and finding every reference:

```bash
# Read an overlay and list matching interface assets.
cat "dump/data/overlays/Interface/ShipSpecialtyOverlay.FOO.json" | head -120
cat "dump/data/overlays/Interface/ShipSpecialtyBackgroundOverlay.FOO.json" | head -120
ls dump/data/overlays/Interface/ | grep -i "special\|ship\|menu"
ls dump/assets/sprites/Resources/Interface | grep -i "special\|ship"

# Find every document that mentions a label or class.
grep -rln "Ship Specialty\|ShipSpecialty" dump/data | head -20
```

Overlay files point at sprite names. Effect sprites live in two places:

- Metadata: `dump/data/sprites/Effects/<Name>.Sequence.json`
- Image: `dump/assets/sprites/Resources/Effects/<Name>.png`

The `Frame Info` array may contain empty strings; always `.filter(Boolean)`
before reading frames. A quick contact sheet of every effect is often the
fastest way to discover which effect a screen uses:

```bash
node .opencode/skills/carom-game-decoder/scripts/effects-sheet.cjs
# Or only the ones you care about:
node .opencode/skills/carom-game-decoder/scripts/effects-sheet.cjs /tmp/effects-sheet.png "Ball Unlock" "Ship Unlock" "Hud Effect"
```

When an effect matters, render a frame grid to see its timing and hot spots:

```bash
node .opencode/skills/carom-game-decoder/scripts/effect-grid.cjs "Ship Unlock" 2 /tmp/ship-unlock.png
node .opencode/skills/carom-game-decoder/scripts/effect-grid.cjs "Ball Unlock" 2 /tmp/ball-unlock.png
```

The scripts use `sharp` from the repository's `node_modules`, extract each
frame with `Left/Top/Right/Bottom`, and scale with `kernel: 'nearest'` so pixel
art stays readable. Reuse that pattern for any new inspection script: crop by
frame metadata, composite on a labelled grid, then open the PNG. It is much
faster and more reliable than guessing from the sprite sheet.

To compare a user-provided reference screenshot with the game's effects, recover
attached images from the local OpenCode database (read-only) when needed:

```bash
node --input-type=module -e "
import { DatabaseSync } from 'node:sqlite';
import { writeFileSync } from 'node:fs';
const db = new DatabaseSync(process.env.HOME + '/.local/share/opencode/opencode.db', { readonly: true });
const row = db.prepare(\"select data from session_message where type='user' and data like '%<snippet>%' order by seq desc limit 1\").get();
const data = JSON.parse(row.data);
console.log(data.files?.map((file) => file.filename || file.name));
data.files?.forEach((file, index) => {
  writeFileSync('/tmp/user-img-' + (index + 1) + '.jpg', Buffer.from(file.data, 'base64'));
});
"
```

Only use that to inspect files the user actually attached; do not assume the
paths or files exist.

### 2.2. Script toolbox

All scripts live in `.opencode/skills/carom-game-decoder/scripts/` and resolve
the repository root from their own path, so they can be run from anywhere:

```bash
# Find an asset by filename and by manifest key.
node .opencode/skills/carom-game-decoder/scripts/find-asset.cjs "Ship Unlock"

# Search the decoded JSON (dump/data/levels is skipped unless --all).
node .opencode/skills/carom-game-decoder/scripts/dump-search.cjs "Ship Specialty"
node .opencode/skills/carom-game-decoder/scripts/dump-search.cjs "CBallPlugInFireBall" --all --limit=30

# Inspect an overlay: item classes, IDs, text, images, sequences and positions.
node .opencode/skills/carom-game-decoder/scripts/overlay-dump.cjs "ShipSpecialtyOverlay"
node .opencode/skills/carom-game-decoder/scripts/overlay-dump.cjs "Interface/Main Menu" --json

# List matching sprite keys, then render any sequence as a labelled frame grid.
node .opencode/skills/carom-game-decoder/scripts/sprite-sheet.cjs --list "Selectable Player Balls"
node .opencode/skills/carom-game-decoder/scripts/sprite-sheet.cjs "Ball/Selectable Player Balls/Ball" --step=4
node .opencode/skills/carom-game-decoder/scripts/sprite-sheet.cjs "Effects/Ball Unlock" --step=2

# Explore level packs and the rounds inside one pack.
node .opencode/skills/carom-game-decoder/scripts/level-info.cjs --list "Planets STANDARD"
node .opencode/skills/carom-game-decoder/scripts/level-info.cjs "Ricochet Station"

# Effect-specific shortcuts (same metadata, friendlier names).
node .opencode/skills/carom-game-decoder/scripts/effects-sheet.cjs
node .opencode/skills/carom-game-decoder/scripts/effect-grid.cjs "Ship Unlock" 2 /tmp/ship-unlock.png
```

Use `find-asset.cjs` first when you only know a label or part of a filename.
Use `overlay-dump.cjs` when a screen is built from `Text Overlays`, then pass
the `Image` / `Sequence` values it prints to `sprite-sheet.cjs`. Use
`dump-search.cjs` when you need to find which document references a class,
sound, power-up, tutorial or sprite key. Use `level-info.cjs` to connect a
round to its background, brick count and power-up restrictions.

### 2.3. Inspect saves (`Stats.dat` + `Levelsets.dat`)

The original save is a pair of files, and both are exposed through the API:

- `Stats.dat` (`CStats`): player, experience, per-round-set `Career Totals`,
  `Career Best`, `Last Game Played`, rings and achievements.
- `Levelsets.dat` (`CRoundSetInfoCache`): cached level set metadata
  (`File Name`, `Author`, `Description`, `Total Rounds In Set`).
- `Stats.dat` keys progress by `Round Set Name`; `Levelsets.dat` keys the same
  names by `File Name`. `SaveGame` joins them.

```js
const save = await game.saveGame();
const profile = await game.profile();

save.entries;   // merged cache order + extra Stats.dat entries
save.selected;  // resolved from Selected Round Set
save.progressFor('1 Main 1 Ricochet Station');
await game.importSave({ stats, levelsets }); // Buffer/Uint8Array/JSON/tree
await game.exportOriginalSave();             // { stats, levelsets } bytes
```

From the CLI, use `stats decode|encode` and `levelsets decode|encode` for
lossless JSON round-trips. Dump output lives in `dump/data/profile/`
(`Stats.dat.json` and `Levelsets.dat.json`).

### 3. Understand animation in the data, not just by eye

Game sprites are sequences (`CSequence`). Each frame has `Left`, `Top`,
`Right`, `Bottom`, `UpperLeftXOffset`, and `UpperLeftYOffset`.

- A horizontal 40-frame sheet of 21x22 frames is 840x22.
- The correct loop duration is `frames / FPS`, not a hardcoded value.
- Frames can have different sizes and offsets; for simple uniform icons, a
  horizontal sheet + `steps(frames)` is enough.
- For effects with a hot spot, use each frame's offsets.
- Always handle `Frame Info` being either an array or a single object, and filter
  out entries that are not objects.

### 4. Reproduce the problem in the browser

Do not trust TypeScript/Sass alone. The CSS that reaches the browser is the
truth.

1. Check whether a Vite server is already running (usually
   `http://localhost:1420`). If not, start `npm run dev`.
2. Vite serves the compiled modules. You can inspect the real CSS:

```bash
curl -s 'http://localhost:1420/src/web/sass/_main-menu.scss' | grep -n "my-class"
```

3. To test an isolated animation, create a temporary HTML file with the same CSS
   and open it in headless Chromium. To advance the animation from JS:

```js
const [animation] = element.getAnimations();
animation.currentTime = 500;
console.log(getComputedStyle(element).transform);
```

4. Remember that Chromium with `--virtual-time-budget` may not advance CSS
   animations on its own; use `getAnimations()` to inspect them.

### 5. Suspect specificity and the cascade

This is exactly where the balls issue came from: the rule

```scss
.menu__slot img {
  width: 60%;
  height: 60%;
  object-fit: contain;
}
```

beat `.menu__ball-sheet` and squeezed the whole sheet inside the button. The
animation existed, but it was invisible in practice.

Whenever an animation or image "does not work":

- Inspect the computed CSS, not only the file you edited.
- Watch out for broad selectors (`img`, `button img`, `&__slot img`).
- Prefer direct child selectors (`> img`) or explicit classes.
- Confirm the element has width/height and `overflow: hidden` to show only one
  frame.

### 6. Fix it in the right layer

- Game data/rules: `src/data/` or `src/api/`.
- Screen adaptation: `src/web/` or `src/canvas/`.
- When adding a sprite helper, prefer `src/web/utils/sprites.ts` to avoid
  duplicating metadata parsing.
- If the game data provides FPS, frame count, and offsets, use them instead of
  magic constants.

### 7. Validate for real

```bash
npx tsc --noEmit -p tsconfig.json
npx prettier --check "src/**/*.{js,ts}"
node test/web.mjs
npm test
```

For changes in `src/data/` or `src/api/`, also run the full suite
(`npm test -- --no-pass`) and update the validators under `test/` with it.

## Quick checklist

- [ ] I know which document/sprite/sequence the game uses.
- [ ] I checked `CSequence`, `Frame Info`, FPS, and real dimensions.
- [ ] I confirmed the CSS/JS the browser is receiving.
- [ ] I checked specificity, element size, and overflow.
- [ ] The fix is in the right layer.
- [ ] `tsc`, Prettier, and the relevant tests pass.

## Signs you are on the wrong track

- You are guessing timing, size, or frame values without looking at the dump.
- The animation "does not show up" but the CSS looks right: check cascade,
  zero size, `overflow`, or whether another element covers it.
- The original data has a field you are ignoring (FPS, offsets, `Use Every`,
  empty frames).
- You are changing `src/data/` only to satisfy the screen.
