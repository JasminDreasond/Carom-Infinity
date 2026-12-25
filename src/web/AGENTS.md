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

## Boot and file loading order

This is the contract of the client: the order below is the order the player
sees, and every step reads the dump through `#api/`, never from disk. Keep this
list and `main.ts` in sync.

1. **Open the dump** — `locateDump()` / `promptForDump()` and `openGame()`
   resolve the archive or folder into a `Game`.
2. **Opening movie** — `ui/intro-movie.ts` plays `Movies/*.mp4` before anything
   else is decoded. Any key or click skips it.
3. **Cursors** — `utils/cursors.ts` (`loadCursors()`) publishes the game's
   cursors as `--cursor-*` in a `<style id="carom-cursors">` in the head. This
   happens immediately after the movie, before any screen is shown.
4. **Fonts** — `utils/fonts.ts` loads every official family from the dump into
   `@font-face` rules (`<style id="carom-fonts">`) and exposes them as
   `--font-*` / `--font-game` (`<style id="carom-font-variables">`).
5. **Splash** — `ui/splash-screen.ts` fades in the Reflexive logo, starts
   `Music/Theme` through `audio/music.ts` and fades the logo out.
6. **Loading screen** — `ui/loading-screen.ts` shows `Splash Screens/Splash`
   with `Ball/Selectable Player Balls/Ball` animated over the board, the text
   `Loading...` and the current status underneath.
7. **Preload** — `utils/preload.ts` decodes every cursor and menu sprite into
   memory and loads the player save (`Game#profile()`) before the loading
   screen is allowed to fade out, reporting progress to it.
8. **First run** — when there is no save profile yet (or it has no player
   name), `ui/player-name.ts` blocks on a mandatory name prompt and writes the
   first save with `Game#createProfile()` before the menu is mounted.
9. **Ready** — the loading screen fades out, the live `Game` is published to
   `window.carom.game` in development, and the shell reports ready.

Rules that keep this predictable:

- **One module per concern.** Movie, cursors, fonts, splash, loading screen,
  music and preload each own their own DOM, `<style>` and cleanup; `main.ts`
  only sequences them.
- **No inline style on `<html>`.** Cursor variables, `@font-face` and font
  variables each live in their own `<style>` in the document head.
- **Everything comes from the dump.** Sprites, audio, movies and fonts are read
  through `Game`/`Dump` (bytes or blob URLs) so folder and `r-dump.dat` behave
  the same.
- **Every load step is logged** through `utils/log.ts`.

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
  sass/_settings-menu.scss The Options dialog.
  sass/_variables.scss    The palette, the type and the board size.
  utils/cursors.ts        Publishes `Game#cursors()` as `--cursor-*`.
  utils/builder.ts        Runs the builder, and picks the folder it runs on.
  utils/dump.ts           Where `r-dump.dat` is, on both platforms.
  utils/environment.ts    `isTauri()` and `isTestEnvironment()`.
  utils/fonts.ts          Publishes the dump's font families as `@font-face`.
  utils/game.ts           Opens the game from a path (`openGame()`).
  utils/log.ts            Writes each file loading step to the console.
  utils/media-cache.ts    Owns every blob: URL through TinyMediaCache.
  utils/preload.ts        Decodes cursors and menu assets into memory.
  audio/library.ts        Finds a sound in the audio manifest.
  audio/music.ts          Owns the background music currently playing.
  audio/sfx.ts            Plays one-shot sounds from the dump.
  utils/settings.ts       Live settings store shared by Options and audio.
  utils/sprites.ts        Finds sprites, reads CSequence/sheetW/sheetH and paints frames.
  ui/effect.ts            Plays the select and unlock effects over the menu.
  ui/dump-prompt.ts       The panel a client with no game shows.
  ui/build-panel.ts       The "build it for me" console of the desktop window.
  ui/error-screen.ts      The screen of last resort, and the global handlers.
  ui/intro-movie.ts       Plays the opening movie, skippable with any key.
  ui/loading-screen.ts    The animated loading screen of the boot.
  ui/main-menu.ts         The main menu, with direct ship and ball selection.
  ui/player-name.ts       The mandatory first-run prompt that names the save.
  ui/selectable-menu.ts   The ship and ball pickers opened from the menu.
  ui/settings-menu.ts     The Options dialog opened from the main menu.
  ui/sound.ts             The few sounds the client itself plays.
  ui/splash-screen.ts     Shows and fades out the Reflexive logo.
  input/context-menu.ts   The right button, which belongs to the board.
  input/shortcuts.ts      F11 and F12.
  test/test-api.ts        `window.carom`, the hooks a test drives.
  favicon*.png, icon-*.png, favicon.ico, apple-touch-icon.png
                          Rendered from `images/logo.png` by `npm run icons`.
```

## UI patterns

- **Adapt values here, not below.** `src/data/`, `src/types/` and `src/api/`
  keep the dump's original numbers, strings and paths. Any conversion to CSS,
  percentages, canvas coordinates, labels or formatting for the modern
  environment belongs in `src/web/` (or `src/canvas/`), never in the layers
  below.
- **Loading screens always go through [`ui/loading-screen.ts`](ui/loading-screen.ts).**
  When the game needs to wait for something (boot, a level, a transition,
  a rebuild), call `createLoadingScreen(game)`, drive it with `update(label,
loaded, total)` and finish with `await done()`. Never build a second loading
  overlay in a feature: extend the shared screen instead so the splash art,
  the animated ball, the fonts and the fade out stay identical everywhere.
- **Screens are modules under `ui/`.** Each one owns its DOM, its stylesheet
  partial (`sass/_<name>.scss`, imported from `main.scss`) and its cleanup.
  A screen never reaches into another screen's elements.
- **The game screen is always responsive.** The stage is a 4:3 canvas scaled
  with the viewport (`min(100vw, 100vh * 4 / 3)`), so every overlay, preview,
  icon, label and effect must use `%`, `clamp()` or the `800x600` coordinate
  helpers (`place()`, `center()`, `placeTopLeft()`) instead of fixed pixel
  positions/sizes. When adding a sprite preview, size it from its native
  dimensions relative to the `800x600` frame and let the stage scale it; never
  hardcode a viewport pixel size that only works at one resolution.
- **A new save must be named first.** `main.ts` never opens the main menu
  while `needsPlayerName(profile)` is true: `ui/player-name.ts` is modal and
  saves through `Game#createProfile()`, which also seeds the starter ship and
  ball.
- **Options go through `utils/settings.ts`.** The Options dialog writes the
  shared `settings` store (`save/settings.json`), which persists every change
  and notifies the audio engine; music and effects read their volume/mute state
  from it instead of keeping local copies.
- **Ship and ball pickers go through `Game#select()`.** The player can pick
  directly on the main menu frame (ship grid and ball ring) or through
  `ui/selectable-menu.ts`; both write the selected path to the profile and
  save immediately so the choice survives a reload. They stay in sync through
  the `carom:selectable` event.
- **One concern per utility.** Dump lookups and decoding belong in `utils/`:
  `sprites.ts` for images, `fonts.ts` for `@font-face`, `cursors.ts` for the
  pointer, `music.ts` (under `audio/`) for music, `preload.ts` for the boot
  assets. Do not duplicate a lookup that already exists there.
- **Animated sprites go through `utils/sprites.ts`.** Never animate a sheet
  with raw CSS `steps()`/`background-position` hacks or stretch a sheet with
  `background-size: 100% 100%`. Read the sequence with `spriteSequence()` /
  `spriteFrameInfo()`, get the blob URL with `spriteUrl()`, and let
  `createAnimatedSprite()`, `fitSprite()` and `paintSprite()` do the framing.
  That is the same path the main menu tooltip uses, so offsets, DPI scaling and
  frame boundaries stay identical everywhere. A new animated element must reuse
  these helpers (or extend them) instead of writing a second sprite player.
- **Use every official document field; never recompute or hardcode it.**
  Sprite documents already carry `sheetW`/`sheetH`; `.Frame` entries carry
  `hotspot`; and every `.Sequence` carries `CSequence` (`Frames Per Second`,
  `Blit Type`, `X Offset`, `Y Offset`, `Use Every`,
  `Always Include Last Frame`, `Center Hot Spot`, `Blended With Black`,
  `Crop Clor 0`, `Use 8 Bit Alpha`, `Run Length Encode`, `Do Dither`,
  `Loss Less 2`, `JPEG Quality 2`, `Dynamic Properties`) plus
  `CSequenceFrameInfoList` (`FPS`, `WasRLE`, `Flags`, `BlitType` and the
  `Frame Infos` rectangles `Left`/`Top`/`Right`/`Bottom` and
  `UpperLeftXOffset`/`UpperLeftYOffset`). `utils/sprites.ts` is the single
  reader of that document and exposes all of it:
  `sheetW`/`sheetH` are the native sheet size, `Use Every` is the frame
  stride, `Always Include Last Frame` appends the last frame when the stride
  skips it, `Center Hot Spot` is the fallback hotspot when an offset is
  missing, `X`/`Y Offset` are applied by one-shot effects,
  `Dynamic Properties.Sequence of Coordinates` becomes `coordinates`, and
  `CSequenceFrameInfoList` metadata is exposed as `frameListFps`, `wasRLE`,
  `flags` and `blitType`. The `CSequence` codec fields are exposed under
  `codec` and are not re-interpreted at runtime because the builder already
  applied them when writing the PNG. `.Frame` hot spots are read with
  `spriteHotspot()` and subtracted wherever a frame is placed by its hot spot
  (main menu decorations, credits art). When adding a new field from the dump,
  consume it here instead of duplicating metadata parsing in a screen.
- **Overlay documents are read in full too.** `MainMenu`, `MyStuff` and
  `ShipSpecialty` keep `Text Font` and `Frame To Preview On`; the main menu
  loads the frame named by `Frame To Preview On`; frame overlays keep
  `Opacity`; sequence overlays keep `Sequence`/`Scale`/`Rotate`/`Opacity`;
  `MyStuff` markers keep `Title`, `Tool Tip` and `Size Automatically`; and
  `MyStuff` buttons keep their full `CFrameOverlayButton` metadata
  (`Normal`/`Hover`/`Pressed Image`, `Skin Theme`, justifications, maximum
  size, toggle state and `Get Position From Images`). Do not drop a field just
  because the current screen does not paint it yet.
- **Sprite warnings are visible.** A malformed `Frame Infos.Item Count` is
  logged through `logLoad()` and also dispatched as `carom:sprite-warning`,
  which `main.ts` shows as a toast. `Cursor` mirrors `SpriteSequence` with
  `codec`, `coordinates`, `declaredFrameCount`, `wasRLE`, `flags` and
  `blitType`.
- **Every object URL goes through `utils/media-cache.ts`.** Never call
  `URL.createObjectURL()` or `URL.revokeObjectURL()` directly in `src/web/`.
  `media-cache.ts` wraps `TinyMediaCache` and reference-counts each cache key:
  `loadMediaBytes(key, type, loader)` / `loadMediaBlob(key, loader)` check the
  cache **before** invoking the loader and deduplicate concurrent reads;
  `cacheMedia(key, blob)` / `cacheMediaBytes(key, bytes, type)` are the
  low-level primitives when the bytes are already in hand. All of them take a
  reference; `releaseMedia(key)` drops it and revokes the URL only when the
  last consumer is gone. `getMediaUrl(key)` / `getMediaBlob(key)` read without
  taking a reference and `clearMediaCache()` drops everything. Prefix keys by
  asset kind (`sprite:`, `audio:`, `sfx:`, `movie:`, `font:`, `cursor:`,
  `preload:`, `sound:`) so two concerns never collide. Sprites go through
  `spriteUrl()` / `spriteUrlByKey()` and release with `releaseSpriteUrl(key)`;
  one-shot assets (effects, splash, loading screen, movies, sounds) **must**
  release when they finish, while session-long assets (main menu, fonts,
  cursors) stay cached until the page unloads.
- **No inline style on `<html>`.** Dynamic CSS variables live in their own
  `<style>` in the document head, named after the concern
  (`carom-cursors`, `carom-fonts`, `carom-font-variables`).
- **Every load step is logged** through `utils/log.ts` (`logLoad()`).

## Keeping this guide in sync

When you add, rename or change a standard feature in this folder — a boot
step, a screen, a utility, a style partial, an asset loading rule or a new
convention — update this `AGENTS.md` in the same change. If the change makes
an instruction here stale, fixing the code is not finished until this file
matches it.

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
await loadCursors(game);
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
`loadCursors()` call in `main.ts`, right after the opening movie.

During the opening movie the pointer is hidden (`body.cursor-hidden`) until
`loadCursors()` finishes, so the player never sees the system cursor flash
before the game's own. The error screen always calls `resetCursors()`: a crash
must unload the game cursors and give the operating system's pointer back.

### When to use each cursor

| Moment                              | What is shown                                                    | Who owns it        |
| ----------------------------------- | ---------------------------------------------------------------- | ------------------ |
| Opening movie                       | Nothing (`body.cursor-hidden`) until the game cursors are loaded | `main.ts`          |
| Gameplay, menus and overlays        | The game's own cursor (`--cursor-*` from the dump)               | `utils/cursors.ts` |
| Error screen (`ui/error-screen.ts`) | The operating system's cursor, always                            | `resetCursors()`   |

### Cursor Class Mapping (UI to CSS)

When creating UI components, use the following classes to apply the appropriate game cursor. **Never hardcode `url()` in a component; always use the provided utility classes.**

| Context / Element                                 | CSS Class             | Visual Intention          |
| :------------------------------------------------ | :-------------------- | :------------------------ |
| Links, buttons, checkboxes, radio, custom buttons | `.cursor-pointer`     | Hand/Pointer              |
| Text inputs, textareas, contenteditable           | `.cursor-text`        | I-Beam                    |
| Dragging, grabbing, moving, all-scroll            | `.cursor-move`        | Four arrows               |
| Horizontal resize (East-West)                     | `.cursor-ew-resize`   | Horizontal double arrow   |
| Vertical resize (North-South)                     | `.cursor-ns-resize`   | Vertical double arrow     |
| Diagonal resize (NW to SE)                        | `.cursor-nwse-resize` | Diagonal double arrow     |
| Diagonal resize (NE to SW)                        | `.cursor-nesw-resize` | Other diagonal            |
| Precision / Crosshair                             | `.cursor-crosshair`   | Crosshair                 |
| Copy / Adding                                     | `.cursor-copy`        | Plus                      |
| Delete / Disabled / Not-allowed                   | `.cursor-delete`      | Crossed out / Not-allowed |
| Loading / Busy / Waiting                          | `.cursor-wait`        | Animated spinner          |

- The default pointer is the `MouseCursor` sprite; every `--cursor-*` comes
  from `Game#cursors()` and is written to `<style id="carom-cursors">`.
- Use the `.cursor-*` classes from `sass/_cursors.scss` to pick a specific
  game cursor; never hardcode `url(...)` in a component.
- `resetCursors()` is the only way to go back to the system pointer, and the
  error screen calls it before painting anything.

## SASS

`index.html` links one file, `sass/main.scss`, and the partials under it are an
implementation detail: `_variables` holds what the others are allowed to name (a
colour, a font, the size of the board), and `_base`, `_cursors`, `_loading`,
`_movie`, `_splash` and `_dialog` are the rules. A partial starts with an
underscore and is never linked.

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
- **The loading screen is drivable from the console.** In development,
  `await carom.loading.show()` opens the real loading screen and
  `await carom.loading.hide()` fades it out, so transitions can be tested
  without replaying the boot.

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
