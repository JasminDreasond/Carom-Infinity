import { rm, mkdir, copyFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';

import { blogger } from '../../logger.js';
import { fileExists, stripExtension, toPosixRelative, walkFiles } from '../utils/fs-utils.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

const MOVIE_EXTENSIONS = new Set(['.swf']);

/**
 * Copies the intro/outro Flash movies (`Movies/*.swf`) into the output folder
 * and returns a manifest mapping each movie key to its public URL.
 *
 * @param {BuildConfig} config
 * @returns {Promise<Record<string, string>>} Map of logical movie keys to public URLs.
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function buildMovies(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('buildMovies: "config" must be a BuildConfig object.');
  }
  if (typeof config.assetsDir !== 'string' || config.assetsDir.length === 0) {
    throw new TypeError('buildMovies: "config.assetsDir" must be a non-empty string.');
  }
  if (typeof config.outDir !== 'string' || config.outDir.length === 0) {
    throw new TypeError('buildMovies: "config.outDir" must be a non-empty string.');
  }

  const sourceRoot = join(config.assetsDir, 'Movies');
  const targetRoot = join(config.outDir, 'movies');

  /** @type {Record<string, string>} */
  const manifest = {};

  if (!(await fileExists(sourceRoot))) {
    blogger.log('No Movies folder found, skipping.');
    return manifest;
  }

  await rm(targetRoot, { recursive: true, force: true });
  await mkdir(targetRoot, { recursive: true });

  for (const fullPath of walkFiles(sourceRoot)) {
    if (!MOVIE_EXTENSIONS.has(extname(fullPath).toLowerCase())) continue;

    const relative = toPosixRelative(sourceRoot, fullPath);
    const target = join(targetRoot, relative);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(fullPath, target);

    const key = stripExtension(relative);
    const url = `assets/movies/${relative}`;

    manifest[key] = url;
    manifest[key.toLowerCase()] = url;
  }

  const count = new Set(Object.values(manifest)).size;
  blogger.log(`Copied ${count} movie file(s).`);
  return manifest;
}
