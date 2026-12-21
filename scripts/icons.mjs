#!/usr/bin/env node
/**
 * Renders every icon the project ships from a single source image.
 *
 * The source of truth is [`vector/logo.png`](../vector/README.md); this command
 * fans it out to the two places that need a raster icon:
 *
 * - **`src-tauri/icons/`** — the desktop bundle. Every name Tauri's
 *   `bundle.icon` looks for, plus the Windows Store logos and the macOS
 *   `.icns`, which are PNG payloads inside a container this file writes by
 *   hand (no native toolchain, no `tauri icon` round-trip).
 * - **`src/web/`** — the favicons, listed once in
 *   [`lib/favicons.mjs`](lib/favicons.mjs) and turned into the web app
 *   manifest by [`manifest.mjs`](manifest.mjs).
 *
 * Both containers accept PNG streams (`image/png` in an ICO is Vista or newer;
 * every ICNS type below is one of the PNG-capable ones), so the only encoder
 * involved is the one `sharp` already ships.
 *
 * @module scripts/icons
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

import { logError, logInfo, logSuccess, style, symbols } from '../src/utils/logger.js';
import { FAVICON_ICO, FAVICON_ICO_SIZES, FAVICONS } from './lib/favicons.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Where the source artwork lives. */
const DEFAULT_SOURCE = join(ROOT, 'vector', 'logo.png');

/** Where the desktop bundle reads its icons from (`tauri.conf.json#bundle.icon`). */
const TAURI_DIR = join(ROOT, 'src-tauri', 'icons');

/** Where Vite serves the favicons from. */
const WEB_DIR = join(ROOT, 'src', 'web');

/**
 * The PNGs `tauri.conf.json` and the Windows/MSIX packagers expect, with the
 * side, in pixels, each one is rendered at.
 *
 * @type {ReadonlyArray<readonly [file: string, size: number]>}
 */
const TAURI_PNG = [
  ['32x32.png', 32],
  ['128x128.png', 128],
  ['128x128@2x.png', 256],
  ['icon.png', 512],
  ['Square30x30Logo.png', 30],
  ['Square44x44Logo.png', 44],
  ['Square71x71Logo.png', 71],
  ['Square89x89Logo.png', 89],
  ['Square107x107Logo.png', 107],
  ['Square142x142Logo.png', 142],
  ['Square150x150Logo.png', 150],
  ['Square284x284Logo.png', 284],
  ['Square310x310Logo.png', 310],
  ['StoreLogo.png', 50],
];

/**
 * The images packed into `icon.ico`, largest last (a hint, not a requirement).
 *
 * @type {readonly number[]}
 */
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

/**
 * The images packed into `icon.icns`, keyed by their ICNS type.
 *
 * The `icp*` and `ic0*`/`ic1*` types are the ones defined to carry a PNG
 * stream, which is why there is no encoder below.
 *
 * @type {ReadonlyArray<readonly [type: string, size: number]>}
 */
const ICNS_TYPES = [
  ['icp4', 16],
  ['icp5', 32],
  ['icp6', 64],
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024],
  ['ic11', 32],
  ['ic12', 64],
  ['ic13', 256],
  ['ic14', 512],
];

const USAGE = `Usage: npm run icons -- [options]

Options:
  -s, --source <path>  Source image (default: vector/logo.png).
  --if-missing         Do nothing when every icon is already there.
  -h, --help           Show this message.

Rewrites src-tauri/icons/ and the favicons in src/web/ from the source image.
The output is not committed: vector/logo.png is the only copy that is.`;

/**
 * @param {string[]} argv
 * @returns {{ source: string; help: boolean; ifMissing: boolean }}
 * @throws {Error} When a flag is missing its value.
 */
function parseArgs(argv) {
  const options = { source: DEFAULT_SOURCE, help: false, ifMissing: false };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === '--if-missing') {
      options.ifMissing = true;
    } else if (arg === '-s' || arg === '--source') {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${arg} requires a path.`);
      options.source = value;
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

/**
 * Renders the source into a square PNG of the requested side.
 *
 * The source is square already, so `contain` never letterboxes: it is there so
 * a replacement artwork with a different aspect ratio is fitted instead of
 * silently cropped.
 *
 * @param {Buffer} input Source image.
 * @param {number} size Side of the square, in pixels.
 * @returns {Promise<Buffer>} The encoded PNG.
 */
function render(input, size) {
  return sharp(input)
    .resize(size, size, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/**
 * Builds a multi-resolution `.ico` whose entries are PNG streams.
 *
 * @param {ReadonlyArray<{ size: number; data: Buffer }>} images One entry per size.
 * @returns {Buffer} The `icon.ico` file.
 */
function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // 1 = icon
  header.writeUInt16LE(images.length, 4);

  const directory = [];
  const payload = [];
  let offset = header.length + images.length * 16;

  for (const { size, data } of images) {
    const entry = Buffer.alloc(16);
    // 256 is encoded as 0, which is why the ICO format stops there.
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2); // Palette size
    entry.writeUInt8(0, 3); // Reserved
    entry.writeUInt16LE(1, 4); // Colour planes
    entry.writeUInt16LE(32, 6); // Bits per pixel
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);

    offset += data.length;
    directory.push(entry);
    payload.push(data);
  }

  return Buffer.concat([header, ...directory, ...payload]);
}

/**
 * Builds an `.icns` whose entries are PNG streams.
 *
 * @param {ReadonlyArray<{ type: string; data: Buffer }>} images One entry per type.
 * @returns {Buffer} The `icon.icns` file.
 */
function buildIcns(images) {
  const chunks = images.map(({ type, data }) => {
    const header = Buffer.alloc(8);
    header.write(type, 0, 'ascii');
    header.writeUInt32BE(data.length + header.length, 4);
    return Buffer.concat([header, data]);
  });

  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(8);
  header.write('icns', 0, 'ascii');
  header.writeUInt32BE(body.length + header.length, 4);

  return Buffer.concat([header, body]);
}

/**
 * Writes a file and reports it the way the rest of the CLI does.
 *
 * @param {string} file Absolute path.
 * @param {Buffer} data Contents.
 * @returns {Promise<void>}
 */
async function write(file, data) {
  await writeFile(file, data);
  logInfo(`${style.gray('wrote')} ${relative(ROOT, file)} ${style.gray(`(${data.length} B)`)}`);
}

/**
 * Lists every file the generator owns.
 *
 * @returns {string[]} Absolute paths, in the order they are written.
 */
function outputs() {
  return [
    ...TAURI_PNG.map(([file]) => join(TAURI_DIR, file)),
    join(TAURI_DIR, 'icon.ico'),
    join(TAURI_DIR, 'icon.icns'),
    ...FAVICONS.map(({ file }) => join(WEB_DIR, file)),
    join(WEB_DIR, FAVICON_ICO),
  ];
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    console.log(USAGE);
    return;
  }

  // The generated icons are git-ignored, so this is what makes `npm run dev`
  // cheap on a fresh checkout without making it render them twice.
  if (options.ifMissing && outputs().every((file) => existsSync(file))) return;

  const input = await readFile(options.source);
  logInfo(`${symbols.arrow} ${style.bold(relative(ROOT, options.source))}`);

  await mkdir(TAURI_DIR, { recursive: true });
  await mkdir(WEB_DIR, { recursive: true });

  /** @type {Map<number, Buffer>} */
  const cache = new Map();

  /**
   * @param {number} size
   * @returns {Promise<Buffer>}
   */
  const at = (size) => {
    const cached = cache.get(size);
    if (cached !== undefined) return Promise.resolve(cached);

    return render(input, size).then((data) => {
      cache.set(size, data);
      return data;
    });
  };

  for (const [file, size] of TAURI_PNG) {
    await write(join(TAURI_DIR, file), await at(size));
  }

  await write(
    join(TAURI_DIR, 'icon.ico'),
    buildIco(await Promise.all(ICO_SIZES.map(async (size) => ({ size, data: await at(size) })))),
  );

  await write(
    join(TAURI_DIR, 'icon.icns'),
    buildIcns(
      await Promise.all(ICNS_TYPES.map(async ([type, size]) => ({ type, data: await at(size) }))),
    ),
  );

  for (const { file, size } of FAVICONS) {
    await write(join(WEB_DIR, file), await at(size));
  }

  await write(
    join(WEB_DIR, FAVICON_ICO),
    buildIco(
      await Promise.all(FAVICON_ICO_SIZES.map(async (size) => ({ size, data: await at(size) }))),
    ),
  );

  logSuccess(`${style.bold(String(TAURI_PNG.length + FAVICONS.length + 3))} icon(s) regenerated.`);
}

main().catch((error) => {
  logError(style.bold('Could not regenerate the icons'));
  console.error(`  ${style.red(error instanceof Error ? error.message : String(error))}`);
  process.exitCode = 1;
});
