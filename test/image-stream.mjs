#!/usr/bin/env node
/**
 * Exercises the CFrame image-stream decoder.
 *
 * The fixtures are built in memory: mode 0 wraps a real (tiny) JPEG produced by
 * `sharp`, mode 1 is a zlib stream of planar channels. The check proves the
 * delta decoding, the alpha reconstruction and the error paths without needing
 * a game installation.
 *
 * @module test/image-stream
 */
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

import { decodeImageStream } from '../src/builders/image/image-stream.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';

/**
 * Builds a mode 0 stream: a JPEG plus a zlib stream of delta-encoded alpha.
 *
 * @param {Buffer} jpeg RGB JPEG bytes.
 * @param {Buffer} alphaDelta One delta byte per pixel.
 * @returns {Buffer} The mode 0 stream.
 */
function buildMode0(jpeg, alphaDelta) {
  const compressed = deflateSync(alphaDelta);
  const alphaSection = Buffer.alloc(9 + compressed.length);
  alphaSection.writeUInt32LE(compressed.length, 1);
  compressed.copy(alphaSection, 9);

  const head = Buffer.alloc(5);
  head[0] = 0;
  head.writeUInt32LE(jpeg.length + 4, 1);

  return Buffer.concat([head, jpeg, alphaSection]);
}

/**
 * Builds a mode 1 stream: zlib of 4 planar delta channels plus the size.
 *
 * @param {number} width Image width.
 * @param {number} height Image height.
 * @param {Buffer} raw Planar delta data (`4 * width * height` bytes).
 * @returns {Buffer} The mode 1 stream.
 */
function buildMode1(width, height, raw) {
  const compressed = deflateSync(raw);
  const head = Buffer.alloc(10);
  head[0] = 1;
  head[1] = 0;
  head.writeUInt32LE(compressed.length, 2);
  head.writeUInt32LE(raw.length, 6);

  const size = Buffer.alloc(8);
  size.writeUInt32LE(width, 0);
  size.writeUInt32LE(height, 4);

  return Buffer.concat([head, compressed, size]);
}

/**
 * Runs `fn` and returns the thrown error, or `null`.
 *
 * @param {() => unknown} fn Function to run.
 * @returns {any} The thrown error, or `null`.
 */
function caught(fn) {
  try {
    fn();
    return null;
  } catch (error) {
    return error;
  }
}

export async function run() {
  const started = performance.now();
  printSection('image-stream', 'CFrame image decoder (modes 0 and 1)');

  /** @type {Array<[string, () => Promise<void> | void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  test('rejects a non-Buffer', async () => {
    let threw = false;
    try {
      // @ts-expect-error -- deliberately wrong type.
      await decodeImageStream('nope');
    } catch {
      threw = true;
    }
    if (!threw) throw new Error('expected a TypeError');
  });

  test('returns null for an empty buffer', async () => {
    if ((await decodeImageStream(Buffer.alloc(0))) !== null) {
      throw new Error('expected null');
    }
  });

  test('returns null for an unknown mode', async () => {
    if ((await decodeImageStream(Buffer.from([9, 0, 0]))) !== null) {
      throw new Error('expected null');
    }
  });

  // A real 2x2 JPEG, produced by sharp itself so the test has no binary fixture.
  const jpeg = await sharp({
    create: { width: 2, height: 2, channels: 3, background: { r: 255, g: 0, b: 0 } },
  })
    .jpeg()
    .toBuffer();

  test('decodes mode 0 (JPEG + delta alpha)', async () => {
    const alpha = Buffer.from([10, 20, 30, 40]);
    const decoded = await decodeImageStream(buildMode0(jpeg, alpha));
    if (decoded === null) throw new Error('returned null');
    if (decoded.width !== 2 || decoded.height !== 2) {
      throw new Error(`size ${decoded.width}x${decoded.height}`);
    }
    if (decoded.data.length !== 2 * 2 * 4) throw new Error(`length ${decoded.data.length}`);
    // Alpha is cumulative: 10, 30, 60, 100.
    if (decoded.data[3] !== 10) throw new Error(`alpha[0] = ${decoded.data[3]}`);
    if (decoded.data[7] !== 30) throw new Error(`alpha[1] = ${decoded.data[7]}`);
    if (decoded.data[11] !== 60) throw new Error(`alpha[2] = ${decoded.data[11]}`);
    if (decoded.data[15] !== 100) throw new Error(`alpha[3] = ${decoded.data[15]}`);
  });

  test('rejects a mode 0 alpha stream that is too short', async () => {
    const stream = buildMode0(jpeg, Buffer.from([1, 2, 3, 4]));
    // Claim four times the pixels by truncating the alpha stream.
    const truncated = Buffer.from(stream);
    truncated.writeUInt32LE(1, 5 + jpeg.length + 1);
    let threw = false;
    try {
      await decodeImageStream(truncated);
    } catch {
      threw = true;
    }
    if (!threw) throw new Error('expected a RangeError');
  });

  test('decodes mode 1 (planar delta)', async () => {
    // 2x2: four channels of four delta bytes each.
    const raw = Buffer.alloc(16);
    // R plane: 1, 1, 1, 1  -> 1, 2, 3, 4
    raw[0] = 1;
    raw[1] = 1;
    raw[2] = 1;
    raw[3] = 1;
    // G plane: 10, 0, 0, 0 -> 10, 10, 10, 10
    raw[4] = 10;
    // B plane: 0
    // A plane: 5, 5, 5, 5 -> 5, 10, 15, 20
    raw[12] = 5;
    raw[13] = 5;
    raw[14] = 5;
    raw[15] = 5;

    const decoded = await decodeImageStream(buildMode1(2, 2, raw));
    if (decoded === null) throw new Error('returned null');
    if (decoded.width !== 2 || decoded.height !== 2) throw new Error('size');
    if (decoded.data[0] !== 1) throw new Error(`R0 = ${decoded.data[0]}`);
    if (decoded.data[4] !== 2) throw new Error(`R1 = ${decoded.data[4]}`);
    if (decoded.data[5] !== 10) throw new Error(`G0 = ${decoded.data[5]}`);
    if (decoded.data[3] !== 5) throw new Error(`A0 = ${decoded.data[3]}`);
    if (decoded.data[15] !== 20) throw new Error(`A3 = ${decoded.data[15]}`);
  });

  test('rejects a truncated mode 1 stream', async () => {
    const stream = buildMode1(4, 4, Buffer.alloc(16));
    let threw = false;
    try {
      await decodeImageStream(stream);
    } catch {
      threw = true;
    }
    if (!threw) throw new Error('expected a RangeError');
  });

  let passed = 0;
  let failed = 0;

  for (const [name, body] of assertions) {
    try {
      await body();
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

  return { title: 'image-stream', passed, failed, elapsed };
}

// Allow running this file directly (`node test/image-stream.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
