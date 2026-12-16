import { inflateSync } from 'node:zlib';
import sharp from 'sharp';

/**
 * A decoded RGBA8 image.
 *
 * @typedef {object} DecodedImage
 * @property {Buffer} data Raw RGBA8 pixels (4 bytes per pixel).
 * @property {number} width Image width in pixels.
 * @property {number} height Image height in pixels.
 */

/**
 * Decodes a CFrame binary pixel stream.
 *
 * - Mode 0: 4-byte offset, RGB JPEG stream, then a zlib stream of delta-encoded 8-bit alpha.
 * - Mode 1: 1-byte submode, 4-byte compressed size, 4-byte uncompressed size, zlib stream of
 *   4 planar delta-encoded channels, followed by width and height.
 *
 * @param {Buffer} remainder Byte slice starting at the mode byte.
 * @returns {Promise<DecodedImage | null>} Decoded image, or `null` for empty/unknown input.
 * @throws {TypeError} When `remainder` is not a Buffer.
 * @throws {RangeError} When the payload is truncated or the mode is unsupported.
 */
export async function decodeImageStream(remainder) {
  if (!Buffer.isBuffer(remainder)) {
    throw new TypeError('decodeImageStream: "remainder" must be a Buffer.');
  }
  if (remainder.length === 0) return null;

  const mode = remainder[0];
  if (mode === 0) return decodeMode0(remainder);
  if (mode === 1) return decodeMode1(remainder);
  return null;
}

/**
 * Decodes a mode 0 (JPEG + zlib alpha) image stream.
 *
 * @param {Buffer} buffer Byte slice starting at the mode byte.
 * @returns {Promise<DecodedImage>} Decoded RGBA8 image.
 */
async function decodeMode0(buffer) {
  const jpegOffset = buffer.readUInt32LE(1);
  const jpegBytes = buffer.subarray(5, 1 + jpegOffset);

  const { data, info } = await sharp(jpegBytes)
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const pixelCount = width * height;

  const alphaSection = buffer.subarray(1 + jpegOffset);
  const compressedSize = alphaSection.readUInt32LE(1);
  const alphaDelta = inflateSync(alphaSection.subarray(9, 9 + compressedSize));

  if (alphaDelta.length < pixelCount) {
    throw new RangeError(
      `decodeImageStream: alpha stream too short (${alphaDelta.length} < ${pixelCount}).`,
    );
  }

  const out = Buffer.allocUnsafe(pixelCount * 4);
  let accumulator = 0;

  for (let i = 0; i < pixelCount; i += 1) {
    accumulator = (accumulator + alphaDelta[i]) & 0xff;
    const src = i * 3;
    const dst = i * 4;
    out[dst] = data[src];
    out[dst + 1] = data[src + 1];
    out[dst + 2] = data[src + 2];
    out[dst + 3] = accumulator;
  }

  return { data: out, width, height };
}

/**
 * Decodes a mode 1 (planar delta) image stream.
 *
 * @param {Buffer} buffer Byte slice starting at the mode byte.
 * @returns {Promise<DecodedImage>} Decoded RGBA8 image.
 */
async function decodeMode1(buffer) {
  const compressedSize = buffer.readUInt32LE(2);
  const raw = inflateSync(buffer.subarray(10, 10 + compressedSize));

  const width = buffer.readUInt32LE(10 + compressedSize);
  const height = buffer.readUInt32LE(10 + compressedSize + 4);
  const pixelCount = width * height;

  if (raw.length < pixelCount * 4) {
    throw new RangeError(
      `decodeImageStream: planar stream too short (${raw.length} < ${pixelCount * 4}).`,
    );
  }

  const out = Buffer.allocUnsafe(pixelCount * 4);

  for (let plane = 0; plane < 4; plane += 1) {
    let accumulator = 0;
    const base = plane * pixelCount;
    for (let i = 0; i < pixelCount; i += 1) {
      accumulator = (accumulator + raw[base + i]) & 0xff;
      out[i * 4 + plane] = accumulator;
    }
  }

  return { data: out, width, height };
}
