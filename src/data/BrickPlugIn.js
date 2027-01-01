import { evaluate, evaluateNumber } from '#data/Expression.js';

/**
 * The behaviour tree of a brick.
 *
 * `PlugIns` is the scripting language of the game. Every node names a class
 * and the interesting ones (`Sequence`, `Simultaneous`, `If`,
 * `StateMachine`) own children, so the whole program is one tree.
 *
 * ```js
 * for (const step of brick.plugins?.steps() ?? []) {
 *   console.log(step.type, step.summary);
 * }
 * ```
 *
 * The class is a read-only view: it never mutates the tree, so it is safe to
 * walk a level that is being edited.
 */
export class BrickPlugIn {
  /**
   * @param {ReflexiveObject} raw Parsed node.
   * @param {import('#data/Brick.js').Brick} [brick] Brick the node belongs to.
   */
  constructor(raw, brick) {
    /** Parsed node. */
    this.raw = raw;
    /** Brick the node belongs to. */
    this.brick = brick;
  }

  /**
   * The class the file declares, e.g. `CBrickPlugInSequence`.
   *
   * @returns {string} The class name.
   */
  get type() {
    return String(this.raw.__class__ ?? '');
  }

  /**
   * The steps of a sequence, the children of a simultaneous block or the
   * states of a machine, already unwrapped from the `ReflexiveList`.
   *
   * @returns {BrickPlugIn[]} The children, in file order.
   */
  get children() {
    if (this.type === 'CBrickPlugInIf') {
      return [this.raw.Then, this.raw.Else]
        .filter((branch) => branch !== null && typeof branch === 'object')
        .map((branch) => new BrickPlugIn(/** @type {ReflexiveObject} */ (branch), this.brick));
    }

    for (const key of ['Steps', 'Simultaneous PlugIns', 'States', 'Expressions']) {
      const list = this.raw[key];
      if (list === null || typeof list !== 'object') continue;

      const items = Object.entries(list)
        .filter(([name]) => name !== '__class__' && name !== 'Item Count')
        .flatMap(([, value]) => (Array.isArray(value) ? value : [value]));

      return items
        .filter((item) => item !== null && typeof item === 'object')
        .map((item) => new BrickPlugIn(/** @type {ReflexiveObject} */ (item), this.brick));
    }

    return [];
  }

  /**
   * Every node of the subtree, depth first, including this one.
   *
   * @returns {Generator<BrickPlugIn>} The nodes, in file order.
   */
  *walk() {
    yield this;

    for (const child of this.children) yield* child.walk();
  }

  /**
   * The delay a "wait" node introduces, in seconds.
   *
   * @returns {number} The delay, or `0` when the node does not wait.
   */
  get waitSeconds() {
    if (this.type !== 'CBrickPlugInWaitXSeconds') return 0;

    return evaluateNumber(this.raw['Time To Wait'], this.context());
  }

  /**
   * The condition of an `If` node, when it has one.
   *
   * @returns {boolean | undefined} The condition, or `undefined` when the node
   *   is not an `If`.
   */
  get condition() {
    if (this.type !== 'CBrickPlugInIf') return undefined;

    return evaluateNumber(this.raw.Condition, this.context()) !== 0;
  }

  /**
   * The message a "wait for message" node listens to.
   *
   * @returns {string | undefined} The message, or `undefined` when the node
   *   does not wait for one.
   */
  get message() {
    const message = this.raw['Message To Wait For'];

    return typeof message === 'string' ? message : undefined;
  }

  /**
   * A one-line description of the node, with the values that matter inlined.
   *
   * This is what makes a level reviewable: `MoveToPoint` alone says nothing,
   * `MoveToPoint (1.5s)` does.
   *
   * @returns {string} The description.
   */
  get summary() {
    const wait = this.waitSeconds;
    if (wait > 0) return `${this.type} (${wait}s)`;

    const message = this.message;
    if (message !== undefined) return `${this.type} ("${message}")`;

    const condition = this.condition;
    if (condition !== undefined) return `${this.type} (${condition ? 'then' : 'else'})`;

    return this.type;
  }

  /**
   * The world the expressions of this node are evaluated against.
   *
   * @returns {import('#data/Expression.js').ExpressionContext} The context.
   */
  context() {
    return {
      level: /** @type {import('#data/BrickLayout.js').BrickLayout} */ (this.brick?.layout),
      brick: this.brick,
      variables: this.brick?.variables,
      resolve: (name) => this.brick?.layout?.find(name),
    };
  }

  /**
   * Evaluates an arbitrary expression of the node.
   *
   * @param {string} key Field to read.
   * @returns {number} The value, or `0` when the field is not an expression.
   */
  evaluate(key) {
    return evaluateNumber(this.raw[key], this.context());
  }

  /**
   * The expression held by the node, when it has one.
   *
   * @returns {unknown} The raw expression node.
   */
  get value() {
    return evaluate(this.raw.Value, this.context());
  }

  /**
   * Renders the subtree, one node per line.
   *
   * @param {string} [indent] Prefix to write before every line.
   * @returns {string} The tree, ready to be printed.
   */
  toString(indent = '') {
    const lines = [`${indent}${this.summary}`];
    const children = this.children;

    for (const [index, node] of children.entries()) {
      const last = index === children.length - 1;
      const nested = `${indent}${last ? '   ' : '│  '}`;

      lines.push(`${indent}${last ? '└─ ' : '├─ '}${node.summary}`);

      for (const grandChild of node.children) {
        lines.push(grandChild.toString(`${nested}   `));
      }
    }

    return lines.join('\n');
  }
}
