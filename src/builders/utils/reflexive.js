/**
 * @typedef {string | ReflexiveNode | ReflexiveNode[]} ReflexiveValue
 * @typedef {{ [key: string]: ReflexiveValue }} ReflexiveNode
 */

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

  const lines = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim());
  const total = lines.length;
  let index = 0;

  /**
   * @param {number} from
   * @returns {number} Index of the next significant line.
   */
  const skipTrivia = (from) => {
    let cursor = from;
    while (cursor < total && (lines[cursor] === '' || lines[cursor].startsWith('//'))) {
      cursor += 1;
    }
    return cursor;
  };

  /**
   * @param {ReflexiveNode} target
   * @param {string} key
   * @param {ReflexiveValue} value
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
   * @param {string} className
   * @returns {ReflexiveNode}
   */
  const parseBlock = (className) => {
    /** @type {ReflexiveNode} */
    const node = { __class__: className };

    while (index < total) {
      const line = lines[index];
      index += 1;

      if (line === '' || line.startsWith('//')) continue;
      if (line === '{') continue;
      if (line === '}') break;

      const separator = line.indexOf('=');

      if (separator !== -1) {
        const key = line.slice(0, separator).trim();
        const value = line.slice(separator + 1).trim();
        const peek = skipTrivia(index);
        if (peek < total && lines[peek] === '{') {
          index = peek + 1;
          assign(node, key, parseBlock(value));
        } else {
          assign(node, key, value);
        }
        continue;
      }

      const peek = skipTrivia(index);
      if (peek < total && lines[peek] === '{') {
        index = peek + 1;
        assign(node, line, parseBlock(line));
      }
    }

    return node;
  };

  /** @type {ReflexiveNode} */
  const roots = {};

  while (index < total) {
    const line = lines[index];
    index += 1;
    if (line === '' || line.startsWith('//')) continue;

    const peek = skipTrivia(index);
    if (peek < total && lines[peek] === '{') {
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
 * Serialises a parsed Reflexive tree back into the hierarchical text format.
 *
 * This is the inverse of {@link parseReflexiveObjectText}: every object becomes
 * a `Key=ClassName` line followed by a braced block, arrays are written as
 * repeated keys and scalars are written verbatim. The output uses one tab per
 * nesting level and CRLF line endings, matching the retail `Stats.dat`.
 *
 * @param {ReflexiveNode} node Parsed tree, usually the root object.
 * @param {{ indent?: string; eol?: string }} [options]
 * @returns {string} Serialised document, terminated by a newline.
 * @throws {TypeError} When `node` is not a plain object.
 */
export function stringifyReflexiveObjectText(node, options = {}) {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) {
    throw new TypeError('stringifyReflexiveObjectText: "node" must be an object.');
  }

  const indent = options.indent ?? '\t';
  const eol = options.eol ?? '\r\n';
  /** @type {string[]} */
  const lines = [];

  /**
   * @param {string} key
   * @param {ReflexiveValue} value
   * @param {number} depth
   * @returns {void}
   */
  const emit = (key, value, depth) => {
    const pad = indent.repeat(depth);

    if (Array.isArray(value)) {
      for (const item of value) emit(key, item, depth);
      return;
    }

    if (value !== null && typeof value === 'object') {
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

  const rootName = typeof node.__class__ === 'string' ? node.__class__ : 'CObject';
  lines.push(rootName);
  lines.push('{');

  for (const [key, value] of Object.entries(node)) {
    if (key === '__class__') continue;
    emit(key, value, 1);
  }

  lines.push('}');

  return lines.join(eol) + eol;
}
