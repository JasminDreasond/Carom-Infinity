# `src/api/` — the game, in memory

`src/data/` models a level; this folder loads one. Point it at the `dump/`
folder the builder writes or at the `r-dump.dat` archive it packs into, and it
gives back the same object graph either way.

```js
import { load } from './src/api/index.js';

const game = await load('r-dump.dat');

const [key] = await game.packKeys();
const pack = await game.pack(key);
const round = pack.rounds[0];

const simulation = game.play(round, { seed: 'run-1' });
simulation.launch();

while (!simulation.isFinished) simulation.step(1 / 60);

console.log(simulation.score);
```

## The two sources

| `path` points at      | `Source`        | Read strategy                                          |
| :-------------------- | :-------------- | ------------------------------------------------------ |
| a folder (`dump/`)    | `FolderSource`  | one `readFile` per file                                |
| a file (`r-dump.dat`) | `ArchiveSource` | the whole archive in memory, one `Map` lookup per file |

A folder is read through [`source.platform.js`](source.platform.js), which is
`node:fs/promises` on a server and the origin private file system in a tab:
`package.json` picks one with the `browser` condition, so nothing below this
layer imports a Node builtin and `FolderSource` is written once. The ZIP reader
does the same for the decompressor (`#builders/zip/inflate`): `node:zlib`
behind the same condition, `DecompressionStream` in a tab.

`openSource(path)` picks one by calling `stat`. Everything above it — `Dump`,
`Game`, the simulation — only ever sees a `Source`, so a new backing store
(an HTTP range server, a service worker cache) is one class.

A path is always POSIX and relative to the root of the dump, so
`data/levels.json` and `assets/sprites/a.png` mean the same thing whatever the
source is.

## Files

| File                          | Responsibility                                                                               |
| :---------------------------- | -------------------------------------------------------------------------------------------- |
| `index.js`                    | `Game`, `load()`, and the public surface.                                                    |
| `Game.js`                     | `Game` and `load()`: the entry point that ties the dump, the save and the models together.   |
| `Dump.js`                     | `Dump`: the manifests, the assets and the digest.                                            |
| `source.js`                   | `Source`, `FolderSource`, `ArchiveSource`, `openSource()`.                                   |
| `Mods.js`                     | Reads `.red` archives into memory and overlays them on a `Source` (including `i18n/*.json`). |
| `ModUi.js`                    | Reads the `UI/menu.json` theme API exposed to `.red` mods.                                   |
| `source.platform.js`          | Node `fs` implementation of the dump source (`browser` condition).                           |
| `source.platform.browser.js`  | OPFS implementation of the dump source (`browser` condition).                                |
| `storage.platform.js`         | Where the settings and the save live on a server (files).                                    |
| `storage.platform.browser.js` | Where the settings and the save live in a tab (`localStorage`).                              |
| `Profile.js`                  | `Profile`: reads `Stats.dat` (round sets, quests, rings, achievements).                      |
| `SaveGame.js`                 | Joins `Stats.dat` + `Levelsets.dat`; imports/exports the original pair.                      |
| `Catalog.js`                  | `CatalogService`: the level server, over HTTP.                                               |
| `Simulation.js`               | `Simulation`: a headless round.                                                              |
| `Party.js`                    | Local multiplayer party: turn order and per-player scores.                                   |
| `Rings.js`                    | Decodes the per-round ring bitmask and what it unlocks.                                      |
| `Selectable.js`               | Builds the selectable ship/ball lists and which option is selected.                          |
| `Settings.js`                 | Persisted settings document (`save/settings.json`).                                          |
| `Statistics.js`               | Groups and reads the profile's gameplay counters.                                            |
| `Story.js`                    | Campaign progress: planets, unlocks and completion percentage.                               |
| `TrophyRoom.js`               | Joins the dump's achievements with the ones the profile earned.                              |

`Levelset` / `LevelsetCatalogue` live in [`src/data/Levelset.js`](../data/Levelset.js)
and are re-exported by `index.js`.

## `Dump` — what the builder wrote

`Dump` is the file layout, and nothing else. It reads a manifest index
(`data/<folder>.json`), which maps the key the game uses to the JSON that
holds it, and parses an entry the first time it is asked for:

```js
await dump.index('levels'); // the whole index, cached
await dump.keys('levels'); // …its keys, without the `_packs` noise
await dump.entry('levels', key); // one parsed entry, cached
await dump.sprite('Achievements/Delta Cup'); // the PNG
```

`dump.load()` reads everything at once, which is what a game wants and a script
does not.

## `Profile` and `SaveGame` — the save pair

The original game saves two files: `Stats.dat` (the player) and
`Levelsets.dat` (the level set cache). Neither is complete without the other:
`Stats.dat` keys progress by `Round Set Name`, while `Levelsets.dat` keys the
same names by `File Name`. Both may be missing on an installation that was
never played; every accessor still works on a blank profile.

`SaveGame` is the pair. `game.profile()` and `game.levelsets()` read from the
same `SaveGame`; `game.save()` persists `{ version, stats, levelsets }` to the
storage of the platform (a file on a server, a `localStorage` entry in a tab,
through [`storage.platform.js`](storage.platform.js)); `game.forget()` deletes
it, and the save wins over the dump when both exist.

```js
const profile = await game.profile();

profile.experience; // 535
profile.ship; // 'Player Ship/Selectable Player Ships/Purple and Yellow Player Ship'
profile.roundSets; // Map<roundSet, raw entry>

// A new save is named and seeded with the starter ship and ball.
await game.createProfile('Player');

// Picking another unlocked option writes the save immediately.
await game.select('ship', 'Player Ship/Selectable Player Ships/Default Player Ship');

// Multiple players live in the same Stats.dat tree.
profile.players; // PlayerStats[]
profile.createPlayer('Second');
profile.selectPlayer(0);
profile.renamePlayer(0, 'Pilot');
profile.resetPlayer(); // back to a new save, keeping the name
profile.deletePlayer(1);
```

The rings are the interesting part: the profile does **not** store a count, it
stores a bitmask per round in `Which Rings Found Each Round`, where bit `n` is
the ring at position `n`. `62` is five rings, not sixty-two. `SaveGame#progressFor()`
uses the game's `Number Of Rounds Completed` for `completedRounds`, `percent`
and `completed`, and also exposes `lastSelectedStartingRound`, `ringCrcs` and
`ratingData`.

`Levelsets.dat` is read the same way through `game.levelsets()`: it returns a
`LevelsetCatalogue` with one `Levelset` per cached level set (file name,
author, description and total rounds). Both files live in the `profile`
manifest, so a dump that predates the cache still loads.

### Importing and exporting the original save

`Stats.dat` and `Levelsets.dat` are a pair: `Stats.dat` keys progress by
`Round Set Name`, while `Levelsets.dat` keys the same names by `File Name`.
`SaveGame` joins them and is what `game.saveGame()` returns; the API persists
it in `save/Stats.json` with both trees.

```js
// Original files (Buffer, Uint8Array, JSON string or parsed tree).
const save = await game.importSave({ stats, levelsets });

save.entries; // cache order, then any extra level set only Stats.dat has
save.entry('1 Main 1 Ricochet Station').progress;
save.selected; // resolved from Selected Round Set
await game.exportOriginalSave(); // { stats: Uint8Array, levelsets: Uint8Array }
```

`game.importSave()` also accepts our own `{ stats, levelsets }` bundle, so the
same path upgrades an old save or imports a backup.

## `ModUi` — the mod menu theme

The original `Resources/Interface/**` UI is owned by the client and blocked for
mods. The supported customization hook is `UI/menu.json`, read through
`game.modUi()` into a `ModUi` instance (`background`, `frame`, `font`,
validated `variables` and the optional `layout` for slots, previews and
buttons). Colour manipulation is only allowed through the CSS custom properties
declared in [`src/web/sass/_variables.scss`](../web/sass/_variables.scss):
`ModUi` rejects any `variables` key that is not in that file. `colors` remains
a shorthand for the five `--menu-*` tokens. A mod can ship the manifest plus
images relative to `UI/`; unsupported versions or invalid fields are ignored.
See [`src/api/ModUi.js`](ModUi.js) and `docs/mods.md`.

**Mandatory sync rule:** whenever the official game UI changes (add, change or
remove a screen, button, slot, preview, layout, label, colour, font, image,
animation or setting), update the `ModUi` / `UI/menu.json` API in the same
change so mods keep the same level of customisation as the official UI.
Update `src/api/ModUi.js`, `src/web/ui/*`, `docs/mods.md` and
`test/mods-overlay.mjs` together; never leave a new UI feature unreachable
through `ModUi`.

```js
const ui = await game.modUi();

ui.isEmpty; // true when no mod provides UI/menu.json
ui.background; // { path, mime, data } | undefined
ui.variables; // { '--menu-accent': '#7fe9ff', ... }
ui.colors; // legacy shorthand: { accent?, panel?, panelBorder?, text?, muted? }
```

## `Selectable` — what the player can pick

A ship and a ball are the only things the player chooses, and neither has a
document that says which ones exist: the rank table is the only place that
says "at 105 experience you unlock the Smiley ball".

```js
const { ships, balls } = await game.selectables();

ships.available; // the ones the player can pick
ships.selected; // the one the profile has
ships.starter; // the one they begin with
```

The rank table is sorted by `Experience Points` before the lists are built, so
the display order and the first unlock do not depend on the file order.
`PreUnlocked Ships` and `PreUnlocked Balls` from `Ranks.Object.txt` are
included with `0` XP. The **starter** is explicit (`DEFAULT_SHIP` /
`DEFAULT_BALL`): it stays marked even after the player selects a ship or ball
unlocked by a rank, so the menu always has a stable fallback.

## `Story` — the campaign, with progress

`game.quests()` returns the campaigns sorted by `Sort Rank` and then by display
name. `game.story(name)` accepts the file name, the quest key or the display
name and returns a `Story` with `unlocked`, `requires`, `planets`, `current`
and `percent`.

```js
const story = await game.story('Ricochet Infinity.Quest.txt');

story.current; // the first open planet that is not finished
story.percent; // 0.22
story.unlocked; // true
```

`Unlock After Completing` is **a count, not an index**: the retail campaign
opens two planets at once more than once, and the first is always open so a
fresh save has somewhere to go.

Campaigns can be gated behind another campaign. The retail data gates
`Episode 2` behind a complete `Ricochet Infinity` run: while any planet of the
main quest is unfinished, `story.unlocked` is `false` and `story.requires` is
`'Ricochet Infinity'`. The catalog quest (`Other Galactic Adventures`) has no
planets and is never gated.

## `CatalogService` — the level server

The catalog is the one document that is **not** in the dump: it lives on the
level server and changes while the game is installed. It is also the only thing
here that talks to the network, and the only thing that works the same in a tab
and in the CLI, because the HTTP transport is a platform module
([`builders/catalog/transport.js`](../builders/catalog/transport.js)).

```js
import { CatalogService } from '#api/index.js';

const service = await CatalogService.open('https://<URL>/gateway/catalog.php');

service.search('space').map((entry) => entry.name);
service.filter({ query: 'classic', year: 2020 }).map((entry) => entry.name);
service.byDate('2020-05').map((entry) => entry.name);
await service.download(service.find('Reflexive B Sides'));
```

`filter(criteria)` is the same search the `catalog list` command runs:
`query` matches the name, the author, the description and the tags, and
`date`/`from`/`to`/`after`/`before`/`on`/`year`/`month`/`day` are the
publication-date filters of
[`builders/catalog/dates.js`](../builders/catalog/dates.js). `byDate(expr)`
is the shorthand for `filter({ date: expr })`.

The parsed document is wrapped in the [`Catalog`](../data/Catalog.js) model, so
an entry already carries the absolute `url` and `image`, the `file` name of the
download, the `tags` as a list and the normalized rating fields
(`rating`, `overallRating`, `gameplayRating`, `visualsRating`, `ratings`):
the level browser never concatenates a URL itself.
`CatalogService.parse(text)` is the same thing without the network, which is
what the tests use.

## `Simulation` — the maths

A `Simulation` owns the state a round has while it is being played — the balls,
the paddle, the bricks still standing — and advances it one step at a time. It
draws nothing and reads nothing, so it does the same thing in Node, in a
browser and in a test.

```js
const game = Simulation.start(layout, { seed: 'run-1', lives: 3 });

game.movePaddle(pointerX);
game.launch();
game.step(1 / 60);

game.score;
game.bricks.length;
game.on(GAME_EVENTS.BrickDestroyed, (brick) => console.log(brick.name));
```

The numbers come from the level, not from the renderer:

- a brick is the box its `Brick Position` and `Scale` describe, centred on the
  position the file stores;
- the ball is a circle of `PLAYFIELD.ballRadius`;
- the paddle bounce uses the horizontal position of the hit to pick the angle,
  which is what makes the game controllable at all;
- a step is sub-divided so a slow frame cannot tunnel the ball through a brick.

`seed` makes the whole thing reproducible: the same seed and the same inputs
give the same run, which is what a replay and a regression test need.

## Golden rules

- **The API exposes original values, not client adaptations.** Numbers, strings,
  paths and identifiers come from the dump as they are. Converting them to CSS,
  canvas coordinates, labels or any other modern-environment representation is
  the responsibility of `src/web/` and `src/canvas/`.
- **Type the boundary, not `any`.** Public methods and `Dump`/`Game` helpers
  use the interfaces from [`src/types/`](../types/AGENTS.md) (`Stats`,
  `Levelsets`, `LevelPackSummary`, `SpriteEntry`, `ReflexiveObject`, ...) for
  the original game documents, and local JSDoc types for API-only options and
  results. `src/types/` is not for project types. `any` is reserved for the
  raw JSON escape hatch (`Game#document`, `Dump#json`) and must be narrowed by
  the caller. Use generics (`@template`) when a helper can return more than one
  document shape.
- **The API only unwraps the save container.** `SaveGame` inflates the 9-byte
  header + zlib container of `Stats.dat` and `Levelsets.dat` with Web Streams
  and validates the tree through `document.js`; every other binary format is
  decoded by `src/builders/` before it reaches this folder.
- **`src/data/` never imports `src/api/`.** The model does not know where it
  came from.
- **A `Source` returns bytes and nothing else.** No caching, no parsing — that
  is `Dump`'s job, so a new source is small.
- **Everything here must work with `.red` mods.** Never read the dump with
  `node:fs`/`fetch` outside a `Source`: `ModdedSource` in
  [`Mods.js`](Mods.js) overlays enabled mods in memory. New manifests, assets
  or parsed documents must be reachable through `Dump`/`Game` and safe to
  override or extend from a mod. The main menu interface (`Interface/**`) is
  intentionally **not** overridable by mods because the client owns that UI
  (widescreen/ultrawide); keep ships, balls and the remaining documents
  working through the overlay. Keep `Mods.js` sandboxed (path validation,
  size/entry limits, no disk extraction), keep Safe mode working and update
  `src/api/Mods.js` when a new file format needs conversion.
- **The simulation is headless.** If it needs a renderer to run, it belongs in
  the caller.
- **Every `src/data/` export is accounted for.** `test/lib/api.mjs` reads the
  `../data/` imports of this folder and requires each export of `src/data/` to
  be either consumed here, reached through a return value (`DATA_TRANSITIVE`),
  or listed in `DATA_NOT_CONSUMED` with a reason. A new export in `src/data/`
  fails `test/api.mjs` until it is classified, and a new class here needs a
  validator in `API_VALIDATORS` (and a name in `API_NAMES`).
- **Every file in `dump/hash.json` loads.** `checkHashCoverage()` walks the
  hash manifest and requires each file to be a document the API parses, an
  asset it serves, or a documented skip. A document the API cannot read fails
  `test/api.mjs`, which is what keeps "the API can load the whole game" true.
- **The run is a report, not a pass/fail.** Every file, export and class is
  printed as it is tested (`[builders]`, `[data]`, `[api]`) with the path the
  game registered it under, and the final summary lists the failures and the
  skips. `QUIET=1` keeps only the summary.

## Changing this folder

`test/api.mjs` and `test/lib/api.mjs` are the contract that keeps `src/api/`
working. Adding, renaming or removing a class, method or getter here **must**
be mirrored in `test/lib/api.mjs` in the same change:

| Change in `src/api/`                       | Update                                                                 |
| :----------------------------------------- | :--------------------------------------------------------------------- |
| Add/rename/remove a class or helper        | `API_NAMES` and `API_VALIDATORS` in `test/lib/api.mjs`                 |
| Change what a class reads from `src/data/` | the matching entry in `DATA_TRANSITIVE` / `DATA_NOT_CONSUMED`          |
| Add a `src/data/` import                   | the connection check classifies it automatically; no map change needed |

The fix for a red connection check is to **use the export or document why
not**, never to delete the entry.
