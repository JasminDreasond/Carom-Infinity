import { Dump } from '#api/Dump.js';
import { Achievement } from '#data/Achievement.js';
import { AudioNode } from '#data/Audio.js';
import { Background } from '#data/Background.js';
import { BrickStyle } from '#data/BrickStyle.js';
import { GameType } from '#data/Progression.js';
import { Hud } from '#data/Hud.js';
import { LevelPack } from '#data/LevelPack.js';
import { MainMenu } from '#data/MainMenu.js';
import { Mascot } from '#data/Mascot.js';
import { MyStuff } from '#data/MyStuff.js';
import { ParticleGenerator, ParticleSystem } from '#data/Particle.js';
import { PowerUpCatalogue } from '#data/PowerUp.js';
import { Quest } from '#data/Quest.js';
import { Ship, ShipControl } from '#data/Ship.js';
import { ShipSpecialty } from '#data/ShipSpecialty.js';
import { BallCatalogue } from '#data/Ball.js';
import { Cursor, CursorCatalogue } from '#data/Cursor.js';
import { Difficulty } from '#data/Difficulty.js';
import { LevelBuilder } from '#data/Editor.js';
import { Party } from '#api/Party.js';
import { ModUi } from '#api/ModUi.js';
import { DEFAULT_BALL, DEFAULT_SHIP, Profile } from '#api/Profile.js';
import { SaveGame } from '#api/SaveGame.js';
import { Statistics } from '#api/Statistics.js';
import { Story } from '#api/Story.js';
import { Selectables } from '#api/Selectable.js';
import { Rings } from '#api/Rings.js';
import { Settings } from '#api/Settings.js';
import { TrophyRoom } from '#api/TrophyRoom.js';
import { Simulation } from '#api/Simulation.js';
import { storage } from '#api/storage.platform';

/**
 * Where the player's save lives, in the storage of the platform.
 *
 * The dump ships the profile the builder found, and it is read-only: this is
 * the document the game writes back, and the one that wins when both exist.
 *
 * @type {string}
 */
export const SAVE_FILE = 'save/Stats.json';

/**
 * Name of a manifest.
 *
 * @typedef {import('#api/Dump.js').ManifestName} ManifestName
 */

/**
 * What a level pack the profile never played looks like.
 *
 * @returns {{ completed: boolean; rings: number; totalRings: number }} The progress.
 */
function emptyProgress() {
  return { completed: false, rings: 0, totalRings: 0 };
}

/**
 * Reads an unlock field, which uses `!None` for "nothing".
 *
 * @param {unknown} value Value to read.
 * @returns {string | undefined} The path, when there is one.
 */
function unlockOf(value) {
  return typeof value === 'string' && value.length > 0 && value !== '!None' ? value : undefined;
}

/**
 * Campaigns that are locked until another campaign is finished.
 *
 * The original quest picker looks the campaigns up by the beginning of their
 * display name (`FindQuest("Episode 2")` and `FindQuest("Ricochet Infinity")`),
 * so the prefix match is intentional.
 */
const QUEST_REQUIREMENTS = [{ quest: 'Episode 2', requires: 'Ricochet Infinity' }];

/**
 * Matches a quest against a display-name prefix.
 *
 * @param {import('#data/Quest.js').Quest} quest Quest to test.
 * @param {string} needle Prefix of the display name or file key.
 * @returns {boolean} `true` when the quest matches.
 */
function matchesQuest(quest, needle) {
  const value = needle.trim().toLowerCase();

  return quest.name.toLowerCase().startsWith(value) || quest.key.toLowerCase().startsWith(value);
}

/**
 * A loaded game.
 *
 * Wraps a {@link Dump} and hands out the `src/data/` model, so a consumer
 * never has to know whether it is reading a folder or an archive.
 *
 * Every accessor is lazy and cached: asking for a level pack twice parses it
 * once, and a document nobody asks for is never read.
 */
export class Game {
  /**
   * @param {Dump} dump Backing store.
   */
  constructor(dump) {
    /** Backing store. */
    this.dump = dump;
    /** Parsed level packs, keyed by round set. */
    this.packs = new Map();
    /** Parsed campaigns, keyed by file name. */
    this.questCache = new Map();
    /** Whether the campaigns were read already. */
    this.questsLoaded = false;
    /** Parsed brick styles, keyed by path. */
    this.styles = new Map();
    /** Full brick style table, once loaded. */
    this.brickStylesCache = undefined;
    /** Parsed backgrounds, keyed by path. */
    this.backgroundsCache = new Map();
    /** Parsed ships, keyed by path. */
    this.shipCache = new Map();
    /** Ball catalogue, or `undefined` until it is asked for.
     *
     * @type {BallCatalogue | undefined}
     */
    this.ballCache = undefined;
    /** Cursor catalogue, or `undefined` until it is asked for.
     *
     * @type {CursorCatalogue | undefined}
     */
    this.cursorCache = undefined;
    /** The rank table, empty until it is read.
     *
     * @type {Array<{ name: string; experience: number; ship?: string; ball?: string }>}
     */
    this.ranks = [];
    /** The player profile, or `undefined` until it is asked for.
     *
     * @type {Profile | undefined}
     */
    this.profileCache = undefined;
    /** The level set cache, or `undefined` until it is asked for.
     *
     * @type {import('#data/Levelset.js').LevelsetCatalogue | undefined}
     */
    this.levelsetsCache = undefined;
    /** The save pair (`Stats.dat` + `Levelsets.dat`), once loaded.
     *
     * @type import('#api/SaveGame.js').SaveGame | undefined
     */
    this.saveCache = undefined;
    /** Power-ups the dump holds, or `undefined` until it is asked for.
     *
     * @type {PowerUpCatalogue | undefined}
     */
    this.powerUps = undefined;
    /** Mod-provided main menu theme, or `undefined` until it is read.
     *
     * @type {ModUi | undefined}
     */
    this.modUiCache = undefined;
  }

  /**
   * Opens a dump and reads the level index.
   *
   * Only the index is read: a level pack is parsed the first time it is asked
   * for, because the campaign is 300 MB of JSON.
   *
   * @param {string} path Folder (`dump/`) or archive (`r-dump.dat`).
   * @param {{ overlay?: import('#api/Mods.js').ModOverlay }} [options] Mods to overlay.
   * @returns {Promise<Game>} The game.
   */
  static async open(path, options = {}) {
    return new Game(await Dump.open(path, options.overlay));
  }

  /**
   * Menu music contributed by the enabled mods.
   *
   * @returns {import('#api/Mods.js').ModMenuTrack[]} The tracks.
   */
  modMenuMusic() {
    return this.dump.modMenuMusic();
  }

  /**
   * TinyI18 dictionaries contributed by the enabled mods.
   *
   * @returns {Map<string, Record<string, unknown>>} Dictionaries keyed by locale.
   */
  modI18n() {
    return this.dump.modI18n();
  }

  /**
   * The opening movie contributed by the enabled mods, if any.
   *
   * @returns {import('#api/Mods.js').ModMovie | undefined} The movie.
   */
  modIntroMovie() {
    return this.dump.modIntroMovie();
  }

  /**
   * The main menu theme contributed by the enabled mods (`UI/menu.json`).
   *
   * @returns {Promise<ModUi>} The theme, empty when no mod provides one.
   */
  async modUi() {
    if (this.modUiCache === undefined) this.modUiCache = await ModUi.from(this.dump);

    return this.modUiCache;
  }

  /**
   * Where the game was loaded from.
   *
   * @returns {string} Absolute path of the folder or archive.
   */
  get root() {
    return this.dump.root;
  }

  // -- Levels --------------------------------------------------------------

  /**
   * The campaign, as the level browser shows it.
   *
   * @returns {Promise<LevelPackSummary[]>} One entry per level pack.
   */
  async campaign() {
    return this.dump.packs();
  }

  /**
   * The keys of every level pack.
   *
   * @returns {Promise<string[]>} The round sets, in file order.
   */
  async packKeys() {
    return this.dump.keys('levels');
  }

  /**
   * Reads a level pack.
   *
   * @param {string} key Round set, e.g. `Rounds/Planets STANDARD Pack/1 Main 1 Ricochet Station`.
   * @returns {Promise<LevelPack>} The pack.
   */
  async pack(key) {
    const cached = this.packs.get(key);
    if (cached !== undefined) return cached;

    const pack = new LevelPack(await this.dump.entry('levels', key));
    this.packs.set(key, pack);

    return pack;
  }

  /**
   * Reads every level pack.
   *
   * @returns {Promise<Map<string, LevelPack>>} The packs, keyed by round set.
   */
  async allPacks() {
    const out = new Map();

    for (const key of await this.packKeys()) out.set(key, await this.pack(key));

    return out;
  }

  // -- Campaign ------------------------------------------------------------

  /**
   * The campaigns the dump holds.
   *
   * The original quest picker sorts by `Sort Rank` and then by display name,
   * so a mod that adds a quest does not have to rely on the manifest order.
   *
   * @returns {Promise<Map<string, Quest>>} The quests, keyed by file name.
   */
  async quests() {
    if (this.questsLoaded) return this.questCache;

    /** @type {Array<[string, Quest]>} */
    const entries = Object.entries(await this.dump.quests()).map(([name, document]) => [
      name,
      Quest.from(document, name.replace(/\.Quest(\.txt)?$/i, '')),
    ]);

    entries.sort(([leftName, left], [rightName, right]) => {
      const rank = left.sortRank - right.sortRank;
      if (rank !== 0) return rank;

      const byName = left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
      if (byName !== 0) return byName;

      return leftName.localeCompare(rightName);
    });

    for (const [name, quest] of entries) this.questCache.set(name, quest);

    this.questsLoaded = true;

    return this.questCache;
  }

  /**
   * Reads one campaign.
   *
   * @param {string} key File name of the quest.
   * @returns {Promise<Quest>} The quest.
   */
  async quest(key) {
    return (await this.quests()).get(key) ?? Quest.from({}, key);
  }

  /**
   * The level pack a planet plays.
   *
   * @param {import('#data/Quest.js').Planet} planet Planet to resolve.
   * @returns {Promise<LevelPack>} The pack.
   */
  async packOf(planet) {
    return this.pack(planet.roundSet);
  }

  // -- Documents -----------------------------------------------------------

  /**
   * The brick styles the dump holds.
   *
   * @returns {Promise<Map<string, BrickStyle>>} The styles, keyed by path.
   */
  async brickStyles() {
    if (this.brickStylesCache !== undefined) return new Map(this.brickStylesCache);

    const entries = await this.dump.entries('brickStyles');
    const out = new Map();

    for (const [key, raw] of entries) {
      const style = BrickStyle.from(raw, key);

      out.set(key, style);
      this.styles.set(key, style);
    }

    this.brickStylesCache = out;

    return new Map(out);
  }

  /**
   * The backgrounds the dump holds.
   *
   * @returns {Promise<Map<string, Background>>} The backgrounds, keyed by path.
   */
  async backgrounds() {
    const entries = await this.dump.entries('backgrounds');
    const out = new Map();

    for (const [key, raw] of entries) out.set(key, Background.from(raw));

    return out;
  }

  /**
   * Resolves the background a round is drawn on.
   *
   * A round stores the name of its environment, not the environment, so this
   * is what turns `BrickLayout#background` into the sprites and the music.
   *
   * @param {string | { background: string }} round Round, or the name to resolve.
   * @returns {Promise<Background>} The background, empty when the dump has none.
   */
  async background(round) {
    const key = typeof round === 'string' ? round : round.background;
    const cached = this.backgroundsCache.get(key);

    if (cached !== undefined) return cached;

    const background = Background.from(await this.dump.entry('backgrounds', key));
    this.backgroundsCache.set(key, background);

    return background;
  }

  /**
   * Reads one brick style.
   *
   * @param {string} key Path of the style, without the extension.
   * @returns {Promise<BrickStyle>} The style.
   */
  async brickStyle(key) {
    const cached = this.styles.get(key);
    if (cached !== undefined) return cached;

    const style = BrickStyle.from(await this.dump.entry('brickStyles', key), key);
    this.styles.set(key, style);

    return style;
  }

  /**
   * The power-ups the dump holds.
   *
   * The catalogue is what a level drops, so it is read from the dump and not
   * from a table: a mod that adds a `.PowerUp` shows up here with no code
   * change.
   *
   * @returns {Promise<PowerUpCatalogue>} The catalogue.
   */
  async catalogue() {
    if (this.powerUps === undefined) {
      this.powerUps = PowerUpCatalogue.from(await this.dump.entries('powerUps'));
    }

    return this.powerUps;
  }

  /**
   * The `.Audio.txt` sound groups.
   *
   * @returns {Promise<Map<string, AudioNode>>} The groups, keyed by path.
   */
  async audioGroups() {
    const entries = await this.dump.entries('audioGroups');
    const out = new Map();

    for (const [key, raw] of entries) out.set(key, AudioNode.from(raw));

    return out;
  }

  /**
   * The `.PGen` particle generators.
   *
   * @returns {Promise<Map<string, ParticleGenerator>>} The generators, keyed by path.
   */
  async particles() {
    const entries = await this.dump.entries('particles');
    const out = new Map();

    for (const [key, raw] of entries) out.set(key, ParticleGenerator.from(raw, key));

    return out;
  }

  /**
   * The `.ParticleSystem.txt` particle systems.
   *
   * @returns {Promise<Map<string, ParticleSystem>>} The systems, keyed by path.
   */
  async particleSystems() {
    const entries = await this.dump.entries('particleSystems');
    const out = new Map();

    for (const [key, raw] of entries) out.set(key, ParticleSystem.from(raw));

    return out;
  }

  /**
   * The `.ShipControlMethod.txt` control schemes.
   *
   * @returns {Promise<Map<string, ShipControl>>} The schemes, keyed by path.
   */
  async shipControls() {
    const entries = await this.dump.entries('shipControls');
    const out = new Map();

    for (const [key, raw] of entries) out.set(key, ShipControl.from(raw));

    return out;
  }

  /**
   * The ships the player can fly.
   *
   * @returns {Promise<Map<string, Ship>>} The ships, keyed by path.
   */
  async ships() {
    const entries = await this.dump.entries('ships');
    const out = new Map();

    for (const [key, raw] of entries) out.set(key, Ship.from(raw));

    return out;
  }

  /**
   * Reads one ship.
   *
   * @param {string} key Path of the ship, without the extension.
   * @returns {Promise<Ship>} The ship.
   */
  async ship(key) {
    const cached = this.shipCache.get(key);
    if (cached !== undefined) return cached;

    const ship = Ship.from(await this.dump.entry('ships', key));
    this.shipCache.set(key, ship);

    return ship;
  }

  /**
   * The power-ups a ship rolls instead of the generic pool.
   *
   * A ship names its specialties; the catalogue says what they do. This is the
   * join, so a caller never has to hold both.
   *
   * @param {Ship | string} ship Ship, or the path of one.
   * @returns {Promise<import('#data/PowerUp.js').PowerUp[]>} The power-ups, in file order.
   */
  async specialtiesOf(ship) {
    const catalogue = await this.catalogue();
    const sheet = typeof ship === 'string' ? await this.ship(ship) : ship;

    return sheet.specialtyPowerUps(catalogue);
  }

  /**
   * The game modes the dump offers.
   *
   * @returns {Promise<Map<string, GameType>>} The modes, keyed by path.
   */
  async gameTypes() {
    const entries = /** @type {Map<string, ReflexiveObject>} */ (
      await this.dump.entries('gameTypes')
    );
    const out = new Map();

    for (const [key, raw] of entries) out.set(key, GameType.from(raw?.data ?? raw));

    return out;
  }

  /**
   * The achievements the dump defines.
   *
   * @returns {Promise<Map<string, Achievement>>} The achievements, keyed by name.
   */
  async achievements() {
    const entries = /** @type {Map<string, ReflexiveObject>} */ (
      await this.dump.entries('achievements')
    );
    const out = new Map();

    for (const [key, raw] of entries) {
      const achievement = Achievement.from(raw?.data ?? raw, key);

      out.set(achievement.name, achievement);
    }

    return out;
  }

  /**
   * The HUD layouts the dump defines.
   *
   * @returns {Promise<Map<string, Hud>>} The layouts, keyed by path.
   */
  async huds() {
    const entries = /** @type {Map<string, ReflexiveObject>} */ (
      await this.dump.entries('overlays')
    );
    const out = new Map();

    for (const [key, raw] of entries) out.set(key, Hud.from(raw?.data ?? raw));

    return out;
  }

  /**
   * Reads one HUD layout.
   *
   * @param {string} key Path of the layout, without the extension.
   * @returns {Promise<Hud>} The layout, empty when the dump has none.
   */
  async hud(key) {
    return Hud.from(await this.dump.entry('overlays', key).catch(() => undefined));
  }

  /**
   * The main menu overlay: the images drawn over the frame.
   *
   * @returns {Promise<MainMenu>} The overlay, empty when the dump has none.
   */
  async mainMenu() {
    const raw = await this.dump.entry('overlays', 'Interface/Main Menu').catch(() => undefined);

    return MainMenu.from(raw);
  }

  /**
   * The "Ship Specialty" tooltip layout.
   *
   * @returns {Promise<ShipSpecialty>} The tooltip, empty when the dump has none.
   */
  async shipSpecialty() {
    const [background, overlay] = await Promise.all([
      this.dump
        .entry('overlays', 'Interface/ShipSpecialtyBackgroundOverlay')
        .catch(() => undefined),
      this.dump.entry('overlays', 'Interface/ShipSpecialtyOverlay').catch(() => undefined),
    ]);

    return ShipSpecialty.from(background, overlay);
  }

  /**
   * The "My Stuff" screen layout.
   *
   * The positions come from the game's own overlay so the menu never drifts
   * from the frame it is drawn on.
   *
   * @returns {Promise<MyStuff>} The layout, empty when the dump has none.
   */
  async myStuff() {
    const raw = await this.dump
      .entry('overlays', 'Interface/MyStuff/MyStuff')
      .catch(() => undefined);

    return MyStuff.from(raw);
  }

  /**
   * The mascot animations the dump defines.
   *
   * @returns {Promise<Mascot>} The mascot, with every clip the dump has.
   */
  async mascot() {
    const entries = /** @type {Map<string, ReflexiveObject>} */ (
      await this.dump.entries('mascotAnimations')
    );

    return Mascot.from([...entries.values()].map((raw) => raw?.data ?? raw));
  }

  /**
   * The credits the game rolls.
   *
   * @returns {Promise<Array<{ type: 'frame' | 'text'; value: string }>>} The lines.
   */
  async credits() {
    const misc = /** @type {ReflexiveObject | undefined} */ (
      await this.dump.entry('misc', 'credits').catch(() => undefined)
    );
    const credits = misc?.credits ?? misc;

    return /** @type {Array<{ type: 'frame' | 'text'; value: string }>} */ (
      Array.isArray(credits) ? credits : []
    );
  }

  /**
   * The filter the level browser opens with.
   *
   * The catalog itself comes from the network, so the profile only carries
   * the filter the player left it on.
   *
   * @returns {Promise<ReflexiveObject>} The filter, empty when the
   *   profile has none.
   */
  async catalogFilter() {
    return (await this.profile()).catalogFilter;
  }

  // -- Profile -------------------------------------------------------------

  /**
   * The player profile.
   *
   * The save wins over the dump: it is what the player did, and the document
   * the builder read is only the state the installation was in.
   *
   * An installation that was never played has no `Stats.dat`; the profile is
   * blank and every accessor still works.
   *
   * @returns {Promise<Profile>} The profile.
   */
  async profile() {
    return (await this.saveGame()).profile;
  }

  /**
   * The save pair the rest of the API reads from.
   *
   * Our own save wins over the dump. A legacy `save/Stats.json` that only
   * contains a raw `CStats` tree is still understood and upgraded on the next
   * `save()`.
   *
   * @returns {Promise<SaveGame>} The save.
   */
  async saveGame() {
    if (this.saveCache !== undefined) return this.saveCache;

    const saved = await storage.read(SAVE_FILE);

    if (saved !== undefined) {
      this.saveCache = SaveGame.from(saved);
    } else {
      const [stats, levelsets] = await Promise.all([
        this.dump.entry('profile', 'Stats').catch(() => undefined),
        this.dump.entry('profile', 'Levelsets').catch(() => undefined),
      ]);

      this.saveCache = new SaveGame({
        profile: Profile.from(stats),
        levelsets: /** @type {Levelsets | undefined} */ (levelsets),
      });
    }

    this.profileCache = this.saveCache.profile;
    this.levelsetsCache = this.saveCache.levelsets;

    return this.saveCache;
  }

  /**
   * Imports a save from the original game or from our own format.
   *
   * Both original files are accepted as buffers, JSON strings or parsed trees:
   *
   * ```js
   * const save = await game.importSave({
   *   stats: await readFile('Stats.dat'),
   *   levelsets: await readFile('Levelsets.dat'),
   * });
   * ```
   *
   * @param {unknown} input Save, `{ stats, levelsets }` or `{ Stats, Levelsets }`.
   * @returns {Promise<SaveGame>} The imported save, now persisted.
   */
  async importSave(input) {
    const save = await SaveGame.import(input);

    this.saveCache = save;
    this.profileCache = save.profile;
    this.levelsetsCache = save.levelsets;

    if (!(await this.save())) {
      throw new Error('Game.importSave: could not save the imported profile.');
    }

    return save;
  }

  /**
   * Imports `Stats.dat` and `Levelsets.dat` from the original game.
   *
   * @param {unknown} input `{ stats, levelsets }` with buffers, JSON or trees.
   * @returns {Promise<SaveGame>} The imported save, now persisted.
   */
  async importOriginalSave(input) {
    return this.importSave(input);
  }

  /**
   * Exports the current save in our own format.
   *
   * @returns {Promise<{ version: number; stats: Stats; levelsets: Levelsets }>}
   *   The serializable save.
   */
  async exportSave() {
    return (await this.saveGame()).toJSON();
  }

  /**
   * Exports the current save as the two original binary files.
   *
   * @returns {Promise<{ stats: Uint8Array; levelsets: Uint8Array }>} The files.
   */
  async exportOriginalSave() {
    return (await this.saveGame()).toFiles();
  }

  /**
   * Creates the first save and stores it.
   *
   * A fresh installation has no `Stats.dat` to read: the player has to name
   * the save before the menu opens, and the starter ship and ball are written
   * with it so the selectors have something to show on the very first run.
   *
   * @param {string} name Name the player chose.
   * @returns {Promise<Profile>} The profile, now persisted.
   */
  async createProfile(name) {
    const trimmed = String(name ?? '').trim();

    if (trimmed.length === 0) {
      throw new Error('Game.createProfile: player name cannot be empty.');
    }

    const profile = await this.profile();

    profile.name = trimmed;
    if (profile.ship.length === 0) profile.ship = DEFAULT_SHIP;
    if (profile.ball.length === 0) profile.ball = DEFAULT_BALL;

    if (!(await this.save())) {
      throw new Error('Game.createProfile: could not save the profile.');
    }

    return profile;
  }

  /**
   * Picks the ship or the ball of the current profile.
   *
   * @param {'ship' | 'ball'} kind Which list to change.
   * @param {string} name Name or path of the option.
   * @returns {Promise<{ name: string; path: string; unlocked: boolean; experience: number; starter?: boolean } | undefined>}
   *   The option that was picked, or `undefined` when it is locked or unknown.
   */
  async select(kind, name) {
    if (kind !== 'ship' && kind !== 'ball') {
      throw new Error(`Game.select: unknown kind ${String(kind)}.`);
    }

    const selectables = await this.selectables();
    const list = kind === 'ship' ? selectables.ships : selectables.balls;
    const option = list.select(name);

    if (option === undefined) return undefined;

    const profile = await this.profile();

    if (kind === 'ship') profile.ship = option.path;
    else profile.ball = option.path;

    if (!(await this.save())) {
      throw new Error('Game.select: could not save the profile.');
    }

    return option;
  }

  /**
   * Writes the profile the player has now.
   *
   * The save is the one document the game owns: everything else in the dump
   * is read-only, which is what makes a corrupt save a matter of forgetting
   * it with {@link Game#forget} instead of rebuilding the installation.
   *
   * @returns {Promise<boolean>} `true` when the save was written.
   */
  async save() {
    return storage.write(SAVE_FILE, (await this.saveGame()).toJSON());
  }

  /**
   * Forgets the save, so the dump is read again.
   *
   * @returns {Promise<void>} Resolves once the save is gone.
   */
  async forget() {
    storage.remove(SAVE_FILE);
    this.profileCache = undefined;
    this.levelsetsCache = undefined;
    this.saveCache = undefined;
  }

  /**
   * Opens a round in the level editor.
   *
   * The editor is a document, not a loader: it wraps a round and records what
   * it changes so the change can be undone.
   *
   * @param {import('#data/BrickLayout.js').BrickLayout} round Round to edit.
   * @returns {import('#data/Editor.js').LevelBuilder} The editor.
   */
  editor(round) {
    return new LevelBuilder(round);
  }

  /**
   * The balls the dump holds.
   *
   * A ball has no document of its own: it is a sequence under
   * `Ball/Selectable Player Balls/`, so the sprite manifest is what says which
   * ones exist.
   *
   * @returns {Promise<BallCatalogue>} The catalogue.
   */
  async balls() {
    if (this.ballCache === undefined) {
      this.ballCache = BallCatalogue.from(await this.dump.keys('sprites'));
    }

    return this.ballCache;
  }

  /**
   * The cursors the dump holds.
   *
   * A cursor has no document of its own either: it is a sequence under
   * `Interface/Mouse Cursors/` (plus the default arrow), so the sprite
   * manifest says which ones exist and the sequence says where the tip is.
   *
   * @returns {Promise<CursorCatalogue>} The catalogue.
   */
  async cursors() {
    if (this.cursorCache === undefined) {
      const sequences = new Map();

      for (const key of await this.dump.keys('sprites')) {
        if (Cursor.from(key) === undefined) continue;

        sequences.set(key, await this.dump.entry('sprites', key));
      }

      this.cursorCache = CursorCatalogue.from(sequences.keys(), sequences);
    }

    return this.cursorCache;
  }

  /**
   * The ships and the balls, with what the profile unlocked.
   *
   * @returns {Promise<Selectables>} The two lists.
   */
  async selectables() {
    const [profile, ships, balls, ranks, preUnlocked] = await Promise.all([
      this.profile(),
      this.ships(),
      this.balls(),
      this.progressionRanks(),
      this.preUnlocked(),
    ]);

    // The rank table names the ship style sheet, while the profile (and the
    // rest of the API) uses the `Ship Sequence` path. They are usually the
    // same, but the game ships at least one typo (`Blackk`), so resolve the
    // rank through the style sheet name before matching.
    const sequences = new Map([...ships.entries()].map(([name, ship]) => [name, ship.sequence]));
    /** @param {string} path @returns {string} */
    const resolve = (path) => {
      const leaf = path.split('/').pop() ?? path;

      return sequences.get(leaf) ?? path;
    };
    const normalizedRanks = ranks.map((rank) => ({
      ...rank,
      ship: rank.ship === undefined ? undefined : resolve(rank.ship),
      ball: rank.ball,
    }));

    return Selectables.build(
      normalizedRanks,
      { ship: resolve(profile.ship || DEFAULT_SHIP), ball: profile.ball || DEFAULT_BALL },
      {
        ships: [...ships.values()].map((ship) => ship.sequence).filter((path) => path.length > 0),
        balls: balls.all.map((ball) => ball.path),
        preUnlocked: {
          ships: preUnlocked.ships.map(resolve),
          balls: preUnlocked.balls,
        },
        starter: {
          ship: resolve(DEFAULT_SHIP),
          ball: DEFAULT_BALL,
        },
        sheets: ships,
      },
    ).unlockAt(profile.experience);
  }

  /**
   * The ships and balls the player has before any rank.
   *
   * The rank table lists them in the original display order, before the
   * ranked unlocks.
   *
   * @returns {Promise<{ ships: string[]; balls: string[] }>} The paths.
   */
  async preUnlocked() {
    const document = /** @type {ReflexiveObject | undefined} */ (
      await this.dump.entry('uiOptions', 'Ranks/Ranks').catch(() => undefined)
    );
    const data = /** @type {ReflexiveObject} */ (document?.data ?? {});
    /** @param {unknown} value @returns {unknown[]} */
    const list = (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]);

    const ships = /** @type {ReflexiveObject | undefined} */ (data['PreUnlocked Ships']);
    const balls = /** @type {ReflexiveObject | undefined} */ (data['PreUnlocked Balls']);

    return {
      ships: list(ships?.['PreUnlocked Ship']).map(String),
      balls: list(balls?.['PreUnlocked Ball']).map(String),
    };
  }

  /**
   * The rank table.
   *
   * The builder files it under `ui_options`, because that is the folder the
   * document lives in and it has no manifest of its own.
   *
   * @returns {Promise<Array<{ name: string; experience: number; ship?: string; ball?: string }>>}
   *   The ranks, lowest experience first.
   */
  async progressionRanks() {
    if (this.ranks.length > 0) return this.ranks;

    const document = /** @type {ReflexiveObject | undefined} */ (
      await this.dump.entry('uiOptions', 'Ranks/Ranks').catch(() => undefined)
    );
    const data = /** @type {ReflexiveObject | undefined} */ (document?.data);
    const list = /** @type {ReflexiveObject | undefined} */ (data?.Ranks)?.Rank;
    if (list === undefined) return [];

    this.ranks = (Array.isArray(list) ? list : [list])
      .map((rank) => {
        const entry = /** @type {ReflexiveObject} */ (rank);

        return {
          name: String(entry.Name ?? ''),
          experience: Number(entry['Experience Points'] ?? 0),
          ship: unlockOf(entry['Ship Style Sheet To Unlock']),
          ball: unlockOf(entry['Ball To Unlock']),
        };
      })
      .sort((left, right) => left.experience - right.experience);

    return this.ranks;
  }

  // -- Progress ------------------------------------------------------------

  /**
   * The level set cache (`Levelsets.dat`).
   *
   * @returns {Promise<import('#data/Levelset.js').LevelsetCatalogue>} The level sets the game knows about.
   */
  async levelsets() {
    return (await this.saveGame()).levelsets;
  }

  /**
   * One level set of the cache.
   *
   * @param {string} name File name, without extension.
   * @returns {Promise<import('#data/Levelset.js').Levelset | undefined>} The level set.
   */
  async levelset(name) {
    return (await this.levelsets()).get(name);
  }

  /**
   * The rings the player collected, everywhere.
   *
   * @returns {Promise<Rings>} The ring collection.
   */
  async rings() {
    return Rings.from((await this.profile()).roundSets);
  }

  /**
   * How hard the game is.
   *
   * The five settings are not in the dump: the game hard-codes them, and the
   * profile only stores which one the player picked.
   *
   * @param {string} [name] Setting to read; the profile's when omitted.
   * @returns {Promise<Difficulty>} The setting.
   */
  async difficulty(name) {
    if (name !== undefined) return Difficulty.named(name);

    return (await this.profile()).difficulty;
  }

  /**
   * What the game counts while it is played.
   *
   * @returns {Promise<Statistics>} The counters.
   */
  async statistics() {
    return Statistics.from(
      (await this.profile()).player['Dynamic Properties']?.['Achievement Work Variables'],
    );
  }

  /**
   * A party of players on one machine.
   *
   * @param {{ players?: number; lives?: number; gameType?: string }} [options]
   *   Party options. `gameType` is the name of a mode, e.g. `Competitive`.
   * @returns {Promise<Party>} The party.
   */
  async party(options = {}) {
    const types = await this.gameTypes();
    const wanted = options.gameType;
    const gameType =
      wanted === undefined ? undefined : [...types.values()].find((type) => type.name === wanted);

    return new Party({ ...options, gameType });
  }

  /**
   * How far the player is through a campaign.
   *
   * @param {string} [name] File name, key or display name of the quest; the first one when omitted.
   * @returns {Promise<Story>} The campaign, with progress.
   */
  async story(name) {
    const quests = await this.quests();
    const quest =
      name === undefined
        ? [...quests.values()][0]
        : (quests.get(name) ??
          [...quests.values()].find((candidate) => candidate.key === name) ??
          [...quests.values()].find((candidate) => candidate.name === name));

    if (quest === undefined) return Story.from(Quest.from({}), () => emptyProgress());

    const save = await this.saveGame();
    /** @param {string} roundSet @returns {{ completed: boolean; rings: number; totalRings: number }} */
    const progress = (roundSet) => {
      const entry = save.progressFor(roundSet);

      return {
        completed: entry.completed,
        rings: entry.rings,
        totalRings: entry.totalRings,
      };
    };

    let unlocked = true;
    let requires;

    const rule = QUEST_REQUIREMENTS.find((candidate) => matchesQuest(quest, candidate.quest));

    if (rule !== undefined) {
      const required = [...quests.entries()].find(([, candidate]) =>
        matchesQuest(candidate, rule.requires),
      );

      if (required !== undefined) {
        const [, requiredQuest] = required;
        const requiredStory = Story.from(requiredQuest, progress);
        unlocked = requiredStory.size > 0 && requiredStory.completed.length >= requiredStory.size;

        if (!unlocked) requires = requiredQuest.name;
      }
    }

    return Story.from(quest, progress, { unlocked, requires });
  }

  /**
   * The trophy room.
   *
   * @returns {Promise<TrophyRoom>} The room.
   */
  async trophies() {
    const profile = await this.profile();

    return TrophyRoom.build(
      (await this.achievements()).values(),
      profile.achievements().earned,
      profile.difficulty,
    );
  }

  /**
   * What the game remembers between sessions.
   *
   * @param {string} [path] File to read and write; omitted keeps it in memory.
   * @returns {Promise<Settings>} The settings.
   */
  async settings(path) {
    return Settings.open(path);
  }

  /**
   * Reads one document of a manifest.
   *
   * The escape hatch for the twenty manifests the API does not model yet: the
   * document comes back as the builder wrote it.
   *
   * @template [T = unknown]
   * @param {ManifestName} name Manifest to read.
   * @param {string} key Key the game uses.
   * @returns {Promise<T>} The parsed document.
   */
  async document(name, key) {
    return this.dump.entry(name, key);
  }

  /**
   * The keys of a manifest.
   *
   * @param {ManifestName} name Manifest to read.
   * @returns {Promise<string[]>} The keys, in file order.
   */
  async keys(name) {
    return this.dump.keys(name);
  }

  /**
   * Every document of a manifest.
   *
   * @template [T = unknown]
   * @param {ManifestName} name Manifest to read.
   * @returns {Promise<Map<string, T>>} The documents, keyed like the manifest.
   */
  async documents(name) {
    return this.dump.entries(name);
  }

  // -- Assets --------------------------------------------------------------

  /**
   * Reads a decoded sprite.
   *
   * @param {string} key Key as it appears in the sprite manifest.
   * @returns {Promise<Buffer>} The PNG.
   */
  async sprite(key) {
    return this.dump.sprite(key);
  }

  /**
   * Reads an audio file.
   *
   * @param {string} key Key as it appears in the audio manifest.
   * @returns {Promise<Buffer>} The audio file.
   */
  async audio(key) {
    return this.dump.audio(key);
  }

  /**
   * The digest of every file the builder wrote.
   *
   * @returns {Promise<{ algorithm: string, count: number }>} The manifest.
   */
  async hash() {
    return this.dump.hash();
  }

  // -- Simulation ----------------------------------------------------------

  /**
   * Starts a round.
   *
   * @param {import('#data/BrickLayout.js').BrickLayout} round Round to play.
   * @param {{ seed?: string | number, lives?: number }} [options] Simulation options.
   * @returns {Simulation} The running round.
   */
  play(round, options = {}) {
    const styles = this.brickStylesCache ?? (this.styles.size > 0 ? this.styles : undefined);

    return Simulation.start(round, {
      ...(this.powerUps === undefined ? {} : { powerUps: this.powerUps }),
      ...(styles === undefined ? {} : { brickStyles: styles }),
      ...(this.profileCache === undefined
        ? {}
        : { difficulty: this.profileCache.difficulty, playerName: this.profileCache.name }),
      ...options,
    });
  }

  /**
   * Counts what the game holds.
   *
   * @returns {Promise<Record<string, number>>} One count per manifest, plus the assets.
   */
  async stats() {
    return this.dump.stats();
  }

  /**
   * Releases the backing store.
   *
   * @returns {Promise<void>} Resolves once the game is closed.
   */
  async close() {
    this.packs.clear();
    this.styles.clear();
    this.brickStylesCache = undefined;
    this.backgroundsCache.clear();
    this.shipCache.clear();
    this.ballCache = undefined;
    this.cursorCache = undefined;
    this.profileCache = undefined;
    this.levelsetsCache = undefined;
    this.saveCache = undefined;
    this.powerUps = undefined;
    this.modUiCache = undefined;
    this.questCache.clear();
    this.questsLoaded = false;
    await this.dump.close();
  }
}

/**
 * Opens a dump and reads the level index.
 *
 * @param {string} path Folder (`dump/`) or archive (`r-dump.dat`).
 * @returns {Promise<Game>} The game.
 */
export async function load(path, options = {}) {
  return Game.open(path, options);
}
