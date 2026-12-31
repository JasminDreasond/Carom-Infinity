import { joinPath, openSource } from '#api/source.js';

/**
 * The whole game, loaded from a `dump/` folder or an `r-dump.dat` archive.
 *
 * ```js
 * import { Dump } from '#api/index.js';
 *
 * const dump = await Dump.open('r-dump.dat');
 *
 * await dump.load();
 *
 * for (const pack of await dump.packs()) {
 *   console.log(pack.name, pack.rounds.length);
 * }
 * ```
 *
 * Nothing is read until it is asked for: the constructor only lists the
 * archive, and every accessor caches what it parses. `dump.load()` is the
 * shortcut that reads everything up front, which is what a game wants and a
 * script does not.
 *
 * @module api/Dump
 */

/**
 * The manifest folders the builder writes, and the type of one entry.
 *
 * `folder` is the folder under `data/`; `index` is the file that maps a key to
 * the JSON that holds it.
 *
 * @type {Readonly<Record<string, { folder: string; index: string }>>}
 */
export const MANIFESTS = Object.freeze({
  achievements: { folder: 'achievements', index: 'achievements' },
  audio: { folder: 'audio', index: 'audio' },
  audioGroups: { folder: 'audio_groups', index: 'audio_groups' },
  backgrounds: { folder: 'backgrounds', index: 'backgrounds' },
  brickStyles: { folder: 'brick_styles', index: 'brick_styles' },
  fonts: { folder: 'fonts', index: 'fonts' },
  gameTypes: { folder: 'game_types', index: 'game_types' },
  levels: { folder: 'levels', index: 'levels' },
  mascotAnimations: { folder: 'mascot_animations', index: 'mascot_animations' },
  misc: { folder: 'misc', index: 'misc' },
  modules: { folder: 'modules', index: 'modules' },
  movies: { folder: 'movies', index: 'movies' },
  overlays: { folder: 'overlays', index: 'overlays' },
  particleSystems: { folder: 'particle_systems', index: 'particle_systems' },
  particles: { folder: 'particles', index: 'particles' },
  powerUps: { folder: 'powerups', index: 'powerups' },
  profile: { folder: 'profile', index: 'profile' },
  scc: { folder: 'scc', index: 'scc' },
  shipControls: { folder: 'ship_controls', index: 'ship_controls' },
  ships: { folder: 'ships', index: 'ships' },
  sprites: { folder: 'sprites', index: 'sprites' },
  textures: { folder: 'textures', index: 'textures' },
  tutorials: { folder: 'tutorials', index: 'tutorials' },
  uiOptions: { folder: 'ui_options', index: 'ui_options' },
  windowSkins: { folder: 'window_skins', index: 'window_skins' },
});

/**
 * A parsed manifest: the key the game uses, and the file that holds it.
 *
 * @typedef {Record<string, string>} Manifest
 */

/**
 * Name of a manifest.
 *
 * @typedef {keyof typeof MANIFESTS} ManifestName
 */

/**
 * The game, on disk or in an archive.
 */
export class Dump {
  /**
   * @param {import('#api/source.js').Source} source Backing store.
   * @param {import('#api/Mods.js').ModOverlay} [overlay] Enabled mods.
   */
  constructor(source, overlay) {
    /** Backing store. */
    this.source = source;
    /** Enabled mods, when the game was opened with any. */
    this.overlay = overlay;
    /** Manifest name to parsed index. */
    /** @type {Map<ManifestName, Manifest>} */
    this.indexes = new Map();
    /** Path to parsed JSON, so a file is only read once. */
    /** @type {Map<string, unknown>} */
    this.cache = new Map();
    /** Asset folder to its file index, built on first use. */
    /** @type {Map<string, Map<string, string>>} */
    this.assetIndexes = new Map();
  }

  /**
   * Opens a dump.
   *
   * @param {string} path Folder (`dump/`) or archive (`r-dump.dat`).
   * @param {import('#api/Mods.js').ModOverlay} [overlay] Enabled mods.
   * @returns {Promise<Dump>} The dump, not read yet.
   */
  static async open(path, overlay) {
    const source = await openSource(path);

    return new Dump(overlay === undefined ? source : overlay.apply(source), overlay);
  }

  /**
   * Applies the enabled mods after the game was created.
   *
   * The client loads the settings (which mods are disabled) before this runs,
   * so the dump is opened first and wrapped in the overlay here.
   *
   * @param {import('#api/Mods.js').ModOverlay | undefined} overlay Enabled mods.
   * @returns {void}
   */
  setOverlay(overlay) {
    if (overlay === undefined || overlay.isEmpty) return;

    this.overlay = overlay;
    this.source = overlay.apply(this.source);
    this.cache.clear();
    this.indexes.clear();
    this.assetIndexes.clear();
  }

  /**
   * Menu music contributed by the enabled mods.
   *
   * @returns {import('#api/Mods.js').ModMenuTrack[]} The tracks.
   */
  modMenuMusic() {
    return this.overlay?.menuMusic ?? [];
  }

  /**
   * TinyI18 dictionaries contributed by the enabled mods.
   *
   * @returns {Map<string, Record<string, unknown>>} Dictionaries keyed by locale.
   */
  modI18n() {
    return this.overlay?.i18n ?? new Map();
  }

  /**
   * The opening movie contributed by the enabled mods, if any.
   *
   * @returns {import('#api/Mods.js').ModMovie | undefined} The movie.
   */
  modIntroMovie() {
    return this.overlay?.introMovie();
  }

  /**
   * Where the dump came from.
   *
   * @returns {string} Absolute path of the folder or archive.
   */
  get root() {
    return this.source.root;
  }

  /**
   * Whether the dump is a single archive.
   *
   * @returns {boolean} `true` for `r-dump.dat`.
   */
  get isArchive() {
    return this.source.isArchive;
  }

  /**
   * Reads and parses a JSON file, once.
   *
   * @template [T = unknown]
   * @param {string} path Path relative to the root.
   * @returns {Promise<T>} The parsed document.
   */
  async json(path) {
    const cached = this.cache.get(path);
    if (cached !== undefined) return /** @type {T} */ (cached);

    const value = await this.source.json(path);
    this.cache.set(path, value);

    return /** @type {T} */ (value);
  }

  /**
   * Reads a file.
   *
   * @param {string} path Path relative to the root.
   * @returns {Promise<Buffer>} The file contents.
   */
  async read(path) {
    return this.source.read(path);
  }

  /**
   * Reads the index of a manifest.
   *
   * @param {ManifestName} name Manifest to read.
   * @returns {Promise<Manifest>} The index, empty when the builder did not write it.
   */
  async index(name) {
    const definition = MANIFESTS[name];
    if (definition === undefined) throw new Error(`Unknown manifest "${name}".`);

    let index = this.indexes.get(name);

    if (index === undefined) {
      const path = `data/${definition.index}.json`;
      index = (await this.source.has(path)) ? /** @type {Manifest} */ (await this.json(path)) : {};
      this.indexes.set(name, index);
    }

    return index;
  }

  /**
   * The keys of a manifest.
   *
   * The level manifest also carries the `_packs` and `_quests` indexes, which
   * are not level packs, so they are filtered out.
   *
   * @param {ManifestName} name Manifest to read.
   * @returns {Promise<string[]>} The keys, in file order.
   */
  async keys(name) {
    return Object.keys(await this.index(name)).filter((key) => !key.startsWith('_'));
  }

  /**
   * Reads one entry of a manifest.
   *
   * @param {ManifestName} name Manifest to read.
   * @template [T = unknown]
   * @param {string} key Key the game uses.
   * @returns {Promise<T>} The parsed document.
   * @throws {Error} When the key is not in the manifest.
   */
  async entry(name, key) {
    const index = await this.index(name);
    const path = index[key];

    if (path === undefined) {
      throw new Error(`"${key}" is not in the ${name} manifest.`);
    }

    return this.json(`data/${MANIFESTS[name].folder}/${path}`);
  }

  /**
   * Reads every entry of a manifest.
   *
   * @template [T = unknown]
   * @param {ManifestName} name Manifest to read.
   * @returns {Promise<Map<string, T>>} The entries, keyed like the manifest.
   */
  async entries(name) {
    const index = await this.index(name);
    const out = new Map();

    for (const key of Object.keys(index)) out.set(key, await this.entry(name, key));

    return out;
  }

  /**
   * The level packs, as the game model reads them.
   *
   * The level manifest also carries the `_quests` and `_packs` indexes, which
   * are not packs, so they are filtered out here.
   *
   * @returns {Promise<Map<string, LevelPack>>} The packs, keyed by round set.
   */
  async levels() {
    const index = await this.index('levels');
    const out = new Map();

    for (const key of Object.keys(index)) {
      out.set(key, await this.entry('levels', key));
    }

    return out;
  }

  /**
   * The campaign index the level browser shows.
   *
   * @returns {Promise<Record<string, Quest>>} The `_quests` document, keyed by file name.
   */
  async quests() {
    const path = 'data/levels/_quests.json';
    if (!(await this.source.has(path))) return {};

    return /** @type {Promise<Record<string, Quest>>} */ (this.json(path));
  }

  /**
   * The summary of every level pack.
   *
   * @returns {Promise<LevelPackSummary[]>} One entry per pack.
   */
  async packs() {
    const path = 'data/levels/_packs.json';
    if (!(await this.source.has(path))) return [];

    return /** @type {Promise<LevelPackSummary[]>} */ (this.json(path));
  }

  /**
   * Lists the files of an asset folder, once.
   *
   * The manifest key drops the `Resources/` prefix the builder puts the sprites
   * under, so the file is found by suffix instead of by rebuilding the path.
   *
   * @param {string} folder Folder under `assets/` to index.
   * @returns {Promise<Map<string, string>>} Extension-less path to full path.
   */
  async #assets(folder) {
    const cached = this.assetIndexes.get(folder);
    if (cached !== undefined) return cached;

    const index = new Map();

    for (const { path } of await this.source.list(`assets/${folder}`)) {
      index.set(path.slice(`assets/${folder}/`.length), path);
    }

    this.assetIndexes.set(folder, index);

    return index;
  }

  /**
   * Finds the file a manifest entry points at.
   *
   * @param {string} folder Folder under `assets/` to search.
   * @param {string} key Key as it appears in the manifest.
   * @param {string} value Value the manifest maps the key to.
   * @param {string} extension Extension of the asset, dot included.
   * @returns {Promise<string>} Path relative to the root.
   * @throws {Error} When the asset is not in the dump.
   */
  async #assetPath(folder, key, value, extension) {
    const index = await this.#assets(folder);
    const wanted = `${value.slice(0, value.length - '.json'.length)}`;

    for (const candidate of [wanted, `${wanted}${extension}`, key, `${key}${extension}`]) {
      if (index.has(candidate)) return /** @type {string} */ (index.get(candidate));
    }

    // The builder drops a leading `Resources/` from the key, so the file is
    // one folder deeper than the manifest says.
    for (const [path, full] of index) {
      if (path.endsWith(`/${wanted}`) || path.endsWith(`/${key}${extension}`)) return full;
    }

    throw new Error(`"${key}" is not in the ${folder} asset folder.`);
  }

  /**
   * Reads a decoded sprite.
   *
   * @param {string} key Key as it appears in the sprite manifest.
   * @returns {Promise<Buffer>} The PNG.
   */
  async sprite(key) {
    const index = await this.index('sprites');
    const path = index[key];

    if (path === undefined) throw new Error(`"${key}" is not in the sprite manifest.`);

    return this.source.read(await this.#assetPath('sprites', key, path, '.png'));
  }

  /**
   * Reads an audio file.
   *
   * @param {string} key Key as it appears in the audio manifest.
   * @returns {Promise<Buffer>} The audio file.
   */
  async audio(key) {
    const index = await this.index('audio');
    const path = index[key];

    if (path === undefined) throw new Error(`"${key}" is not in the audio manifest.`);

    // The builder copies `Music/` and `Sounds/` to `assets/music/` and
    // `assets/sounds/`, and the manifest keeps the original folder as the
    // first segment of the key.
    const [folder] = key.split('/');
    const relative = path.replace(/\.json$/, '').slice(folder.length + 1);
    const assets = await this.#assets(folder.toLowerCase());
    const full = assets.get(relative);

    if (full === undefined) {
      throw new Error(`"${key}" is not in the ${folder.toLowerCase()} asset folder.`);
    }

    return this.source.read(full);
  }

  /**
   * The digest of every file the builder wrote.
   *
   * @returns {Promise<{ algorithm: string, count: number, files: Array<{ file: string, hash: string, size: number }> }>}
   *   The manifest.
   */
  async hash() {
    return this.json('hash.json');
  }

  /**
   * Counts what the dump holds, without parsing the entries.
   *
   * @returns {Promise<Record<string, number>>} One count per manifest, plus the assets.
   */
  async stats() {
    /** @type {Record<string, number>} */
    const stats = {};

    for (const name of Object.keys(MANIFESTS)) {
      stats[name] = Object.keys(await this.index(name)).length;
    }

    const assets = await this.source.list('assets');
    stats.assets = assets.length;

    return stats;
  }

  /**
   * Reads everything the API can load.
   *
   * The level manifest is the slow one, so it is read last: a caller that only
   * wants the sprites does not pay for it.
   *
   * @returns {Promise<Record<string, unknown>>} The loaded model, keyed like {@link MANIFESTS}.
   */
  async load() {
    /** @type {Record<string, unknown>} */
    const model = {};

    for (const name of /** @type {ManifestName[]} */ (Object.keys(MANIFESTS))) {
      if (name === 'levels') continue;
      model[name] = await this.entries(name);
    }

    model.levels = await this.levels();
    model.quests = await this.quests();
    model.packs = await this.packs();

    return model;
  }

  /**
   * Releases the backing store.
   *
   * @returns {Promise<void>} Resolves once the dump is closed.
   */
  async close() {
    this.cache.clear();
    this.indexes.clear();
    this.assetIndexes.clear();
    await this.source.close();
  }
}

/**
 * Joins a path the way the manifests write it.
 *
 * @param {...string} parts Parts to join.
 * @returns {string} The POSIX path.
 */
export { joinPath };
