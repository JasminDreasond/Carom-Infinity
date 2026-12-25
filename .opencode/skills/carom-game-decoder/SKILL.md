---
name: carom-game-decoder
description: Decode how Ricochet Infinity / Carom Infinity works from the dump and source code, following the real data (documents, sprites, sequences, and metadata) all the way to client rendering. Use when investigating animations, sprites, effects, menus, dump data, or any behavior that must match the original game.
metadata:
  version: "1"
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