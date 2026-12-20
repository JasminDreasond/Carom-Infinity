# `src/web/` — the browser shell (layer 5)

The only layer that knows a browser exists. It boots, finds the `<canvas>`,
loads a `Game` from `src/api/`, hands it to an engine in `src/canvas/` and then
gets out of the way, one frame at a time.

```ts
import { load } from '#api/index.js';
import { createRenderer } from '#canvas/vanilla/index.js';

const game = await load('r-dump.dat');
const [key] = await game.packKeys();
const simulation = game.play(await game.pack(key), { seed: 'run-1' });
const renderer = createRenderer(document.querySelector('canvas')!);

requestAnimationFrame(function frame() {
  renderer.draw(simulation);
  requestAnimationFrame(frame);
});
```

The same file runs in a tab (`npm run dev`) and inside the desktop window
(`npm run tauri -- dev`); the only difference is who serves the page.

## What belongs here

| Thing                                         | Why here                                                 |
| :-------------------------------------------- | :------------------------------------------------------- |
| `document`, `window`, `requestAnimationFrame` | Nothing below this layer may touch the DOM.              |
| The `<canvas>`, its size and the DPR          | The renderer receives a context, it does not create one. |
| Input (keyboard, pointer, gamepad)            | Translated into calls on the `src/api/` model.           |
| The Tauri bridge (`@tauri-apps/api`)          | Saving, the window, the updater.                         |
| Which engine `src/canvas/` to use             | One import, in one place.                                |

## What does not

- **Game rules** — `src/data/` and `src/api/` decided already.
- **Drawing** — that is `src/canvas/`, and it stays swappable.
- **Decoding** — a `.RicochetI` is parsed by `src/builders/` long before a
  browser is involved.
- **`process`, `node:*`, the file system.** In a tab they do not exist; under
  Tauri the answer is a command, not a `node:fs` import.

## Rules

- **May import** `#api/`, `#canvas/`, `#data/`, `#types/` and `#utils/`. It is
  the only layer allowed to import all of them, and the only one nothing else
  may import.
- **Types come from [`src/types/`](../types/AGENTS.md).** The `.ts` files here
  are type-checked against the same ambient interfaces as the rest of the
  project (`tsc --noEmit`), so a document is described once.
- **One entry point.** `main.ts` is what `index.html` loads; everything else is
  imported from it. A new screen is a module, not a second `<script>`.
- **The frame is sacred.** Work that can happen once (load, decode, measure)
  does not run inside `requestAnimationFrame`.
