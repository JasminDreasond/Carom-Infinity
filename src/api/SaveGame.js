import { decodeDocument, encodeDocument } from '#builders/utils/document.js';
import { countRings, RINGS_PER_ROUND } from '#api/Rings.js';
import { Profile } from '#api/Profile.js';
import { LevelsetCatalogue } from '#data/Levelset.js';

/** Version written to our own save document. */
export const SAVE_VERSION = 1;

const CONTAINER_HEADER_SIZE = 9;
const CONTAINER_VERSION = 1;

/**
 * @param {unknown} value Value to test.
 * @returns {value is Record<string, unknown>} `true` for a plain object.
 */
function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} value Value to normalize.
 * @returns {Uint8Array | undefined} The bytes, when `value` is binary.
 */
function asBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }

  return undefined;
}

/**
 * Decodes a latin1 string without going through UTF-8.
 *
 * @param {Uint8Array} bytes Bytes to decode.
 * @returns {string} The decoded text.
 */
function decodeLatin1(bytes) {
  let text = '';
  const chunk = 0x8000;

  for (let offset = 0; offset < bytes.length; offset += chunk) {
    text += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }

  return text;
}

/**
 * Inflates one Reflexive container.
 *
 * This mirrors `decodeReflexiveContainer()` in the builder without importing
 * `node:zlib`, so the API keeps working in a browser tab and inside Tauri.
 *
 * @param {Uint8Array} input Raw file bytes.
 * @param {string} label Name used in error messages.
 * @returns {Promise<string>} The decoded Reflexive text.
 */
async function inflateContainer(input, label) {
  if (input.length <= CONTAINER_HEADER_SIZE) {
    throw new Error(`decodeSaveFile: ${label} is too small to be a container.`);
  }

  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const compressed = view.getUint32(1, true);
  const uncompressed = view.getUint32(5, true);
  const end = CONTAINER_HEADER_SIZE + compressed;

  if (compressed === 0 || end > input.length) {
    throw new Error(`decodeSaveFile: ${label} has a corrupt container.`);
  }

  const body = input.subarray(CONTAINER_HEADER_SIZE, end);
  const stream = new Blob([Uint8Array.from(body).buffer])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'));
  const raw = new Uint8Array(await new Response(stream).arrayBuffer());

  if (raw.length !== uncompressed) {
    throw new Error(
      `decodeSaveFile: expected ${uncompressed} bytes after inflating ${label}, got ${raw.length}.`,
    );
  }

  return decodeLatin1(raw);
}

/**
 * Encodes one Reflexive container.
 *
 * @param {string} text Reflexive text to compress.
 * @returns {Promise<Uint8Array>} The container bytes.
 */
async function deflateContainer(text) {
  const raw = new Uint8Array(text.length);

  for (let index = 0; index < text.length; index += 1) {
    raw[index] = text.charCodeAt(index) & 0xff;
  }

  const stream = new Blob([Uint8Array.from(raw).buffer])
    .stream()
    .pipeThrough(new CompressionStream('deflate'));
  const body = new Uint8Array(await new Response(stream).arrayBuffer());
  const output = new Uint8Array(CONTAINER_HEADER_SIZE + body.length);
  const view = new DataView(output.buffer);

  view.setUint8(0, CONTAINER_VERSION);
  view.setUint32(1, body.length, true);
  view.setUint32(5, raw.length, true);
  output.set(body, CONTAINER_HEADER_SIZE);

  return output;
}

/**
 * Reads one value that can be an already-parsed tree, a JSON string or a
 * binary `Stats.dat` / `Levelsets.dat` container.
 *
 * @param {unknown} value Value to read.
 * @param {'stats' | 'levelsets'} kind Document kind.
 * @param {string} label Name used in error messages.
 * @returns {Promise<Stats | Levelsets>} The parsed tree.
 */
async function readDocument(value, kind, label) {
  const bytes = asBytes(value);

  if (bytes !== undefined) {
    const text = await inflateContainer(bytes, label);

    return decodeDocument(kind, text, { label });
  }

  if (typeof value === 'string') {
    const text = value.trim();

    if (text.length === 0) return {};

    try {
      return await readDocument(JSON.parse(text), kind, label);
    } catch {
      return decodeDocument(kind, value, { label });
    }
  }

  if (!isObject(value)) return {};

  return /** @type {Stats | Levelsets} */ (value);
}

/**
 * The pair of files the retail game saves: `Stats.dat` and `Levelsets.dat`.
 *
 * `Stats.dat` owns the player and the progress; `Levelsets.dat` is the cache
 * of level set metadata. Neither file knows about the other, but the game
 * joins them by `Round Set Name` / `File Name`:
 *
 * ```text
 * Stats.dat    Stats For Round Sets[].Round Set Name = "1 Main 1 Ricochet Station"
 * Levelsets.dat Level Sets[].File Name                = "1 Main 1 Ricochet Station"
 * ```
 *
 * This class is that join. It is what the importer returns and what the API
 * persists in `save/Stats.json`.
 */
export class SaveGame {
  /**
   * @param {{ profile?: Profile | Stats; levelsets?: LevelsetCatalogue | Levelsets }} [options]
   *   The two halves of the save.
   */
  constructor({ profile = undefined, levelsets = undefined } = {}) {
    /** Player profile (`Stats.dat`). */
    this.profile = profile instanceof Profile ? profile : Profile.from(profile);
    /** Level set cache (`Levelsets.dat`). */
    this.levelsets =
      levelsets instanceof LevelsetCatalogue ? levelsets : LevelsetCatalogue.from(levelsets);
  }

  /**
   * Reads a save from the shape of one of our saves, or from the two original
   * trees.
   *
   * @param {unknown} raw Parsed save, `{ stats, levelsets }` or `{ Stats, Levelsets }`.
   * @returns {SaveGame} The save.
   */
  static from(raw) {
    if (raw instanceof SaveGame) return raw;

    if (!isObject(raw)) return new SaveGame();

    const source = /** @type {Record<string, unknown>} */ (raw);

    if ('stats' in source || 'levelsets' in source || 'Stats' in source || 'Levelsets' in source) {
      return new SaveGame({
        profile: Profile.from(source.stats ?? source.Stats),
        levelsets: LevelsetCatalogue.from(source.levelsets ?? source.Levelsets),
      });
    }

    // A legacy save file is a bare `CStats` tree.
    if (source.__class__ === 'CStats' || source.Players !== undefined) {
      return new SaveGame({ profile: Profile.from(source) });
    }

    return new SaveGame();
  }

  /**
   * Imports a save from the original game files, JSON strings or parsed trees.
   *
   * ```js
   * const save = await SaveGame.import({
   *   stats: await readFile('Stats.dat'),
   *   levelsets: await readFile('Levelsets.dat'),
   * });
   * ```
   *
   * @param {unknown} input Save, `{ stats, levelsets }` or `{ Stats, Levelsets }`.
   * @returns {Promise<SaveGame>} The imported save.
   */
  static async import(input) {
    if (input instanceof SaveGame) return input;
    if (!isObject(input)) return new SaveGame();

    const source = /** @type {Record<string, unknown>} */ (input);
    const hasBundle =
      'stats' in source || 'levelsets' in source || 'Stats' in source || 'Levelsets' in source;

    if (!hasBundle) return SaveGame.from(source);

    const [stats, levelsets] = await Promise.all([
      readDocument(source.stats ?? source.Stats, 'stats', 'Stats.dat'),
      readDocument(source.levelsets ?? source.Levelsets, 'levelsets', 'Levelsets.dat'),
    ]);

    return new SaveGame({
      profile: Profile.from(stats),
      levelsets: LevelsetCatalogue.from(levelsets),
    });
  }

  /**
   * Exports the save as the two original JSON trees.
   *
   * @returns {{ stats: Stats; levelsets: Levelsets }} The trees.
   */
  toOriginal() {
    return {
      stats: this.profile.raw,
      levelsets: this.levelsets.toDocument(),
    };
  }

  /**
   * Serializes the save in our own format.
   *
   * @returns {{ version: number; stats: Stats; levelsets: Levelsets }} The document.
   */
  toJSON() {
    return {
      version: SAVE_VERSION,
      stats: this.profile.raw,
      levelsets: this.levelsets.toDocument(),
    };
  }

  /**
   * Encodes the save back into the two original binary files.
   *
   * @returns {Promise<{ stats: Uint8Array; levelsets: Uint8Array }>} The files.
   */
  async toFiles() {
    const { stats, levelsets } = this.toOriginal();

    return {
      stats: await deflateContainer(encodeDocument('stats', stats, { label: 'Stats.dat' })),
      levelsets: await deflateContainer(
        encodeDocument('levelsets', levelsets, { label: 'Levelsets.dat' }),
      ),
    };
  }

  /**
   * Every level set of the cache, plus any extra one only `Stats.dat` knows.
   *
   * @returns {Array<{ name: string; levelset: import('#data/Levelset.js').Levelset | undefined; stats: PlayerRoundSetStats | undefined; progress: ReturnType<SaveGame['progressFor']> }>}
   *   The merged entries, in cache order.
   */
  get entries() {
    const names = [];
    const seen = new Set();

    for (const levelset of this.levelsets) {
      if (seen.has(levelset.fileName)) continue;
      seen.add(levelset.fileName);
      names.push(levelset.fileName);
    }

    for (const name of this.profile.roundSets.keys()) {
      if (seen.has(name)) continue;
      seen.add(name);
      names.push(name);
    }

    return names.map((name) => this.entry(name));
  }

  /**
   * Reads one merged level set entry.
   *
   * @param {string} name Level set name or path.
   * @returns {{ name: string; levelset: import('#data/Levelset.js').Levelset | undefined; stats: PlayerRoundSetStats | undefined; progress: ReturnType<SaveGame['progressFor']> }}
   *   The merged entry.
   */
  entry(name) {
    const levelset = this.levelsets.get(name);
    const stats = this.profile.roundSet(name);
    const resolved = levelset?.fileName ?? stats?.['Round Set Name'] ?? String(name);

    return {
      name: String(resolved),
      levelset,
      stats,
      progress: this.progressFor(resolved),
    };
  }

  /**
   * The level set the player left selected, when it exists.
   *
   * @returns {ReturnType<SaveGame['entry']> | undefined} The selected entry.
   */
  get selected() {
    const name = this.profile.selectedRoundSet;
    if (name.length === 0) return undefined;

    const entry = this.entry(name);

    return entry.levelset === undefined && entry.stats === undefined ? undefined : entry;
  }

  /**
   * Progress of one level set, joining the rings in `Stats.dat` with the round
   * count in `Levelsets.dat`.
   *
   * `completedRounds` is the game's `Number Of Rounds Completed` field. The
   * ring masks are kept separate because a round can have rings without being
   * completed, and `save-100` stores completion without ring masks at all.
   *
   * @param {string} name Level set name or path.
   * @returns {{ name: string; totalRounds: number; recordedRounds: number; completedRounds: number; rings: number; totalRings: number; percent: number; completed: boolean; revealed: boolean; checkMarked: boolean; lastSelectedStartingRound: number; ringCrcs: number[]; ratingData: ReflexiveObject }}
   *   The progress.
   */
  progressFor(name) {
    const stats = this.profile.roundSet(name);
    const levelset = this.levelsets.get(name);
    const masks = toNumberList(stats?.['Which Rings Found Each Round']?.['Which Rings Found']);
    const totalRounds = levelset?.totalRounds ?? masks.length;
    const ringsPerRound =
      masks.length === 0
        ? 0
        : masks.reduce((widest, mask) => Math.max(widest, countRings(mask)), RINGS_PER_ROUND);
    const rings = masks.reduce((sum, mask) => sum + countRings(mask), 0);
    const recordedRounds = masks.length;
    const completedField = stats?.['Number Of Rounds Completed'];
    const completedRounds =
      completedField === undefined || completedField === null || String(completedField) === ''
        ? masks.filter((mask) => mask !== 0).length
        : Number(completedField) || 0;
    const rawRating = stats?.['Rating Data'];
    const ratingData =
      rawRating !== null && typeof rawRating === 'object' && !Array.isArray(rawRating)
        ? rawRating
        : {};

    return {
      name: levelset?.fileName ?? stats?.['Round Set Name'] ?? String(name),
      totalRounds,
      recordedRounds,
      completedRounds,
      rings,
      totalRings: totalRounds * ringsPerRound,
      percent: totalRounds > 0 ? Math.min(1, completedRounds / totalRounds) : 0,
      completed: totalRounds > 0 && completedRounds >= totalRounds,
      revealed: Number(stats?.['Has Been Revealed'] ?? 0) !== 0,
      checkMarked: Number(stats?.['Has Been Check Marked'] ?? 0) !== 0,
      lastSelectedStartingRound: Number(stats?.['Last Selected Starting Round'] ?? 0) || 0,
      ringCrcs: toNumberList(stats?.['CRC For Ring Found Each Round']?.['CRC For Ring Found']),
      ratingData,
    };
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `SaveGame(${this.profile.name || 'blank'}, ${this.levelsets.size} level set(s))`;
  }
}

/**
 * @param {unknown} value Value to read.
 * @returns {number[]} The numbers, in order.
 */
function toNumberList(value) {
  if (value === undefined || value === null) return [];

  return (Array.isArray(value) ? value : [value]).map((item) => Number(item) || 0);
}
