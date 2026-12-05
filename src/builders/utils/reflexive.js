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
