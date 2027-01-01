/**
 * A working model of a Ricochet Infinity level.
 *
 * `src/types/` describes the files; this package is the same object graph with
 * behaviour, so a level can be read, walked and edited without a copy of the
 * game:
 *
 * ```js
 * import { readFileSync } from 'node:fs';
 * import { ricochetToJson } from '#builders/utils/ricochet.js';
 * import { LevelPack } from '#data/index.js';
 *
 * const pack = new LevelPack(ricochetToJson(readFileSync('Choices.RicochetI')));
 *
 * for (const { round } of pack) {
 *   console.log(round.name, round.bricks.length);
 * }
 * ```
 *
 * Every class is a **view** over the parsed tree: mutating a brick mutates the
 * level, and `toJSON()` hands the tree back to `jsonToRicochet()` unchanged.
 *
 * ## What is in here
 *
 * | Module            | Answers                                              |
 * | :---------------- | :--------------------------------------------------- |
 * | `LevelPack`       | What is in a level set?                              |
 * | `BrickLayout`     | What is in a round, and what is happening in it?     |
 * | `Brick`           | What is this object, where is it, what does it do?   |
 * | `BrickPlugIn`     | What is the behaviour tree of a brick?               |
 * | `Expression`      | What does this expression evaluate to?               |
 * | `PowerUp`         | Which power-up does a brick drop?                    |
 * | `Lottery`         | Which pool does a lottery brick draw from?           |
 * | `Ship`            | What is the player flying, and what is mounted?      |
 * | `Projectile`      | What does a gun fire?                                |
 * | `FrameSelector`   | Which frame does an animation show?                  |
 * | `Strategy`        | How fast does it orbit, move, scale or turn?         |
 * | `Scenery`         | What is drawn behind the bricks?                     |
 * | `Particle`        | What the effects look like.                          |
 * | `Music`           | What plays while the round runs.                     |
 * | `Progression`     | What the player earned, and what it unlocked.        |
 * | `Audio`           | What does it sound like?                             |
 * | `Background`      | What drifts behind the bricks?                       |
 * | `Hud`             | What does the overlay draw?                          |
 * | `MainMenu`        | What does the main menu draw over its frame?         |
 * | `MyStuff`         | Where do the ship grid and ball ring live?           |
 * | `ShipSpecialty`   | What does the ship hover tooltip show?               |
 * | `Mascot`          | What does the mascot say, and which tutorial page?   |
 * | `Achievement`     | Which badge did the player earn?                     |
 * | `Catalog`         | Which level sets does the server list?               |
 * | `Cursor`          | What does the mouse look like, and where is its tip? |
 * | `Frame`           | How is an image drawn?                               |
 * | `Editor`          | What does the level editor let a designer do?        |
 * | `Events`          | What happened during the round?                      |
 * | `Random`          | Reproducible randomness, so a run can be replayed.   |
 *
 * @module game
 */

export { Achievement, AchievementHistory } from '#data/Achievement.js';
export { AudioNode } from '#data/Audio.js';
export { Background, LAYERS } from '#data/Background.js';
export { Ball, BALL_PREFIX, BallCatalogue } from '#data/Ball.js';
export { Brick, isBrick } from '#data/Brick.js';
export { BrickStyle } from '#data/BrickStyle.js';
export { BrickLayout } from '#data/BrickLayout.js';
export { BrickPlugIn } from '#data/BrickPlugIn.js';
export { Catalog, Rating } from '#data/Catalog.js';
export { Cursor, CursorCatalogue, CURSOR_PREFIX } from '#data/Cursor.js';
export { LevelBuilder, ScrapBook, Selection } from '#data/Editor.js';
export { Events, GAME_EVENTS } from '#data/Events.js';
export {
  evaluate,
  evaluateBoolean,
  evaluateNumber,
  formatDuration,
  isExpression,
  resolveTarget,
  targetPosition,
} from '#data/Expression.js';
export { FILTER, Frame, Palette, SkinBorder, TRANSFORM } from '#data/Frame.js';
export { FrameSelector } from '#data/FrameSelector.js';
export { Hud, Overlay, overlayKind } from '#data/Hud.js';
export { LevelPack } from '#data/LevelPack.js';
export { Levelset, LevelsetCatalogue } from '#data/Levelset.js';
export { Lottery } from '#data/Lottery.js';
export { MainMenu } from '#data/MainMenu.js';
export { Mascot, MascotClip, Tutorial, TutorialHistory } from '#data/Mascot.js';
export { MyStuff } from '#data/MyStuff.js';
export { MusicMixer, MusicMixerData, MusicPicker } from '#data/Music.js';
export { ParticleDefinition, ParticleGenerator, ParticleSystem } from '#data/Particle.js';
export { PowerUp, PowerUpCatalogue } from '#data/PowerUp.js';
export { Projectile, projectileAngle } from '#data/Projectile.js';
export { GameType, Progression, RoundStats, SuspendedGame } from '#data/Progression.js';
export { Planet, Quest } from '#data/Quest.js';
export { Random } from '#data/Random.js';
export { Scenery } from '#data/Scenery.js';
export { ScriptRuntime } from '#data/ScriptRuntime.js';
export { Ship, ShipAccessory, ShipControl } from '#data/Ship.js';
export { ShipSpecialty } from '#data/ShipSpecialty.js';
export { faceAngle, legDuration, orbitAngle, scaleOf } from '#data/Strategy.js';
export { BOARD, BOARD_SIZE, Vector } from '#data/Vector.js';
