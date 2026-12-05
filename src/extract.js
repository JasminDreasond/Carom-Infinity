import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';

import { listZipEntries, readZipEntry, restoreZipSignature } from './zip.js';

/**
 * @typedef {import('./config.js').BuildConfig} BuildConfig
 */

/**
 * @typedef {object} ExtractResult
 * @property {string} archive Absolute path of the archive that was read.
 * @property {number} files Number of files written.
 * @property {number} bytes Total number of bytes written.
 * @property {boolean} cached Whether the existing extraction was reused.
 */

/**
 * Locates the retail `data.dat` archive inside the game installation.
 *
 * @param {string} gameDir
 * @returns {string}
 * @throws {Error} When no `data.dat` can be found.
 */
export function findArchive(gameDir) {
  for (const name of ['data.dat', 'Data.dat', 'DATA.DAT']) {
    const candidate = path.join(gameDir, name);
    if (fsSync.existsSync(candidate)) return candidate;
  }

  throw new Error(
    `Could not find "data.dat" inside the game directory: ${gameDir}\n` +
      'Pass --game <path> or set RI_GAME to the game install folder.',
  );
}

/**
 * Rejects archive members that would escape the destination directory.
 *
 * @param {string} name
 * @returns {string}
 * @throws {Error} When the entry uses an absolute or traversing path.
 */
function assertSafeEntry(name) {
  const normalized = name.replace(/\\/g, '/');

  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error(`Refusing to extract absolute archive path: ${name}`);
  }

  if (normalized.split('/').includes('..')) {
    throw new Error(`Refusing to extract traversing archive path: ${name}`);
  }

  return normalized;
}

/**
 * @param {string} assetsDir
 * @returns {boolean} `true` when a previous extraction is still on disk.
 */
function hasCachedExtraction(assetsDir) {
  try {
    return fsSync.readdirSync(assetsDir).length > 0;
  } catch {
    return false;
  }
}

/**
 * Extracts the retail `data.dat` archive into `<extractedDir>/assets`.
 *
 * The archive is a plain ZIP whose End Of Central Directory signature was
 * patched by the installer, so it is repaired before parsing.
 *
 * @param {BuildConfig} config
 * @param {{ force?: boolean }} [options]
 * @returns {Promise<ExtractResult>}
 */
export async function extractGameData(config, options = {}) {
  const force = options.force === true;

  if (!force && hasCachedExtraction(config.assetsDir)) {
    return { archive: '', files: 0, bytes: 0, cached: true };
  }

  const archive = findArchive(config.gameDir);
  const buffer = await fs.readFile(archive);

  restoreZipSignature(buffer);

  const entries = listZipEntries(buffer);
  const assetsRoot = path.join(config.extractedDir, 'assets');

  await fs.rm(assetsRoot, { recursive: true, force: true });
  await fs.mkdir(assetsRoot, { recursive: true });

  let files = 0;
  let bytes = 0;

  for (const entry of entries) {
    const relative = assertSafeEntry(entry.name);
    const target = path.join(assetsRoot, relative);

    const data = readZipEntry(buffer, entry);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);

    files += 1;
    bytes += data.length;
  }

  console.log(
    `[build_assets] Extracted ${files} files (${(bytes / 1024 / 1024).toFixed(1)} MiB) from ${path.basename(archive)}.`,
  );

  return { archive, files, bytes, cached: false };
}
