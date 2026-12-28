/**
 * The slice of `sharp` the builder uses, on top of the browser codecs.
 *
 * `sharp` is a native module and cannot run in a webview, but the build only
 * ever asks it two things:
 *
 * - decode a JPEG into raw RGBA (`image-stream.js`), and
 * - encode raw RGBA into a PNG (`json/sprites.js`), plus read the size of a
 *   PNG that already exists.
 *
 * Both are delegated to `createImageBitmap` / `<canvas>`, so the rest of the
 * pipeline stays untouched.
 *
 * @module builders/browser/sharp
 */

import { Buffer } from 'buffer';

import { readFile, writeFile } from './vfs.js';

/**
 * Image input accepted by {@link sharp}.
 *
 * @typedef {string | Uint8Array | ArrayBuffer} SharpInput
 */

/**
 * Options accepted by {@link sharp}.
 *
 * @typedef {object} SharpOptions
 * @property {{ width: number, height: number, channels?: number }} [raw] Raw input.
 */

/**
 * Minimal `sharp` instance.
 *
 * @typedef {object} SharpInstance
 * @property {() => SharpInstance} toColourspace
 * @property {() => SharpInstance} removeAlpha
 * @property {() => SharpInstance} raw
 * @property {() => SharpInstance} png
 * @property {() => SharpInstance} jpeg
 * @property {() => Promise<{ data: Buffer, info: { width: number, height: number, channels: number } }>} toBuffer
 * @property {(target: string) => Promise<void>} toFile
 * @property {() => Promise<{ width: number, height: number, format: string }>} metadata
 */

/**
 * Converts the accepted binary types into a `Uint8Array`.
 *
 * @param {Uint8Array | ArrayBuffer} value Bytes to normalise.
 * @returns {Uint8Array} The bytes.
 */
function toBytes(value) {
  return value instanceof Uint8Array ? value : new Uint8Array(value);
}

/**
 * Creates a `Blob` from binary data.
 *
 * @param {Uint8Array} bytes Bytes to wrap.
 * @param {string} type MIME type.
 * @returns {Blob} The blob.
 */
function toBlob(bytes, type) {
  return new Blob([new Uint8Array(bytes)], { type });
}

/**
 * Decodes an image into raw RGBA pixels.
 *
 * @param {Uint8Array} bytes Encoded image bytes.
 * @param {string} type MIME type of the bytes.
 * @returns {Promise<{ data: Buffer, width: number, height: number }>} The decoded image.
 */
async function decodeImage(bytes, type) {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(toBlob(bytes, type));

    try {
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;

      const context = canvas.getContext('2d');
      if (context === null) throw new Error('sharp: 2D canvas is not available.');

      context.drawImage(bitmap, 0, 0);

      const image = context.getImageData(0, 0, bitmap.width, bitmap.height);

      return {
        data: Buffer.from(image.data.buffer, image.data.byteOffset, image.data.byteLength),
        width: bitmap.width,
        height: bitmap.height,
      };
    } finally {
      bitmap.close();
    }
  }

  const url = URL.createObjectURL(toBlob(bytes, type));

  try {
    const image = await new Promise((resolve, reject) => {
      const element = new Image();

      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('sharp: could not decode the image.'));
      element.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;

    const context = canvas.getContext('2d');
    if (context === null) throw new Error('sharp: 2D canvas is not available.');

    context.drawImage(image, 0, 0);

    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);

    return {
      data: Buffer.from(
        imageData.data.buffer,
        imageData.data.byteOffset,
        imageData.data.byteLength,
      ),
      width: canvas.width,
      height: canvas.height,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Reads the dimensions of a PNG from its IHDR chunk.
 *
 * @param {Uint8Array} bytes PNG bytes.
 * @returns {{ width: number, height: number, format: string }} Image metadata.
 */
function pngMetadata(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  return { width: view.getUint32(16), height: view.getUint32(20), format: 'png' };
}

/**
 * Reads the dimensions of a JPEG from its SOF marker.
 *
 * @param {Uint8Array} bytes JPEG bytes.
 * @returns {{ width: number, height: number, format: string } | null} Image metadata.
 */
function jpegMetadata(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;

  while (offset + 9 < bytes.length) {
    if (view.getUint8(offset) !== 0xff) {
      offset += 1;
      continue;
    }

    const marker = view.getUint8(offset + 1);
    const length = view.getUint16(offset + 2);

    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {
        width: view.getUint16(offset + 7),
        height: view.getUint16(offset + 5),
        format: 'jpeg',
      };
    }

    offset += 2 + length;
  }

  return null;
}

/**
 * Reads the metadata of an encoded image.
 *
 * @param {Uint8Array} bytes Image bytes.
 * @returns {{ width: number, height: number, format: string }} Image metadata.
 */
function imageMetadata(bytes) {
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    return pngMetadata(bytes);
  }

  const jpeg = jpegMetadata(bytes);
  if (jpeg !== null) return jpeg;

  throw new Error('sharp: unsupported image format.');
}

/**
 * Encodes raw RGBA pixels as PNG.
 *
 * @param {Uint8Array} data Raw RGBA pixels.
 * @param {number} width Image width.
 * @param {number} height Image height.
 * @returns {Promise<Buffer>} The PNG bytes.
 */
async function encodePng(data, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d');
  if (context === null) throw new Error('sharp: 2D canvas is not available.');

  const image = new ImageData(new Uint8ClampedArray(data), width, height);
  context.putImageData(image, 0, 0);

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result === null) {
        reject(new Error('sharp: could not encode the PNG.'));
        return;
      }

      resolve(result);
    }, 'image/png');
  });

  return Buffer.from(await blob.arrayBuffer());
}

/**
 * Builds the minimal `sharp` facade the builder uses.
 *
 * @param {SharpInput} input Path, encoded bytes or raw pixels.
 * @param {SharpOptions} [options] Raw input description.
 * @returns {SharpInstance} The facade.
 */
export default function sharp(input, options = {}) {
  const state = { raw: false, removeAlpha: false };

  /** @type {SharpInstance} */
  const instance = {
    toColourspace: () => instance,
    removeAlpha: () => {
      state.removeAlpha = true;
      return instance;
    },
    raw: () => {
      state.raw = true;
      return instance;
    },
    png: () => instance,
    jpeg: () => instance,
    async toBuffer() {
      if (!state.raw) {
        throw new Error('sharp: toBuffer() is only implemented for raw output.');
      }

      const bytes =
        typeof input === 'string'
          ? /** @type {Uint8Array} */ (await readFile(input))
          : toBytes(input);

      // Raw RGBA input: encode it as PNG. The builder uses this to decode a
      // mod sprite back into the same PNG format the dump stores.
      if (options.raw !== undefined) {
        const { width, height } = options.raw;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const context = canvas.getContext('2d');
        if (context === null) throw new Error('sharp: 2D canvas is not available.');

        const image = new ImageData(new Uint8ClampedArray(bytes), width, height);
        context.putImageData(image, 0, 0);

        const blob = await new Promise((resolve, reject) => {
          canvas.toBlob((result) => {
            if (result === null) {
              reject(new Error('sharp: could not encode the PNG.'));
              return;
            }

            resolve(result);
          }, 'image/png');
        });

        return {
          data: Buffer.from(await blob.arrayBuffer()),
          info: { width, height, channels: 4 },
        };
      }

      const decoded = await decodeImage(bytes, 'image/jpeg');

      if (!state.removeAlpha) {
        return {
          data: decoded.data,
          info: { width: decoded.width, height: decoded.height, channels: 4 },
        };
      }

      // `removeAlpha()` asks for RGB, just like the native `sharp` pipeline.
      const pixels = decoded.width * decoded.height;
      const rgb = Buffer.allocUnsafe(pixels * 3);

      for (let index = 0; index < pixels; index += 1) {
        rgb[index * 3] = decoded.data[index * 4];
        rgb[index * 3 + 1] = decoded.data[index * 4 + 1];
        rgb[index * 3 + 2] = decoded.data[index * 4 + 2];
      }

      return {
        data: rgb,
        info: { width: decoded.width, height: decoded.height, channels: 3 },
      };
    },
    async toFile(target) {
      const data = typeof input === 'string' ? Buffer.alloc(0) : toBytes(input);
      const bytes = await encodePng(data, options.raw?.width ?? 0, options.raw?.height ?? 0);

      await writeFile(target, bytes);
    },
    async metadata() {
      const bytes =
        typeof input === 'string'
          ? /** @type {Uint8Array} */ (await readFile(input))
          : toBytes(input);

      return imageMetadata(bytes);
    },
  };

  return instance;
}
