# `src/web/` — the browser shell (layer 5)

The only layer that knows a browser exists. It boots, finds the `<canvas>`,
loads a `Game` from `src/api/` and renders the DOM/CSS screens the player
interacts with: the opening movie, splash, loading screen, main menu, ship and
ball pickers, first-run prompt and Options dialog. `src/canvas/` is reserved
for the in-game canvas renderer; the current UI is DOM/CSS.

The same code runs in a tab (`npm run dev`) and inside the desktop window
(`npm run tauri -- dev`); the only difference is who serves the page.

## Boot and file loading order

This is the contract of the client: the order below is the order the player
sees, and every step reads the dump through `#api/`, never from disk. Keep this
list and `main.ts` in sync.

1. **Open the dump** — `installErrorScreen()` is installed first, then
   `hydrateCatalogUrl()` restores the default catalog URL stored in the app
   data folder (the `Catalog URL` extracted from `data2.dat` by the desktop
   window build), then `locateDump()` / `promptForDump()` and `openGame()`
   resolve the archive or folder into a `Game`. `settings.load(game)` restores
   `save/settings.json`. `i18n/index.ts` then initializes TinyI18 (English is
   always loaded; the saved language is fetched before anything else) and
   `gameInput.load(game)` applies the selected `shipControls` scheme.
2. **Mods** — `utils/mods.ts` lists the enabled `.red` archives. The TinyI18
   default locale is already initialized before this screen mounts. When there is
   at least one, `ui/mod-boot-screen.ts` covers the page with a black screen
   that lists every mod and its status while the overlay is read and parsed;
   the screen only fades out after the whole batch finishes (or fails), then
   the boot continues with the opening movie.
3. **Opening movie** — `ui/intro-movie.ts` plays `Movies/*.mp4` before anything
   else is decoded. Any key or click skips it.
4. **Cursors** — `utils/cursors.ts` (`loadCursors()`) publishes the game's
   cursors as `--cursor-*` in a `<style id="carom-cursors">` in the head. This
   happens immediately after the movie, before any screen is shown.
5. **Fonts** — `utils/fonts.ts` loads every official family from the dump into
   `@font-face` rules (`<style id="carom-fonts">`) and exposes them as
   `--font-*` / `--font-game` (`<style id="carom-font-variables">`).
6. **Splash** — `ui/splash-screen.ts` fades in the Reflexive logo, starts
   `Music/Theme` through `audio/music.ts` and fades the logo out.
7. **Loading screen** — `ui/loading-screen.ts` shows `Splash Screens/Splash`
   with `Ball/Selectable Player Balls/Ball` animated over the board, the
   `Loading` title with animated dots, a progress bar and the current status
   (`Preparing…` until preload reports progress). A `data-viewport` attribute
   (`base`, `hd`, `qhd`, `uhd`) tunes the vignette for the screen size.
8. **Preload** — `utils/preload.ts` decodes every cursor and menu sprite into
   memory and loads the player save (`Game#profile()`) before the loading
   screen is allowed to fade out, reporting progress to it.
9. **First run** — `loadPlayerLevel(game)` syncs `TinyLevelUp` with the
   profile experience. When there is no save profile yet (or it has no player
   name), `ui/player-name.ts` blocks on a mandatory name prompt and writes the
   first save with `Game#createProfile()` before the menu is mounted. In
   development, the live `Game` is published to `window.carom.game` just before
   this check.
10. **Main menu** — `ui/main-menu.ts` mounts the menu (`boot: ready` is logged
    and the `Ready — WxH.` toast is shown). `main.ts` wires its actions:
    `play` opens `ui/quest-select.ts`, `select` opens `ui/select-menu.ts`,
    `options` opens `ui/settings-menu.ts` and `exit` calls `closeWindow()`.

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
  main.ts                   The entry point index.html loads.
  sass/main.scss            The stylesheet index.html links.
  sass/_variables.scss      The palette, the type and the board size.
  sass/_base.scss           The document, the board and shared modal keyframes.
  sass/_cli.scss            The Developer CLI console of the desktop window.
  sass/_cursors.scss        The pointer, in the game's own art.
  sass/_dialog.scss         The panel a client with no game shows.
  sass/_effect.scss         One-shot ship/ball select and unlock effects.
  sass/_loading.scss        The animated loading screen.
  sass/_main-menu.scss      The main menu and its previews/tooltip.
  sass/_mobile-controls.scss Opt-in touch HUD, hidden until enabled.
  sass/_movie.scss          The opening movie overlay.
  sass/_notify.scss         TinyToastNotify overrides matching the modal palette.
  sass/_player-name.scss    The mandatory first-run prompt.
  sass/_play.scss           Play Game flow, catalog, planet stats and resume dialogs.
  sass/_selectable-menu.scss The chooser, ship/ball pickers and ship tooltip.
  sass/_settings-menu.scss  The Options dialog.
  sass/_splash.scss         The publisher splash.
  i18n/index.ts             TinyI18 setup: English default, lazy locales, unload on switch.
  i18n/dump.ts              Loads dump-native texts into TinyI18 in English.
  i18n/dump-keys.ts         Stable keys used to translate dump-native texts.
  i18n/locales/             Locale dictionaries (en is always loaded; others are lazy).
  input/context-menu.ts     The right button, which belongs to the board.
  input/gamepad.ts          TinyGamepad owner: loads `shipControls` and applies Control Options.
  input/menu-navigation.ts  Keyboard/gamepad focus navigation for every screen.
  input/shortcuts.ts        F5 (dev), F11 full screen and F12 developer tools.
  utils/activation.ts       Browser-only TinyUserActivationDetector gate for audio.
  utils/browser-builder.ts  Runs the builder in the webview when Node.js is missing.
  utils/builder.ts          Runs the builder, and picks the folder it runs on.
  utils/catalog.ts          Loads and persists the default catalog URL in the app data folder.
  utils/catalog-library.ts  Scans, validates, downloads and parses community level sets in rounds/.
  utils/notify.ts           Single TinyToastNotify instance shared by the client.
  utils/play.ts             Unlock rules, suspended checkpoints and catalog filtering/sorting.
  utils/web-builder.ts      Builds r-dump.dat from a folder picked in a browser tab.
  utils/workspace.ts        Files under /workspace for the Developer CLI.
  utils/cursors.ts          Publishes `Game#cursors()` as `--cursor-*`.
  utils/dump.ts             Where `r-dump.dat` is, on both platforms.
  utils/environment.ts      `isTauri()`, `isTestEnvironment()`, `closeWindow()`, `notifyReady()`.
  utils/fonts.ts            Publishes the dump's font families as `@font-face`.
  utils/game.ts             Opens the game from a path (`openGame()`).
  utils/host.ts             Host platform/registry for the Developer CLI (OS/shell plugins).
  utils/tauri-fs.ts         Host file system backend for the `--cli` mode.
  utils/terminal.ts         Runs the `--cli` bridge and reuses the running window.
  utils/level.ts            TinyLevelUp adapter over Profile#experience and the rank table.
  utils/log.ts              Writes each file loading step to the console.
  utils/media-cache.ts      Owns every blob: URL through TinyMediaCache.
  utils/mods.ts             Mods folder (desktop app data or OPFS `/mods`) and upload/delete/toggle.
  utils/profile-events.ts   `carom:profile` event fired when the active profile changes.
  utils/safe-mode.ts        Safe mode flag that boots the game without loading mods.
  utils/modal.ts            Plays the shared close animation of every modal.
  utils/preload.ts          Decodes cursors and menu assets into memory.
  utils/scrollbar.ts        Mounts the mandatory TinyScrollbar overlay on every platform.
  utils/settings.ts         Live settings store shared by Options and audio.
  utils/sprites.ts          Finds sprites, reads CSequence/sheetW/sheetH and paints frames.
  utils/text.ts             Single wrapper around tiny-essentials truncateText.
  audio/library.ts          Finds a sound in the audio manifest.
  audio/music.ts            Owns the background music currently playing.
  audio/sfx.ts              Plays one-shot sounds from the dump.
  ui/effect.ts              Plays the select and unlock effects over the menu.
  ui/cli-console.ts         The Developer CLI console (F10 only).
  ui/dump-prompt.ts         The panel a client with no game shows.
  ui/build-panel.ts         The "build it for me" console of the desktop window.
  ui/error-screen.ts        The screen of last resort, and the global handlers.
  ui/intro-movie.ts         Plays the opening movie, skippable with any key.
  ui/loading-screen.ts      The animated loading screen of the boot.
  ui/mod-boot-screen.ts     Black screen with per-mod status while .red mods load.
  ui/main-menu.ts           The main menu, with direct ship and ball selection.
  ui/mobile-controls.ts     Opt-in touch HUD; enabled from the console only.
  ui/player-name.ts         The mandatory first-run prompt that names the save.
  ui/quest-select.ts        The Play Game quest picker opened by the main menu.
  ui/planet-select.ts       The story planet picker with progress and statistics.
  ui/planet-stats.ts        The full-screen planet completion summary.
  ui/level-select.ts        The universal level picker shared by story and community sets.
  ui/resume-game.ts         The suspended-game dialog shown before a checkpoint is resumed.
  ui/catalog-menu.ts        The community level catalog, filters and stats/rating screens.
  ui/select-menu.ts         The "Select Ship or Ball" chooser.
  ui/selectable-menu.ts     The ship and ball pickers opened from the chooser.
  ui/settings-menu.ts       The tabbed Options dialog opened from the menu.
  ui/ship-specialty.ts      The ship hover/focus power-up tooltip.
  ui/sound.ts               Plays the client's own error sound.
  ui/splash-screen.ts       Shows and fades out the Reflexive logo.
  test/test-api.ts          `window.carom`, the hooks a test drives.
  favicon*.png, icon-*.png, favicon.ico, apple-touch-icon.png
                            Rendered from `images/logo.png` by `npm run icons`.
```

## UI patterns

- **Byte sizes use `formatBytes` from `tiny-essentials/basics/simpleMath`.**
  Never divide by `1024` or hardcode `KiB`/`MiB` in a component; format the
  `{ value, unit }` result (for example `` `${value} ${unit}` ``) so every
  screen shows the same units.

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
  The one exception is [`ui/mod-boot-screen.ts`](ui/mod-boot-screen.ts), which
  runs before the dump is ready and must list the mods being loaded.
- **Screens are modules under `ui/`.** Each one owns its DOM, its stylesheet
  partial (`sass/_<name>.scss`, imported from `main.scss`) and its cleanup.
  A screen never reaches into another screen's elements.
- **Browser build is opt-in.** `dump-prompt.ts` only renders the folder picker
  when `__BROWSER_BUILD__` is on (`browser_build: true` in
  `ricochet.config.json`). The tab build uses `utils/web-builder.ts` and runs
  the DRM gate in folder-only mode: never inspect the machine from the browser.
- **The game screen is always responsive.** The stage is a 4:3 canvas scaled
  with the viewport (`min(100vw, 100vh * 4 / 3)`), so every overlay, preview,
  icon, label and effect must use `%`, `clamp()` or the `800x600` coordinate
  helpers in `ui/main-menu.ts` (`place()`, `center()`) instead of fixed pixel
  positions/sizes. When adding a sprite preview, size it from its native
  dimensions relative to the `800x600` frame and let the stage scale it; never
  hardcode a viewport pixel size that only works at one resolution.
- **Modals animate out through `utils/modal.ts`.** Every overlay
  (`player-name`, `select-kind`, `selectable-menu`, `settings`) adds the
  `is-closing` class and calls `closeModal(overlay, () => overlay.remove())` so
  the shared fade/panel animation in `_base.scss` plays once and the element is
  removed on `animationend` (with a timeout fallback). Do not call
  `overlay.remove()` directly from a close button.
- **A new save must be named first.** `main.ts` never opens the main menu
  while `needsPlayerName(profile)` is true: `ui/player-name.ts` is modal and
  saves through `Game#createProfile()`, which also seeds the starter ship and
  ball.
- **Every screen and asset path must survive `.red` mods.** Any new screen,
  audio, sprite or settings entry must load through `Game`/`Dump` so enabled
  mods can override or extend it. Do not add direct file reads, and keep the
  Mods tab, Safe mode and the error screen's **Start in safe mode** button
  working. When adding a new moddable feature, update the Mods tab and this
  file in the same change.
- **All game text is mandatory TinyI18 (`i18n/index.ts`) — never hardcode
  user-facing strings.** This applies to every screen, component, dialog,
  toast, tooltip, `title`, `aria-label`, placeholder, loading state, empty
  state, error, console/CLI copy, help, credits and attribute rendered to the
  player. Write text only through `t('some.key', params?)` and add the key to
  `i18n/locales/en.ts` plus every supported locale (`pt-BR.ts`, `es.ts`, …).
  Raw text in TS/HTML/`innerHTML`/SCSS is a bug.
  - **English is the default and fallback locale.** It is the only locale
    always in memory. Every other locale is a dynamic import in
    `i18n/locales/` loaded by `setLocale()`; switching rebuilds the TinyI18
    instance with only English + the selected locale so the previous language
    is unloaded. Missing or empty values must fall back to English.
  - **Texts that come from the dump must be loaded from the dump.** Never put
    their English source in a locale file. `i18n/dump.ts` reads them in English
    through `loadDumpStrings()` / `registerDumpStrings()`, and UI code addresses
    them with the stable helpers in `i18n/dump-keys.ts` (`dumpKeys`). Other
    languages may translate any `dump.*` key freely in their locale file;
    untranslated keys keep the English dump text.
  - **Mods can add or override any TinyI18 key.** A `.red` may ship
    `i18n/<locale>.json`; `Mods.js` merges them in load order and `main.ts`
    calls `registerModTranslations(game.modI18n())` after `loadDumpStrings()`.
    Keep this path overlay-friendly and never read mod files outside
    `Game`/`Dump`/`Source`.
  - **Initialization order is part of the contract.** TinyI18 starts before the
    mod boot screen (`main.ts`): English first, then the saved `language`
    setting, so early screens are already translated. The language picker lives
    in **Options → Gameplay** and persists through the `language` setting.
  - **Adding a text is not done until every locale is updated and verified.**
    Run `npx tsc --noEmit -p tsconfig.json` and `npm run test:unit` (including
    `test/web.mjs`).
- **Options go through `utils/settings.ts`.** `ui/settings-menu.ts` is a
  tabbed dialog: Sound (music/sound toggles and volume), Controls (the control
  scheme read from `shipControls`), Gameplay (difficulty, language and tutorials),
  Display (fullscreen and ball trail), Main Menu (theme music, including tracks
  contributed by mods), Mods (upload, enable/disable and delete `.red` files;
  after a change the footer action becomes **Restart game to apply** so the
  reload is explicit), Level Editor (handles and grid snap),
  Trophy Room (filterable, read-only), Help and Information (paged help from
  the dump) and Credits (auto-scrolling from `game.credits()`, stopped by the
  wheel). "Reset defaults" only resets the settings owned by the active tab
  (`TAB_SETTINGS`); read-only tabs disable it. The dialog writes the shared
  `settings` store (`save/settings.json`), which persists every change and
  notifies the audio engine; music and effects read their volume/mute state
  from it instead of keeping local copies.
- **Ship and ball pickers go through `Game#select()`.** The main menu can pick
  directly on its frame (ship grid and ball ring). The "Select Ship / Ball"
  action opens `ui/select-menu.ts`, which opens `ui/selectable-menu.ts` for a
  ship or a ball; `Back` returns to the chooser because it stays mounted
  underneath. Locked options are disabled with their XP cost,
  `ui/ship-specialty.ts` shows the hover/focus tooltip, and every path saves
  immediately so the choice survives a reload. They stay in sync through the
  `carom:selectable` event; selecting also plays the sound/sprite effect from
  `ui/effect.ts`.
- **Play Game is data-driven.** The main menu's `play` action opens
  `ui/quest-select.ts`, which lists the dump's `.Quest.txt` files in the order
  returned by `game.quests()` (`Sort Rank`, then name). A quest with planets
  opens `ui/planet-select.ts`; the quest without planets opens
  `ui/catalog-menu.ts`. Both story planets and community level sets open the
  universal `ui/level-select.ts`, which reads `utils/play.ts`
  (`levelProgress()`) so the lock/unlock rules stay identical to the original
  game: a level is available after the previous one is completed, and a
  suspended game opens `ui/resume-game.ts` first. The level picker shows each
  round's embedded `Compressed Thumbnail` and only falls back to the
  background sprite when the round has no image. The planet summary lives in
  `ui/planet-stats.ts`.
  - **Campaign locks.** A quest can be locked behind another one:
    `Episode 2: The Delta Quadrant` only opens after every planet of
    `Ricochet Infinity` is complete. `ui/quest-select.ts` reads
    `story.unlocked` / `story.requires`, disables the button
    (`disabled` + `.is-locked`), labels it as locked and refreshes the state
    when the profile changes. Locked campaigns never open the planet picker.
  - **Planet and level unlocks.** `ui/planet-select.ts` renders the `unlocked`
    and `completed` flags from `Story`; a planet opens when the number of
    completed planets reaches its `Unlock After Completing`.
    `ui/level-select.ts` unlocks `Number Of Rounds Completed + 1` levels;
    `Last Selected Starting Round` is only the cursor and never skips a level.
    The ship/ball pickers use the same rank table as the main menu, including
    the pre-unlocked entries and the explicit starter.
  - **Community catalog.** `ui/catalog-menu.ts` asks the player whether to
    start in offline mode before loading, then opens the catalog with
    `CatalogService.open()` once and keeps the normalized rows in memory while
    the browser is open. The loading state reports each step (connecting to the
    catalog, reading each local file, preparing the list); local files are
    parsed one at a time with a yield between them so large folders do not
    freeze the UI. Loading and failures render dedicated states with
    retry/back; failed loads can enter an offline mode that lists only locally
    downloaded sets. Opening a set keeps the loading overlay visible while a
    local file is read or a download runs. `utils/play.ts` owns filtering,
    sorting, category selection and the extra table columns; the Options dialog
    exposes game version, date, played status, rating and the two extra
    columns. Submitting a rating shows a result modal for both success and
    failure, and the submit button is disabled while the request is in flight.
  - **Profiles.** `ui/quest-select.ts` exposes the Change Player dialog
    (select, create, rename and delete profiles). `Profile` keeps multiple
    `Players.Player` entries with `Current Player` as the active index, and
    `utils/profile-events.ts` (`carom:profile`) keeps the main menu's ship and
    ball lists in sync after switching profiles.
  - **Downloads and cache.** `utils/catalog-library.ts` stores downloaded
    `.RicochetI`/`.RicochetLW` files in `%APPDATA%/<app>/rounds` on desktop
    and `/rounds` in OPFS in a tab, with metadata in `save/catalog.json`. The
    catalog scans that folder on load, so level sets that exist only locally
    are listed alongside the server catalog. Thumbnails are read straight from
    the local level file's `Compressed Thumbnail` block; the server image is
    only fetched for sets that are not on disk (catalog images go through the
    transport because the image host sends
    `Cross-Origin-Resource-Policy: same-origin`). Every external catalog image
    is validated with `tiny-essentials/webTemplates/media/MediaValidator/v1`
    (`validateMagicNumbers` + `validateImage`) before reaching an `<img>`, and
    every downloaded level set is parsed and validated before it is written to
    disk or allowed to open the level selector. Already-downloaded
    sets are loaded from disk instead of fetched again;
    `CatalogService.download()` and `CatalogService.rate()` are the only
    network writes. Every new screen uses the shared
    `--menu-*`/`--color-*` tokens so `ModUi` keeps theming the client.
- **The main menu is data-driven.** `ui/main-menu.ts` reads `game.mainMenu()`,
  `game.myStuff()`, `game.shipSpecialty()`, `game.modUi()`,
  `game.selectables()` and `game.ships()`. Its buttons come from the dump's
  `MainMenu` overlay
  (`Continue` maps to `play`, `Stop` to `exit`; the latter is shown only on the
  desktop window or when the dump provides it) with fallback labels for the
  rest, and the ship grid/ball ring are positioned in the `800x600` frame.
- **One concern per utility.** Dump lookups and decoding belong in `utils/`:
  `sprites.ts` for images, `fonts.ts` for `@font-face`, `cursors.ts` for the
  pointer, `music.ts` (under `audio/`) for music, `preload.ts` for the boot
  assets. Do not duplicate a lookup that already exists there.
- **Tiny Essentials integrations have one owner each.** Keep the vendor class
  behind the module named below instead of importing it directly from screens:
  - **Gameplay input — `input/gamepad.ts` (`TinyGamepad`).** `gameInput` owns
    the single `TinyGamepad` instance with keyboard, gamepad **and mouse**
    enabled (`allowMouse: true`). `readControlSchemes()` parses the
    `shipControls` dump documents, maps `Which Button` values to physical
    inputs (`Button A` → `Button0`, triggers → `Button6`/`Button7`, `Mouse
left` → `Mouse0`, `Mouse right` → `Mouse2`, …) and exposes the logical
    actions `shoot`, `rotate`, `pull`, `move` and `pointer`. `Mouse0`,
    `Mouse1`, `Mouse2` and `MouseMove` are mapped in `DEFAULT_MOUSE_BINDINGS`
    and merged with the dump controls, so a new action must be wired through
    `gameInput.onAction()` (start/end) or `gameInput.onPointerMove()` instead
    of adding DOM listeners in a screen. `main.ts` calls
    `gameInput.load(game)` after `settings.load(game)` and re-applies the
    scheme whenever `controlScheme` changes. The Control Options tab is the
    single configuration surface for this module: it chooses the dump scheme
    and edits every `TinyGamepad` option persisted in `save/settings.json`
    (`gamepadInputMode`, `gamepadAllowMouse`, `gamepadDeadZone`,
    `gamepadAxisSensitivity`, `gamepadTimeoutComboKeys`, `gamepadExpectedId`,
    `gamepadIgnoreIds`, `gamepadMouseShoot`, `gamepadMousePull` and
    `gamepadBindings`), lets the player edit the keyboard, gamepad and mouse
    binding of every action (`shoot`, `rotate`, `pull`, `move`, `pointer`) with
    live capture, and includes a **Test controls** panel fed by
    `gameInput.onAction()` / `gameInput.onPointerMove()` so the player can
    confirm keys, gamepad buttons and mouse input before playing. The editable
    map is persisted as JSON in `gamepadBindings`; defaults come from the
    selected dump scheme plus the built-in keyboard/mouse fallbacks, and
    "Reset bindings" clears the overrides. It calls `readControlSchemes()` and
    `gameInput.setScheme()` instead of parsing the dump itself; a new control,
    action, TinyGamepad option or live feedback indicator belongs in this
    module and in that tab.
  - **Player level — `utils/level.ts` (`TinyLevelUp`).** `Profile#experience`
    remains the single source of truth for EXP; `playerLevel` is only the
    calculator in front of it and also exposes the current/next rank from the
    original `Ranks.Object.txt` table. Call `loadPlayerLevel(game)` after the
    profile is loaded and `playerLevel.setExperience(profile.experience)` when
    a tool changes the save directly. Never persist a second EXP value.
  - **User activation — `utils/activation.ts` (`TinyUserActivationDetector`).**
    The detector is browser-only: inside Tauri `whenUserActivated()` resolves
    immediately and the detector is never even imported. Every audio entry
    point (`audio/music.ts`, `audio/sfx.ts`, `ui/sound.ts`) must
    `await whenUserActivated()` before `audio.play()`; do not import the
    detector anywhere else. This is what keeps browser autoplay rules from
    swallowing the first sound.
  - **Text truncation — `utils/text.ts` (`truncateText`).** Every visible label
    that needs shortening calls `truncate()` from this module; components
    never import `tiny-essentials/basics/text` directly. Keep the full string
    in `title` when the shortened text would otherwise hide it.
  - **Scrollbars — `utils/scrollbar.ts` (`TinyScrollbar`).** The whole client,
    browser and desktop, mounts one `TinyScrollbar` instance with the game's
    rail and thumb theme; every scrollbar must be controlled by
    `installGameScrollbars()`. Never import `TinyScrollbar` directly from a
    screen, add a second scrollbar implementation or style native scrollbars.
  - **Mobile HUD — `ui/mobile-controls.ts`.** The touch controls are mounted
    hidden and must stay disabled by default while gameplay is under
    development. They emit `move`, `shoot`, `rotate` and `pull` through
    `gameInput.setVirtualAction()` and are enabled only from the console with
    `window.carom.mobile.show()` / `toggle()` / `hide()`. Do not auto-enable
    them on touch devices until the gameplay loop is ready.
  - **Toasts — `utils/notify.ts` (`TinyToastNotify`).** The whole client shares
    one `TinyToastNotify` instance owned by `src/web/utils/notify.ts`. Call
    `notify(message)` from `#web/utils/notify.js`; never import
    `TinyToastNotify` directly from a screen and never create another instance.
    `TinyNotify.min.css` is imported once by `main.ts`, and the
    `sass/_notify.scss` partial overrides its custom properties and `.notify`
    surface to match the modal palette (deep blue gradient, cyan border, light
    text). Change both together if the modal palette changes.
- **Keyboard and gamepad drive every menu.** `input/menu-navigation.ts` turns
  arrows/D-pad/left stick into spatial focus movement and scrolls the nearest
  scrollable ancestor so the focused control stays visible, Enter/Space/A into
  activation and Escape/B into back. The Options dialog follows a strict region
  order: tabs first, then the active tab content, then the footer buttons, so
  Up/Down never jumps between those regions out of order. Form controls (text inputs, selects,
  checkboxes, ranges) are only focused after Enter/A; until then the navigation
  cursor is a visual highlight so typing cannot be interrupted by accident.
  Pressing Escape/B while a form control is focused leaves that control first
  instead of closing the dialog, and focused range inputs accept both keyboard
  arrows and gamepad directions. Every new screen must use real focusable
  controls (`button`, `input`, `select`, `[tabindex]`) so it works without a
  mouse. The one exception is the ship/ball icons on the main menu frame: they
  are marked `data-menu-navigation="ignore"` because choosing a ship or ball is
  the job of the "Select Ship / Ball" screen, so menu navigation skips and
  never activates them. The Test Controls panel enters capture mode with
  Enter/A or a click (`setMenuCapture(true)`) so inputs can be verified without
  moving focus; Escape or the gamepad back button releases capture.
- **Animated sprites go through `utils/sprites.ts`.** `src/web/utils/sprites.ts`
  is the single owner of everything related to sprites in `src/web`. Never
  animate a sheet with raw CSS `steps()`/`background-position` hacks, stretch a
  sheet with `background-size: 100% 100%`, import a sprite decoder in a screen,
  or call `game.sprite()` / `URL.createObjectURL()` from a screen. Use the
  existing layers instead of adding a second path:
  - **Lookup and URLs:** `findSpriteKey()`, `spriteUrl()` and
    `spriteUrlByKey()` (remember `releaseSpriteUrl()` for one-shot assets).
  - **Metadata:** `spriteSequence()`, `spriteFrameInfo()` and
    `spriteHotspot()`.
  - **Painting and animation:** `fitSprite()`, `paintSprite()` and
    `createAnimatedSprite()` — the only animation loop. Pass
    `responsive: true` when the sprite must fill and follow its parent box.
  - **DOM helpers:** `createAnimatedSpriteElement()` for responsive animated
    sprites (pass `cleanups` so the caller destroys it on close) and
    `createSpriteImage()` for static images.
  - **New capabilities belong here:** if a screen needs a new sprite loading
    behavior, extend `utils/sprites.ts` and document the new rule in this
    section instead of creating a local helper. That keeps offsets, DPI scaling
    and frame boundaries identical everywhere, including the main menu
    tooltip.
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

| Thing                                         | Why here                                                     |
| :-------------------------------------------- | ------------------------------------------------------------ |
| `document`, `window`, `requestAnimationFrame` | Nothing below this layer may touch the DOM.                  |
| The `<canvas>`, its size and the DPR          | A renderer receives a context, it does not create one.       |
| Input (keyboard, pointer, gamepad)            | Translated into calls on the `src/api/` model.               |
| The Tauri bridge (`@tauri-apps/api`)          | Saving, the window, the updater.                             |
| The shell around `src/canvas/`                | The shell owns the `<canvas>`; the renderer stays swappable. |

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

A game owns its input, so the things the browser does with the mouse and the
keyboard are taken away from it:

|                | where it goes                                             |
| :------------- | --------------------------------------------------------- |
| right click    | an event on the canvas (`carom:contextmenu`), and no menu |
| <kbd>F5</kbd>  | reload, in development only (`isShortcutEnabled`)         |
| <kbd>F11</kbd> | full screen, through the window or the Fullscreen API     |
| <kbd>F12</kbd> | the developer tools of the desktop window                 |

The one exception is a field: the menu of an `<input>` is how a player copies
and pastes, so `context-menu.ts` lets it through. That is the same list as the
`user-select` rule in `_base.scss`, on purpose. <kbd>F5</kbd> is the other way
around: a tab already reloads, a webview does not, and a release never takes
the key.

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

| Context / Element                                 | CSS Class               | Visual Intention          |
| :------------------------------------------------ | :---------------------- | :------------------------ |
| Links, buttons, checkboxes, radio, custom buttons | `.cursor-pointer`       | Hand/Pointer              |
| Text inputs, textareas, contenteditable           | `.cursor-text`          | I-Beam                    |
| Vertical text                                     | `.cursor-vertical-text` | I-Beam                    |
| Dragging, grabbing, moving, all-scroll            | `.cursor-move`          | Four arrows               |
| Horizontal resize (East-West)                     | `.cursor-ew-resize`     | Horizontal double arrow   |
| Vertical resize (North-South)                     | `.cursor-ns-resize`     | Vertical double arrow     |
| Diagonal resize (NW to SE)                        | `.cursor-nwse-resize`   | Diagonal double arrow     |
| Diagonal resize (NE to SW)                        | `.cursor-nesw-resize`   | Other diagonal            |
| Precision / Crosshair                             | `.cursor-crosshair`     | Crosshair                 |
| Copy / Adding                                     | `.cursor-copy`          | Plus                      |
| Delete / Disabled / Not-allowed                   | `.cursor-delete`        | Crossed out / Not-allowed |
| Loading / Busy / Waiting                          | `.cursor-wait`          | Animated spinner          |

- The default pointer is the `MouseCursor` sprite; every `--cursor-*` comes
  from `Game#cursors()` and is written to `<style id="carom-cursors">`.
- Use the `.cursor-*` classes from `sass/_cursors.scss` to pick a specific
  game cursor; never hardcode `url(...)` in a component.

### Scrollbars

Native scrollbars are never used: `utils/scrollbar.ts` mounts `TinyScrollbar`
(`tiny-essentials/libs/html/scroll/TinyScrollbar`) for both the browser and the
desktop window with the game's 12 px rail, 8 px cyan thumb and 32 px minimum
thumb. `installGameScrollbars()` is called once from `main.ts`; every scrollbar
in the project must be controlled by that instance. Do not add another
scrollbar implementation, import `TinyScrollbar` directly from a screen or
style native scrollbars (`::-webkit-scrollbar`, `scrollbar-color`,
`scrollbar-width`).

- **Never use raw CSS cursor keywords** (`grab`, `grabbing`, `pointer`,
  `default`, `move`, `text`, `wait`, …) in a component: always use the matching
  `var(--cursor-*)` from `sass/_cursors.scss` (or the `.cursor-*` class). This
  includes drag-and-drop handles, which use
  `var(--cursor-moving-cursor), move`. Check this section before adding any
  `cursor:` declaration.
- `resetCursors()` is the only way to go back to the system pointer, and the
  error screen calls it before painting anything.

## SASS

`index.html` links one file, `sass/main.scss`, and the partials under it are an
implementation detail: `_variables` holds the fonts, board dimensions and the
colour palette, while `_base` (including the shared modal keyframes),
`_cursors`, `_dialog`, `_effect`, `_loading`, `_main-menu`, `_mobile-controls`,
`_mod-boot`, `_movie`, `_notify`, `_player-name`, `_selectable-menu`,
`_settings-menu` and `_splash` are the rules. A partial starts with an
underscore and is never linked.

### Colour tokens

**`src/web/sass/_variables.scss` owns every colour in the client.** Its `:root`
block is the only place a raw colour may be written:

- `--color-*` — the global palette (black/white/foreground, accent, danger,
  warning, success, surfaces and the `*-rgb` channels used for transparency).
- `--menu-*` — the semantic tokens of the menu (`accent`, `panel`,
  `panel-border`, `text`, `muted`). `UI/menu.json` overrides these at runtime,
  so prefer them for menu UI that a mod is allowed to theme.
- `*-rgb` — channels for colours that need an alpha:
  `rgba(var(--color-cyan-rgb), 0.55)`. Never write the channels inline in a
  component.
- **ModUi only themes through `_variables.scss`.** `src/api/ModUi.js`
  validates `UI/menu.json` (`variables` and the legacy `colors` shorthand)
  against the CSS custom properties declared in `_variables.scss`, and
  `ui/main-menu.ts` applies them to `:root`. Any colour manipulation exposed
  through `ModUi` must control those variables; never add a separate colour
  pipeline or palette.
- **Official UI and `ModUi` move together — mandatory.** Any task that adds,
  changes or removes an official UI element or behaviour (screens, buttons,
  slots, previews, layout, text, colours, fonts, images, animations,
  settings, etc.) must update the `ModUi` / `UI/menu.json` contract and
  `ui/main-menu.ts` in the same change so mods keep the same level of
  customisation as the official UI. Update `docs/mods.md` and
  `test/mods-overlay.mjs` when the manifest changes.

Rules for every new or edited `.scss` file:

1. **Never hardcode a colour outside `_variables.scss`.** No `#hex`, `rgb()`
   or `rgba()` literals in any other partial, TypeScript file or HTML template.
   Consume `var(--color-*)` or `var(--menu-*)` instead; this includes
   `box-shadow`, `border`, `outline`, gradients, `text-shadow`, `fill`/`stroke`
   and third-party theme objects such as the `TinyScrollbar` theme in
   `utils/scrollbar.ts`.
2. **Need a new colour?** Add a named token to the `:root` block in
   `_variables.scss` first, then use it. If it is only a new opacity of an
   existing colour, use its `*-rgb` token with
   `rgba(var(--color-*-rgb), alpha)` instead of adding another token.
3. **`_main-menu.scss` is not a colour file.** It only consumes the tokens from
   `_variables.scss` (plus the `--menu-*` variables overridden at runtime).
   Do not add a `:root` block or raw colours there. Likewise, do not add
   `$background`, `$foreground`, `$accent` or `$danger` back as SCSS
   variables; use the CSS custom properties.
4. **Verify before finishing:**
   ```sh
   grep -rnE '#[0-9a-fA-F]{3,8}\b|rgba?\([0-9]' src/web/sass --include='*.scss' | grep -v _variables.scss
   grep -rnE '#[0-9a-fA-F]{3,8}\b|rgba?\([0-9]' src/web --include='*.ts' --include='*.html'
   ```
   Both commands must print nothing. `npm run build:vite` must keep passing.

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
CLI into the panel. When Node.js is not installed, `utils/builder.ts` falls
back to `utils/browser-builder.ts`, which reads the game folder and saves the
result through the Tauri file system plugin (`@tauri-apps/plugin-fs`) while the
pipeline (`src/builders/browser/`) keeps its files in OPFS through
`TinyOPFSFileSystem`. A build that works presses the "try again" of the page;
one that does not says so and plays the error sound. The browser builder is a
lazy chunk of its own and the only place in the client that imports Node
built-ins: `vite.config.ts` polyfills them, so keep `test/web.mjs` filtering
the `browser-builder-*` chunk when it asserts the client ships no raw `node:`
import.

The import of `#api/` in `utils/game.ts` is dynamic on purpose: it reads the
dump through the platform file system, and a static import would drag the
server half into the initial chunk.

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

These rules keep it from becoming a public API by accident:

- **A release never installs it.** `main.ts` reads `__TEST_API__` directly (a
  constant, so the dynamic `import()` is dropped when it is off), which is why
  the check is not hidden behind a helper.
- **It only exposes what already exists.** A namespace per area
  (`carom.catalog`, `carom.game` with the live `Game` instance the client
  booted with, `carom.loading` for the boot screen, `carom.save` for
  resetting the selected profile, and `carom.unlock` for the ship/ball/story
  debug helpers) that re-exports `src/api/` — never a second implementation,
  and never anything the game itself cannot do. `carom.unlock` includes
  `list`, `experience`, `unlock`, `unlockAll`, `unlockStory(questKey?)`,
  `unlockLevel(roundSet, level, completed?)`, `select`, `effect` and `demo`.
- **The loading screen is drivable from the console.** In development,
  `await carom.loading.show()` opens the real loading screen and
  `await carom.loading.hide()` fades it out, so transitions can be tested
  without replaying the boot.
- **The selected profile can be reset.** `await carom.save.reset()` returns
  the active profile to a brand-new save (XP 0, starter ship and ball, no
  progress) while keeping its name and the other profiles; pass
  `{ reload: true }` to reload the window afterwards.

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
- **Types come from [`src/types/`](../types/AGENTS.md) for game documents.**
  The `.ts` files here are type-checked against the same ambient interfaces as
  the rest of the project (`tsc --noEmit`), so a document is described once.
  Do not introduce `any` / `Record<string, any>` for game data: use
  `ReflexiveObject` for open documents, the specific interface from
  `src/types/` when one exists, or `unknown` plus narrowing at the DOM
  boundary. `Game#document<T>()` is generic — pass the document type instead of
  casting the result to `any`. Types that only exist for the UI (component
  state, options, view models) stay in `src/web/` next to the screen that owns
  them, with the same JSDoc/TS rigour.
- **One entry point.** `main.ts` is what `index.html` loads; everything else is
  imported from it. A new screen is a module, not a second `<script>`.
- **The frame is sacred.** Work that can happen once (load, decode, measure)
  does not run inside `requestAnimationFrame`.
