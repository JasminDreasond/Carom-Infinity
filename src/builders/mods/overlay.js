import { Buffer } from 'buffer';

import { decodeReflexiveBuffer } from '#builders/mods/convert.js';
import { coerceTree } from '#builders/utils/coerce.js';
import { tryDecodeDocument } from '#builders/utils/document.js';

/**
 * Maps the entries of a `.red` archive to the virtual files of a dump.
 *
 * A mod ships the files exactly as the retail game installs them
 * (`Cache/Resources/...`, `Resources/...`, `Music/...`), while the client
 * reads the converted dump (`data/**\/*.json` plus `assets/**`). This module is
 * the translation layer between the two: it decodes sprites, wraps Reflexive
 * documents in the same envelopes the builder writes and returns the virtual
 * files and documents that {@link import('#api/Mods.js').ModOverlay} can
 * serve.
 *
 * Everything here runs both in Node and in the browser, so it only uses Web
 * Streams (`CompressionStream` / `DecompressionStream`) and never imports a
 * Node built-in or `sharp` at module load time.
 *
 * @module builders/mods/overlay
 */

/**
 * Document families of the dump that are stored as `{ key, class, path, data }`.
 *
 * Order matters: the first suffix that matches wins, so longer and more
 * specific suffixes (`.PlayerShipStyleSheet.txt`, `.Object.txt`, ...) must come
 * before the catch-all `.txt` texture rule.
 *
 * @type {ReadonlyArray<{
 *   manifest: string;
 *   root: string;
 *   suffixes: readonly string[];
 *   wrapper: boolean;
 *   rootClass?: string;
 * }>}
 */
const DOCUMENT_TYPES = Object.freeze([
  {
    manifest: 'brick_styles',
    root: 'Resources/Brick Style Sheets/',
    suffixes: ['.BrickStyleSheet'],
    wrapper: false,
  },
  {
    manifest: 'powerups',
    root: 'Resources/Power Ups/',
    suffixes: ['.PowerUp'],
    wrapper: false,
  },
  {
    manifest: 'backgrounds',
    root: 'Resources/',
    suffixes: ['.Background'],
    wrapper: false,
  },
  {
    manifest: 'ships',
    root: 'Resources/Player Ship/Selectable Player Ships/',
    suffixes: ['.PlayerShipStyleSheet.txt'],
    wrapper: false,
  },
  {
    manifest: 'particles',
    root: 'Resources/',
    suffixes: ['.PGen'],
    wrapper: true,
  },
  {
    manifest: 'overlays',
    root: 'Resources/',
    suffixes: ['.foo'],
    wrapper: true,
  },
  {
    manifest: 'ui_options',
    root: 'Resources/',
    suffixes: ['.Object.txt'],
    wrapper: true,
  },
  {
    manifest: 'fonts',
    root: 'Resources/',
    suffixes: ['.font.txt'],
    wrapper: true,
  },
  {
    manifest: 'achievements',
    root: 'Resources/',
    suffixes: ['.Achievement.txt'],
    wrapper: true,
  },
  {
    manifest: 'mascot_animations',
    root: 'Resources/',
    suffixes: ['.Animation.txt'],
    wrapper: true,
  },
  {
    manifest: 'audio_groups',
    root: 'Resources/',
    suffixes: ['.Audio.txt'],
    wrapper: true,
  },
  {
    manifest: 'game_types',
    root: 'Resources/',
    suffixes: ['.GameType.txt'],
    wrapper: true,
  },
  {
    manifest: 'tutorials',
    root: 'Resources/',
    suffixes: ['.Tutorial.txt'],
    wrapper: true,
  },
  {
    manifest: 'ship_controls',
    root: 'Resources/',
    suffixes: ['.ShipControlMethod.txt'],
    wrapper: true,
  },
  {
    manifest: 'particle_systems',
    root: 'Resources/',
    suffixes: ['.ParticleSystem.txt'],
    wrapper: true,
  },
  {
    manifest: 'window_skins',
    root: 'Resources/',
    suffixes: ['.JWindowSkin'],
    wrapper: true,
  },
  {
    manifest: 'modules',
    root: 'Resources/',
    suffixes: ['.modinfo', '.modDB'],
    wrapper: true,
  },
  {
    manifest: 'textures',
    root: 'Resources/',
    suffixes: ['.txt'],
    wrapper: true,
    rootClass: 'CStandAloneFrame',
  },
]);

/** Audio extensions understood by the client (see `AUDIO_MIME` in `Mods.js`). */
const AUDIO_EXTENSIONS = new Set(['.ogg', '.mp3', '.wav', '.m4a', '.flac', '.opus']);

/** CRC-32 table used by the PNG encoder. */
/** @type {Uint32Array | undefined} */
let crcTable;

/**
 * Computes the CRC-32 of a byte array.
 *
 * @param {Uint8Array} data Bytes to checksum.
 * @returns {number} The unsigned 32-bit checksum.
 */
function crc32(data) {
  if (crcTable === undefined) {
    crcTable = new Uint32Array(256);

    for (let index = 0; index < 256; index += 1) {
      let value = index;

      for (let bit = 0; bit < 8; bit += 1) {
        value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      }

      crcTable[index] = value >>> 0;
    }
  }

  let crc = 0xffffffff;

  for (let index = 0; index < data.length; index += 1) {
    crc = crcTable[(crc ^ data[index]) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Inflates a zlib stream with Web Streams.
 *
 * @param {Uint8Array} bytes Compressed bytes.
 * @returns {Promise<Uint8Array>} Inflated bytes.
 */
async function inflateZlib(bytes) {
  const stream = new Blob([Uint8Array.from(bytes)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'));

  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Deflates a zlib stream with Web Streams.
 *
 * @param {Uint8Array} bytes Raw bytes.
 * @returns {Promise<Uint8Array>} Compressed bytes.
 */
async function deflateZlib(bytes) {
  const stream = new Blob([Uint8Array.from(bytes)])
    .stream()
    .pipeThrough(new CompressionStream('deflate'));

  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Decodes a JPEG to RGBA.
 *
 * The browser decodes with `createImageBitmap`; Node falls back to `sharp`,
 * imported lazily so the client bundle never pulls in the native module.
 *
 * @param {Uint8Array} bytes JPEG bytes.
 * @returns {Promise<{ data: Uint8Array; width: number; height: number }>} RGBA pixels.
 */
async function decodeJpeg(bytes) {
  if (typeof createImageBitmap === 'function' && typeof document !== 'undefined') {
    const bitmap = await createImageBitmap(
      new Blob([Uint8Array.from(bytes)], { type: 'image/jpeg' }),
    );

    try {
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;

      const context = canvas.getContext('2d');
      if (context === null) throw new Error('Mods: 2D canvas is not available.');

      context.drawImage(bitmap, 0, 0);
      const image = context.getImageData(0, 0, bitmap.width, bitmap.height);

      return {
        data: new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength),
        width: bitmap.width,
        height: bitmap.height,
      };
    } finally {
      bitmap.close();
    }
  }

  const dynamicImport = new Function('specifier', 'return import(specifier)');
  const module = await dynamicImport('sharp');
  const sharp = module.default ?? module;
  const { data, info } = await sharp(Buffer.from(bytes))
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });

  return { data: new Uint8Array(data), width: info.width, height: info.height };
}

/**
 * Decodes a CFrame image stream (modes 0 and 1) to RGBA.
 *
 * @param {Uint8Array} input Stream bytes, starting at the mode byte.
 * @returns {Promise<{ data: Uint8Array; width: number; height: number }>} RGBA pixels.
 */
async function decodeImageStream(input) {
  const buffer = Buffer.from(input);
  if (buffer.length === 0) throw new Error('Mods: empty image stream.');

  const mode = buffer[0];

  if (mode === 0) {
    const jpegOffset = buffer.readUInt32LE(1);
    const jpeg = buffer.subarray(5, 1 + jpegOffset);
    const image = await decodeJpeg(jpeg);
    const pixelCount = image.width * image.height;
    const alphaSection = buffer.subarray(1 + jpegOffset);
    const compressedSize = alphaSection.readUInt32LE(1);
    const alphaDelta = await inflateZlib(alphaSection.subarray(9, 9 + compressedSize));

    if (alphaDelta.length < pixelCount) {
      throw new RangeError(`Mods: alpha stream too short (${alphaDelta.length} < ${pixelCount}).`);
    }

    const out = new Uint8Array(pixelCount * 4);
    let accumulator = 0;

    for (let index = 0; index < pixelCount; index += 1) {
      accumulator = (accumulator + alphaDelta[index]) & 0xff;
      const src = index * 4;
      const dst = index * 4;
      out[dst] = image.data[src];
      out[dst + 1] = image.data[src + 1];
      out[dst + 2] = image.data[src + 2];
      out[dst + 3] = accumulator;
    }

    return { data: out, width: image.width, height: image.height };
  }

  if (mode === 1) {
    const compressedSize = buffer.readUInt32LE(2);
    const raw = await inflateZlib(buffer.subarray(10, 10 + compressedSize));
    const width = buffer.readUInt32LE(10 + compressedSize);
    const height = buffer.readUInt32LE(10 + compressedSize + 4);
    const pixelCount = width * height;

    if (raw.length < pixelCount * 4) {
      throw new RangeError(`Mods: planar stream too short (${raw.length} < ${pixelCount * 4}).`);
    }

    const out = new Uint8Array(pixelCount * 4);

    for (let plane = 0; plane < 4; plane += 1) {
      let accumulator = 0;
      const base = plane * pixelCount;

      for (let index = 0; index < pixelCount; index += 1) {
        accumulator = (accumulator + raw[base + index]) & 0xff;
        out[index * 4 + plane] = accumulator;
      }
    }

    return { data: out, width, height };
  }

  throw new Error(`Mods: unsupported image stream mode ${mode}.`);
}

/**
 * Decodes an uncompressed or RLE true-color TGA into RGBA.
 *
 * Some editor exports ship a `CSequence` text file next to a `.tga` instead of
 * a `.Sequence`. The engine understands both; the browser needs the same RGBA
 * buffer the `.Sequence` path produces.
 *
 * @param {Uint8Array} input TGA bytes.
 * @returns {{ data: Uint8Array; width: number; height: number }} RGBA pixels.
 */
function decodeTga(input) {
  const buffer = Buffer.from(input);
  if (buffer.length < 18) throw new Error('Mods: truncated TGA header.');

  const idLength = buffer[0];
  const colorMapType = buffer[1];
  const imageType = buffer[2];
  const width = buffer.readUInt16LE(12);
  const height = buffer.readUInt16LE(14);
  const bitDepth = buffer[16];
  const descriptor = buffer[17];

  if (colorMapType !== 0) throw new Error('Mods: color-mapped TGA is not supported.');
  if (imageType !== 2 && imageType !== 10) {
    throw new Error(`Mods: unsupported TGA image type ${imageType}.`);
  }
  if (bitDepth !== 24 && bitDepth !== 32) {
    throw new Error(`Mods: unsupported TGA bit depth ${bitDepth}.`);
  }
  if (width === 0 || height === 0) throw new Error('Mods: empty TGA image.');

  const bytesPerPixel = bitDepth / 8;
  const pixelCount = width * height;
  const pixels = new Uint8Array(pixelCount * 4);
  const dataOffset = 18 + idLength;
  let offset = dataOffset;
  let written = 0;

  /**
   * Copies one TGA pixel into the RGBA output.
   *
   * @param {number} index Pixel index in the output buffer.
   * @param {number} at Byte offset in the TGA file.
   * @returns {void}
   */
  const readPixel = (index, at) => {
    const dst = index * 4;
    pixels[dst] = buffer[at + 2];
    pixels[dst + 1] = buffer[at + 1];
    pixels[dst + 2] = buffer[at];
    pixels[dst + 3] = bytesPerPixel === 4 ? buffer[at + 3] : 255;
  };

  if (imageType === 2) {
    if (offset + pixelCount * bytesPerPixel > buffer.length) {
      throw new Error('Mods: truncated TGA pixel data.');
    }

    for (let index = 0; index < pixelCount; index += 1) {
      readPixel(index, offset + index * bytesPerPixel);
    }
  } else {
    while (written < pixelCount) {
      if (offset >= buffer.length) throw new Error('Mods: truncated TGA RLE data.');
      const header = buffer[offset++];
      const count = (header & 0x7f) + 1;

      if ((header & 0x80) !== 0) {
        if (offset + bytesPerPixel > buffer.length) {
          throw new Error('Mods: truncated TGA RLE pixel.');
        }

        for (let index = 0; index < count && written < pixelCount; index += 1) {
          readPixel(written, offset);
          written += 1;
        }
        offset += bytesPerPixel;
      } else {
        for (let index = 0; index < count; index += 1) {
          if (offset + bytesPerPixel > buffer.length) {
            throw new Error('Mods: truncated TGA raw data.');
          }
          if (written < pixelCount) {
            readPixel(written, offset);
            written += 1;
          }
          offset += bytesPerPixel;
        }
      }
    }
  }

  const originBottom = (descriptor & 0x20) === 0;
  const originRight = (descriptor & 0x10) !== 0;

  if (!originBottom && !originRight) return { data: pixels, width, height };

  const flipped = new Uint8Array(pixels.length);

  for (let y = 0; y < height; y += 1) {
    const sourceY = originBottom ? height - 1 - y : y;

    for (let x = 0; x < width; x += 1) {
      const sourceX = originRight ? width - 1 - x : x;
      const src = (sourceY * width + sourceX) * 4;
      const dst = (y * width + x) * 4;

      flipped[dst] = pixels[src];
      flipped[dst + 1] = pixels[src + 1];
      flipped[dst + 2] = pixels[src + 2];
      flipped[dst + 3] = pixels[src + 3];
    }
  }

  return { data: flipped, width, height };
}

/**
 * Encodes RGBA pixels as PNG.
 *
 * @param {Uint8Array} pixels RGBA pixels.
 * @param {number} width Image width.
 * @param {number} height Image height.
 * @returns {Promise<Buffer>} The PNG bytes.
 */
async function encodePng(pixels, width, height) {
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);

  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    raw.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }

  const idat = await deflateZlib(raw);
  const chunks = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])];

  /**
   * Appends one PNG chunk.
   *
   * @param {string} type Four-character chunk type.
   * @param {Uint8Array} data Chunk payload.
   * @returns {void}
   */
  const chunk = (type, data) => {
    const header = Buffer.alloc(4);
    header.writeUInt32BE(data.length, 0);

    const body = Buffer.concat([Buffer.from(type, 'ascii'), Buffer.from(data)]);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(body), 0);

    chunks.push(header, body, checksum);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  chunk('IHDR', ihdr);
  chunk('IDAT', idat);
  chunk('IEND', new Uint8Array());

  return Buffer.concat(chunks);
}

/**
 * Normalizes an archive entry name to a POSIX path relative to the archive root.
 *
 * @param {string} name Raw entry name.
 * @returns {string} Normalized path.
 */
export function normalizeModPath(name) {
  return name
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '');
}

/**
 * Whether a `.red` entry targets the main menu interface.
 *
 * The main menu is owned by the client and is being replaced by a responsive
 * implementation (widescreen/ultrawide), so mods must not override its
 * overlays, sprites or textures. Ship and ball data live outside this
 * namespace and keep working in "Select Ship / Ball".
 *
 * @param {string} path Entry path inside the archive.
 * @returns {boolean} `true` when the entry must be ignored.
 */
export function isProtectedModPath(path) {
  const normalized = normalizeModPath(path).toLowerCase();

  return (
    normalized === 'interface' ||
    normalized.startsWith('interface/') ||
    normalized === 'resources/interface' ||
    normalized.startsWith('resources/interface/') ||
    normalized === 'cache/interface' ||
    normalized.startsWith('cache/interface/') ||
    normalized === 'cache/resources/interface' ||
    normalized.startsWith('cache/resources/interface/') ||
    normalized.startsWith('data/overlays/interface/') ||
    normalized.startsWith('data/textures/interface/') ||
    normalized.startsWith('data/ui_options/interface/') ||
    normalized.startsWith('data/sprites/interface/') ||
    normalized.startsWith('assets/sprites/interface/') ||
    normalized.startsWith('assets/sprites/resources/interface/')
  );
}

/**
 * Returns the last extension of a path, lower-cased, dot included.
 *
 * @param {string} path Path to inspect.
 * @returns {string} The extension, or an empty string.
 */
function extensionOf(path) {
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  return dot > slash ? path.slice(dot).toLowerCase() : '';
}

/**
 * Removes the last extension of a path.
 *
 * @param {string} path Path to trim.
 * @returns {string} The path without its extension.
 */
function stripExtension(path) {
  const extension = extensionOf(path);
  return extension.length === 0 ? path : path.slice(0, -extension.length);
}

/**
 * Parses a Reflexive document and coerces its scalars like the builder does.
 *
 * @param {Uint8Array} bytes Raw entry contents.
 * @returns {ReflexiveObject | null} The parsed tree, or `null` when the entry
 *   is not a Reflexive document.
 */
export function parseModDocument(bytes) {
  const buffer = Buffer.from(bytes);
  const decoded = decodeReflexiveBuffer(buffer);

  if (decoded === null) return null;

  try {
    const tree = tryDecodeDocument(decoded.text);

    if (tree === null || typeof tree !== 'object' || Array.isArray(tree)) return null;

    return /** @type {ReflexiveObject} */ (coerceTree(tree));
  } catch {
    return null;
  }
}

/**
 * Decodes a `.Sequence` or `.Frame` sprite from a mod archive.
 *
 * @param {string} path Normalized archive path (used for error messages).
 * @param {Uint8Array} input Raw entry bytes.
 * @returns {Promise<{
 *   metadata: ReflexiveObject | undefined;
 *   hotspot: [number, number] | undefined;
 *   png: Buffer;
 *   width: number;
 *   height: number;
 * }>} The decoded sprite.
 */
export async function decodeModSprite(path, input) {
  const data = Buffer.from(input);
  const extension = extensionOf(path);
  /** @type {ReflexiveObject | undefined} */
  let metadata;
  /** @type {[number, number] | undefined} */
  let hotspot;
  /** @type {Buffer} */
  let remainder;

  if (extension === '.sequence') {
    if (data.length < 9) throw new Error(`Truncated sprite: ${path}.`);

    const compressedSize = data.readUInt32LE(1);
    const decoded = decodeReflexiveBuffer(data);

    if (decoded === null) throw new Error(`Invalid sequence metadata: ${path}.`);

    const tree = tryDecodeDocument(decoded.text);
    if (tree === null || typeof tree !== 'object' || Array.isArray(tree)) {
      throw new Error(`Invalid sequence metadata: ${path}.`);
    }
    metadata = /** @type {ReflexiveObject} */ (coerceTree(tree));
    remainder = data.subarray(9 + compressedSize);
  } else {
    if (data.length < 8) throw new Error(`Truncated frame: ${path}.`);
    hotspot = [data.readInt32LE(0), data.readInt32LE(4)];
    remainder = data.subarray(8);
  }

  const image = await decodeImageStream(remainder);
  const png = await encodePng(image.data, image.width, image.height);

  return { metadata, hotspot, png, width: image.width, height: image.height };
}

/**
 * Finds the document type of an archive entry.
 *
 * @param {string} path Normalized archive path.
 * @returns {(typeof DOCUMENT_TYPES)[number] | undefined} The matching type.
 */
function documentTypeOf(path) {
  const lower = path.toLowerCase();

  return DOCUMENT_TYPES.find((type) => {
    if (!lower.startsWith(type.root.toLowerCase())) return false;

    return type.suffixes.some((suffix) => lower.endsWith(suffix.toLowerCase()));
  });
}

/**
 * Builds the virtual dump files and documents of one mod archive.
 *
 * @param {Map<string, Uint8Array>} files Raw archive entries.
 * @param {(path: string) => unknown} getDocument Parsed document of an entry.
 * @returns {Promise<{
 *   files: Map<string, Uint8Array>;
 *   documents: Map<string, unknown>;
 * }>} Virtual files and documents ready to be overlaid on the dump.
 */
export async function buildModOverlay(files, getDocument) {
  /** @type {Map<string, Uint8Array>} */
  const outFiles = new Map();
  /** @type {Map<string, unknown>} */
  const outDocuments = new Map();
  /** Sprite keys already provided by a `.Sequence`/`.Frame` entry. */
  const spriteKeys = new Set();
  /** TGA + CSequence text pairs, decoded only when no real sprite wins. */
  const tgaSprites = new Map();
  /** Case-insensitive lookup for archive entries. */
  const byLowerPath = new Map(
    [...files.keys()].map((path) => [normalizeModPath(path).toLowerCase(), normalizeModPath(path)]),
  );

  /**
   * Registers one manifest entry and its document.
   *
   * @param {string} manifest Manifest name (`sprites`, `powerups`, ...).
   * @param {string} key Manifest key.
   * @param {string} relativePath Path relative to `data/<manifest>/`.
   * @param {unknown} document Document to serve.
   * @returns {void}
   */
  const addDocument = (manifest, key, relativePath, document) => {
    const indexPath = `data/${manifest}.json`;
    const current = outDocuments.get(indexPath);
    const index =
      current !== null && typeof current === 'object' && !Array.isArray(current)
        ? /** @type {Record<string, unknown>} */ (current)
        : {};

    outDocuments.set(indexPath, { ...index, [key]: relativePath });
    outDocuments.set(`data/${manifest}/${relativePath}`, document);
  };

  for (const [rawPath, data] of files) {
    const path = normalizeModPath(rawPath);

    if (isProtectedModPath(path)) continue;

    const lower = path.toLowerCase();

    // --- Sprites: Cache/Resources/**/*.Sequence and *.Frame ----------------
    const sprite = /^cache\/(.+\.(?:sequence|frame))$/i.exec(path);

    if (sprite !== null) {
      try {
        const decoded = await decodeModSprite(path, data);
        const relativeCache = sprite[1];
        const logical = relativeCache.replace(/^Resources\//i, '');
        const key = stripExtension(logical);
        const isSequence = lower.endsWith('.sequence');
        const relativeJson = `${key}${isSequence ? '.Sequence' : '.Frame'}.json`;
        const url = `assets/sprites/${stripExtension(relativeCache)}.png`;

        addDocument('sprites', key, relativeJson, {
          ...(decoded.metadata === undefined ? {} : { metadata: decoded.metadata }),
          ...(decoded.hotspot === undefined ? {} : { hotspot: decoded.hotspot }),
          type: isSequence ? 'sequence' : 'frame',
          key,
          url,
          sheetW: decoded.width,
          sheetH: decoded.height,
        });
        spriteKeys.add(key);
        outFiles.set(url, decoded.png);
      } catch {
        // Keep the raw file available even when the image stream cannot be
        // decoded, so the rest of the mod still loads.
      }

      continue;
    }

    // --- Editor export: Cache/**.tga + matching CSequence .txt ------------
    const tga = /^cache\/(.+\.tga)$/i.exec(path);

    if (tga !== null) {
      tgaSprites.set(tga[1], { path, data });
      continue;
    }

    // --- Audio: Music/** and Sounds/** ------------------------------------
    const audio = /^(Music|Sounds)\/(.+)$/i.exec(path);

    if (audio !== null) {
      const folder = audio[1];
      const relative = audio[2];
      const extension = extensionOf(relative);

      if (AUDIO_EXTENSIONS.has(extension)) {
        const key = `${folder}/${stripExtension(relative)}`;
        const relativeJson = `${key}${extension}.json`;
        const url = `assets/${folder.toLowerCase()}/${relative}`;

        addDocument('audio', key, relativeJson, url);
        outFiles.set(url, data);
        continue;
      }
    }

    // --- Documents and their envelopes -----------------------------------
    const type = documentTypeOf(path);

    if (type === undefined) continue;

    const relativePath = path.slice(type.root.length);
    const lowerRelative = relativePath.toLowerCase();
    const suffix = type.suffixes.find((candidate) =>
      lowerRelative.endsWith(candidate.toLowerCase()),
    );

    if (suffix === undefined) continue;

    const key = relativePath.slice(0, relativePath.length - suffix.length);
    const document = getDocument(path);

    if (document === undefined || document === null || typeof document !== 'object') continue;

    const tree = /** @type {ReflexiveObject} */ (document);
    const rootClass = typeof tree.__class__ === 'string' ? tree.__class__ : '';

    if (type.rootClass !== undefined && rootClass !== type.rootClass) continue;

    const entry = type.wrapper ? { key, class: rootClass, path: relativePath, data: tree } : tree;

    addDocument(type.manifest, key, `${relativePath}.json`, entry);
  }

  // A few editors export a sequence as `Name.tga` + `Name.txt` instead of a
  // `.Sequence`. Use it only when the archive does not already ship the real
  // sprite with the same key.
  for (const [relativeCache, candidate] of tgaSprites) {
    const logical = relativeCache.replace(/^Resources\//i, '');
    const key = stripExtension(logical);

    if (spriteKeys.has(key)) continue;

    const textPath = byLowerPath.get(`${candidate.path.slice(0, -4)}.txt`.toLowerCase());

    if (textPath === undefined) continue;

    const metadata = getDocument(textPath);

    if (metadata === undefined || metadata === null || typeof metadata !== 'object') continue;

    try {
      const image = decodeTga(candidate.data);
      const png = await encodePng(image.data, image.width, image.height);
      const url = `assets/sprites/${stripExtension(relativeCache)}.png`;

      addDocument('sprites', key, `${key}.Sequence.json`, {
        metadata,
        type: 'sequence',
        key,
        url,
        sheetW: image.width,
        sheetH: image.height,
      });
      outFiles.set(url, png);
    } catch {
      // Leave undecodable editor exports as raw overlay files.
    }
  }

  return { files: outFiles, documents: outDocuments };
}
