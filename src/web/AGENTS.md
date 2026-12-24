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

## Layout

```text
src/web/
  main.ts                 The entry point index.html loads.
  sass/main.scss          The stylesheet index.html links.
  sass/_base.scss         The document and the board.
  sass/_cursors.scss      The pointer, in the game's own art.
  sass/_loading.scss      The animated loading screen.
  sass/_movie.scss        The opening movie overlay.
  sass/_splash.scss       The publisher splash.
  sass/_variables.scss    The palette, the type and the board size.
  utils/cursors.ts        Publishes `Game#cursors()` as `--cursor-*`.
  utils/builder.ts        Runs the builder, and picks the folder it runs on.
  utils/dump.ts           Where `r-dump.dat` is, on both platforms.
  utils/environment.ts    `isTauri()` and `isTestEnvironment()`.
  utils/fonts.ts          Publishes the dump's font families as `@font-face`.
  utils/game.ts           Opens the game from a path (`openGame()`).
  utils/log.ts            Writes each file loading step to the console.
  utils/preload.ts        Decodes cursors and menu assets into memory.
  audio/music.ts          Owns the background music currently playing.
  utils/sprites.ts        Finds sprites by path and turns them into blob URLs.
  ui/dump-prompt.ts       The panel a client with no game shows.
  ui/build-panel.ts       The "build it for me" console of the desktop window.
  ui/error-screen.ts      The screen of last resort, and the global handlers.
  ui/intro-movie.ts       Plays the opening movie, skippable with any key.
  ui/loading-screen.ts    The animated loading screen of the boot.
  ui/sound.ts             The few sounds the client itself plays.
  ui/splash-screen.ts     Shows and fades out the Reflexive logo.
  input/context-menu.ts   The right button, which belongs to the board.
  input/shortcuts.ts      F11 and F12.
  test/test-api.ts        `window.carom`, the hooks a test drives.
  favicon*.png, icon-*.png, favicon.ico, apple-touch-icon.png
                          Rendered from `images/logo.png` by `npm run icons`.
```

## What belongs here

| Thing                                         | Why here                                                 |
| :-------------------------------------------- | :------------------------------------------------------- |
| `document`, `window`, `requestAnimationFrame` | Nothing below this layer may touch the DOM.              |
| The `<canvas>`, its size and the DPR          | The renderer receives a context, it does not create one. |
| Input (keyboard, pointer, gamepad)            | Translated into calls on the `src/api/` model.           |
| The Tauri bridge (`@tauri-apps/api`)          | Saving, the window, the updater.                         |
| Which engine `src/canvas/` to use             | One import, in one place.                                |

## When the client breaks

`main.ts` installs `ui/error-screen.ts` before it does anything else, so a
failure anywhere below it is a panel and not a black window: the error, its
stack, the browser and the URL, in a block the player can copy. The game is
over at that point — the panel is the only thing left on the page.

The dump prompt is the one failure that is not one: a client with no game
offers to build one (desktop) or to take the archive (tab), and only a
failure to do either ends up on the error screen.

## The page is not a document

A game has no text to select, so `_base.scss` turns selection off on the root
and gives it back to the two things that need it: a field (`input`, `textarea`,
`[contenteditable]`) and anything marked `.selectable`. Without the first rule
every drag across the board paints a selection, and the page looks like a
spreadsheet the first time someone misses a brick.

## The browser is not

A game owns its input, so the two things the browser does with the mouse and
the keyboard are taken away from it:

|                | where it goes                                             |
| :------------- | :-------------------------------------------------------- |
| right click    | an event on the canvas (`carom:contextmenu`), and no menu |
| <kbd>F11</kbd> | full screen, through the window or the Fullscreen API     |
| <kbd>F12</kbd> | the developer tools of the desktop window                 |

The one exception is a field: the menu of an `<input>` is how a player copies
and pastes, so `context-menu.ts` lets it through. That is the same list as the
`user-select` rule in `_base.scss`, on purpose.

## The pointer is part of the game

The browser draws the cursor, so the only way to wear the game's art is
`cursor: url(…)` — and the images are in the dump, which is not part of the
repository. `sass/_cursors.scss` therefore carries no URL: it names one custom
property per cursor, and [`utils/cursors.ts`](utils/cursors.ts) fills them in
from the model, once `Game#cursors()` has read the dump.

```ts
applyCursors(await game.cursors(), { root: game.root });
```

The property of a cursor is its name, kebab-cased and prefixed with
`--cursor-`, and its value is the image **and** the hot spot the sequence
stores, so a rule never repeats a coordinate:

```css
.cursor-pointer {
  cursor: var(--cursor-pointer), pointer;
}
```

A build without a dump sets no property at all, every rule is invalid and the
browser keeps the system cursor — which is why the whole theme is one
`applyCursors()` call in `main.ts` and not a required step.

## SASS

`index.html` links one file, `sass/main.scss`, and the partials under it are an
implementation detail: `_variables` holds what the others are allowed to name (a
colour, a font, the size of the board), and `_base` and `_cursors` are the
rules. A partial starts with an underscore and is never linked.

## Where the game comes from

The client ships no assets: it plays the `r-dump.dat` the builder writes, and
finding it is the first thing `main.ts` does.

|          | desktop                                   | tab                            |
| :------- | :---------------------------------------- | :----------------------------- |
| where    | next to the executable                    | the origin private file system |
| found by | the `dump_file` command                   | `stat` on the OPFS             |
| missing  | a panel asking for the file, with a retry | a picker, once                 |

`utils/dump.ts` answers "where is it", `ui/dump-prompt.ts` asks for it when the
answer is "nowhere", and `utils/game.ts` opens it — as bytes through the Rust
side of the window, or as a path through `#api/`, which is the only layer that
knows what a dump looks like.

The desktop window goes one step further: `ui/build-panel.ts` asks for the
folder the game is installed in and runs `src/builders/index.js` on it
(`utils/builder.ts`, and the `build_dump` command), streaming every line of the
CLI into the panel. A build that works presses the "try again" of the page; one
that does not says so and plays the error sound.

The import of `#api/` is dynamic on purpose: it reads the dump through the
platform file system, and a static import would drag the server half into the
initial chunk.

## Every file load is logged

The client must show in the browser console the whole file loading process:
where the archive was looked up, whether it was found, the path chosen, the
bytes read or stored, the file picked or dropped, every builder line, and
whether opening the game succeeded or failed. Log through
[`utils/log.ts`](utils/log.ts) (`logLoad()`, prefixed with `[carom]`) at each
of those steps, including new ones; never silence a load step, because the
console is the only place a player can see what the client is doing.

## The test hooks

`window.carom` is the seam a browser or Tauri test drives. It is installed by
[`test-api.ts`](test/test-api.ts) behind the `__TEST_API__` constant that
`vite.config.ts` injects, so a release build removes the branch and the chunk
behind it. [`environment.ts`](utils/environment.ts) is the only module that
answers the two questions the client asks about its environment:

|                       | `vite` | `tauri dev` | `vite build` |
| :-------------------- | :----- | :---------- | :----------- |
| `isTauri()`           | false  | true        | per target   |
| `isTestEnvironment()` | true   | true        | false        |

Two rules keep it from becoming a public API by accident:

- **A release never installs it.** `main.ts` reads `__TEST_API__` directly (a
  constant, so the dynamic `import()` is dropped when it is off), which is why
  the check is not hidden behind a helper.
- **It only exposes what already exists.** A namespace per area
  (`carom.catalog` today, plus `carom.game` with the live `Game` instance the
  client booted with) that re-exports `src/api/` — never a second
  implementation, and never anything the game itself cannot do.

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
