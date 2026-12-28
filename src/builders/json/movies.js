import { execFile } from 'node:child_process';
import { mkdir, rm, stat } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { promisify } from 'node:util';

import { blogger, logWarn } from '#utils/logger.js';
import {
  fileExists,
  stripExtension,
  toPosixRelative,
  walkFiles,
} from '#builders/utils/fs-utils.js';

/**
 * The resolved build configuration shared by every builder.
 *
 * @typedef {import('#builders/config.js').BuildConfig} BuildConfig
 */

/**
 * The manifest produced by the `movies` builder.
 *
 * Keys are the path of the `.swf` file relative to `Movies/`, without the
 * extension; the value is the URL of the transcoded `.mp4`.
 *
 * @typedef {Record<string, AssetUrl>} MovieManifest
 */

const execFileAsync = promisify(execFile);

/** Flash movies are the only accepted input. */
const MOVIE_EXTENSIONS = new Set(['.swf']);

/** Every movie is transcoded to H.264/AAC inside an MP4 container. */
const OUTPUT_EXTENSION = '.mp4';

/** ffmpeg binary. Override it with `FFMPEG_PATH` for non-PATH installs. */
const FFMPEG = process.env.FFMPEG_PATH ?? 'ffmpeg';

/**
 * Arguments shared by every transcode run.
 *
 * - `scale=trunc(iw/2)*2:trunc(ih/2)*2` keeps the dimensions even, which the
 *   `yuv420p` chroma subsampling requires (SWFs are often odd-sized).
 * - `-pix_fmt yuv420p` + `libx264` is the only combination every browser can
 *   decode in hardware.
 * - `+faststart` moves the MP4 index to the front so the `<video>` element can
 *   start playing before the whole file is downloaded.
 */
const FFMPEG_ARGS = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i'];

/**
 * Extracts a human readable message from an error.
 *
 * @param {unknown} error Thrown value.
 * @returns {string} The message to print.
 */
function errorMessage(error) {
  if (error !== null && typeof error === 'object') {
    const stderr = /** @type {{ stderr?: unknown }} */ (error).stderr;
    if (typeof stderr === 'string' && stderr.trim().length > 0) return stderr.trim();
    if (error instanceof Error) return error.message;
  }
  return String(error);
}

/**
 * Checks whether an error means the ffmpeg binary is missing.
 *
 * @param {unknown} error Thrown value.
 * @returns {boolean} `true` when the failure is a missing ffmpeg binary.
 */
function isMissingBinary(error) {
  return (
    error !== null &&
    typeof error === 'object' &&
    /** @type {{ code?: unknown }} */ (error).code === 'ENOENT'
  );
}

/**
 * Returns `true` when `target` already is a fresh conversion of `source`.
 *
 * @param {string} source Absolute path to the source file.
 * @param {string} target Absolute path to the converted file.
 * @returns {Promise<boolean>} `true` when `target` is fresh.
 */
async function isUpToDate(source, target) {
  try {
    const [sourceStats, targetStats] = await Promise.all([stat(source), stat(target)]);
    return targetStats.size > 0 && targetStats.mtimeMs >= sourceStats.mtimeMs;
  } catch {
    return false;
  }
}

/**
 * Transcodes a single Flash movie into a browser playable MP4.
 *
 * @param {string} source Absolute path to the `.swf` file.
 * @param {string} target Absolute path of the `.mp4` to write.
 * @returns {Promise<void>} Resolves once the file is written.
 */
async function transcodeMovie(source, target) {
  await mkdir(dirname(target), { recursive: true });

  await execFileAsync(
    FFMPEG,
    [
      ...FFMPEG_ARGS,
      source,
      '-vf',
      'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-movflags',
      '+faststart',
      target,
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );
}

/**
 * Deletes every file below `root` that is not part of `produced`, so a renamed
 * or removed movie does not leave a stale `.mp4` behind.
 *
 * @param {string} root Directory that holds the converted movies.
 * @param {Set<string>} produced Paths that must be kept.
 * @returns {Promise<void>} Resolves once the stale files are gone.
 */
async function removeStale(root, produced) {
  for (const fullPath of walkFiles(root)) {
    if (produced.has(fullPath)) continue;
    await rm(fullPath, { force: true });
  }
}

/**
 * Converts the intro/outro Flash movies (`Movies/*.swf`) into browser playable
 * MP4 files and returns a manifest mapping each movie key to its public URL.
 *
 * Browsers cannot play SWF anymore, so every reel is transcoded with ffmpeg to
 * H.264 video + AAC audio. Empty placeholders (such as `!none.swf`) are
 * skipped, and an already converted movie is reused while it is newer than its
 * source file.
 *
 * Pass `--skip-movies` to skip the (slow) transcode entirely: the `movies/`
 * folder is still created, but it is left empty and the manifest stays empty.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @returns {Promise<MovieManifest>} Map of logical movie keys to public URLs.
 * @throws {TypeError} When `config` is not a valid build configuration.
 * @throws {Error} When ffmpeg is not installed.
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

  /**
   * Logical movie keys mapped to their public URLs.
   *
   * @type {MovieManifest}
   */
  const manifest = {};

  if (!(await fileExists(sourceRoot))) {
    blogger.log('No Movies folder found, skipping.');
    return manifest;
  }

  await mkdir(targetRoot, { recursive: true });

  if (config.skipMovies === true) {
    blogger.log('Skipping movie conversion (--skip-movies), leaving movies/ empty.');
    return manifest;
  }

  /**
   * Converted files, used to delete stale output.
   *
   * @type {Set<string>}
   */
  const produced = new Set();
  let converted = 0;
  let cached = 0;

  for (const fullPath of walkFiles(sourceRoot)) {
    if (!MOVIE_EXTENSIONS.has(extname(fullPath).toLowerCase())) continue;

    const relative = toPosixRelative(sourceRoot, fullPath);
    const key = stripExtension(relative);
    const target = join(targetRoot, `${key}${OUTPUT_EXTENSION}`);

    // `!none.swf` and friends are empty placeholders, not real movies.
    const { size } = await stat(fullPath);
    if (size === 0) {
      blogger.log(`Skipping empty movie "${relative}".`);
      continue;
    }

    if (await isUpToDate(fullPath, target)) {
      cached += 1;
    } else {
      try {
        await transcodeMovie(fullPath, target);
        converted += 1;
      } catch (error) {
        if (isMissingBinary(error)) {
          throw new Error(
            `ffmpeg was not found (tried "${FFMPEG}"). Install it or set FFMPEG_PATH so the ` +
              `SWF movies can be converted to ${OUTPUT_EXTENSION}.`,
          );
        }

        logWarn(`Could not convert "${relative}": ${errorMessage(error)}`);
        continue;
      }
    }

    produced.add(target);
    manifest[key] = `assets/movies/${key}${OUTPUT_EXTENSION}`;
  }

  await removeStale(targetRoot, produced);

  blogger.log(
    `Converted ${converted} movie file(s) to ${OUTPUT_EXTENSION} (${cached} up to date).`,
  );
  return manifest;
}
