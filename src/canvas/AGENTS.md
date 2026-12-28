# `src/canvas/` — the renderer (layer 4)

> **Current status:** no canvas engine is checked in yet. The UI in
> [`src/web/`](../web/AGENTS.md) is currently DOM/CSS; this folder is reserved
> for the canvas renderer described below.

The game state is not the picture. `src/api/` owns the first; this folder owns
the second: it takes the model the layer below hands over and puts pixels on a
`<canvas>`.

```js
import { createRenderer } from '#canvas/vanilla/index.js';

const renderer = createRenderer(canvas);
renderer.draw(simulation); // the state goes in, nothing comes out
```

Nothing here reads a file, opens a socket or imports `src/api/`: a renderer is a
pure function of the state it is given, which is what makes the same code work
in a browser, in Tauri and in a test with no canvas at all.

## One folder per engine

Every subfolder must be a **complete, interchangeable implementation** of the
same contract — a different way of drawing the same game, never a different
game:

| Folder                 | Engine                                                     |
| :--------------------- | :--------------------------------------------------------- |
| [`vanilla/`](vanilla/) | Plain `CanvasRenderingContext2D`. No third-party renderer. |

Adding an engine (WebGL, WebGPU, an offscreen renderer for tests) means adding a
sibling folder with the same entry points. It does **not** mean touching
`src/web/`: the shell picks an engine by importing one, so the choice stays in
one place.

## Rules

- **Adapt values here, not below.** The model and the API keep the dump's
  original numbers, strings and paths; turning them into pixels, scales or
  labels is the renderer's job, never the data layer's.
- **No game rules.** A renderer that decides whether a brick broke is a bug:
  `src/data/` and `src/api/` already decided. Read the state, draw it.
- **No I/O, no `fetch`, no `document`.** The canvas is handed in and the DOM
  belongs to [`src/web/`](../web/AGENTS.md), `requestAnimationFrame`
  included: a renderer draws a frame when it is asked to.
- **May import** `#data/` (the model) and `#utils/`. Must **not** import
  `#api/` (the loader), `#builders/` or `#web/`.
- **Types come from [`src/types/`](../types/AGENTS.md)** like everywhere else;
  the canvas does not redeclare a document to read one field.
- **The frame budget is a feature.** These files run 60 times a second: no
  allocation in a loop, no `JSON.parse`, no layout read per brick.
- **Render modded data, never hardcoded assets.** Sprites, music and documents
  can come from an enabled `.red` mod through the API layer; read them through
  `Game`/`Dump` and never assume a fixed asset list or file on disk.
