import { BrickPlugIn } from '#data/BrickPlugIn.js';
import { Events, GAME_EVENTS } from '#data/Events.js';
import { evaluate, evaluateBoolean, evaluateNumber } from '#data/Expression.js';
import { Random } from '#data/Random.js';
import { scaleOf } from '#data/Strategy.js';
import { Vector } from '#data/Vector.js';

/**
 * Bricks `Destroy Self` refuses to remove.
 *
 * @type {ReadonlySet<string>}
 */
const INDESTRUCTIBLE = new Set([
  'CBrickBallDeflector',
  'CBrickTeleporter',
  'CBrickNearlyIndestructible',
]);

/**
 * Counter shared by the children of a `parallel` block.
 *
 * @typedef {object} ParallelCounter
 * @property {number} remaining Children still running.
 * @property {RunningScript} [parent] Script waiting for the block.
 */

/**
 * A wait yielded by a running script.
 *
 * @typedef {object} ScriptWait
 * @property {'immediate' | 'wait' | 'motion' | 'message' | 'expression' | 'brick-destroyed' | 'hits' | 'parallel'} type
 * @property {number} [remaining] Seconds left for `wait`.
 * @property {string} [name] Message or brick name.
 * @property {() => boolean} [check] Predicate for `expression`.
 * @property {(dt: number) => boolean} [step] Advances a `motion`; returns `true` when done.
 * @property {number} [count] Hits to wait for.
 * @property {number} [total] Initial hit count.
 * @property {unknown} [sound] Sound played when a hit is taken.
 * @property {unknown} [display] Countdown display of a wait.
 * @property {number} [shieldDamage] Shield damage absorbed per hit.
 * @property {ParallelCounter} [counter] Counter of a parallel block.
 */

/**
 * One generator running on behalf of a brick.
 *
 * @typedef {object} RunningScript
 * @property {import('#data/Brick.js').Brick} brick Brick that owns the script.
 * @property {Generator<ScriptWait, void, void>} iterator Script body.
 * @property {ScriptWait} wait Current wait.
 * @property {boolean} done Whether the script finished.
 * @property {ParallelCounter} [parent] Parallel block waiting for this script.
 * @property {{ scripts: Set<RunningScript> }} group Scripts cancelled together.
 */

/**
 * Executes the `PlugIns` tree of a round.
 *
 * The runtime is deliberately deterministic: every timer, random draw and
 * message is driven by {@link ScriptRuntime#update} and
 * {@link ScriptRuntime#sendMessage}, so the same input produces the same run
 * in the browser, in a test and in a replay.
 */
export class ScriptRuntime {
  /**
   * @param {import('#data/BrickLayout.js').BrickLayout} layout Round to run.
   * @param {{ random?: Random; events?: Events; powerUps?: import('#data/PowerUp.js').PowerUpCatalogue }} [options]
   *   Runtime dependencies.
   */
  constructor(layout, options = {}) {
    /** Round being run. */
    this.layout = layout;
    /** Generator every random decision draws from. */
    this.random = options.random ?? layout.random ?? new Random('runtime');
    /** Event bus shared with the simulation. */
    this.events = options.events ?? layout.events ?? new Events();
    /** Power-up catalogue used by `CBrickPlugInDropPowerup`. */
    this.powerUps = options.powerUps;
    /** Seconds the round has been running. */
    this.elapsed = 0;
    /** Scripts currently alive. @type {RunningScript[]} */
    this.scripts = [];
    /** Triggered actions, keyed by brick. @type {Map<string, BrickPlugIn[]>} */
    this.handlers = new Map();
    /** Callbacks that run when a brick is destroyed. @type {Map<string, Array<() => void>>} */
    this.destroyHandlers = new Map();
    /** Last time a trigger handler fired, for `Retrigger Disallow Time`. */
    this.handlerState = new Map();
    /** Running sequence frames, keyed by brick. @type {Map<import('#data/Brick.js').Brick, Array<{ brick: import('#data/Brick.js').Brick; child?: RunningScript; advanced: boolean }>>} */
    this.sequences = new Map();
    /** Scripts ready to run, in creation order. @type {RunningScript[]} */
    this.ready = [];
    /** Scripts already in {@link ready}. @type {Set<RunningScript>} */
    this.queued = new Set();
    /**
     * Timers created by `CBrickPlugInTriggerActionEveryXSeconds`.
     *
     * @type {Array<{ brick: import('#data/Brick.js').Brick; action: unknown; interval: number; remaining: number; limit: number | undefined; fired: number }>}
     */
    this.timers = [];
    /** Messages queued by `CActionSendMessage`, delivered after the current step. */
    this.pendingMessages =
      /** @type {Array<{ name: string; source?: import('#data/Brick.js').Brick; target?: import('#data/Brick.js').Brick }>} */ ([]);
    /** Whether the message queue is being flushed. */
    this.flushing = false;
    /** Whether `#drain` is already running. */
    this.draining = false;
    /** Whether `start()` already ran. */
    this.started = false;
    /** Script currently being advanced, used to inherit cancellation groups. @type {RunningScript | undefined} */
    this.current = undefined;

    // Expressions read the generator from the layout, so keep it in sync.
    layout.random = this.random;
  }

  /**
   * Starts every top-level plug-in tree in the round.
   *
   * @returns {void}
   */
  start() {
    if (this.started) return;

    this.started = true;

    for (const brick of this.layout.bricks) this.startBrick(brick);

    this.#drain();
  }

  /**
   * Registers the plug-ins of one brick.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick to start.
   * @returns {void}
   */
  startBrick(brick) {
    const plugin = brick.plugins;
    if (plugin === undefined) return;

    this.#spawn(brick, this.#runPlugin(plugin, brick));

    if (this.started) this.#drain();
  }

  /**
   * Advances every running script.
   *
   * @param {number} seconds Seconds to advance.
   * @returns {void}
   */
  update(seconds) {
    if (!(seconds > 0)) return;

    this.elapsed += seconds;

    // Advance in small slices so callers can pass a large delta (a test or a
    // headless replayer) without skipping intermediate waits, and so movement
    // scripts that yield one frame at a time still consume the whole delta.
    let remaining = seconds;

    while (remaining > 1e-9) {
      const dt = Math.min(remaining, 1 / 240);

      remaining -= dt;

      for (const timer of [...this.timers]) {
        if (this.layout.isDestroyed(timer.brick)) {
          this.timers.splice(this.timers.indexOf(timer), 1);
          continue;
        }

        timer.remaining -= dt;

        if (timer.remaining > 0) continue;

        timer.remaining += timer.interval;

        if (timer.limit !== undefined && timer.fired >= timer.limit) {
          this.timers.splice(this.timers.indexOf(timer), 1);
          continue;
        }

        timer.fired += 1;
        this.#spawn(timer.brick, this.#runAction(timer.action, timer.brick));

        if (timer.limit !== undefined && timer.fired >= timer.limit) {
          this.timers.splice(this.timers.indexOf(timer), 1);
        }
      }

      for (const script of [...this.scripts]) {
        if (script.done) continue;

        if (script.wait.type === 'wait') {
          script.wait.remaining = (script.wait.remaining ?? 0) - dt;

          if (script.wait.remaining <= 1e-9) {
            script.wait = { type: 'immediate' };
            this.#enqueue(script);
          }
        } else if (script.wait.type === 'motion') {
          if (script.wait.step?.(dt) === true) {
            script.wait = { type: 'immediate' };
            this.#enqueue(script);
          }
        } else if (script.wait.type === 'expression') {
          if (script.wait.check?.() === true) {
            script.wait = { type: 'immediate' };
            this.#enqueue(script);
          }
        }
      }

      this.#drain();
    }
  }

  /**
   * Advances the running sequence of a brick to its next step.
   *
   * A sequence normally waits for its current step to finish. The
   * `CAdvanceToNextItemInSequence` action interrupts it: the current step and
   * everything it spawned are cancelled and the sequence moves on, which is how
   * the editor switches a looping path or skips a wait.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick whose sequence to advance.
   * @returns {boolean} `true` when the brick had a running sequence.
   */
  advanceSequence(brick) {
    const frames = this.sequences.get(brick);

    if (frames === undefined || frames.length === 0) return false;

    const frame = frames[0];

    frame.advanced = true;

    if (frame.child !== undefined && !frame.child.done) {
      this.#cancelGroup(frame.child.group);
    }

    this.#drain();

    return true;
  }

  /**
   * Delivers a message to every script waiting for it.
   *
   * @param {string} name Message to deliver.
   * @param {import('#data/Brick.js').Brick} [source] Brick that sent it.
   * @param {import('#data/Brick.js').Brick} [target] Brick that receives it, when addressed.
   * @returns {number} How many scripts woke up.
   */
  sendMessage(name, source, target) {
    let count = 0;

    for (const script of [...this.scripts]) {
      if (script.done) continue;
      if (script.wait.type !== 'message' || script.wait.name !== name) continue;
      if (target !== undefined && script.brick !== target) continue;

      script.wait = { type: 'immediate' };
      this.#enqueue(script);
      count += 1;
    }

    this.events.emit('message', { name, source });
    this.#drain();

    return count;
  }

  /**
   * Registers a hit on a brick.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick that was hit.
   * @returns {boolean} `true` when a `Wait for Multiple Hits` node consumed the hit.
   */
  hit(brick) {
    let remaining = 0;
    let consumed = false;

    for (const script of [...this.scripts]) {
      if (script.done || script.wait.type !== 'hits') continue;
      if (script.brick !== brick) continue;

      consumed = true;
      script.wait.count = (script.wait.count ?? 1) - 1;
      remaining = Math.max(0, script.wait.count);

      const state = script.wait;
      const detail = {
        brick,
        remaining,
        total: state.total,
        sound: state.sound,
        display: state.display,
        shieldDamage: state.shieldDamage,
      };

      this.events.emit('multiple-hits', detail);

      if (typeof state.sound === 'string' && state.sound.length > 0 && state.sound !== '!None') {
        this.events.emit('sound', { sound: state.sound, brick, volume: 100, pitch: 100 });
      }

      if (script.wait.count <= 0) {
        script.wait = { type: 'immediate' };
        this.#enqueue(script);
      }
    }

    this.events.emit('script-hit', brick);
    this.events.emit('brick-hit', { brick, remaining });
    this.#runHandlers(brick, 'hit');
    this.#drain();

    return consumed;
  }

  /**
   * Marks a brick as destroyed and wakes the scripts waiting for it.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick that was destroyed.
   * @returns {void}
   */
  destroy(brick) {
    this.#remove(brick, true);
  }

  /**
   * Deletes a brick without firing its destruction behaviour.
   *
   * `CBrickPlugInDeleteSelf` uses this instead of {@link destroy}: the brick
   * disappears without dropping a power-up or running its `WhenDestroyed`
   * handlers, which is exactly what the editor documents.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick to delete.
   * @returns {void}
   */
  delete(brick) {
    this.#remove(brick, false);
  }

  /**
   * @param {import('#data/Brick.js').Brick} brick Brick to remove.
   * @param {boolean} destroyed Whether the brick was destroyed.
   * @returns {void}
   */
  #remove(brick, destroyed) {
    if (this.layout.isDestroyed(brick)) return;

    this.layout.markDestroyed(brick);

    if (destroyed) {
      this.events.emit(GAME_EVENTS.BrickDestroyed, brick);
    } else {
      this.events.emit('brick-deleted', brick);
    }

    for (const script of [...this.scripts]) {
      if (script.done || script.wait.type !== 'brick-destroyed') continue;

      const target = this.layout.find(script.wait.name ?? '');

      if (target === undefined || this.layout.isDestroyed(target)) {
        script.wait = { type: 'immediate' };
        this.#enqueue(script);
      }
    }

    if (destroyed) {
      const key = this.#brickKey(brick);
      const handlers = this.destroyHandlers.get(key) ?? [];

      this.destroyHandlers.delete(key);

      for (const handler of handlers) handler();

      this.#runHandlers(brick, 'destroy');
    }

    this.#drain();
  }

  /**
   * Runs an action tree.
   *
   * @param {unknown} action Action node.
   * @param {import('#data/Brick.js').Brick} brick Brick that owns it.
   * @returns {void}
   */
  runAction(action, brick) {
    this.#spawn(brick, this.#runAction(action, brick));
    this.#drain();
  }

  /**
   * Removes every script and timer.
   *
   * @returns {void}
   */
  clear() {
    this.scripts = [];
    this.handlers.clear();
    this.destroyHandlers.clear();
    this.handlerState.clear();
    this.sequences.clear();
    this.ready = [];
    this.queued.clear();
    this.timers = [];
    this.pendingMessages = [];
    this.flushing = false;
    this.draining = false;
    this.started = false;
    this.current = undefined;
  }

  /**
   * Spawns a script and returns its parent counter.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick that owns the script.
   * @param {Generator<ScriptWait, void, void>} iterator Script body.
   * @param {{ scripts: Set<RunningScript> }} [group] Cancellation group.
   * @returns {RunningScript} The running script.
   */
  #spawn(brick, iterator, group) {
    const owner = group ?? this.current?.group ?? { scripts: new Set() };
    /** @type {RunningScript} */
    const script = { brick, iterator, wait: { type: 'immediate' }, done: false, group: owner };

    owner.scripts.add(script);
    this.scripts.push(script);
    this.#enqueue(script);

    return script;
  }

  /**
   * Queues a script whose wait is ready to run.
   *
   * @param {RunningScript} script Script to enqueue.
   * @returns {void}
   */
  #enqueue(script) {
    if (script.done || script.wait.type !== 'immediate' || this.queued.has(script)) return;

    this.queued.add(script);
    this.ready.push(script);
  }

  /**
   * Cancels every script in a cancellation group.
   *
   * @param {{ scripts: Set<RunningScript> }} group Group to cancel.
   * @returns {void}
   */
  #cancelGroup(group) {
    for (const script of [...group.scripts]) this.#complete(script);

    group.scripts.clear();
  }

  /**
   * Marks a script as finished and wakes its parent block.
   *
   * @param {RunningScript} script Script to finish.
   * @returns {void}
   */
  #complete(script) {
    if (script.done) return;

    script.done = true;

    const index = this.scripts.indexOf(script);

    if (index !== -1) this.scripts.splice(index, 1);
    script.group.scripts.delete(script);

    if (script.parent !== undefined) {
      script.parent.remaining -= 1;

      if (script.parent.remaining <= 0) {
        const parent = script.parent.parent;

        if (parent !== undefined && parent.wait.type === 'parallel') {
          parent.wait = { type: 'immediate' };
          this.#enqueue(parent);
        }
      }
    }
  }

  /**
   * Runs scripts until every one of them is waiting.
   *
   * @returns {void}
   */
  #drain() {
    if (this.draining) return;

    this.draining = true;

    try {
      let budget = 1_000_000;

      while (this.ready.length > 0) {
        if (budget-- <= 0) {
          this.events.emit('script-budget', { scripts: this.scripts.length });
          break;
        }

        const script = this.ready.shift();

        if (script === undefined) continue;
        this.queued.delete(script);

        if (script.done || script.wait.type !== 'immediate') continue;

        this.#advance(script);
      }
    } finally {
      this.draining = false;
    }

    this.#flushMessages();
  }

  /**
   * Delivers the messages queued by `CActionSendMessage`.
   *
   * @returns {void}
   */
  #flushMessages() {
    if (this.flushing || this.pendingMessages.length === 0) return;

    this.flushing = true;

    try {
      while (this.pendingMessages.length > 0) {
        const message = this.pendingMessages.shift();

        if (message !== undefined) this.sendMessage(message.name, message.source, message.target);
      }
    } finally {
      this.flushing = false;
    }
  }

  /**
   * Advances one script by one step.
   *
   * @param {RunningScript} script Script to advance.
   * @returns {void}
   */
  #advance(script) {
    if (script.done) return;

    const wasDraining = this.draining;
    /** @type {RunningScript | undefined} */
    const previous = this.current;

    this.draining = true;
    this.current = script;

    try {
      const next = script.iterator.next();

      if (next.done === true) {
        this.#complete(script);
        return;
      }

      script.wait = next.value;

      if (script.wait.type === 'parallel' && script.wait.counter !== undefined) {
        script.wait.counter.parent = script;
      } else if (script.wait.type === 'brick-destroyed') {
        const target = this.layout.find(script.wait.name ?? '');

        if (target === undefined || this.layout.isDestroyed(target)) {
          script.wait = { type: 'immediate' };
        }
      } else if (script.wait.type === 'expression' && script.wait.check?.() === true) {
        script.wait = { type: 'immediate' };
      }

      if (script.wait.type === 'immediate') this.#enqueue(script);
    } finally {
      this.current = previous;
      this.draining = wasDraining;
    }
  }

  /**
   * @param {import('#data/Brick.js').Brick} brick Brick that owns the handler.
   * @param {'hit' | 'destroy'} kind Trigger kind.
   * @param {BrickPlugIn} plugin Trigger node.
   * @returns {void}
   */
  #addHandler(brick, kind, plugin) {
    const key = `${kind}:${this.#brickKey(brick)}`;
    const list = this.handlers.get(key) ?? [];

    list.push(plugin);
    this.handlers.set(key, list);
  }

  /**
   * @param {import('#data/Brick.js').Brick} brick Brick to run handlers for.
   * @param {'hit' | 'destroy'} kind Trigger kind.
   * @returns {void}
   */
  #runHandlers(brick, kind) {
    const key = `${kind}:${this.#brickKey(brick)}`;
    const list = this.handlers.get(key);

    if (list === undefined) return;

    for (const [index, plugin] of list.entries()) {
      const cooldown = Math.max(0, Number(plugin.raw['Retrigger Disallow Time'] ?? 0) || 0);
      const stateKey = `${key}:${index}`;

      if (cooldown > 0) {
        const last = this.handlerState.get(stateKey);

        if (last !== undefined && this.elapsed - last < cooldown) continue;
        this.handlerState.set(stateKey, this.elapsed);
      }

      this.#spawn(brick, this.#runAction(plugin.raw.Action, brick));
    }
  }

  /**
   * @param {import('#data/Brick.js').Brick} brick Brick to identify.
   * @returns {string} Stable key for the handler map.
   */
  #brickKey(brick) {
    return brick.name.length > 0
      ? `name:${brick.name}`
      : `raw:${this.layout.bricks.indexOf(brick)}`;
  }

  /**
   * Executes one plug-in node.
   *
   * @param {BrickPlugIn} plugin Node to run.
   * @param {import('#data/Brick.js').Brick} brick Brick that owns it.
   * @returns {Generator<ScriptWait, void, void>} Script generator.
   */
  *#runPlugin(plugin, brick) {
    if (plugin === null || typeof plugin !== 'object') return;

    const type = plugin.type;

    switch (type) {
      case 'CBrickPlugInSimultaneous': {
        const children = plugin.children;

        if (children.length === 0) return;

        const counter = { remaining: children.length };

        for (const child of children) {
          const script = this.#spawn(brick, this.#runPlugin(child, brick));

          script.parent = counter;
        }

        yield { type: 'parallel', counter };
        return;
      }

      case 'CBrickPlugInSequence':
      case 'CBrickPlugInRandomOrderSequence': {
        if (plugin.children.length === 0) return;

        /** @type {{ brick: import('#data/Brick.js').Brick; child?: RunningScript; advanced: boolean }} */
        const frame = { brick, child: undefined, advanced: false };
        const stack = this.sequences.get(brick) ?? [];

        stack.push(frame);
        this.sequences.set(brick, stack);

        try {
          do {
            const order =
              type === 'CBrickPlugInRandomOrderSequence'
                ? this.random.shuffle(plugin.children)
                : plugin.children;

            for (const child of order) {
              if (this.layout.isDestroyed(brick)) return;

              const counter = { remaining: 1 };
              const group = { scripts: new Set() };
              const script = this.#spawn(brick, this.#runPlugin(child, brick), group);

              script.parent = counter;
              frame.child = script;

              yield { type: 'parallel', counter };

              frame.child = undefined;
              frame.advanced = false;
            }
          } while (
            plugin.raw['When Done'] === 'Repeat Sequence' &&
            !this.layout.isDestroyed(brick)
          );
        } finally {
          const current = this.sequences.get(brick);

          if (current !== undefined) {
            const index = current.lastIndexOf(frame);

            if (index !== -1) current.splice(index, 1);
            if (current.length === 0) this.sequences.delete(brick);
          }
        }

        return;
      }

      case 'CBrickPlugInFastForward': {
        const children = plugin.children;
        const speed = Math.max(0.01, Number(plugin.evaluate('Speed')) || 1);

        if (children.length === 0) return;

        const counter = { remaining: children.length };

        for (const child of children) {
          const script = this.#spawn(brick, this.#scaled(this.#runPlugin(child, brick), speed));

          script.parent = counter;
        }

        yield { type: 'parallel', counter };
        return;
      }

      case 'CBrickPlugInIf': {
        const everyTime = plugin.raw['Evaluate Condition'] === 'Every Time';
        const restart = Number(plugin.raw['Restart When Condition Changes'] ?? 0) !== 0;

        if (!everyTime) {
          const branch = evaluateBoolean(plugin.raw.Condition, plugin.context())
            ? plugin.raw.Then
            : plugin.raw.Else;

          if (branch !== null && typeof branch === 'object') {
            yield* this.#runPlugin(
              new BrickPlugIn(/** @type {ReflexiveObject} */ (branch), brick),
              brick,
            );
          }

          return;
        }

        let previous;
        let first = true;

        while (!this.layout.isDestroyed(brick)) {
          const condition = evaluateBoolean(plugin.raw.Condition, plugin.context());

          if (first || condition !== previous) {
            const branch = condition ? plugin.raw.Then : plugin.raw.Else;

            if (branch !== null && typeof branch === 'object') {
              if (!restart) {
                yield* this.#runPlugin(
                  new BrickPlugIn(/** @type {ReflexiveObject} */ (branch), brick),
                  brick,
                );
              } else {
                const group = { scripts: new Set() };
                const child = this.#spawn(
                  brick,
                  this.#runPlugin(
                    new BrickPlugIn(/** @type {ReflexiveObject} */ (branch), brick),
                    brick,
                  ),
                  group,
                );

                // Let the child start, then wait for it to finish or for the
                // condition to change so the branch can be restarted.
                yield { type: 'wait', remaining: 0 };

                while (!child.done && !this.layout.isDestroyed(brick)) {
                  if (evaluateBoolean(plugin.raw.Condition, plugin.context()) !== condition) break;

                  yield { type: 'wait', remaining: 1 / 60 };
                }

                if (!child.done) this.#cancelGroup(group);
              }
            }
          }

          if (!restart && !first) return;

          previous = condition;
          first = false;
          yield { type: 'wait', remaining: 1 / 60 };
        }

        return;
      }

      case 'CBrickPlugInWaitXSeconds': {
        const seconds = plugin.waitSeconds;

        if (seconds > 0) {
          yield {
            type: 'wait',
            remaining: seconds,
            display: plugin.raw['Countdown Display'],
          };
        }
        return;
      }

      case 'CBrickPlugInWaitForMessage':
        yield { type: 'message', name: String(plugin.raw['Message To Wait For'] ?? '') };
        return;

      case 'CBrickPlugInWaitForExpression':
        yield {
          type: 'expression',
          check: () => evaluateBoolean(plugin.raw.Condition, plugin.context()),
        };
        return;

      case 'CBrickPlugInWaitForBrickToBeDestroyed':
        yield {
          type: 'brick-destroyed',
          name: String(
            /** @type {ReflexiveObject | undefined} */ (plugin.raw['Trigger Brick'])?.Name ?? '',
          ),
        };
        return;

      case 'CBrickPlugInWaitForMultipleHits': {
        const total = Math.max(1, Number(plugin.evaluate('Hits To Wait For')) || 1);

        yield {
          type: 'hits',
          count: total,
          total,
          sound: plugin.raw['Damaged Sound'],
          display: plugin.raw['Countdown Display'],
          shieldDamage: Number(plugin.raw['Shild Damage From Hits'] ?? 0) || 0,
        };
        return;
      }

      case 'CBrickPlugInStateMachine': {
        const states = plugin.children;

        if (states.length === 0) return;

        const counter = { remaining: states.length };

        for (const state of states) {
          const message = String(state.raw['Message To Wait For'] ?? '');
          const sequence = state.raw.Sequence;
          const script = this.#spawn(
            brick,
            (function* (runtime) {
              while (!runtime.layout.isDestroyed(brick)) {
                yield { type: 'message', name: message };

                if (runtime.layout.isDestroyed(brick)) return;

                if (sequence !== null && typeof sequence === 'object') {
                  yield* runtime.#runPlugin(
                    new BrickPlugIn(/** @type {ReflexiveObject} */ (sequence), brick),
                    brick,
                  );
                }
              }
            })(this),
          );

          script.parent = counter;
        }

        yield { type: 'parallel', counter };
        return;
      }

      case 'CBrickPlugInHide': {
        const fade = Math.max(0, Number(plugin.evaluate('Fade out time')) || 0);

        this.layout.setVisible(brick, false);
        this.events.emit('brick-visibility', { brick, visible: false, fade });
        return;
      }

      case 'CBrickPlugInReveal': {
        const fade = Math.max(0, Number(plugin.evaluate('Fade in time')) || 0);

        this.layout.setVisible(brick, true);
        this.events.emit('brick-visibility', { brick, visible: true, fade });
        return;
      }

      case 'CBrickPlugInHideAndRevealAfterDelay': {
        const seconds = Number(plugin.evaluate('Time To Remain Hidden')) || 0;

        this.layout.setVisible(brick, false);
        this.events.emit('brick-visibility', { brick, visible: false, fade: 0 });
        if (seconds > 0) yield { type: 'wait', remaining: seconds };
        this.layout.setVisible(brick, true);
        this.events.emit('brick-visibility', { brick, visible: true, fade: 0 });
        return;
      }

      case 'CBrickPlugInDeleteSelf':
        this.delete(brick);
        return;

      case 'CBrickPlugInDestroySelf':
        if (!INDESTRUCTIBLE.has(brick.type)) this.destroy(brick);
        return;

      case 'CBrickPlugInDestroySelfIfOffScreen': {
        while (!this.layout.isDestroyed(brick)) {
          if (this.layout.isOffScreen(brick)) {
            if (!INDESTRUCTIBLE.has(brick.type)) this.destroy(brick);
            return;
          }

          yield { type: 'wait', remaining: 1 / 60 };
        }

        return;
      }

      case 'CBrickPlugInDestroyBricksNearPoint': {
        const range = Math.max(0, Number(plugin.evaluate('Range')) || 0);
        const delay = Math.max(0, Number(plugin.evaluate('Delay')) || 0);

        if (delay > 0) yield { type: 'wait', remaining: delay };

        const origin = brick.position;

        for (const other of this.layout.liveBricks) {
          if (other === brick) continue;
          if (other.position.distanceTo(origin) <= range) this.destroy(other);
        }

        const suppressExplosion = Number(plugin.raw['Supress Explosion'] ?? 0) !== 0;

        this.events.emit('destroy-bricks', {
          brick,
          range,
          plugin: plugin.raw,
          suppressExplosion,
          supressExplosion: suppressExplosion,
        });
        return;
      }

      case 'CBrickPlugInChangeNeighborsWhenDestroyed': {
        const key = this.#brickKey(brick);
        const handlers = this.destroyHandlers.get(key) ?? [];

        handlers.push(() => {
          const from = plugin.raw['Change From Brick Style'];
          const to = plugin.raw['Change To Brick Style'];

          if (typeof to !== 'string' || to.length === 0 || to === '!None') return;

          const changed = [];

          for (const other of this.layout.bricks) {
            if (other === brick || this.layout.isDestroyed(other)) continue;
            if (
              typeof from === 'string' &&
              from.length > 0 &&
              from.toLowerCase() !== '!none' &&
              other.style !== from
            ) {
              continue;
            }
            if (other.position.distanceTo(brick.position) > 64) continue;

            this.#changeBrick(other, to, plugin.raw);
            changed.push(other);
          }

          this.events.emit('change-neighbors', { brick, plugin: plugin.raw, changed });
        });

        this.destroyHandlers.set(key, handlers);
        return;
      }

      case 'CBrickPlugInChangeBrick': {
        const asap = Number(plugin.raw['It Is Time ToChange ASAP'] ?? 0) !== 0;
        const remaining = Math.max(
          0,
          Number(plugin.evaluate('Seconds Remaining Before Change')) || 0,
        );
        const delay = asap
          ? 0
          : Math.max(0, Number(plugin.evaluate('Delay Before Change')) || 0) || remaining;

        if (delay > 0) yield { type: 'wait', remaining: delay };

        const style = plugin.raw['Change To Brick Style'];

        if (typeof style === 'string' && style.length > 0 && style !== '!None') {
          const targets = [brick];

          if (Number(plugin.raw['Also Change Similar Neighbors'] ?? 0) !== 0) {
            for (const other of this.layout.bricks) {
              if (other === brick || this.layout.isDestroyed(other)) continue;
              if (other.style === brick.style && other.position.distanceTo(brick.position) <= 64) {
                targets.push(other);
              }
            }
          }

          for (const target of targets) this.#changeBrick(target, style, plugin.raw);
        }

        if (Number(plugin.raw['Delete Self When Done'] ?? 0) !== 0) this.delete(brick);
        return;
      }

      case 'CBrickPlugInChangeSelfAfterDelay': {
        const updates = Math.max(0, Number(plugin.evaluate('Updates Until Change')) || 0);

        if (updates > 0) yield { type: 'wait', remaining: updates / 60 };

        const style = plugin.raw['Change To Brick Style'];

        if (typeof style === 'string' && style.length > 0 && style !== '!None') {
          this.#changeBrick(brick, style, plugin.raw);
        }

        return;
      }

      case 'CBrickPlugInCreateBricks': {
        const requested = Number(plugin.evaluate('Number Of Bricks To Create'));
        const count = Number.isFinite(requested) ? Math.max(0, Math.trunc(requested)) : 1;

        this.layout.bricksCreated += count;
        this.events.emit('create-bricks', { brick, plugin: plugin.raw });
        return;
      }

      case 'CBrickPlugInDropPowerup':
        this.events.emit('drop-powerup', { brick, plugin: plugin.raw });
        return;

      case 'CBrickPlugInFireProjectile':
        this.events.emit('projectile', { brick, plugin: plugin.raw, kind: 'fire' });
        return;

      case 'CBrickPlugInGun':
        this.events.emit('projectile', { brick, plugin: plugin.raw, kind: 'gun' });
        return;

      case 'CBrickPlugInStarFish':
        this.events.emit('starfish', {
          brick,
          plugin: plugin.raw,
          type: plugin.raw.Type ?? 'Automatic',
          animation: plugin.raw.Animation,
          image: plugin.raw.Image,
          offset: plugin.raw['Position Offset'] ?? [0, 0],
          match: Number(plugin.raw['Match Bricks Size And Rotation'] ?? 0) !== 0,
        });
        return;

      case 'CBrickPlugInSpawnFloatingText':
        this.events.emit('floating-text', {
          brick,
          plugin: plugin.raw,
          message: this.#evaluateText(plugin.raw.Message, brick),
          offset: plugin.raw['Posiiton Offset'] ?? plugin.raw['Position Offset'] ?? [0, 0],
        });
        return;

      case 'CBrickPlugInPoisoned':
        this.events.emit('poisoned', {
          brick,
          plugin: plugin.raw,
          multiplier: Number(plugin.raw['Speed Multiplier'] ?? 1) || 1,
          duration: Number(plugin.raw['Speed Boost Time'] ?? 0) || 0,
          sequence: plugin.raw['Speed Up Sequence'],
          sound: plugin.raw['Trigger Sound'],
          particle: plugin.raw['Particle Gen To Give To Ball'],
          activation: plugin.raw['Activation Particle Gen'],
          mask: plugin.raw['Poisoned Effect Mask'],
          overlay: plugin.raw['Poisoned Effect Overlay'],
        });
        return;

      case 'CBrickPlugInSpeedUp':
      case 'CBrickPlugAcid':
        this.events.emit('speed-up', {
          brick,
          plugin: plugin.raw,
          type: plugin.type,
          multiplier:
            Number(
              plugin.raw['Speed Multiplier'] ?? plugin.raw['Speed Modifier/Speed Multiplier'] ?? 1,
            ) || 1,
          duration:
            Number(
              plugin.raw['Speed Boost Time'] ?? plugin.raw['Speed Modifier/Speed Boost Time'] ?? 0,
            ) || 0,
          sequence: plugin.raw['Speed Up Sequence'],
        });
        return;

      case 'CBrickPlugInDisplayValue':
        this.events.emit('display-value', {
          brick,
          plugin: plugin.raw,
          value: this.#evaluateValue(plugin.raw.Value, brick),
          display: plugin.raw.Display,
        });
        return;

      case 'CBrickPlugInParticleSystem':
        this.events.emit('particle-system', {
          brick,
          plugin: plugin.raw,
          particleSystem: plugin.raw['Particle System'],
          offset: plugin.raw['Offset From Owner'] ?? 0,
        });
        return;

      case 'CBrickPlugInExpressionTester': {
        const expressions = toList(plugin.raw.Expressions, 'Expression').map((expression) =>
          this.layout.evaluate(expression, brick),
        );

        this.events.emit('expression-tester', {
          brick,
          plugin: plugin.raw,
          expressions,
          show: Number(plugin.raw['Show Expression'] ?? 0) !== 0,
        });
        return;
      }

      case 'CBrickPlugInProxy': {
        const child =
          plugin.raw.PlugIn ?? plugin.raw.PlugIns ?? plugin.raw.Action ?? plugin.raw.Child;

        if (child !== null && typeof child === 'object' && !Array.isArray(child)) {
          yield* this.#runPlugin(
            new BrickPlugIn(/** @type {ReflexiveObject} */ (child), brick),
            brick,
          );
        }

        return;
      }

      case 'CBrickPlugInTriggerActionEveryXSeconds': {
        const interval = Math.max(0, Number(plugin.evaluate('Time To Wait')) || 0);
        const rawLimit = plugin.raw['Repeat Limit'];
        const parsed =
          typeof rawLimit === 'string' && /^(unlimited|infinite)$/i.test(rawLimit)
            ? Number.POSITIVE_INFINITY
            : Number(rawLimit);
        const limit = Number.isFinite(parsed) && parsed > 0 ? parsed : Number.POSITIVE_INFINITY;
        let fired = 0;

        while (!this.layout.isDestroyed(brick) && fired < limit) {
          yield { type: 'wait', remaining: interval > 0 ? interval : 1 / 60 };
          if (this.layout.isDestroyed(brick)) return;

          yield* this.#runAction(plugin.raw.Action, brick);
          fired += 1;
        }

        return;
      }

      case 'CBrickPlugInTriggerActionWhenHit':
        this.#addHandler(brick, 'hit', plugin);
        return;

      case 'CBrickPlugInTriggerActionWhenDestroyed':
        this.#addHandler(brick, 'destroy', plugin);
        return;

      case 'CBrickPlugInMoveToPoint':
      case 'CBrickPlugInMoveToPointAtConstantSpeed':
      case 'CBrickPlugInMoveBetweenPoints':
      case 'CBrickPlugInMoveInDirection':
      case 'CBrickPlugInMoveAwayFromPointAtConstantSpeed':
      case 'CBrickPlugInMoveAlongPath':
      case 'CBrickPlugInOrbit':
      case 'CBrickPlugInBlendPositions':
      case 'CBrickPlugInMimicMovement':
      case 'CBrickPlugInSpring':
        yield* this.#runMovement(plugin, brick);
        return;

      default:
        if (type.startsWith('CAction') || type.startsWith('CSet') || type.startsWith('CAdvance')) {
          yield* this.#runAction(plugin.raw, brick);
          return;
        }

        this.events.emit('plugin', { brick, plugin: plugin.raw });
    }
  }

  /**
   * Changes the style sheet of a brick and notifies the simulation.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick to change.
   * @param {string} style New style sheet.
   * @param {ReflexiveObject} [plugin] Plug-in that requested the change.
   * @returns {void}
   */
  #changeBrick(brick, style, plugin) {
    const from = brick.style;
    const sound = plugin?.['Change Sound'];
    const effect = plugin?.['Change Effect'];
    const particle = plugin?.['Change Particle Generator'];

    brick.raw['Style Sheet'] = style;
    this.events.emit('change-brick', { brick, plugin, from, to: style });

    if (typeof sound === 'string' && sound.length > 0 && sound !== '!None') {
      this.events.emit('sound', { sound, brick, volume: 100, pitch: 100 });
    }

    if (typeof effect === 'string' && effect.length > 0 && effect !== '!None') {
      this.events.emit('effect', { effect, brick, plugin });
    }

    if (typeof particle === 'string' && particle.length > 0 && particle !== '!None') {
      this.events.emit('particle', { particle, brick, plugin });
    }
  }

  /**
   * Executes an action node.
   *
   * @param {unknown} raw Action node.
   * @param {import('#data/Brick.js').Brick} brick Brick that owns the action.
   * @returns {Generator<ScriptWait, void, void>} Script generator.
   */
  *#runAction(raw, brick) {
    if (raw === null || typeof raw !== 'object') return;

    const action = /** @type {ReflexiveObject} */ (raw);
    const type = String(action.__class__ ?? '');

    switch (type) {
      case 'CActionPlaySound': {
        const volume =
          action.Volume === undefined || action.Volume === null
            ? 100
            : typeof action.Volume === 'object'
              ? evaluateNumber(action.Volume, {
                  level: this.layout,
                  brick,
                  variables: brick.variables,
                })
              : action.Volume;
        const pitch =
          action.Pitch === undefined || action.Pitch === null
            ? 100
            : typeof action.Pitch === 'object'
              ? evaluateNumber(action.Pitch, {
                  level: this.layout,
                  brick,
                  variables: brick.variables,
                })
              : action.Pitch;

        this.events.emit('sound', { sound: action.Sound, volume, pitch, brick });
        return;
      }

      case 'CActionSendMessage': {
        const name = String(action.Message ?? '');
        const target = /** @type {ReflexiveObject | undefined} */ (action['Brick To Send To']);
        const destination =
          target?.Name === undefined ? undefined : this.layout.find(String(target.Name));

        this.pendingMessages.push({ name, source: brick, target: destination });
        return;
      }

      case 'CActionBroadcastMessage': {
        const name = String(action.Message ?? '');
        const center = this.layout.positionOf(action['Broadcast Center'], {
          level: this.layout,
          brick,
          variables: brick.variables,
        });
        const radius = Math.max(0, Number(action['Broadcast Radius'] ?? 0) || 0);
        const targets = this.scripts.filter((script) => {
          if (script.done || script.wait.type !== 'message' || script.wait.name !== name) {
            return false;
          }

          if (radius <= 0) return true;

          return script.brick.position.distanceTo(center) <= radius;
        });

        for (const script of targets) {
          script.wait = { type: 'immediate' };
          this.#enqueue(script);
        }

        this.events.emit('broadcast', { action, brick, center, radius, targets: targets.length });
        this.#drain();
        return;
      }

      case 'CActionDisplayTutialPage':
        this.events.emit('tutorial', { page: action.Tutorial, brick });
        return;

      case 'CActionPlayMascotAnimationForAchieveLevelSpecificGoal':
        this.events.emit('mascot', { animation: action.Animation, brick });
        return;

      case 'CActionRandomAction': {
        const list = toList(action.Action, 'Action');

        if (list.length > 0) {
          const pick = this.random.pick(list);

          yield* this.#runAction(pick, brick);
        }
        return;
      }

      case 'CActionSequence':
        for (const child of toList(action.Action, 'Action')) {
          yield* this.#runAction(child, brick);
        }
        return;

      case 'CActionShuffledSequence':
        for (const child of this.random.shuffle(toList(action.Action, 'Action'))) {
          yield* this.#runAction(child, brick);
        }
        return;

      case 'CActionMultipleActions':
      case 'CActionSimultaneousActions': {
        const list = toList(action.Action, 'Action');
        const counter = { remaining: list.length };

        for (const child of list) {
          const script = this.#spawn(brick, this.#runAction(child, brick));

          script.parent = counter;
        }

        if (list.length > 0) yield { type: 'parallel', counter };
        return;
      }

      case 'CSetLocalVariable':
        brick.setVariable(
          this.#variableName(action, brick),
          evaluateNumber(action.Value, { level: this.layout, brick, variables: brick.variables }),
        );
        return;

      case 'CSetForeignVariableAction':
      case 'CSetForeignVariable': {
        const reference = /** @type {ReflexiveObject | undefined} */ (action.Brick);
        const name = String(reference?.Name ?? '');
        const target = /^this(brick)?$/i.test(name.trim()) ? brick : this.layout.find(name);

        target?.setVariable(
          this.#variableName(action, brick),
          evaluateNumber(action.Value, { level: this.layout, brick, variables: brick.variables }),
        );
        return;
      }

      case 'CAdvanceToNextItemInSequence': {
        const reference = /** @type {ReflexiveObject | undefined} */ (
          action['Brick With Sequence'] ?? action.Brick
        );
        const name = String(reference?.Name ?? '');
        const target = /^this(brick)?$/i.test(name.trim()) ? brick : this.layout.find(name);

        if (target !== undefined) this.advanceSequence(target);
        this.events.emit('advance-sequence', { action, brick, target });
        return;
      }

      default:
        this.events.emit('action', { action, brick });
    }
  }

  /**
   * Evaluates a value that may be a script expression and returns its text.
   *
   * @param {unknown} value Value to evaluate.
   * @param {import('#data/Brick.js').Brick} brick Brick that owns the value.
   * @returns {string} The text.
   */
  #evaluateText(value, brick) {
    const result = this.layout.evaluate(value, brick);

    if (result === undefined) return typeof value === 'string' ? value : '';
    return String(result);
  }

  /**
   * Evaluates a value that may be a script expression.
   *
   * @param {unknown} value Value to evaluate.
   * @param {import('#data/Brick.js').Brick} brick Brick that owns the value.
   * @returns {unknown} The evaluated value, or the original one when it is not an expression.
   */
  #evaluateValue(value, brick) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;

    const result = this.layout.evaluate(value, brick);

    return result === undefined ? value : result;
  }

  /**
   * Reads a variable name, which may be an expression.
   *
   * @param {ReflexiveObject} action Action node.
   * @param {import('#data/Brick.js').Brick} brick Brick that owns the action.
   * @returns {string} The variable name.
   */
  #variableName(action, brick) {
    const name = action['Variable Name'];

    if (name !== null && typeof name === 'object') {
      const value = evaluate(name, { level: this.layout, brick, variables: brick.variables });

      return value === undefined ? '' : String(value);
    }

    return String(name ?? '');
  }

  /**
   * Executes a movement plug-in.
   *
   * @param {BrickPlugIn} plugin Movement node.
   * @param {import('#data/Brick.js').Brick} brick Brick being moved.
   * @returns {Generator<ScriptWait, void, void>} Script generator.
   */
  *#runMovement(plugin, brick) {
    const start = brick.position;
    const context = plugin.context();
    /** @param {string} key @returns {Vector} */
    const position = (key) => this.layout.positionOf(plugin.raw[key], context);
    const duration = Math.max(0, Number(plugin.evaluate('Time To Complete')) || 0);

    if (plugin.type === 'CBrickPlugInMoveToPoint') {
      const end = position('End Point');
      const ease = Number(plugin.raw['Ease InOut'] ?? 0) || 0;

      yield* this.#tween(brick, start, end, duration, ease);
      return;
    }

    if (plugin.type === 'CBrickPlugInMoveToPointAtConstantSpeed') {
      const end = position('End Point');
      const speed = Math.max(0.001, Number(plugin.evaluate('Speed')) || 1);
      const distance = start.distanceTo(end);
      const time = distance / speed;

      yield* this.#tween(brick, start, end, time, false);
      return;
    }

    if (plugin.type === 'CBrickPlugInMoveInDirection') {
      const speed = Number(plugin.evaluate('Speed')) || 0;
      const angle = (Number(plugin.evaluate('Angle')) * Math.PI) / 180;
      const stopAfter = Number(plugin.evaluate('Stop After')) || 0;
      const step = 1 / 60;
      let elapsed = 0;

      while (!this.layout.isDestroyed(brick) && (stopAfter <= 0 || elapsed < stopAfter)) {
        const position = brick.position;

        brick.moveTo(
          new Vector(
            position.x + Math.cos(angle) * speed * step,
            position.y + Math.sin(angle) * speed * step,
          ),
        );
        elapsed += step;
        yield { type: 'wait', remaining: step };
      }

      return;
    }

    if (plugin.type === 'CBrickPlugInMoveBetweenPoints') {
      let first = position('Point 1');
      let second = position('Point 2');
      const rawStop = plugin.raw.Stop;
      const stopAtEnd = rawStop === 'At End';
      const stopCount = stopAtEnd ? 1 : Math.max(0, Number(rawStop ?? 0) || 0);
      const leg = this.#legDuration(plugin, first.distanceTo(second), duration);
      const ease = Number(plugin.raw['Ease InOut'] ?? 0) || 0;
      const startType = String(plugin.raw['Start Type'] ?? 'Start From Point 1');

      if (startType === 'Start From Point 1') {
        brick.moveTo(first);
      } else {
        // Relative/synced starts move the same vector as the line, from the
        // brick's current position instead of snapping to point 1.
        const offset = new Vector(brick.position.x - first.x, brick.position.y - first.y);

        first = brick.position;
        second = new Vector(second.x + offset.x, second.y + offset.y);
      }

      let legs = 0;

      do {
        yield* this.#tween(brick, brick.position, second, leg, ease);
        legs += 1;
        if (this.layout.isDestroyed(brick)) return;
        if (stopCount > 0 && legs >= stopCount) break;

        yield* this.#tween(brick, brick.position, first, leg, ease);
        legs += 1;
        if (this.layout.isDestroyed(brick)) return;
      } while (stopCount === 0 || legs < stopCount);

      return;
    }

    if (plugin.type === 'CBrickPlugInMoveAwayFromPointAtConstantSpeed') {
      const avoid = position('Point To Avoid');
      const desired = Math.max(0, Number(plugin.evaluate('Desired Distance')) || 0);
      const maxRaw = plugin.raw['Maximum Movement'];
      const maxText = typeof maxRaw === 'string' ? maxRaw.trim().toLowerCase() : '';
      const maxMovement =
        maxRaw === undefined || maxRaw === null || maxText === 'unlimited' || maxText === 'infinite'
          ? 0
          : Math.max(0, Number(plugin.evaluate('Maximum Movement')) || 0);
      const speed = Math.max(0, Number(plugin.evaluate('Speed')) || 0);
      const step = 1 / 60;
      let travelled = 0;

      if (speed <= 0) return;

      while (!this.layout.isDestroyed(brick)) {
        const current = brick.position;
        const dx = current.x - avoid.x;
        const dy = current.y - avoid.y;
        const distance = Math.hypot(dx, dy);
        const target = desired > 0 ? desired : distance;

        if (distance >= target && distance > 0) break;
        if (maxMovement > 0 && travelled >= maxMovement) break;

        const angle = distance > 0 ? Math.atan2(dy, dx) : 0;
        const move = Math.min(speed * step, Math.max(0, target - distance) || speed * step);

        brick.moveTo(
          new Vector(current.x + Math.cos(angle) * move, current.y + Math.sin(angle) * move),
        );
        travelled += move;
        yield { type: 'wait', remaining: step };
      }

      return;
    }

    if (plugin.type === 'CBrickPlugInMoveAlongPath') {
      const pathBrick = this.layout.find(
        String(/** @type {ReflexiveObject | undefined} */ (plugin.raw.Path)?.Name ?? ''),
      );
      const pathRaw = /** @type {Record<string, unknown> | undefined} */ (
        /** @type {unknown} */ (pathBrick?.raw)
      );
      const polygon = pathRaw?.m_Polygon;
      const values = Array.isArray(polygon)
        ? polygon.map(Number)
        : typeof polygon === 'string'
          ? polygon
              .split(/[,\s]+/)
              .map(Number)
              .filter((value) => Number.isFinite(value))
          : [];
      const origin = pathBrick?.position ?? new Vector();
      /** @type {Vector[]} */
      const points = [];

      for (let index = 0; index + 1 < values.length; index += 2) {
        points.push(new Vector(origin.x + values[index], origin.y + values[index + 1]));
      }

      if (points.length < 2) return;

      const total = points
        .slice(1)
        .reduce((sum, point, index) => sum + points[index].distanceTo(point), 0);
      const loop = this.#legDuration(plugin, total, duration);
      const ease = Number(plugin.raw['Ease InOut'] ?? 0) || 0;
      const loopType = String(plugin.raw['Loop Type'] ?? 'Loop Forward');
      const variableSpeed = plugin.raw['Path Speed Type'] === 'Variable Speed';
      const rawStop = plugin.raw.Stop;
      let stopLoops;

      if (rawStop === 'At End' || rawStop === 'After Loop' || rawStop === 'Stop') {
        stopLoops = 1;
      } else if (rawStop === undefined || rawStop === null || rawStop === 'Never') {
        stopLoops = Number.POSITIVE_INFINITY;
      } else {
        stopLoops = Number(rawStop);
      }

      const loops =
        Number.isFinite(stopLoops) && stopLoops > 0 ? stopLoops : Number.POSITIVE_INFINITY;

      const forward = [...points, points[0]];
      let cycle;

      if (loopType === 'Loop Backwards') {
        cycle = [points[0], ...[...points].slice(1).reverse(), points[0]];
      } else if (loopType === 'Back And Forth') {
        cycle = [...points, ...points.slice(0, -1).reverse()];
      } else if (loopType === 'Forth And Back') {
        const reversed = [...points].reverse();

        cycle = [...reversed, ...points.slice(1)];
      } else {
        cycle = forward;
      }

      /** @type {Array<{ from: Vector; to: Vector; weight: number }>} */
      const segments = [];

      for (let index = 1; index < cycle.length; index += 1) {
        const from = cycle[index - 1];
        const to = cycle[index];
        const distance = from.distanceTo(to);

        segments.push({
          from,
          to,
          weight: variableSpeed ? 1 : distance,
        });
      }

      const weightTotal = segments.reduce((sum, segment) => sum + segment.weight, 0) || 1;
      const runtime = this;

      const walkCycle = function* (/** @type {number} */ fraction) {
        let remaining = Math.max(0, Math.min(1, fraction));

        if (remaining <= 0) return;

        for (const segment of segments) {
          if (remaining <= 0) return;

          const share = segment.weight / weightTotal;
          const part = Math.min(1, remaining / Math.max(Number.EPSILON, share));

          if (part >= 1) {
            yield* runtime.#tween(brick, segment.from, segment.to, loop * share, ease);
          } else {
            const end = new Vector(
              segment.from.x + (segment.to.x - segment.from.x) * part,
              segment.from.y + (segment.to.y - segment.from.y) * part,
            );

            yield* runtime.#tween(brick, segment.from, end, loop * share * part, ease);
          }

          remaining -= share;
          if (runtime.layout.isDestroyed(brick)) return;
        }
      };

      let completed = 0;

      while (!this.layout.isDestroyed(brick) && completed < loops) {
        const fraction = Math.min(1, loops - completed);

        yield* walkCycle(fraction);
        completed += 1;
      }

      return;
    }

    if (plugin.type === 'CBrickPlugInMimicMovement') {
      const guide = this.layout.find(
        String(/** @type {ReflexiveObject | undefined} */ (plugin.raw.Guide)?.Name ?? ''),
      );

      if (guide === undefined) return;

      const guideStart = guide.position;
      const start = brick.position;
      const scale = plugin.raw['Scale Movement'];
      const strategy =
        scale !== null && typeof scale === 'object' && !Array.isArray(scale)
          ? /** @type {ReflexiveObject} */ (scale)
          : undefined;
      const arrayScale = Array.isArray(scale) ? scale.map(Number) : undefined;
      const factorX =
        arrayScale !== undefined
          ? arrayScale[0] || 1
          : strategy?.__class__ === 'CScaleTypeStretched'
            ? Number(strategy['Horizontal by'] ?? 1)
            : scaleOf(/** @type {ScaleType | undefined} */ (/** @type {unknown} */ (strategy)), {
                current: 1,
              }) || 1;
      const factorY =
        arrayScale !== undefined
          ? (arrayScale[1] ?? factorX)
          : strategy?.__class__ === 'CScaleTypeStretched'
            ? Number(strategy['Vertical by'] ?? 1)
            : factorX;
      const rotateDegrees = Number(plugin.raw['Rotate Movement'] ?? 0) || 0;
      const rotate = (rotateDegrees * Math.PI) / 180;
      const cos = rotate === 0 ? 1 : Math.cos(rotate);
      const sin = rotate === 0 ? 0 : Math.sin(rotate);
      const flipX = Number(plugin.raw['Flip Movement Horizontally'] ?? 0) !== 0 ? -1 : 1;
      const flipY = Number(plugin.raw['Flip Movement Vertically'] ?? 0) !== 0 ? -1 : 1;
      const step = 1 / 60;

      while (!this.layout.isDestroyed(brick)) {
        const delta = guide.position;
        const rawX = (delta.x - guideStart.x) * factorX * flipX;
        const rawY = (delta.y - guideStart.y) * factorY * flipY;
        const dx = rawX * cos - rawY * sin;
        const dy = rawX * sin + rawY * cos;

        brick.moveTo(new Vector(start.x + dx, start.y + dy));
        yield { type: 'wait', remaining: step };
      }

      return;
    }

    if (plugin.type === 'CBrickPlugInSpring') {
      const points = toList(plugin.raw['Points List'], 'Points')
        .map((point) => this.layout.positionOf(point, context))
        .filter((point) => point instanceof Vector);

      if (points.length < 2) return;

      const first = points[0];
      const last = points[points.length - 1];
      const step = 1 / 60;
      let elapsed = 0;

      while (!this.layout.isDestroyed(brick)) {
        elapsed += step;
        const t = (1 - Math.cos(elapsed * Math.PI * 2)) / 2;

        brick.moveTo(
          new Vector(first.x + (last.x - first.x) * t, first.y + (last.y - first.y) * t),
        );
        yield { type: 'wait', remaining: step };
      }

      return;
    }

    if (plugin.type === 'CBrickPlugInBlendPositions') {
      const rotate = Number(plugin.raw.Rotate ?? 0) !== 0;
      const step = 1 / 60;

      while (!this.layout.isDestroyed(brick)) {
        const a = position('Point 1');
        const b = position('Point 2');

        brick.moveTo(new Vector((a.x + b.x) / 2, (a.y + b.y) / 2));

        if (rotate) {
          brick.raw.Rotate = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        }

        yield { type: 'wait', remaining: step };
      }

      return;
    }

    if (plugin.type === 'CBrickPlugInOrbit') {
      const center = this.layout.positionOf(plugin.raw.Center, context);
      const radius = Math.max(1, start.distanceTo(center));
      const startAngle = Math.atan2(start.y - center.y, start.x - center.x);
      const direction = plugin.raw.Direcion === 'Counterclockwise' ? -1 : 1;
      const speed = plugin.raw.Speed;
      const legacySeconds = Number(plugin.raw['Seconds Per Rotation'] ?? 0);
      const stop = Math.max(0, Number(plugin.raw.Stop ?? 0) || 0);
      const ease = Math.max(0, Math.min(100, Number(plugin.raw['Ease InOut'] ?? 0) || 0)) / 100;
      const step = 1 / 60;
      let secondsPerRotation = Math.abs(legacySeconds) || 1;
      let directionFromSpeed = 1;

      if (speed !== null && typeof speed === 'object') {
        const node = /** @type {ReflexiveObject} */ (speed);
        const amount = Number(node.Speed ?? node.speed ?? 1) || 1;

        if (node.__class__ === 'CSecondsPerRotationOrbitSpeed') {
          secondsPerRotation = Math.abs(amount);
          directionFromSpeed = amount < 0 ? -1 : 1;
        } else if (node.__class__ === 'CRotationPerSecondsOrbitSpeed') {
          secondsPerRotation = 1 / Math.max(0.0001, Math.abs(amount));
          directionFromSpeed = amount < 0 ? -1 : 1;
        } else if (node.__class__ === 'CPixelsPerSecondOrbitSpeed') {
          secondsPerRotation = (Math.PI * 2 * radius) / Math.max(0.0001, Math.abs(amount));
          directionFromSpeed = amount < 0 ? -1 : 1;
        }
      } else if (legacySeconds !== 0) {
        secondsPerRotation = Math.abs(legacySeconds);
        directionFromSpeed = legacySeconds < 0 ? -1 : 1;
      }

      secondsPerRotation = Math.max(0.0001, secondsPerRotation);

      const totalTurns = stop > 0 ? stop : Number.POSITIVE_INFINITY;
      const totalTime = Number.isFinite(totalTurns) ? totalTurns * secondsPerRotation : Infinity;
      let elapsed = 0;

      while (!this.layout.isDestroyed(brick)) {
        const t = Number.isFinite(totalTime) ? Math.min(1, elapsed / totalTime) : 0;
        const turns = Number.isFinite(totalTurns)
          ? totalTurns * this.#easeOrbit(t, ease)
          : elapsed / secondsPerRotation;
        const angle = startAngle + direction * directionFromSpeed * turns * Math.PI * 2;

        brick.moveTo(
          new Vector(center.x + Math.cos(angle) * radius, center.y + Math.sin(angle) * radius),
        );

        elapsed += step;
        if (Number.isFinite(totalTime) && elapsed >= totalTime) return;
        yield { type: 'wait', remaining: step };
      }

      return;
    }

    // BlendPositions, MimicMovement and Spring need another brick or a
    // physical simulation; expose them as a single event so a renderer can
    // animate them without blocking the script.
    this.events.emit('motion', { brick, plugin: plugin.raw });
  }

  /**
   * Applies the orbit `Ease InOut` percentage to a normalized time.
   *
   * @param {number} t Normalized time in `[0, 1]`.
   * @param {number} ease Fraction of the orbit spent accelerating/decelerating.
   * @returns {number} Normalized distance in `[0, 1]`.
   */
  #easeOrbit(t, ease) {
    if (ease <= 0) return t;
    if (ease >= 1) return t * t * (3 - 2 * t);

    const acceleration = ease / 2;

    if (t < acceleration) return (t * t) / (2 * acceleration * (1 - acceleration));
    if (t > 1 - acceleration) {
      const u = 1 - t;

      return 1 - (u * u) / (2 * acceleration * (1 - acceleration));
    }

    return (0.5 * acceleration + (t - acceleration)) / (1 - acceleration);
  }

  /**
   * Speeds up every wait of a child script.
   *
   * @param {Generator<ScriptWait, void, void>} iterator Child script.
   * @param {number} speed Speed multiplier.
   * @returns {Generator<ScriptWait, void, void>} Scaled script.
   */
  *#scaled(iterator, speed) {
    for (const wait of iterator) {
      if (wait.type === 'wait' && wait.remaining !== undefined) {
        yield { ...wait, remaining: wait.remaining / speed };
      } else {
        yield wait;
      }
    }
  }

  /**
   * @param {BrickPlugIn} plugin Movement node.
   * @param {number} distance Distance to travel.
   * @param {number} fallback Fallback duration.
   * @returns {number} Duration in seconds.
   */
  #legDuration(plugin, distance, fallback) {
    const speed = plugin.raw.Speed;

    if (speed !== null && typeof speed === 'object') {
      const value = /** @type {ReflexiveObject} */ (speed);
      const amount = Number(value.Speed ?? value.speed ?? 0);

      if (Number.isFinite(amount) && amount > 0) {
        if (value.__class__ === 'CSecondsPerLegMoveBetweenPointsSpeed') return amount;
        if (value.__class__ === 'CPixelsPerSecondMoveBetweenPointsSpeed') return distance / amount;
        if (value.__class__ === 'CLegsPerSecondsMoveBetweenPointsSpeed') return 1 / amount;
      }
    }

    const explicit =
      Number(plugin.evaluate('Time To Complete One Leg')) ||
      Number(plugin.evaluate('Time To Complete One Loop')) ||
      Number(plugin.evaluate('Time To Complete'));

    if (Number.isFinite(explicit) && explicit > 0) return explicit;

    return fallback > 0 ? fallback : 1;
  }

  /**
   * @param {import('#data/Brick.js').Brick} brick Brick to move.
   * @param {Vector} from Start.
   * @param {Vector} to End.
   * @param {number} duration Seconds.
   * @param {number | boolean} ease Ease In/Out percentage, or a boolean.
   * @returns {Generator<ScriptWait, void, void>} Script generator.
   */
  *#tween(brick, from, to, duration, ease) {
    if (duration <= 0) {
      brick.moveTo(to);
      return;
    }

    const easePercent = Math.max(0, Math.min(100, typeof ease === 'number' ? ease : ease ? 20 : 0));
    const step = 1 / 60;
    let elapsed = 0;

    while (elapsed < duration && !this.layout.isDestroyed(brick)) {
      elapsed = Math.min(duration, elapsed + step);
      const linear = elapsed / duration;
      let t = linear;

      if (easePercent > 0) {
        const acceleration = easePercent / 200;

        if (acceleration >= 0.5) {
          t = linear * linear * (3 - 2 * linear);
        } else {
          const peak = 1 / (1 - acceleration);

          if (linear < acceleration) {
            t = (0.5 * peak * linear * linear) / acceleration;
          } else if (linear > 1 - acceleration) {
            const remaining = 1 - linear;
            t = 1 - (0.5 * peak * remaining * remaining) / acceleration;
          } else {
            t = 0.5 * acceleration * peak + (linear - acceleration) * peak;
          }
        }
      }

      brick.moveTo(new Vector(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t));
      yield { type: 'wait', remaining: step };
    }

    if (!this.layout.isDestroyed(brick)) brick.moveTo(to);
  }
}

/**
 * @param {unknown} value List or single value.
 * @param {string} key Key of the singular item.
 * @returns {ReflexiveObject[]} The items.
 */
function toList(value, key) {
  if (value === undefined || value === null || typeof value !== 'object') return [];

  const list = /** @type {ReflexiveObject} */ (value)[key] ?? value;

  if (Array.isArray(list)) return /** @type {ReflexiveObject[]} */ (list);

  return typeof list === 'object' ? [/** @type {ReflexiveObject} */ (list)] : [];
}
