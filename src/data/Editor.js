/**
 * The level editor.
 *
 * `CLevelBuilder` is the document the editor edits: a round, a selection, an
 * undo stack and the tools. It is what F6 opens, and everything it does is a
 * command, which is what makes undo possible.
 *
 * ```js
 * const editor = new LevelBuilder(round);
 *
 * editor.select(editor.round.bricksNamed('Wall'));
 * editor.moveBy(new Vector(0, 32));
 * editor.undo();
 * ```
 *
 * The commands are the ones the manual documents under the Edit and Select
 * menus, because that is what the class exists to make reproducible.
 *
 * @module game/Editor
 */

import { Brick } from '#data/Brick.js';
import { Vector } from '#data/Vector.js';

/**
 * One undoable change.
 *
 * @typedef {object} Command
 * @property {string} name Name shown in the Edit menu.
 * @property {() => void} undo Puts the document back.
 * @property {() => void} redo Applies the change again.
 */

/**
 * A set of selected bricks.
 *
 * The editor has four `CSelected*` classes; they only differ in what they let
 * you do with the selection, so one class with a `kind` is enough.
 */
export class Selection {
  /**
   * @param {import('#data/Brick.js').Brick[]} [bricks] Bricks to start with.
   */
  constructor(bricks = []) {
    /** Selected bricks. */
    this.bricks = [...bricks];
  }

  /**
   * How many bricks are selected.
   *
   * @returns {number} The count.
   */
  get size() {
    return this.bricks.length;
  }

  /**
   * Whether nothing is selected.
   *
   * @returns {boolean} `true` when the selection is empty.
   */
  get isEmpty() {
    return this.bricks.length === 0;
  }

  /**
   * The bounding box of the selection.
   *
   * @returns {{ x: number; y: number; width: number; height: number }} The box,
   *   zero-sized when nothing is selected.
   */
  get bounds() {
    if (this.bricks.length === 0) return { x: 0, y: 0, width: 0, height: 0 };

    const points = this.bricks.map((brick) => brick.position);
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);

    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }

  /**
   * The centre of the selection.
   *
   * @returns {Vector} The centre.
   */
  get center() {
    const box = this.bounds;

    return new Vector(box.x + box.width / 2, box.y + box.height / 2);
  }

  /**
   * Adds a brick to the selection.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick to add.
   * @returns {this} The selection, for chaining.
   */
  add(brick) {
    if (!this.bricks.includes(brick)) this.bricks.push(brick);

    return this;
  }

  /**
   * @param {import('#data/Brick.js').Brick} brick Brick to look for.
   * @returns {boolean} `true` when the brick is selected.
   */
  has(brick) {
    return this.bricks.includes(brick);
  }

  /**
   * Removes a brick from the selection.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick to remove.
   * @returns {boolean} `true` when it was selected.
   */
  remove(brick) {
    const index = this.bricks.indexOf(brick);
    if (index === -1) return false;

    this.bricks.splice(index, 1);

    return true;
  }

  /**
   * Empties the selection.
   *
   * @returns {this} The selection, for chaining.
   */
  clear() {
    this.bricks = [];

    return this;
  }
}

/**
 * The editor of one round.
 */
export class LevelBuilder {
  /**
   * @param {import('#data/BrickLayout.js').BrickLayout} round Round to edit.
   */
  constructor(round) {
    /** Round being edited. */
    this.round = round;
    /** Bricks the editor is working on. */
    this.selection = new Selection();
    /** Commands that can be undone, oldest first.
     *
     * @type {Command[]}
     */
    this.undoStack = [];
    /** Commands that were undone.
     *
     * @type {Command[]}
     */
    this.redoStack = [];
    /** How many commands to remember. */
    this.limit = 100;
  }

  /**
   * How many commands can still be undone.
   *
   * @returns {number} The depth of the undo stack.
   */
  get undoDepth() {
    return this.undoStack.length;
  }

  /**
   * Whether there is something to undo.
   *
   * @returns {boolean} `true` when the stack is not empty.
   */
  get canUndo() {
    return this.undoStack.length > 0;
  }

  /**
   * Whether there is something to redo.
   *
   * @returns {boolean} `true` when the stack is not empty.
   */
  get canRedo() {
    return this.redoStack.length > 0;
  }

  /**
   * Runs a command and remembers how to undo it.
   *
   * @param {Command} command Command to run.
   * @returns {this} The editor, for chaining.
   */
  run(command) {
    command.redo();

    this.undoStack.push(command);
    this.redoStack = [];

    if (this.undoStack.length > this.limit) this.undoStack.shift();

    return this;
  }

  /**
   * Undoes the last command.
   *
   * @returns {string | undefined} The name of the command, when there was one.
   */
  undo() {
    const command = this.undoStack.pop();
    if (command === undefined) return undefined;

    command.undo();
    this.redoStack.push(command);

    return command.name;
  }

  /**
   * Redoes the last undone command.
   *
   * @returns {string | undefined} The name of the command, when there was one.
   */
  redo() {
    const command = this.redoStack.pop();
    if (command === undefined) return undefined;

    command.redo();
    this.undoStack.push(command);

    return command.name;
  }

  /**
   * Selects bricks.
   *
   * @param {import('#data/Brick.js').Brick[]} bricks Bricks to select.
   * @returns {this} The editor, for chaining.
   */
  select(bricks) {
    this.selection = new Selection(bricks);

    return this;
  }

  /**
   * Selects every brick with a name.
   *
   * @param {string} name Name to look for.
   * @returns {this} The editor, for chaining.
   */
  selectByName(name) {
    return this.select(this.round.bricksNamed(name));
  }

  /**
   * Selects every brick that uses a style sheet.
   *
   * @param {string} style Style to look for.
   * @returns {this} The editor, for chaining.
   */
  selectByStyle(style) {
    return this.select(this.round.bricksWithStyle(style));
  }

  /**
   * Selects every brick of a class.
   *
   * @param {string} type Class to match, e.g. `CBrickPowerup`.
   * @returns {this} The editor, for chaining.
   */
  selectByType(type) {
    return this.select(this.round.bricksOfType(type));
  }

  /**
   * Selects every brick with a tint.
   *
   * @param {[number, number, number]} tint RGB tint to match.
   * @returns {this} The editor, for chaining.
   */
  selectByTint(tint) {
    const wanted = tint.join(',');

    return this.select(this.round.bricks.filter((brick) => brick.tint.join(',') === wanted));
  }

  /**
   * Selects every brick that carries the same scripting as another brick.
   *
   * This is the editor's "Select All with Same Plug-ins" command.
   *
   * @param {import('#data/Brick.js').Brick} source Brick to compare against.
   * @returns {this} The editor, for chaining.
   */
  selectWithSamePlugIns(source) {
    const wanted = JSON.stringify(source.raw.PlugIns ?? null);

    return this.select(
      this.round.bricks.filter((brick) => JSON.stringify(brick.raw.PlugIns ?? null) === wanted),
    );
  }

  /**
   * Selects every brick whose scripting names a brick.
   *
   * @param {string} name Name to look for.
   * @returns {this} The editor, for chaining.
   */
  selectReferencing(name) {
    const needle = JSON.stringify(name);

    return this.select(
      this.round.bricks.filter((brick) => {
        const plugins = brick.raw.PlugIns;

        return plugins !== undefined && JSON.stringify(plugins).includes(needle);
      }),
    );
  }

  /**
   * Aligns the selection.
   *
   * @param {'left' | 'right' | 'center-x' | 'top' | 'bottom' | 'center-y'} mode Alignment to apply.
   * @returns {number} How many bricks moved.
   */
  align(mode) {
    const bricks = [...this.selection.bricks];
    if (bricks.length < 2) return 0;

    const box = this.selection.bounds;
    const before = bricks.map((brick) => brick.position);

    /** @param {number} factor @returns {() => void} */
    const apply = (factor) => () => {
      bricks.forEach((brick, index) => {
        const start = before[index];
        const x =
          mode === 'left'
            ? box.x
            : mode === 'right'
              ? box.x + box.width
              : mode === 'center-x'
                ? box.x + box.width / 2
                : start.x;
        const y =
          mode === 'top'
            ? box.y
            : mode === 'bottom'
              ? box.y + box.height
              : mode === 'center-y'
                ? box.y + box.height / 2
                : start.y;

        brick.moveTo(new Vector(factor === 0 ? start.x : x, factor === 0 ? start.y : y));
      });
    };

    this.run({ name: 'Align', undo: apply(0), redo: apply(1) });

    return bricks.length;
  }

  /** @returns {number} How many bricks moved. */
  alignLeft() {
    return this.align('left');
  }

  /** @returns {number} How many bricks moved. */
  alignRight() {
    return this.align('right');
  }

  /** @returns {number} How many bricks moved. */
  alignCenterX() {
    return this.align('center-x');
  }

  /** @returns {number} How many bricks moved. */
  alignTop() {
    return this.align('top');
  }

  /** @returns {number} How many bricks moved. */
  alignBottom() {
    return this.align('bottom');
  }

  /** @returns {number} How many bricks moved. */
  alignCenterY() {
    return this.align('center-y');
  }

  /**
   * Spaces the selection evenly between its outermost bricks.
   *
   * @param {'horizontal' | 'vertical'} [axis] Axis to distribute on.
   * @returns {number} How many bricks moved.
   */
  spaceEvenly(axis = 'horizontal') {
    const bricks = [...this.selection.bricks];
    if (bricks.length < 3) return 0;

    const horizontal = axis === 'horizontal';
    const sorted = [...bricks].sort((a, b) =>
      horizontal ? a.position.x - b.position.x : a.position.y - b.position.y,
    );
    const first = sorted[0].position;
    const last = sorted[sorted.length - 1].position;
    const step = horizontal
      ? (last.x - first.x) / (sorted.length - 1)
      : (last.y - first.y) / (sorted.length - 1);
    const before = sorted.map((brick) => brick.position);

    /** @param {number} factor @returns {() => void} */
    const apply = (factor) => () => {
      sorted.forEach((brick, index) => {
        const start = before[index];
        const x = horizontal ? first.x + step * index : start.x;
        const y = horizontal ? start.y : first.y + step * index;

        brick.moveTo(new Vector(factor === 0 ? start.x : x, factor === 0 ? start.y : y));
      });
    };

    this.run({ name: 'Space Evenly', undo: apply(0), redo: apply(1) });

    return sorted.length;
  }

  /**
   * Mirrors the selection horizontally around its centre.
   *
   * @returns {number} How many bricks changed.
   */
  flipHorizontal() {
    return this.#flip('x');
  }

  /**
   * Mirrors the selection vertically around its centre.
   *
   * @returns {number} How many bricks changed.
   */
  flipVertical() {
    return this.#flip('y');
  }

  /**
   * @param {'x' | 'y'} axis Axis to mirror on.
   * @returns {number} How many bricks changed.
   */
  #flip(axis) {
    const bricks = [...this.selection.bricks];
    if (bricks.length === 0) return 0;

    const box = this.selection.bounds;
    const before = bricks.map((brick) => brick.position);

    /** @param {number} factor @returns {() => void} */
    const apply = (factor) => () => {
      bricks.forEach((brick, index) => {
        const start = before[index];
        const x = axis === 'x' && factor !== 0 ? box.x + (box.x + box.width - start.x) : start.x;
        const y = axis === 'y' && factor !== 0 ? box.y + (box.y + box.height - start.y) : start.y;

        brick.moveTo(new Vector(x, y));
      });
    };

    this.run({ name: 'Flip', undo: apply(0), redo: apply(1) });

    return bricks.length;
  }

  /**
   * Moves the selection one step towards the front.
   *
   * @returns {number} How many bricks moved.
   */
  bringForward() {
    return this.#reorder(1, false);
  }

  /**
   * Moves the selection to the front.
   *
   * @returns {number} How many bricks moved.
   */
  bringToFront() {
    return this.#reorder(1, true);
  }

  /**
   * Moves the selection one step towards the back.
   *
   * @returns {number} How many bricks moved.
   */
  sendBackward() {
    return this.#reorder(-1, false);
  }

  /**
   * Moves the selection to the back.
   *
   * @returns {number} How many bricks moved.
   */
  sendToBack() {
    return this.#reorder(-1, true);
  }

  /**
   * Sorts the selection by creation order, oldest first.
   *
   * @returns {number} How many bricks were reordered.
   */
  autoZSort() {
    const bricks = [...this.selection.bricks];
    if (bricks.length < 2) return 0;

    const before = [...this.round.list()];
    const selected = new Set(bricks.map((brick) => brick.raw));
    const next = [...before].sort((a, b) => {
      const aSelected = selected.has(a);
      const bSelected = selected.has(b);

      if (aSelected !== bSelected) return aSelected ? -1 : 1;
      return before.indexOf(a) - before.indexOf(b);
    });

    this.run({
      name: 'Auto Z Sort',
      undo: () => {
        this.round.write([...before]);
        this.round.index = null;
      },
      redo: () => {
        this.round.write([...next]);
        this.round.index = null;
      },
    });

    return bricks.length;
  }

  /**
   * @param {number} direction `1` towards the front, `-1` towards the back.
   * @param {boolean} all The way to the end.
   * @returns {number} How many bricks moved.
   */
  #reorder(direction, all) {
    const bricks = [...this.selection.bricks];
    if (bricks.length === 0) return 0;

    const before = [...this.round.list()];
    const selected = new Set(bricks.map((brick) => brick.raw));
    const next = [...before];

    if (all) {
      const moving = next.filter((brick) => selected.has(brick));
      const rest = next.filter((brick) => !selected.has(brick));

      if (direction > 0) next.splice(0, next.length, ...rest, ...moving);
      else next.splice(0, next.length, ...moving, ...rest);
    } else if (direction > 0) {
      for (let index = next.length - 2; index >= 0; index -= 1) {
        if (selected.has(next[index]) && !selected.has(next[index + 1])) {
          [next[index], next[index + 1]] = [next[index + 1], next[index]];
        }
      }
    } else {
      for (let index = 1; index < next.length; index += 1) {
        if (selected.has(next[index]) && !selected.has(next[index - 1])) {
          [next[index], next[index - 1]] = [next[index - 1], next[index]];
        }
      }
    }

    this.run({
      name: direction > 0 ? 'Bring Forward' : 'Send Backward',
      undo: () => {
        this.round.write([...before]);
        this.round.index = null;
      },
      redo: () => {
        this.round.write([...next]);
        this.round.index = null;
      },
    });

    return bricks.length;
  }

  /**
   * Moves the selection.
   *
   * @param {Vector} delta Offset to apply.
   * @returns {number} How many bricks moved.
   */
  moveBy(delta) {
    const bricks = [...this.selection.bricks];
    if (bricks.length === 0) return 0;

    const before = bricks.map((brick) => brick.position);

    /**
     * Moves every brick to `before + delta * factor`.
     *
     * @param {number} factor `1` to apply, `0` to put it back.
     * @returns {() => void} The command.
     */
    const move = (factor) => () => {
      bricks.forEach((brick, index) => {
        const from = before[index];
        brick.moveTo(new Vector(from.x + delta.x * factor, from.y + delta.y * factor));
      });
    };

    this.run({ name: 'Move', undo: move(0), redo: move(1) });

    return bricks.length;
  }

  /**
   * Adds a brick to the round.
   *
   * @param {import('#data/Brick.js').Brick | LevelBrick} brick Brick to add.
   * @returns {import('#data/Brick.js').Brick} The added brick.
   */
  addBrick(brick) {
    const raw = brick instanceof Brick ? brick.raw : brick;
    let added = this.round.brickFor(raw);

    this.run({
      name: 'Add',
      undo: () => {
        this.round.removeBrick(added);
      },
      redo: () => {
        added = this.round.addBrick(raw);
      },
    });

    return added;
  }

  /**
   * Deletes the selection.
   *
   * @returns {number} How many bricks were removed.
   */
  deleteSelection() {
    const bricks = [...this.selection.bricks];
    if (bricks.length === 0) return 0;

    const before = this.round.bricks.map((brick) => brick.raw);

    this.run({
      name: 'Delete',
      undo: () => {
        this.round.restoreBricks(before);
      },
      redo: () => {
        for (const brick of bricks) this.round.removeBrick(brick);
      },
    });

    this.selection.clear();

    return bricks.length;
  }

  /**
   * Duplicates the selection, optionally offset from the original.
   *
   * @param {Vector} [offset] Offset of the copy.
   * @returns {import('#data/Brick.js').Brick[]} The new bricks.
   */
  cloneSelection(offset = new Vector(20, 20)) {
    const copies = this.selection.bricks.map((brick) => {
      const copy = /** @type {LevelBrick} */ (structuredClone(brick.raw));
      const position = brick.position.add(offset);

      copy['Brick Position'] = [position.x, position.y];

      return copy;
    });

    if (copies.length === 0) return [];

    /** @type {import('#data/Brick.js').Brick[]} */
    const created = [];

    this.run({
      name: 'Clone',
      undo: () => {
        for (const brick of created.splice(0)) this.round.removeBrick(brick);
      },
      redo: () => {
        for (const copy of copies) created.push(this.round.addBrick(structuredClone(copy)));
      },
    });

    return created;
  }

  /**
   * Rotates the selection around its centre.
   *
   * @param {number} degrees Degrees to add.
   * @returns {number} How many bricks changed.
   */
  rotateBy(degrees) {
    return this.#mutate('Rotate', (brick) => {
      brick.raw.Rotate = (Number(brick.raw.Rotate ?? 0) + degrees) % 360;
    });
  }

  /**
   * Scales the selection around its top-left corner.
   *
   * @param {number} factor Multiplier.
   * @returns {number} How many bricks changed.
   */
  scaleBy(factor) {
    return this.#mutate('Scale', (brick) => {
      brick.raw['Scale X'] = Number(brick.raw['Scale X'] ?? 1) * factor;
      brick.raw['Scale Y'] = Number(brick.raw['Scale Y'] ?? 1) * factor;
    });
  }

  /**
   * Changes the style sheet of the selection.
   *
   * @param {string} style New style sheet.
   * @returns {number} How many bricks changed.
   */
  setStyle(style) {
    return this.#mutate('Style', (brick) => {
      brick.raw['Style Sheet'] = style;
    });
  }

  /**
   * Applies a raw property to every selected brick.
   *
   * @param {string} key Property name.
   * @param {unknown} value New value.
   * @returns {number} How many bricks changed.
   */
  setProperty(key, value) {
    return this.#mutate('Property', (brick) => {
      /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (brick.raw))[key] = value;
    });
  }

  /**
   * Lists the problems the editor can detect without a renderer.
   *
   * @returns {string[]} Human-readable issues.
   */
  validate() {
    const issues = [];

    if (this.round.bricks.length === 0) issues.push('The round has no bricks.');

    for (const brick of this.round.bricks) {
      if (brick.style.trim().length === 0) {
        issues.push(`${brick.name || brick.type} has no style sheet.`);
      }
    }

    if (this.round.requiredBricks === 0 && this.round.bricks.length > 0) {
      issues.push('The round has no required bricks.');
    }

    return issues;
  }

  /**
   * Applies a mutation to the selection as an undoable command.
   *
   * @param {string} name Command name.
   * @param {(brick: import('#data/Brick.js').Brick) => void} apply Mutation.
   * @returns {number} How many bricks changed.
   */
  #mutate(name, apply) {
    const bricks = [...this.selection.bricks];
    if (bricks.length === 0) return 0;

    const before = bricks.map((brick) => ({ target: brick.raw, data: structuredClone(brick.raw) }));

    this.run({
      name,
      undo: () => {
        for (const entry of before) {
          const target = /** @type {Record<string, unknown>} */ (
            /** @type {unknown} */ (entry.target)
          );

          for (const key of Object.keys(target)) delete target[key];

          Object.assign(entry.target, structuredClone(entry.data));
        }
      },
      redo: () => {
        for (const brick of bricks) apply(brick);
      },
    });

    return bricks.length;
  }

  /**
   * Copies the scripting of one brick onto the selection.
   *
   * This is the "Paste Replacement Plug-in" command of the Edit menu, and the
   * reason the manual recommends it: pasting 60 times by hand is how a level
   * ends up with one brick that behaves differently.
   *
   * @param {import('#data/Brick.js').Brick} source Brick to copy from.
   * @returns {number} How many bricks were changed.
   */
  pastePlugIns(source) {
    const plugins = source.raw.PlugIns;
    const targets = this.selection.bricks.filter((brick) => brick !== source);
    if (plugins === undefined || targets.length === 0) return 0;

    const before = targets.map((brick) => brick.raw.PlugIns);
    const snapshot = structuredClone(plugins);

    this.run({
      name: 'Paste Plug-ins',
      undo: () => {
        targets.forEach((brick, index) => {
          if (before[index] === undefined) delete brick.raw.PlugIns;
          else brick.raw.PlugIns = before[index];
        });
      },
      redo: () => {
        for (const brick of targets) brick.raw.PlugIns = structuredClone(snapshot);
      },
    });

    return targets.length;
  }

  /**
   * Renames the selection.
   *
   * @param {string} name New name.
   * @returns {number} How many bricks were renamed.
   */
  rename(name) {
    const bricks = [...this.selection.bricks];
    if (bricks.length === 0) return 0;

    const before = bricks.map((brick) => brick.name);
    /** @param {string[]} names Names to write. */
    const apply = (names) => () => {
      bricks.forEach((brick, index) => brick.rename(names[index]));
    };

    this.run({ name: 'Rename', undo: apply(before), redo: apply(bricks.map(() => name)) });

    return bricks.length;
  }
}

/**
 * A saved group of bricks.
 *
 * `CScrapBookData` is the Scrapbook: copy a group, keep it, paste it into
 * another round.
 */
export class ScrapBook {
  /**
   * @param {Map<string, LevelBrick[]>} [pages] Groups, keyed by name.
   */
  constructor(pages = new Map()) {
    /** Groups, keyed by the name the editor shows. */
    this.pages = pages;
  }

  /**
   * Saves a group.
   *
   * @param {string} name Name to save it under.
   * @param {import('#data/Brick.js').Brick[]} bricks Bricks to save.
   * @returns {number} How many bricks were saved.
   */
  save(name, bricks) {
    this.pages.set(
      name,
      bricks.map((brick) => structuredClone(brick.raw)),
    );

    return bricks.length;
  }

  /**
   * Reads a group back.
   *
   * @param {string} name Group to read.
   * @returns {LevelBrick[]} The bricks, or an empty list.
   */
  load(name) {
    return this.pages.get(name) ?? [];
  }

  /**
   * The names of the saved groups.
   *
   * @returns {string[]} The names, in insertion order.
   */
  get names() {
    return [...this.pages.keys()];
  }
}
