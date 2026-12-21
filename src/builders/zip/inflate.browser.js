/**
 * Raw DEFLATE, in a tab.
 *
 * Same contract as [`inflate.js`](inflate.js), which is what a server build
 * gets: `node:zlib` does not exist in a browser, and `DecompressionStream` is
 * the platform's own inflater, so the ZIP reader can be shared by both.
 *
 * @module builders/zip/inflate
 */

/**
 * Inflates a raw DEFLATE stream.
 *
 * @param {Uint8Array<ArrayBuffer>} bytes Compressed bytes.
 * @returns {Promise<Uint8Array>} The inflated bytes.
 */
export async function inflateRaw(bytes) {
  /** @type {ReadableStream<BufferSource>} */
  const source = new ReadableStream({
    /**
     * @param {ReadableStreamDefaultController<BufferSource>} controller
     * @returns {void}
     */
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });

  const stream = source.pipeThrough(new DecompressionStream('deflate-raw'));

  return new Uint8Array(await new Response(stream).arrayBuffer());
}
