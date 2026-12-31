import { Buffer } from 'buffer';

import { decodeReflexiveBuffer } from '#builders/mods/convert.js';
import { buildModOverlay, isProtectedModPath } from '#builders/mods/overlay.js';
import { coerceTree } from '#builders/utils/coerce.js';
import { tryDecodeDocument } from '#builders/utils/document.js';
import { listZipEntries, readZipEntry } from '#builders/zip/zip.js';
import { Source } from '#api/source.js';

/**
 * `.red` mod loading, in memory.
 *
 * A mod is never unpacked next to the game and the original file is never
 * changed: its entries are read into memory, converted to the same JSON
 * documents the dump uses and exposed through a {@link ModdedSource} that
 * overlays the base source. Reading a `.red` is sandboxed with hard limits and
 * path validation so a malformed archive cannot escape the overlay or exhaust
 * the client.
 *
 * @module api/Mods
 */

/** Extension of a mod archive. */
export const MOD_EXTENSION = '.red';

/** Name of the optional manifest inside a mod archive. */
export const MOD_MANIFEST = 'mod.json';

/** Hard limits applied while reading a mod archive. */
export const MOD_LIMITS = Object.freeze({
  /** Maximum number of entries in one archive. */
  maxEntries: 4096,
  /** Maximum size of a single uncompressed entry, in bytes. */
  maxEntryBytes: 64 * 1024 * 1024,
  /** Maximum total uncompressed size of one archive, in bytes. */
  maxTotalBytes: 256 * 1024 * 1024,
});

/** Video extensions a mod can use to replace a movie (including the intro). */
const VIDEO_MIME = Object.freeze({
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.ogg': 'video/ogg',
  '.mov': 'video/quicktime',
});

/** Extensions of movies the retail game ships and that cannot play in a browser. */
const LEGACY_MOVIE_EXTENSIONS = new Set(['.swf']);

/** Audio extensions a mod can add to the main menu playlist. */
const AUDIO_MIME = Object.freeze({
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.opus': 'audio/ogg',
});

/**
 * One menu track contributed by a mod.
 *
 * @typedef {object} ModMenuTrack
 * @property {string} id Stable identifier (`mod:<mod>:<file>`).
 * @property {string} title Display name.
 * @property {string} mod Mod name.
 * @property {string} file Path of the audio file inside the archive.
 * @property {string} mime MIME type of the audio file.
 * @property {Uint8Array} data Audio bytes.
 */

/**
 * One movie contributed by a mod.
 *
 * @typedef {object} ModMovie
 * @property {string} id Stable identifier (`movie:<mod>:<file>`).
 * @property {string} name Logical name (file name without extension).
 * @property {string} mod Mod name.
 * @property {string} file Path of the file inside the archive.
 * @property {string} mime MIME type of the file.
 * @property {'video' | 'swf'} kind Whether the browser can play it directly.
 * @property {Uint8Array} data File bytes.
 */

/**
 * A parsed `.red` archive.
 *
 * @typedef {object} ParsedMod
 * @property {string} name Mod name.
 * @property {Map<string, Uint8Array>} files Entries by normalized path.
 * @property {Map<string, unknown>} documents Parsed JSON/Reflexive documents.
 * @property {Map<string, Record<string, unknown>>} i18n Locale dictionaries (`i18n/<locale>.json`).
 * @property {ModMenuTrack[]} menuMusic Menu tracks contributed by the mod.
 * @property {ModMovie[]} movies Movies contributed by the mod.
 */

/**
 * Normalizes an archive entry path and rejects anything that could escape the
 * overlay.
 *
 * @param {string} name Raw entry name.
 * @returns {string} Normalized POSIX path.
 * @throws {Error} When the entry name is unsafe.
 */
export function sanitizeModEntry(name) {
  const normalized = String(name)
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '');

  if (
    normalized.length === 0 ||
    normalized.startsWith('/') ||
    normalized.includes('\0') ||
    /^[a-zA-Z]:/.test(normalized)
  ) {
    throw new Error(`Unsafe mod entry: "${name}".`);
  }

  const parts = normalized.split('/').filter((part) => part.length > 0 && part !== '.');

  if (parts.length === 0 || parts.includes('..')) {
    throw new Error(`Unsafe mod entry: "${name}".`);
  }

  return parts.join('/');
}

/**
 * Returns the MIME type of an audio file, or `undefined` when it is not audio.
 *
 * @param {string} file Path of the file.
 * @returns {string | undefined} MIME type.
 */
export function audioMime(file) {
  const lower = file.toLowerCase();
  const dot = lower.lastIndexOf('.');

  return dot === -1
    ? undefined
    : AUDIO_MIME[/** @type {keyof typeof AUDIO_MIME} */ (lower.slice(dot))];
}

/**
 * Returns the MIME type of a video file, or `undefined` when it is not one.
 *
 * @param {string} file Path of the file.
 * @returns {string | undefined} MIME type.
 */
export function videoMime(file) {
  const lower = file.toLowerCase();
  const dot = lower.lastIndexOf('.');

  return dot === -1
    ? undefined
    : VIDEO_MIME[/** @type {keyof typeof VIDEO_MIME} */ (lower.slice(dot))];
}

/**
 * Returns the alias of a movie path in the dump namespace.
 *
 * Mods use the retail layout (`Movies/Intro.swf`) while the dump stores the
 * converted movie under `assets/movies/`, so both spellings are registered.
 *
 * @param {string} path Normalized archive path.
 * @returns {string | undefined} The alias, when `path` is a movie.
 */
export function movieAlias(path) {
  const lower = path.toLowerCase();

  if (lower.startsWith('movies/')) return `assets/movies/${path.slice('movies/'.length)}`;
  if (lower.startsWith('assets/movies/')) return path.slice('assets/'.length);

  return undefined;
}

/**
 * Converts a Reflexive or JSON entry into a plain object.
 *
 * @param {Uint8Array} bytes Raw entry contents.
 * @returns {unknown} The parsed document, or `undefined` when it is not one.
 */
function parseDocument(bytes) {
  const text = Buffer.from(bytes)
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart();

  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  }

  try {
    const decoded = decodeReflexiveBuffer(Buffer.from(bytes));

    if (decoded === null) return undefined;

    const tree = tryDecodeDocument(decoded.text);

    return tree === null ? undefined : coerceTree(tree);
  } catch {
    return undefined;
  }
}

/**
 * Reads and validates one `.red` archive in memory.
 *
 * @param {Uint8Array} input Archive bytes.
 * @param {string} [fallbackName] Name used when the manifest has none.
 * @returns {Promise<ParsedMod>} The parsed archive.
 * @throws {Error} When the archive is invalid, unsafe or too large.
 */
export async function parseModArchive(input, fallbackName = 'mod') {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);

  if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('Not a valid .red archive (missing ZIP header).');
  }

  const entries = listZipEntries(buffer);

  if (entries.length > MOD_LIMITS.maxEntries) {
    throw new Error(`Mod has too many entries (${entries.length} > ${MOD_LIMITS.maxEntries}).`);
  }

  const files = new Map();
  const documents = new Map();
  let total = 0;

  for (const entry of entries) {
    const rawPath = sanitizeModEntry(entry.name);
    const path = /^ui\//i.test(rawPath) ? `ui/${rawPath.slice(3)}` : rawPath;

    if (entry.uncompressedSize > MOD_LIMITS.maxEntryBytes) {
      throw new Error(`Mod entry is too large: "${path}".`);
    }

    total += entry.uncompressedSize;

    if (total > MOD_LIMITS.maxTotalBytes) {
      throw new Error('Mod is too large once extracted.');
    }

    // The main menu UI belongs to the client. Ignore its files even if a mod
    // ships them, so ships/balls keep working with the new responsive menu.
    if (isProtectedModPath(path)) continue;

    const data = new Uint8Array(await readZipEntry(buffer, entry));

    if (data.byteLength > MOD_LIMITS.maxEntryBytes) {
      throw new Error(`Mod entry is too large: "${path}".`);
    }

    files.set(path, data);

    const document = parseDocument(data);

    if (document !== undefined) {
      documents.set(path, document);

      if (!path.toLowerCase().endsWith('.json')) {
        documents.set(`${path}.json`, document);
      }
    }
  }

  const manifest = (() => {
    for (const [path, value] of documents) {
      if (path.toLowerCase() === MOD_MANIFEST) {
        return value !== null && typeof value === 'object' && !Array.isArray(value)
          ? /** @type {Record<string, unknown>} */ (value)
          : {};
      }
    }

    return {};
  })();

  const name =
    typeof manifest.name === 'string' && manifest.name.trim().length > 0
      ? manifest.name.trim()
      : fallbackName;

  // Translate the retail paths of the archive into the virtual files and
  // documents of the dump (`data/**` + `assets/**`). A mod ships the original
  // game files, while the client reads the converted dump.
  const mapped = await buildModOverlay(files, (path) => documents.get(path));

  for (const [path, data] of mapped.files) {
    files.set(path, data);
  }

  for (const [path, document] of mapped.documents) {
    documents.set(path, document);
  }

  const menuMusic = extractMenuMusic(manifest, files, documents, name);
  const movies = extractMovies(files, name);
  const i18n = extractI18n(documents);

  return { name, files, documents, i18n, menuMusic, movies };
}

/**
 * Reads the TinyI18 dictionaries shipped by a mod.
 *
 * A mod can add or override any translation key with
 * `i18n/<locale>.json` (for example `i18n/pt-BR.json`). The file is a JSON
 * object; nested objects are merged with the same semantics as any other mod
 * document. Later mods override earlier ones.
 *
 * @param {Map<string, unknown>} documents Parsed documents of the archive.
 * @returns {Map<string, Record<string, unknown>>} Dictionaries keyed by locale.
 */
function extractI18n(documents) {
  /** @type {Map<string, Record<string, unknown>>} */
  const i18n = new Map();

  for (const [path, value] of documents) {
    const match = /^i18n\/([A-Za-z0-9][A-Za-z0-9_-]*)\.json$/i.exec(path);

    if (match === null) continue;
    if (value === null || typeof value !== 'object' || Array.isArray(value)) continue;

    const locale = match[1];
    const current = i18n.get(locale) ?? {};

    i18n.set(
      locale,
      /** @type {Record<string, unknown>} */ (
        mergeModValues(current, /** @type {Record<string, unknown>} */ (value))
      ),
    );
  }

  return i18n;
}

/**
 * Finds the movies a mod ships.
 *
 * The retail game uses `Movies/Name.swf`; converted dumps keep the same tree
 * under `assets/movies/Name.mp4`. Both are accepted, and a mod may provide a
 * browser-playable video to replace the intro.
 *
 * @param {Map<string, Uint8Array>} files Entries of the archive.
 * @param {string} modName Name of the mod.
 * @returns {ModMovie[]} The movies, in archive order.
 */
function extractMovies(files, modName) {
  /** @type {ModMovie[]} */
  const movies = [];

  for (const path of [...files.keys()].sort()) {
    const lower = path.toLowerCase();
    const inMovies =
      lower.startsWith('movies/') ||
      lower.startsWith('assets/movies/') ||
      lower.startsWith('resources/movies/');

    if (!inMovies) continue;

    const dot = lower.lastIndexOf('.');
    const extension = dot === -1 ? '' : lower.slice(dot);
    const mime = videoMime(path);
    const legacy = LEGACY_MOVIE_EXTENSIONS.has(extension);

    if (mime === undefined && !legacy) continue;

    const file = path.slice(path.lastIndexOf('/') + 1);
    const name = file.slice(0, Math.max(0, file.length - extension.length));
    const data = files.get(path);

    if (data === undefined) continue;

    movies.push({
      id: `movie:${modName}:${path}`,
      name,
      mod: modName,
      file: path,
      mime: mime ?? 'application/x-shockwave-flash',
      kind: legacy ? 'swf' : 'video',
      data,
    });
  }

  return movies;
}

/**
 * Reads the menu music list of a mod, falling back to every audio file under
 * `Music/` so a simple mod only has to ship the track.
 *
 * @param {Record<string, unknown>} manifest Parsed `mod.json`.
 * @param {Map<string, Uint8Array>} files Entries of the archive.
 * @param {Map<string, unknown>} documents Parsed documents of the archive.
 * @param {string} modName Name of the mod.
 * @returns {ModMenuTrack[]} Menu tracks.
 */
function extractMenuMusic(manifest, files, documents, modName) {
  /** @type {Array<{ title?: string; file: string }>} */
  const declared = [];
  const raw = manifest.menuMusic ?? manifest['menu-music'];

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') {
        declared.push({ file: item });
      } else if (item !== null && typeof item === 'object') {
        const entry = /** @type {Record<string, unknown>} */ (item);
        const file = entry.file ?? entry.path ?? entry.src;

        if (typeof file === 'string') {
          declared.push({
            file,
            title: typeof entry.title === 'string' ? entry.title : undefined,
          });
        }
      }
    }
  }

  if (declared.length === 0) {
    for (const path of [...files.keys()].sort()) {
      const lower = path.toLowerCase();

      if (lower.startsWith('music/') && audioMime(lower) !== undefined) {
        declared.push({ file: path });
      }
    }
  }

  const tracks = [];

  for (const item of declared) {
    let file;

    try {
      file = sanitizeModEntry(item.file);
    } catch {
      continue;
    }

    const data = files.get(file);
    const mime = audioMime(file);

    if (data === undefined || mime === undefined) continue;

    const fallback = file.slice(file.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
    const title = item.title?.trim() || fallback || file;

    tracks.push({
      id: `mod:${modName}:${file}`,
      title,
      mod: modName,
      file,
      mime,
      data,
    });
  }

  // Keep `documents` part of the signature future-proof: a mod may declare
  // its tracks in a separate document instead of `mod.json`.
  void documents;

  return tracks;
}

/**
 * Merges two JSON values. Objects are merged recursively; every other value in
 * `patch` replaces the base value.
 *
 * @param {unknown} base Base value.
 * @param {unknown} patch Value that overrides it.
 * @returns {unknown} The merged value.
 */
export function mergeModValues(base, patch) {
  if (Array.isArray(base) && Array.isArray(patch)) return patch;
  if (
    base !== null &&
    patch !== null &&
    typeof base === 'object' &&
    typeof patch === 'object' &&
    !Array.isArray(base) &&
    !Array.isArray(patch)
  ) {
    const out = { .../** @type {Record<string, unknown>} */ (base) };

    for (const [key, value] of Object.entries(/** @type {Record<string, unknown>} */ (patch))) {
      out[key] = key in out ? mergeModValues(out[key], value) : value;
    }

    return out;
  }

  return patch;
}

/**
 * The in-memory overlay of every enabled mod.
 */
export class ModOverlay {
  constructor() {
    /** Files keyed by normalized path. */
    this.files = new Map();
    /** Parsed documents keyed by normalized path. */
    this.documents = new Map();
    /** TinyI18 dictionaries keyed by locale. */
    /** @type {Map<string, Record<string, unknown>>} */
    this.i18n = new Map();
    /** Menu tracks contributed by mods. */
    /** @type {ModMenuTrack[]} */
    this.menuMusic = [];
    /** Mods that were loaded, in load order. */
    /** @type {Array<{ name: string; files: number }>} */
    this.mods = [];
    /** Movies contributed by mods. */
    /** @type {ModMovie[]} */
    this.movies = [];
  }

  /**
   * Whether the overlay has no file at all.
   *
   * @returns {boolean} `true` when there is nothing to overlay.
   */
  get isEmpty() {
    return this.files.size === 0 && this.documents.size === 0 && this.i18n.size === 0;
  }

  /**
   * Adds a parsed mod to the overlay.
   *
   * @param {ParsedMod} mod Parsed mod.
   * @returns {void}
   */
  add(mod) {
    let added = 0;

    for (const [path, data] of mod.files) {
      if (isProtectedModPath(path)) continue;

      added += 1;
      this.files.set(path, data);

      const alias = movieAlias(path);

      if (alias !== undefined) this.files.set(alias, data);
    }

    this.mods.push({ name: mod.name, files: added });

    for (const [path, document] of mod.documents) {
      if (isProtectedModPath(path)) continue;

      const current = this.documents.get(path);

      this.documents.set(
        path,
        current === undefined ? document : mergeModValues(current, document),
      );
    }

    const translations =
      mod.i18n instanceof Map ? mod.i18n.entries() : Object.entries(mod.i18n ?? {});

    for (const [locale, messages] of translations) {
      if (messages === null || typeof messages !== 'object' || Array.isArray(messages)) continue;

      const key =
        [...this.i18n.keys()].find(
          (candidate) => candidate.toLowerCase() === locale.toLowerCase(),
        ) ?? locale;

      this.i18n.set(
        key,
        /** @type {Record<string, unknown>} */ (mergeModValues(this.i18n.get(key) ?? {}, messages)),
      );
    }

    const known = new Set(this.menuMusic.map((track) => track.id));

    for (const track of mod.menuMusic) {
      if (!known.has(track.id)) {
        this.menuMusic.push(track);
        known.add(track.id);
      }
    }

    this.movies.push(...mod.movies);
  }

  /**
   * Picks the movie that should replace the opening of the game.
   *
   * Browser-playable videos win over legacy `.swf` files (which a webview
   * cannot decode), and a file named after the intro wins over any other
   * movie. When several mods ship a movie, the last enabled mod wins.
   *
   * @returns {ModMovie | undefined} The movie, if any mod provides one.
   */
  introMovie() {
    const priority = /^(intro|opening|reflexive|startup|splash|logo)$/i;
    /** @param {ModMovie[]} movies */
    const pick = (movies) =>
      [...movies].reverse().find((movie) => priority.test(movie.name)) ?? movies[movies.length - 1];
    const video = pick(this.movies.filter((movie) => movie.kind === 'video'));

    if (video !== undefined) return video;

    return pick(this.movies.filter((movie) => movie.kind === 'swf'));
  }

  /**
   * Wraps a source so the overlay is read before the dump.
   *
   * @template {Source} T
   * @param {T} base Base source.
   * @returns {Source} The overlaid source.
   */
  apply(base) {
    return new ModdedSource(base, this);
  }
}

/**
 * Reads `.red` archives into a single in-memory overlay.
 *
 * @param {Array<{ name: string; bytes: Uint8Array }>} archives Archives to read.
 * @returns {Promise<ModOverlay>} The overlay.
 */
export async function loadModOverlay(archives) {
  const overlay = new ModOverlay();

  for (const archive of archives) {
    overlay.add(await parseModArchive(archive.bytes, archive.name.replace(/\.red$/i, '')));
  }

  return overlay;
}

/**
 * A source that overlays the files of the enabled mods on top of another one.
 */
export class ModdedSource extends Source {
  /**
   * @param {Source} base Base source.
   * @param {ModOverlay} overlay Enabled mods.
   */
  constructor(base, overlay) {
    super(base.root);

    this.base = base;
    this.overlay = overlay;
  }

  /**
   * @returns {boolean} Whether the base source is an archive.
   */
  get isArchive() {
    return this.base.isArchive;
  }

  /**
   * Reads a file, merging JSON documents when both sides provide one.
   *
   * @param {string} path Path relative to the root.
   * @returns {Promise<Buffer>} The file contents.
   */
  async read(path) {
    const key = path.replace(/\\/g, '/').replace(/^\.\/+/, '');
    const hasFile = this.overlay.files.has(key);
    const hasDocument = this.overlay.documents.has(key);
    let base;

    try {
      base = await this.base.read(path);
    } catch (error) {
      if (!hasFile && !hasDocument) throw error;
    }

    if (!hasFile && !hasDocument) return /** @type {Buffer} */ (base);

    const document = this.overlay.documents.get(key);

    if (document !== undefined && base !== undefined) {
      try {
        const parsed = JSON.parse(Buffer.from(base).toString('utf8'));

        return Buffer.from(JSON.stringify(mergeModValues(parsed, document)), 'utf8');
      } catch {
        // The base file is not JSON; the mod replaces it verbatim.
      }
    }

    if (hasFile) return Buffer.from(/** @type {Uint8Array} */ (this.overlay.files.get(key)));

    return Buffer.from(JSON.stringify(document), 'utf8');
  }

  /**
   * @param {string} path Path relative to the root.
   * @returns {Promise<number>} Size in bytes, or `-1` when it does not exist.
   */
  async size(path) {
    const key = path.replace(/\\/g, '/').replace(/^\.\/+/, '');
    const file = this.overlay.files.get(key);

    if (file !== undefined) return file.byteLength;

    if (this.overlay.documents.has(key)) {
      return (await this.read(path)).byteLength;
    }

    return this.base.size(path);
  }

  /**
   * @param {string} path Path relative to the root.
   * @returns {Promise<boolean>} Whether the file exists.
   */
  async has(path) {
    const key = path.replace(/\\/g, '/').replace(/^\.\/+/, '');

    if (this.overlay.files.has(key) || this.overlay.documents.has(key)) return true;

    return this.base.has(path);
  }

  /**
   * @param {string} [prefix] Folder to list.
   * @returns {Promise<Array<{ path: string; size: number }>>} The files.
   */
  async list(prefix = '') {
    const folder = prefix
      .replace(/\\/g, '/')
      .replace(/^\.\/+/, '')
      .replace(/\/+$/, '');
    const entries = new Map();

    for (const entry of await this.base.list(prefix)) entries.set(entry.path, entry);

    for (const [path, data] of this.overlay.files) {
      if (folder.length > 0 && !path.startsWith(`${folder}/`)) continue;

      entries.set(path, { path, size: data.byteLength });
    }

    for (const [path, document] of this.overlay.documents) {
      if (folder.length > 0 && !path.startsWith(`${folder}/`)) continue;
      if (entries.has(path)) continue;

      entries.set(path, {
        path,
        size: Buffer.byteLength(JSON.stringify(document), 'utf8'),
      });
    }

    return [...entries.values()].sort((a, b) => a.path.localeCompare(b.path));
  }
}
