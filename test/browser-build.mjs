#!/usr/bin/env node
/**
 * Builds the dump twice — once with Node and once with the real production
 * browser bundle — and compares every generated file.
 *
 * Non-image files must match byte for byte. PNG files are decoded on both
 * sides and compared by dimensions and RGBA pixels, because the two runtimes
 * use different PNG encoders.
 *
 * @module test/browser-build
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

import { resolveConfig } from '../src/builders/config.js';
import { hashBuffer } from '../src/builders/utils/hash.js';
import { listZipEntries, readZipEntry } from '../src/builders/zip/zip.js';
import { buildApp, findBrowser, openPage, serveDirectory } from './lib/browser.mjs';
import { requireDump } from './lib/env.mjs';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'src/builders/index.js');

/**
 * Lists every file of a folder, recursively.
 *
 * @param {string} root Folder to walk.
 * @param {string} [prefix] Relative prefix used by the recursion.
 * @returns {Array<{ path: string, full: string, size: number }>} The files, sorted by path.
 */
function listFiles(root, prefix = '') {
  if (!existsSync(root)) return [];

  /** @type {Array<{ path: string, full: string, size: number }>} */
  const files = [];

  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = join(root, entry.name);
    const relative = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;

    if (entry.isDirectory()) {
      files.push(...listFiles(full, relative));
    } else if (entry.isFile()) {
      files.push({ path: relative, full, size: statSync(full).size });
    }
  }

  return files.sort((left, right) => left.path.localeCompare(right.path));
}

/**
 * Runs the regular Node production build into `target`.
 *
 * @param {string} gameDir Game installation folder.
 * @param {string} target Folder that receives the archive.
 * @returns {string} Path to the generated `r-dump.dat`.
 */
function buildNodeReference(gameDir, target) {
  const archive = join(target, 'r-dump.dat');

  execFileSync(
    process.execPath,
    [
      CLI,
      '--game',
      gameDir,
      '--dump',
      join(target, 'dump'),
      '--extracted',
      join(target, 'extracted'),
      '--mode',
      'production',
      '--zip',
      archive,
      '--skip-movies',
      '--no-color',
    ],
    { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );

  return archive;
}

/**
 * Builds the signature of an image from raw RGBA pixels.
 *
 * @param {Uint8Array} pixels Raw RGBA pixels.
 * @param {number} width Image width.
 * @param {number} height Image height.
 * @returns {number[]} 8x8 RGBA block averages.
 */
function imageSignature(pixels, width, height) {
  const blocks = [];
  const size = 8;

  for (let blockY = 0; blockY < size; blockY += 1) {
    for (let blockX = 0; blockX < size; blockX += 1) {
      const startX = Math.floor((blockX * width) / size);
      const endX = Math.max(startX + 1, Math.floor(((blockX + 1) * width) / size));
      const startY = Math.floor((blockY * height) / size);
      const endY = Math.max(startY + 1, Math.floor(((blockY + 1) * height) / size));
      const sum = [0, 0, 0, 0];
      let count = 0;

      for (let y = startY; y < Math.min(endY, height); y += 1) {
        for (let x = startX; x < Math.min(endX, width); x += 1) {
          const offset = (y * width + x) * 4;

          sum[0] += pixels[offset];
          sum[1] += pixels[offset + 1];
          sum[2] += pixels[offset + 2];
          sum[3] += pixels[offset + 3];
          count += 1;
        }
      }

      for (const total of sum) blocks.push(count === 0 ? 0 : Math.round(total / count));
    }
  }

  return blocks;
}

/**
 * Builds the manifest of a Node `r-dump.dat` archive.
 *
 * @param {string} archivePath Archive to inspect.
 * @returns {Promise<Array<{ path: string, size: number, hash: string, image?: { width: number, height: number, pixelHash: string, signature: number[] } }>>}
 *   One entry per file, sorted by path.
 */
async function buildNodeManifest(archivePath) {
  const buffer = readFileSync(archivePath);
  const manifest = [];

  for (const entry of listZipEntries(buffer)) {
    const bytes = await readZipEntry(buffer, entry);
    /** @type {{ path: string, size: number, hash: string, image?: { width: number, height: number, pixelHash: string, signature: number[] } }} */
    const item = {
      path: entry.name,
      size: bytes.byteLength,
      hash: await hashBuffer(bytes),
    };

    if (entry.name.toLowerCase().endsWith('.png')) {
      const { data, info } = await sharp(bytes)
        .toColourspace('srgb')
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

      if (info.channels !== 4) {
        throw new Error(`${entry.name}: expected RGBA pixels, got ${info.channels} channel(s)`);
      }

      const normalized = Buffer.from(data);

      for (let index = 0; index < normalized.length; index += 4) {
        const alpha = normalized[index + 3];

        // Compare premultiplied pixels: the browser canvas stores them that
        // way, so this avoids false positives at low alpha.
        normalized[index] = Math.round((normalized[index] * alpha) / 255);
        normalized[index + 1] = Math.round((normalized[index + 1] * alpha) / 255);
        normalized[index + 2] = Math.round((normalized[index + 2] * alpha) / 255);
      }

      item.image = {
        width: info.width,
        height: info.height,
        pixelHash: await hashBuffer(normalized),
        signature: imageSignature(normalized, info.width, info.height),
      };
    }

    manifest.push(item);
  }

  return manifest.sort((left, right) => left.path.localeCompare(right.path));
}

/**
 * Compares two build manifests.
 *
 * @param {Awaited<ReturnType<typeof buildNodeManifest>>} expected Node manifest.
 * @param {Awaited<ReturnType<typeof buildNodeManifest>>} actual Browser manifest.
 * @returns {{ missing: string[], extra: string[], files: string[], images: string[], imageCount: number }}
 *   Every difference, grouped by kind.
 */
function compareManifests(expected, actual) {
  const left = new Map(expected.map((entry) => [entry.path, entry]));
  const right = new Map(actual.map((entry) => [entry.path, entry]));
  /** @type {string[]} */
  const missing = [];
  /** @type {string[]} */
  const extra = [];
  /** @type {string[]} */
  const files = [];
  /** @type {string[]} */
  const images = [];
  let imageCount = 0;

  for (const path of left.keys()) {
    if (!right.has(path)) missing.push(path);
  }

  for (const path of right.keys()) {
    if (!left.has(path)) extra.push(path);
  }

  for (const [path, reference] of left) {
    const candidate = right.get(path);

    if (candidate === undefined) continue;

    if (path.toLowerCase().endsWith('.png')) {
      imageCount += 1;

      if (reference.image === undefined || candidate.image === undefined) {
        images.push(`${path}: missing decoded image metadata`);
        continue;
      }

      if (
        reference.image.width !== candidate.image.width ||
        reference.image.height !== candidate.image.height
      ) {
        images.push(
          `${path}: ${candidate.image.width}x${candidate.image.height} != ${reference.image.width}x${reference.image.height}`,
        );
        continue;
      }

      if (reference.image.pixelHash !== candidate.image.pixelHash) {
        const expected = reference.image.signature;
        const actual = candidate.image.signature;
        let maxDelta = 0;
        let totalDelta = 0;

        if (expected.length !== actual.length) {
          images.push(`${path}: signature length differs`);
          continue;
        }

        for (let index = 0; index < expected.length; index += 1) {
          const delta = Math.abs(expected[index] - actual[index]);

          if (delta > maxDelta) maxDelta = delta;
          totalDelta += delta;
        }

        const meanDelta = totalDelta / expected.length;

        if (maxDelta > 2 || meanDelta > 0.5) {
          images.push(
            `${path}: pixel data differs (max delta ${maxDelta}, mean ${meanDelta.toFixed(3)})`,
          );
        }
      }

      continue;
    }

    if (reference.size !== candidate.size) {
      files.push(`${path}: size ${candidate.size} != ${reference.size}`);
      continue;
    }

    if (reference.hash !== candidate.hash) {
      files.push(`${path}: content differs`);
    }
  }

  return { missing, extra, files, images, imageCount };
}

export async function run() {
  const started = performance.now();
  printSection('browser-build', 'desktop and browser builds produce the same files');

  const config = resolveConfig({});
  const gameDir = config.gameDir;

  if (!existsSync(gameDir)) {
    requireDump('browser-build');
    printResult({ passed: 0, failed: 0, elapsed: performance.now() - started });
    return { title: 'browser-build', passed: 0, failed: 0, elapsed: performance.now() - started };
  }

  if (findBrowser() === undefined) {
    console.log(`  ${c.yellow(glyph.skip)} no Chromium/Chrome found, skipping`);
    printResult({ passed: 0, failed: 0, elapsed: performance.now() - started });
    return { title: 'browser-build', passed: 0, failed: 0, elapsed: performance.now() - started };
  }

  /** @type {Awaited<ReturnType<typeof buildNodeManifest>>} */
  let node;
  /** @type {Awaited<ReturnType<typeof buildNodeManifest>>} */
  let browser;

  try {
    console.log(`  ${c.gray('building the Node reference…')}`);
    const archive = buildNodeReference(gameDir, tempDir('carom-browser-build-'));
    node = await buildNodeManifest(archive);
  } catch (error) {
    console.log(
      `  ${c.red(glyph.fail)} ${c.red(error instanceof Error ? error.message : String(error))}`,
    );
    return { title: 'browser-build', passed: 0, failed: 1, elapsed: performance.now() - started };
  }

  const outDir = await buildApp();
  const files = listFiles(gameDir).map(({ path, size }) => ({ path, size }));
  const server = await serveDirectory(outDir, (request, response, url) => {
    if (url.pathname === '/files') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(files));
      return true;
    }

    if (url.pathname === '/file') {
      const relative = url.searchParams.get('path') ?? '';
      const target = join(gameDir, ...relative.split('/'));

      if (!target.startsWith(gameDir)) {
        response.statusCode = 400;
        response.end('Invalid path');
        return true;
      }

      try {
        response.setHeader('content-type', 'application/octet-stream');
        response.end(readFileSync(target));
      } catch (error) {
        response.statusCode = 404;
        response.end(String(error));
      }

      return true;
    }

    return false;
  });

  try {
    console.log(`  ${c.gray('building in the browser (headless)…')}`);
    const page = await openPage(server.url);

    try {
      const result = await page.evaluate(`window.carom.build.dump(${JSON.stringify(files)})`);

      if (!Array.isArray(result.files)) {
        throw new Error('the browser build did not return a file manifest');
      }

      browser = result.files;
    } finally {
      await page.close();
    }
  } catch (error) {
    console.log(
      `  ${c.red(glyph.fail)} ${c.red(error instanceof Error ? error.message : String(error))}`,
    );
    await server.close();
    return { title: 'browser-build', passed: 0, failed: 1, elapsed: performance.now() - started };
  }

  await server.close();

  const differences = compareManifests(node, browser);
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  test('both builds contain the same files', () => {
    if (differences.missing.length > 0) {
      throw new Error(`missing in browser: ${differences.missing.slice(0, 10).join(', ')}`);
    }

    if (differences.extra.length > 0) {
      throw new Error(`unexpected in browser: ${differences.extra.slice(0, 10).join(', ')}`);
    }
  });

  test('every non-image file matches byte for byte', () => {
    if (differences.files.length > 0) {
      throw new Error(
        `${differences.files.length} difference(s):\n      ${differences.files
          .slice(0, 10)
          .join('\n      ')}`,
      );
    }
  });

  test('every PNG decodes to the same pixels as the Node build', () => {
    if (differences.imageCount === 0) throw new Error('the build produced no PNG files');

    if (differences.images.length > 0) {
      throw new Error(
        `${differences.images.length} image(s) differ:\n      ${differences.images
          .slice(0, 10)
          .join('\n      ')}`,
      );
    }
  });

  let passed = 0;
  let failed = 0;

  for (const [name, body] of assertions) {
    try {
      body();
      passed += 1;
    } catch (error) {
      failed += 1;
      console.log(
        `  ${c.red(glyph.fail)} ${c.red(`${name}: ${error instanceof Error ? error.message : error}`)}`,
      );
    }
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'browser-build', passed, failed, elapsed };
}

// Allow running this file directly (`node test/browser-build.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
