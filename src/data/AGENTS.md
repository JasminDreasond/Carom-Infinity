# `src/data/` — the level model

`src/types/` says what a level file looks like. This folder is the same object
graph **with behaviour**, so a level can be read, walked and edited without a
copy of the game:

```js
import { readFileSync } from 'node:fs';

import { LevelPack } from './src/data/index.js';
import { ricochetToJson } from './src/builders/utils/ricochet.js';

const pack = new LevelPack(ricochetToJson(readFileSync('Choices.RicochetI')));

for (const { round } of pack) {
  console.log(round.name, round.bricks.length);
}
```

## Files

| File               | Responsibility                                                                                                              |
| :----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `Achievement.js`   | Achievements and their history (`.Achievement.txt`).                                                                        |
| `Audio.js`         | `CAudio*` nodes and `.Audio.txt` groups.                                                                                    |
| `Background.js`    | What moves behind the bricks (`.Background`).                                                                               |
| `Ball.js`          | Balls and the selectable ball catalogue.                                                                                    |
| `Brick.js`         | One object of a round: geometry, style, name, local variables.                                                              |
| `BrickLayout.js`   | One round: the brick list, the name index and the play state.                                                               |
| `BrickPlugIn.js`   | The behaviour tree a brick carries in `PlugIns`.                                                                            |
| `BrickStyle.js`    | Brick styles and their scores (`.BrickStyleSheet`).                                                                         |
| `Catalog.js`       | The level server catalog (`Catalog` and `Rating`).                                                                          |
| `Cursor.js`        | Cursor sprite sequences and the cursor catalogue.                                                                           |
| `Difficulty.js`    | The five difficulty settings and their score bonuses.                                                                       |
| `Editor.js`        | Level editor commands and undo/redo history.                                                                                |
| `Events.js`        | The event bus and `GAME_EVENTS` raised during a round.                                                                      |
| `Expression.js`    | The `CExpression*` interpreter.                                                                                             |
| `Frame.js`         | The frame/image pipeline and its palettes and borders.                                                                      |
| `FrameSelector.js` | Picks the frame an animated element draws at a point in time.                                                               |
| `Hud.js`           | HUD overlays around the playfield.                                                                                          |
| `LevelPack.js`     | A `CRoundSetUserMade`: the rounds, in play order.                                                                           |
| `Levelset.js`      | The `Levelsets.dat` cache (`CRoundSetInfoCache`).                                                                           |
| `Lottery.js`       | Lottery tables for power-up drops.                                                                                          |
| `MainMenu.js`      | Images drawn over the main menu frame.                                                                                      |
| `Mascot.js`        | The mascot and the tutorial pages it points at.                                                                             |
| `Music.js`         | Music pickers and mixers for a round.                                                                                       |
| `MyStuff.js`       | The "My Stuff" screen: ship grid and ball ring.                                                                             |
| `Particle.js`      | Particle generators, definitions and systems (`.PGen`, `.ParticleSystem.txt`).                                              |
| `PowerUp.js`       | Power-ups and their catalogue (`.PowerUp`).                                                                                 |
| `Progression.js`   | Rank tables, progression and suspended games.                                                                               |
| `Projectile.js`    | What a gun fires and the projectile angle helpers.                                                                          |
| `Quest.js`         | Campaign planets and quests (`.Quest.txt`): `sortRank`, `questId`, `playableLockedPlanets`, planets and their unlock rules. |
| `Random.js`        | The deterministic 32-bit xorshift generator used by levels.                                                                 |
| `Scenery.js`       | Vector shapes, decals and groups drawn behind the bricks.                                                                   |
| `Ship.js`          | The player ship and its accessories.                                                                                        |
| `ShipSpecialty.js` | The ship specialty tooltip model.                                                                                           |
| `Strategy.js`      | The "pick one of these" strategy nodes (orbit, scale, angle).                                                               |
| `Vector.js`        | A point on the 800x600 board, and `BOARD`.                                                                                  |
| `index.js`         | The public API.                                                                                                             |

## A view, not a copy

Every class wraps the parsed tree and never clones it, so **mutating a brick
mutates the level** and `toJSON()` hands the tree straight back to
`jsonToRicochet()`:

```js
const wall = layout.find('Wall');

wall.moveTo(new Vector(400, 300));
wall.scaleX; // 1

layout.toJSON(); // the same object graph, moved
```

`addBrick()` and `removeBrick()` keep `Item Count` in sync, which is the one
invariant the file format will not forgive: a one-item list is a bare object
with no count.

## The difficulty table is the exception

`Difficulty.js` is the one table that has to live in code: the five settings
are hard-coded in the game and the dump only carries the one the player
picked. The bonus comes from the strings the game prints over the final score:

```
10% Medium Difficulty Bonus
20% Hard Difficulty Bonus
30% Insane Difficulty Bonus
```

`Kids` and `Easy` print nothing, which is how we know they pay nothing — and
they are the two that stop the "in a row" achievements from counting.

## No game data lives here

A module in this folder is a **reader**, never a table. `POWER_UPS`,
`PROJECTILES` and `ACCESSORIES` used to be literal objects and that was wrong:
a mod that ships a new `.PowerUp` has to show up without a code change, and a
translation has to be able to rename one.

```js
// right: dump is the source
const catalogue = PowerUpCatalogue.from(await dump.entries('powerUps'));

// wrong: a table that ages in the first update
const POWER_UPS = { 'Fire Ball': { weight: 3, ... } };
```

The classes here read a document and answer questions about it — `kind`,
`weight`, `breaks`, `plugin`, `accessory`, `shot`. The one thing they add is
the _category_ (`kind`), because the game models that as classes and a
reader has to put the behaviour somewhere.

## Golden rules

- **Keep the original values.** A reader here exposes the dump's numbers,
  strings, paths and identifiers unchanged. Do not rescale coordinates, format
  text or adapt values to the browser/canvas: that belongs to `src/web/` and
  `src/canvas/`. If a consumer needs a different shape, adapt it there.
- **No I/O.** The classes take a parsed tree and return one. Reading a file is
  the caller's job, so the model works the same in a test and in the CLI.
- **Mods can replace any document you read.** Never assume a field or list is
  static: a `.red` mod may override or extend the underlying JSON/Reflexive
  document through the `Source` overlay. Keep readers tolerant of new/extra
  values, keep the original values intact and do not cache across game loads in
  a way that would ignore a modded document.
- **Stay close to the format.** A getter that has to guess is a getter that
  should return the raw value instead.
- **`src/data` may import `src/builders/utils/`, never the other way around.**
  The builder writes the dump; this package reads it.
- **Keep it in step with `src/types/` and `dump/`.** `test/game.mjs` fails
  when the model and the types disagree; `test/dump.mjs` runs every reader in
  this folder over every document in `dump/data/`, so a renamed field, a list
  that changes shape or a new builder folder without a model is caught. Both
  run over the retail campaign when the game is installed.
- **Type the raw tree, never `any`.** Constructors and `from()` helpers take
  the ambient interface from [`src/types/`](../types/AGENTS.md) or
  `ReflexiveObject` when the tree is open. Do not add `Record<string, any>`
  shortcuts; if a class name shadows the interface, use `ReflexiveObject` or a
  type alias. Remember that `src/types/` is only for the original game files:
  model-only helper types stay in their module with JSDoc.

## Editing this folder means editing its tests

`src/data/` is covered twice, and both layers must move with it:

| Change here                                         | Update in the same change                            |
| :-------------------------------------------------- | :--------------------------------------------------- |
| Add/rename/remove a class, method, getter or export | [`test/lib/classes.mjs`](../../test/lib/classes.mjs) |
| Add/rename/remove a class                           | `CLASS_NAMES` in `test/lib/classes.mjs`              |
| Change what a module reads from `dump/`             | [`test/dump.mjs`](../../test/dump.mjs)               |
| Add a class with no test yet                        | `CLASS_VALIDATORS` in `test/lib/classes.mjs`         |

`test/dump.mjs` runs one validator per module (against the real dump) and
`test/lib/classes.mjs` runs one per class (every getter and every method). The
suite fails when a class has no validator or a validator has no class, so the
fix is always to **extend the validator**, never to weaken the assertion or
delete the entry.
