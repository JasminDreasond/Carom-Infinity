import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { toPosixRelative, walkFiles } from '#builders/utils/fs-utils.js';
import { createZip } from '#builders/zip/zip-writer.js';

/**
 * Summary of a completed {@link zipDirectory} run.
 *
 * @typedef {object} ZipDirectoryResult
 * @property {number} files Number of files stored in the archive.
 * @property {number} bytes Size of the resulting archive, in bytes.
 */

/**
 * Packs every file below `sourceDir` into a standard ZIP archive.
 *
 * The archive mirrors `sourceDir` at its root (e.g. `assets/...` and
 * `data/...`), so any ZIP-aware tool can open it without knowing about the
 * project layout. Entries are deflated to keep the production dump small.
 *
 * @param {string} sourceDir Directory whose contents are packed.
 * @param {string} targetFile Archive path to write.
 * @param {{ compression?: 'stored' | 'deflate' }} [options] Compression settings.
 * @returns {Promise<ZipDirectoryResult>} Number of files and archive size.
 */
export async function zipDirectory(sourceDir, targetFile, options = {}) {
  const files = walkFiles(sourceDir);

  /**
   * In-memory archive entries, in insertion order.
   *
   * @type {{ name: string; data: Buffer }[]}
   */
  const inputs = [];
  for (const file of files) {
    inputs.push({
      name: toPosixRelative(sourceDir, file),
      data: await readFile(file),
    });
  }

  const archive = createZip(inputs, { compression: options.compression ?? 'deflate' });

  await mkdir(dirname(targetFile), { recursive: true });
  await writeFile(targetFile, archive);

  return { files: inputs.length, bytes: archive.length };
}
