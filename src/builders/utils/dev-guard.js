#!/usr/bin/env node
/**
 * Refuses to start the server or a production build without a complete,
 * validated dump.
 *
 * The browser build (and the Tauri window) runs the same UI as the shipped
 * client, but it does not have the Node.js CLI around it. Requiring a valid
 * `extracted/` + `dump/` pair before Vite starts or builds keeps a browser tab
 * from being pointed at an arbitrary folder to bypass the Node-only DRM checks.
 *
 * The check is intentionally read-only: it never repairs, deletes or writes a
 * file. It verifies that:
 *
 * - `extracted/` and `dump/` exist;
 * - `dump/hash.json` is a valid manifest;
 * - every file in the manifest exists in `extracted/assets/` with the same
 *   size and SHA-256 digest;
 * - `extracted/assets/` has no extra file that the manifest does not know;
 * - `dump/data/` and `dump/assets/` exist and are not empty.
 *
 * @module builders/utils/dev-guard
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';

import { hashFile } from './hash.js';

/** Raised when the development environment is not safe to boot. */
export class DevGuardError extends Error {
  /**
   * @param {string[]} errors What is wrong.
   */
  constructor(errors) {
    super(
      [
        'Refusing to start: extracted/ and dump/ are missing or invalid.',
        '',
        ...errors.map((error) => `  - ${error}`),
        '',
        'Run "npm run build -- --development" first and make sure both folders are complete.',
      ].join('\n'),
    );
    this.name = 'DevGuardError';
    this.errors = errors;
  }
}

/**
 * Checks that a path exists and is a directory.
 *
 * @param {string} path Path to inspect.
 * @param {string} label Human readable name for the error message.
 * @param {string[]} errors Error accumulator.
 * @returns {Promise<boolean>} `true` when it is a directory.
 */
async function requireDirectory(path, label, errors) {
  try {
    const info = await stat(path);

    if (!info.isDirectory()) {
      errors.push(`${label} is not a directory: ${path}`);
      return false;
    }

    return true;
  } catch {
    errors.push(`${label} not found: ${path}`);
    return false;
  }
}

/**
 * Lists every file below `root`, relative to it and POSIX-separated.
 *
 * @param {string} root Directory to walk.
 * @param {string} [prefix] Prefix relative to `root`.
 * @returns {Promise<string[]>} Relative file paths, sorted.
 */
async function listFiles(root, prefix = '') {
  const folder = prefix.length === 0 ? root : join(root, ...prefix.split('/'));
  const entries = await readdir(folder, { withFileTypes: true });
  const files = [];

  entries.sort((left, right) => left.name.localeCompare(right.name));

  for (const entry of entries) {
    const relativePath = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;

    if (entry.isDirectory()) {
      files.push(...(await listFiles(root, relativePath)));
    } else if (entry.isFile()) {
      files.push(relativePath);
    }
  }

  return files;
}

/**
 * Normalises a manifest path and rejects anything that could escape the assets
 * folder.
 *
 * @param {unknown} value Raw value from `dump/hash.json`.
 * @returns {string | null} POSIX path, or `null` when it is not safe.
 */
function safeRelativePath(value) {
  if (typeof value !== 'string' || value.length === 0) return null;

  const normalized = value.replace(/\\/g, '/');

  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return null;
  if (normalized.split('/').some((part) => part === '..')) return null;

  return normalized;
}

/**
 * Checks whether a directory has at least one entry.
 *
 * @param {string} path Directory to inspect.
 * @returns {Promise<boolean>} `true` when it exists and is not empty.
 */
async function isNonEmptyDirectory(path) {
  try {
    return (await readdir(path)).length > 0;
  } catch {
    return false;
  }
}

/**
 * Validates the development environment.
 *
 * @param {string} [root] Project root.
 * @param {{ extracted?: string, dump?: string }} [options] Folder overrides.
 * @returns {Promise<{ ok: boolean, errors: string[], files: number }>} Validation result.
 */
export async function validateDevEnvironment(root = process.cwd(), options = {}) {
  const extractedDir = resolve(root, options.extracted ?? 'extracted');
  const dumpDir = resolve(root, options.dump ?? 'dump');
  const assetsDir = join(extractedDir, 'assets');
  const dataDir = join(dumpDir, 'data');
  const outputAssetsDir = join(dumpDir, 'assets');
  const manifestPath = join(dumpDir, 'hash.json');

  /** @type {string[]} */
  const errors = [];

  const hasExtracted = await requireDirectory(extractedDir, 'extracted/', errors);
  const hasDump = await requireDirectory(dumpDir, 'dump/', errors);

  if (!hasExtracted || !hasDump) {
    return { ok: false, errors, files: 0 };
  }

  const hasAssets = await requireDirectory(assetsDir, 'extracted/assets/', errors);
  const hasData = await requireDirectory(dataDir, 'dump/data/', errors);
  const hasOutputAssets = await requireDirectory(outputAssetsDir, 'dump/assets/', errors);

  if (hasAssets && !(await isNonEmptyDirectory(assetsDir))) {
    errors.push(`extracted/assets/ is empty: ${assetsDir}`);
  }

  if (hasData && !(await isNonEmptyDirectory(dataDir))) {
    errors.push(`dump/data/ is empty: ${dataDir}`);
  }

  if (hasOutputAssets && !(await isNonEmptyDirectory(outputAssetsDir))) {
    errors.push(`dump/assets/ is empty: ${outputAssetsDir}`);
  }

  let manifest;

  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch (error) {
    errors.push(
      `cannot read ${manifestPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return { ok: false, errors, files: 0 };
  }

  if (manifest === null || typeof manifest !== 'object' || !Array.isArray(manifest.files)) {
    errors.push(`${manifestPath} is not a valid hash manifest (missing files[]).`);
    return { ok: false, errors, files: 0 };
  }

  if (manifest.files.length === 0) {
    errors.push(`${manifestPath} does not list any file.`);
    return { ok: false, errors, files: 0 };
  }

  if (manifest.count !== undefined && manifest.count !== manifest.files.length) {
    errors.push(
      `${manifestPath} says ${manifest.count} file(s) but lists ${manifest.files.length}.`,
    );
  }

  /** @type {Map<string, { hash: string, size: number }>} */
  const expected = new Map();

  for (const [index, entry] of manifest.files.entries()) {
    const file = safeRelativePath(entry?.file);

    if (file === null) {
      errors.push(`${manifestPath}: files[${index}].file is not a safe relative path.`);
      continue;
    }

    if (expected.has(file)) {
      errors.push(`${manifestPath}: duplicate entry for ${file}.`);
      continue;
    }

    if (
      typeof entry.hash !== 'string' ||
      entry.hash.length === 0 ||
      !Number.isInteger(entry.size) ||
      entry.size < 0
    ) {
      errors.push(`${manifestPath}: invalid hash/size for ${file}.`);
      continue;
    }

    expected.set(file, { hash: entry.hash, size: entry.size });
  }

  if (hasAssets && errors.length === 0) {
    /** @type {string[]} */
    let actual = [];

    try {
      actual = await listFiles(assetsDir);
    } catch (error) {
      errors.push(
        `cannot list ${assetsDir}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    for (const file of actual) {
      if (!expected.has(file)) {
        errors.push(`extracted/assets/${file} is not listed in dump/hash.json.`);
      }
    }

    for (const [file, entry] of expected) {
      const fullPath = resolve(assetsDir, ...file.split('/'));

      if (relative(assetsDir, fullPath).startsWith(`..${sep}`)) {
        errors.push(`extracted/assets/${file} escapes the assets directory.`);
        continue;
      }

      let info;

      try {
        info = await stat(fullPath);
      } catch {
        errors.push(`extracted/assets/${file} is missing.`);
        continue;
      }

      if (!info.isFile()) {
        errors.push(`extracted/assets/${file} is not a file.`);
        continue;
      }

      if (info.size !== entry.size) {
        errors.push(`extracted/assets/${file} has ${info.size} byte(s), expected ${entry.size}.`);
        continue;
      }

      const digest = await hashFile(fullPath);

      if (digest !== entry.hash) {
        errors.push(`extracted/assets/${file} does not match dump/hash.json.`);
      }
    }
  }

  return { ok: errors.length === 0, errors, files: expected.size };
}

/**
 * Throws a readable {@link DevGuardError} when the environment is invalid.
 *
 * @param {string} [root] Project root.
 * @param {{ extracted?: string, dump?: string }} [options] Folder overrides.
 * @returns {Promise<{ ok: boolean, errors: string[], files: number }>} Validation result.
 */
export async function assertDevEnvironment(root = process.cwd(), options = {}) {
  const report = await validateDevEnvironment(root, options);

  if (!report.ok) throw new DevGuardError(report.errors);

  return report;
}
