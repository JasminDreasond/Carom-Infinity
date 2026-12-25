/**
 * A value stored in a Reflexive tree.
 *
 * @typedef {string | ReflexiveNode | ReflexiveNode[]} ReflexiveValue
 */

/**
 * A parsed Reflexive object.
 *
 * @typedef {{ [key: string]: ReflexiveValue }} ReflexiveNode
 */

/**
 * Matches the value of a `Key=<n> bytes of binary in ASCII esc` header.
 *
 * Some fields (the `Compressed Thumbnail` of a level, for example) embed an
 * opaque binary blob right after the `=` sign, followed by a braced block whose
 * contents must be preserved byte-for-byte. The parser keeps the whole block
 * verbatim so the tree can be written back without touching a single byte.
 */
const BINARY_HEADER = /^\d+ bytes of binary in ASCII esc$/;

/**
 * Parses Reflexive Entertainment's hierarchical serialized C++ object text format.
 *
 * ```
 * ClassName
 * {
 *     Key=Value
 *     ChildObj=SubClassName
 *     {
 *         ...
 *     }
 * }
 * ```
 *
 * @template {ReflexiveNode} T
 * @param {string} text Raw file contents (latin1 decoded).
 * @returns {T} Nested representation of the object tree.
 * @throws {TypeError} When `text` is not a string.
 */
export function parseReflexiveObjectText(text) {
  if (typeof text !== 'string') {
    throw new TypeError('parseReflexiveObjectText: "text" must be a string.');
  }

  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const total = lines.length;
  let index = 0;

  /**
   * Skips blank lines and comments.
   *
   * @param {number} from Line to start at.
   * @returns {number} Index of the next significant line.
   */
  const skipTrivia = (from) => {
    let cursor = from;
    while (cursor < total) {
      const line = lines[cursor].trim();
      if (line !== '' && !line.startsWith('//')) break;
      cursor += 1;
    }
    return cursor;
  };

  /**
   * Stores a value, turning repeated keys into arrays.
   *
   * @param {ReflexiveNode} target Object that receives the value.
   * @param {string} key Key to write.
   * @param {ReflexiveValue} value Value to store.
   * @returns {void}
   */
  const assign = (target, key, value) => {
    if (Object.hasOwn(target, key)) {
      if (!Array.isArray(target[key])) {
        target[key] = /** @type {ReflexiveNode[]} */ ([target[key]]);
      }
      /** @type {ReflexiveNode[]} */ (target[key]).push(/** @type {ReflexiveNode} */ (value));
      return;
    }
    target[key] = value;
  };

  /**
   * Consumes a `{ ... }` block that holds an opaque binary payload and returns
   * the raw lines between the braces (indentation included).
   *
   * @returns {string[]|null} Raw lines, or `null` when there is no block.
   */
  const readBinaryBlock = () => {
    // An empty payload (`0 bytes of binary in ASCII esc`) has no block at all.
    const open = skipTrivia(index);
    if (open >= total || lines[open].trim() !== '{') return null;

    index = open + 1;

    const data = [];
    while (index < total) {
      const raw = lines[index];
      if (raw.trim() === '}') {
        index += 1;
        break;
      }
      data.push(raw);
      index += 1;
    }

    return data;
  };

  /**
   * Parses one braced block.
   *
   * @param {string} className Class name of the block.
   * @returns {ReflexiveNode} The parsed block.
   */
  const parseBlock = (className) => {
    /**
     * The block being built.
     *
     * @type {ReflexiveNode}
     */
    const node = { __class__: className };

    while (index < total) {
      const raw = lines[index];
      const line = raw.trim();
      index += 1;

      if (line === '' || line.startsWith('//')) continue;
      if (line === '{') continue;
      if (line === '}') break;

      const separator = line.indexOf('=');

      if (separator !== -1) {
        const key = line.slice(0, separator).trim();
        // Keep the value exactly as written (trailing whitespace included) so
        // the document can be written back byte-for-byte. The key never holds
        // an `=`, so the first one in the raw line is always the separator.
        const value = raw.slice(raw.indexOf('=') + 1);

        if (BINARY_HEADER.test(value)) {
          const data = readBinaryBlock();
          if (data !== null) {
            assign(node, key, /** @type {any} */ ({ __class__: value, __binary__: data }));
            continue;
          }
        }

        const peek = skipTrivia(index);
        if (peek < total && lines[peek].trim() === '{') {
          index = peek + 1;
          assign(node, key, parseBlock(value));
        } else {
          assign(node, key, value);
        }
        continue;
      }

      const peek = skipTrivia(index);
      if (peek < total && lines[peek].trim() === '{') {
        index = peek + 1;
        assign(node, line, parseBlock(line));
      }
    }

    return node;
  };

  /**
   * Top-level blocks, keyed by class name.
   *
   * @type {ReflexiveNode}
   */
  const roots = {};

  while (index < total) {
    const line = lines[index].trim();
    index += 1;
    if (line === '' || line.startsWith('//')) continue;

    const peek = skipTrivia(index);
    if (peek < total && lines[peek].trim() === '{') {
      index = peek + 1;
      roots[line] = parseBlock(line);
    }
  }

  const keys = Object.keys(roots);
  return /** @type {T} */ (
    keys.length === 1 ? /** @type {ReflexiveNode} */ (roots[keys[0]]) : roots
  );
}

/**
 * Checks whether a node holds several top-level objects.
 *
 * @param {ReflexiveNode} node Parsed tree.
 * @returns {boolean} `true` when `node` is a document with several top-level
 *   objects (a `.Sequence` file, for example, holds a `CSequence` and a
 *   `CSequenceFrameInfoList` side by side).
 */
export function isReflexiveDocument(node) {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return false;
  if (typeof node.__class__ === 'string') return false;

  const values = Object.values(node);
  if (values.length === 0) return false;

  return values.every(
    (value) => value !== null && typeof value === 'object' && !Array.isArray(value),
  );
}

/**
 * Serialises a parsed Reflexive tree back into the hierarchical text format.
 *
 * This is the inverse of {@link parseReflexiveObjectText}: every object becomes
 * a `Key=ClassName` line followed by a braced block, arrays of numbers are
 * written back as `1,2,3`, arrays of objects become repeated keys and binary
 * blocks are emitted verbatim. The output uses one tab per nesting level and
 * CRLF line endings, matching the retail files.
 *
 * A document with several top-level objects (see {@link isReflexiveDocument})
 * is written as one block per root, which is how the retail `.Sequence` files
 * are stored.
 *
 * @param {ReflexiveNode} node Parsed tree, usually the root object.
 * @param {{ indent?: string; eol?: string }} [options] Formatting options.
 * @returns {string} Serialised document, terminated by a newline.
 * @throws {TypeError} When `node` is not a plain object.
 */
export function stringifyReflexiveObjectText(node, options = {}) {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) {
    throw new TypeError('stringifyReflexiveObjectText: "node" must be an object.');
  }

  const indent = options.indent ?? '\t';
  const eol = options.eol ?? '\r\n';
  /**
   * Serialised output lines.
   *
   * @type {string[]}
   */
  const lines = [];

  /**
   * Emits one `Key=Value` entry.
   *
   * @param {string} key Key to write.
   * @param {ReflexiveValue} value Value to write.
   * @param {number} depth Indentation depth.
   * @returns {void}
   */
  const emit = (key, value, depth) => {
    const pad = indent.repeat(depth);

    if (Array.isArray(value)) {
      // A list of numbers is a single `1,2,3` value, not a repeated key.
      if (value.length > 0 && value.every((item) => typeof item === 'number')) {
        lines.push(`${pad}${key}=${value.join(',')}`);
        return;
      }

      for (const item of value) emit(key, item, depth);
      return;
    }

    if (value !== null && typeof value === 'object') {
      // Binary payloads are written back exactly as they were read.
      if (Array.isArray(/** @type {any} */ (value).__binary__)) {
        const binary = /** @type {any} */ (value);
        lines.push(`${pad}${key}=${binary.__class__}`);
        lines.push(`${pad}{`);
        for (const raw of binary.__binary__) lines.push(raw);
        lines.push(`${pad}}`);
        return;
      }

      // `__class__` may have been coerced to a number by `coerceTree` (e.g. the
      // `Dynamic Properties=3` block), so stringify whatever is there.
      const className = value.__class__ !== undefined ? String(value.__class__) : key;
      lines.push(`${pad}${key}=${className}`);
      lines.push(`${pad}{`);

      for (const [childKey, childValue] of Object.entries(value)) {
        if (childKey === '__class__') continue;
        emit(childKey, childValue, depth + 1);
      }

      lines.push(`${pad}}`);
      return;
    }

    lines.push(`${pad}${key}=${value === null || value === undefined ? '' : value}`);
  };

  /**
   * Writes a top-level object: the class name on its own line, then the braced
   * block. Unlike {@link emit} there is no `Key=` prefix, which is what makes
   * a multi-root document (`.Sequence`) round-trip.
   *
   * @param {string} key Key to write.
   * @param {ReflexiveNode} value Value to write.
   * @returns {void}
   */
  const emitRoot = (key, value) => {
    const className = value.__class__ !== undefined ? String(value.__class__) : key;
    lines.push(className);
    lines.push('{');

    for (const [childKey, childValue] of Object.entries(value)) {
      if (childKey === '__class__') continue;
      emit(childKey, childValue, 1);
    }

    lines.push('}');
  };

  if (isReflexiveDocument(node)) {
    for (const [key, value] of Object.entries(node)) {
      emitRoot(key, /** @type {ReflexiveNode} */ (value));
    }

    return lines.join(eol) + eol;
  }

  emitRoot(typeof node.__class__ === 'string' ? node.__class__ : 'CObject', node);

  return lines.join(eol) + eol;
}
