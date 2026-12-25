# `src/canvas/vanilla/` — the plain-canvas engine

> **Current status:** this is the contract for the future plain-canvas engine;
> no implementation lives here yet. The current UI is DOM/CSS in
> [`src/web/`](../../web/AGENTS.md).

The reference renderer, and the one that must always work: the game drawn with
nothing but `CanvasRenderingContext2D`. No engine, no shader, no dependency
beyond the platform — if a frame looks wrong here, the bug is in the game, not
in a library.

```js
import { createRenderer } from '#canvas/vanilla/index.js';

const renderer = createRenderer(canvas);

function frame() {
  renderer.draw(simulation);
  requestAnimationFrame(frame);
}
```

## Why it exists

- **It is the fallback.** A machine where WebGL is unavailable still plays.
- **It is the reference.** When a second engine disagrees with this one about
  where a brick is, this is the one that is right.
- **It is the test target.** Plain 2D calls are the easiest thing to assert
  against, so the shared behaviour of every engine is proven here.

## Rules

- **Canvas 2D only.** `ctx.drawImage`, `fillRect`, `save`/`restore` and
  friends. A new dependency has to earn its place in the whole layer, not here.
- **The context is given, never created.** No `getContext` on a `document` this
  folder did not receive, and no `requestAnimationFrame`: `src/web/` owns the
  loop so that pausing, tab-visibility and the Tauri window all behave.
- **Assets arrive decoded.** The renderer draws an `ImageBitmap`/`HTMLImageElement`
  it was handed; loading a PNG is not its job.
- **Same public shape as every sibling engine** in
  [`..`](../AGENTS.md#one-folder-per-engine), so `src/web/` can swap one for
  the other without a branch.
