import { BrickPlugIn } from '#data/BrickPlugIn.js';
import { Events, GAME_EVENTS } from '#data/Events.js';
import { evaluate, evaluateBoolean, evaluateNumber } from '#data/Expression.js';
import { Random } from '#data/Random.js';
import { Vector } from '#data/Vector.js';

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
    /**
     * Timers created by `CBrickPlugInTriggerActionEveryXSeconds`.
     *
     * @type {Array<{ brick: import('#data/Brick.js').Brick; action: unknown; interval: number; remaining: number; limit: number | undefined; fired: number }>}
     */
    this.timers = [];
    /** Messages queued by `CActionSendMessage`, delivered after the current step. */
    this.pendingMessages =
      /** @type {Array<{ name: string; source?: import('#data/Brick.js').Brick }>} */ ([]);
    /** Whether the message queue is being flushed. */
    this.flushing = false;
    /** Whether `#drain` is already running. */
    this.draining = false;
    /** Whether `start()` already ran. */
    this.started = false;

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

    this.#collectHandlers(brick, plugin);

    if (this.#isHandler(plugin)) return;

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

    for (const timer of [...this.timers]) {
      if (this.layout.isDestroyed(timer.brick)) {
        this.timers.splice(this.timers.indexOf(timer), 1);
        continue;
      }

      timer.remaining -= seconds;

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
        script.wait.remaining = (script.wait.remaining ?? 0) - seconds;

        if (script.wait.remaining <= 0) {
          script.wait = { type: 'immediate' };
          this.#advance(script);
        }
      } else if (script.wait.type === 'motion') {
        if (script.wait.step?.(seconds) === true) {
          script.wait = { type: 'immediate' };
          this.#advance(script);
        }
      } else if (script.wait.type === 'expression') {
        if (script.wait.check?.() === true) {
          script.wait = { type: 'immediate' };
          this.#advance(script);
        }
      }
    }

    this.#drain();
  }

  /**
   * Delivers a message to every script waiting for it.
   *
   * @param {string} name Message to deliver.
   * @param {import('#data/Brick.js').Brick} [source] Brick that sent it.
   * @returns {number} How many scripts woke up.
   */
  sendMessage(name, source) {
    let count = 0;

    for (const script of [...this.scripts]) {
      if (script.done) continue;
      if (script.wait.type !== 'message' || script.wait.name !== name) continue;

      script.wait = { type: 'immediate' };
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
   * @returns {void}
   */
  hit(brick) {
    for (const script of [...this.scripts]) {
      if (script.done || script.wait.type !== 'hits') continue;
      if (script.brick !== brick) continue;

      script.wait.count = (script.wait.count ?? 1) - 1;

      if (script.wait.count <= 0) {
        script.wait = { type: 'immediate' };
      }
    }

    this.events.emit('script-hit', brick);
    this.#runHandlers(brick, 'hit');
    this.#drain();
  }

  /**
   * Marks a brick as destroyed and wakes the scripts waiting for it.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick that was destroyed.
   * @returns {void}
   */
  destroy(brick) {
    if (this.layout.isDestroyed(brick)) return;

    this.layout.markDestroyed(brick);
    this.events.emit(GAME_EVENTS.BrickDestroyed, brick);

    for (const script of [...this.scripts]) {
      if (script.done || script.wait.type !== 'brick-destroyed') continue;

      const target = this.layout.find(script.wait.name ?? '');

      if (target === undefined || this.layout.isDestroyed(target)) {
        script.wait = { type: 'immediate' };
      }
    }

    this.#runHandlers(brick, 'destroy');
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
    this.timers = [];
    this.pendingMessages = [];
    this.flushing = false;
    this.draining = false;
    this.started = false;
  }

  /**
   * Spawns a script and returns its parent counter.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick that owns the script.
   * @param {Generator<ScriptWait, void, void>} iterator Script body.
   * @returns {RunningScript} The running script.
   */
  #spawn(brick, iterator) {
    /** @type {RunningScript} */
    const script = { brick, iterator, wait: { type: 'immediate' }, done: false };

    this.scripts.push(script);

    return script;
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
      let index = 0;
      let budget = 1_000_000;

      while (index < this.scripts.length) {
        if (budget-- <= 0) {
          this.events.emit('script-budget', { scripts: this.scripts.length });
          break;
        }

        const script = this.scripts[index];

        if (script.done) {
          index += 1;
          continue;
        }

        if (script.wait.type === 'immediate') {
          this.#advance(script);
          continue;
        }

        index += 1;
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

        if (message !== undefined) this.sendMessage(message.name, message.source);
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
    this.draining = true;

    try {
      const next = script.iterator.next();

      if (next.done === true) {
        script.done = true;
        this.scripts.splice(this.scripts.indexOf(script), 1);

        if (script.parent !== undefined) {
          script.parent.remaining -= 1;

          if (script.parent.remaining <= 0) {
            const parent = script.parent.parent;

            if (parent !== undefined && parent.wait.type === 'parallel') {
              parent.wait = { type: 'immediate' };
            }
          }
        }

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
    } finally {
      this.draining = wasDraining;
    }
  }

  /**
   * Collects the trigger handlers of a plug-in tree.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick that owns the tree.
   * @param {BrickPlugIn} plugin Root node.
   * @returns {void}
   */
  #collectHandlers(brick, plugin) {
    for (const node of plugin.walk()) {
      if (node.type === 'CBrickPlugInTriggerActionWhenHit') {
        this.#addHandler(brick, 'hit', node);
      } else if (node.type === 'CBrickPlugInTriggerActionWhenDestroyed') {
        this.#addHandler(brick, 'destroy', node);
      } else if (node.type === 'CBrickPlugInTriggerActionEveryXSeconds') {
        const interval = Number(node.evaluate('Time To Wait')) || 0;
        const limit = Number(node.raw['Repeat Limit']);

        if (interval > 0) {
          this.timers.push({
            brick,
            action: node.raw.Action,
            interval,
            remaining: interval,
            limit: Number.isFinite(limit) ? limit : undefined,
            fired: 0,
          });
        }
      }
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

    for (const plugin of list) {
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
   * @param {BrickPlugIn} plugin Node to test.
   * @returns {boolean} `true` when the node is a trigger, not a sequence.
   */
  #isHandler(plugin) {
    return [
      'CBrickPlugInTriggerActionWhenHit',
      'CBrickPlugInTriggerActionWhenDestroyed',
      'CBrickPlugInTriggerActionEveryXSeconds',
    ].includes(plugin.type);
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
        const children =
          type === 'CBrickPlugInRandomOrderSequence'
            ? this.random.shuffle(plugin.children)
            : plugin.children;

        do {
          for (const child of children) yield* this.#runPlugin(child, brick);
        } while (plugin.raw['When Done'] === 'Repeat Sequence');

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

      case 'CBrickPlugInWaitXSeconds': {
        const seconds = plugin.waitSeconds;

        if (seconds > 0) yield { type: 'wait', remaining: seconds };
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

      case 'CBrickPlugInWaitForMultipleHits':
        yield {
          type: 'hits',
          count: Math.max(1, Number(plugin.evaluate('Hits To Wait For')) || 1),
        };
        return;

      case 'CBrickPlugInStateMachine': {
        for (const state of plugin.children) {
          const message = String(state.raw['Message To Wait For'] ?? '');
          const sequence = state.raw.Sequence;

          this.#spawn(
            brick,
            (function* (runtime) {
              while (true) {
                yield { type: 'message', name: message };

                if (sequence !== null && typeof sequence === 'object') {
                  yield* runtime.#runPlugin(
                    new BrickPlugIn(/** @type {ReflexiveObject} */ (sequence), brick),
                    brick,
                  );
                }
              }
            })(this),
          );
        }

        return;
      }

      case 'CBrickPlugInHide':
        this.events.emit('brick-visibility', { brick, visible: false, fade: 0 });
        return;

      case 'CBrickPlugInReveal':
        this.events.emit('brick-visibility', { brick, visible: true, fade: 0 });
        return;

      case 'CBrickPlugInHideAndRevealAfterDelay': {
        const seconds = Number(plugin.evaluate('Time To Remain Hidden')) || 0;

        this.events.emit('brick-visibility', { brick, visible: false, fade: 0 });
        if (seconds > 0) yield { type: 'wait', remaining: seconds };
        this.events.emit('brick-visibility', { brick, visible: true, fade: 0 });
        return;
      }

      case 'CBrickPlugInDeleteSelf':
      case 'CBrickPlugInDestroySelf':
        this.destroy(brick);
        return;

      case 'CBrickPlugInDestroySelfIfOffScreen': {
        const { x, y } = brick.position;

        if (x < -200 || y < -200 || x > 1000 || y > 800) this.destroy(brick);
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

        this.events.emit('destroy-bricks', { brick, range, plugin: plugin.raw });
        return;
      }

      case 'CBrickPlugInChangeNeighborsWhenDestroyed':
        this.events.emit('change-neighbors', { brick, plugin: plugin.raw });
        return;

      case 'CBrickPlugInChangeBrick': {
        const style = plugin.raw['Change To Brick Style'];

        if (typeof style === 'string' && style.length > 0) brick.raw['Style Sheet'] = style;
        this.events.emit('change-brick', { brick, plugin: plugin.raw });
        if (Number(plugin.raw['Delete Self When Done'] ?? 0) !== 0) this.destroy(brick);
        return;
      }

      case 'CBrickPlugInCreateBricks':
        this.layout.bricksCreated += Math.max(
          0,
          Number(plugin.evaluate('Number Of Bricks To Create')) || 1,
        );
        this.events.emit('create-bricks', { brick, plugin: plugin.raw });
        return;

      case 'CBrickPlugInDropPowerup':
        this.events.emit('drop-powerup', { brick, plugin: plugin.raw });
        return;

      case 'CBrickPlugInFireProjectile':
      case 'CBrickPlugInGun':
        this.events.emit('projectile', { brick, plugin: plugin.raw });
        return;

      case 'CBrickPlugInStarFish':
        this.events.emit('starfish', { brick, plugin: plugin.raw });
        return;

      case 'CBrickPlugInSpawnFloatingText':
        this.events.emit('floating-text', { brick, plugin: plugin.raw });
        return;

      case 'CBrickPlugInDisplayValue':
      case 'CBrickPlugInParticleSystem':
      case 'CBrickPlugInExpressionTester':
        this.events.emit('plugin', { brick, plugin: plugin.raw });
        return;

      case 'CBrickPlugInTriggerActionWhenHit':
      case 'CBrickPlugInTriggerActionWhenDestroyed':
      case 'CBrickPlugInTriggerActionEveryXSeconds':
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
      case 'CActionPlaySound':
        this.events.emit('sound', {
          sound: action.Sound,
          volume:
            action.Volume === null || typeof action.Volume === 'object'
              ? evaluate(action.Volume, { level: this.layout, brick, variables: brick.variables })
              : action.Volume,
          pitch:
            action.Pitch === null || typeof action.Pitch === 'object'
              ? evaluate(action.Pitch, { level: this.layout, brick, variables: brick.variables })
              : action.Pitch,
          brick,
        });
        return;

      case 'CActionSendMessage': {
        const name = String(action.Message ?? '');

        this.pendingMessages.push({ name, source: brick });
        return;
      }

      case 'CActionBroadcastMessage':
        this.pendingMessages.push({ name: String(action.Message ?? ''), source: brick });
        this.events.emit('broadcast', { action, brick });
        return;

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
        const target = this.layout.find(String(reference?.Name ?? ''));

        target?.setVariable(
          this.#variableName(action, brick),
          evaluateNumber(action.Value, { level: this.layout, brick, variables: brick.variables }),
        );
        return;
      }

      case 'CAdvanceToNextItemInSequence':
        this.events.emit('advance-sequence', { action, brick });
        return;

      default:
        this.events.emit('action', { action, brick });
    }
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
      const ease = Number(plugin.raw['Ease InOut'] ?? 0) !== 0;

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
      const first = position('Point 1');
      const second = position('Point 2');
      const stop = Number(plugin.raw.Stop ?? 0) !== 0;
      const leg = this.#legDuration(plugin, first.distanceTo(second), duration);

      do {
        yield* this.#tween(brick, first, second, leg, false);
        if (stop || this.layout.isDestroyed(brick)) break;
        yield* this.#tween(brick, second, first, leg, false);
      } while (!stop && !this.layout.isDestroyed(brick));

      return;
    }

    if (plugin.type === 'CBrickPlugInMoveAwayFromPointAtConstantSpeed') {
      const avoid = position('Point To Avoid');
      const desired = Math.max(0, Number(plugin.evaluate('Desired Distance')) || 0);
      const maxRaw = plugin.evaluate('Maximum Movement');
      const maxMovement = typeof maxRaw === 'string' ? 0 : Number(maxRaw) || 0;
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
      const stop = Number(plugin.raw.Stop ?? 0) !== 0;

      do {
        for (let index = 1; index < points.length; index += 1) {
          const leg = (points[index - 1].distanceTo(points[index]) / Math.max(0.001, total)) * loop;

          yield* this.#tween(brick, points[index - 1], points[index], leg, false);

          if (this.layout.isDestroyed(brick)) return;
        }

        if (stop) break;
      } while (!this.layout.isDestroyed(brick));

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
      const factor =
        scale !== null && typeof scale === 'object'
          ? Number(/** @type {ReflexiveObject} */ (scale).by ?? 1) || 1
          : 1;
      const flipX = Number(plugin.raw['Flip Movement Horizontally'] ?? 0) !== 0 ? -1 : 1;
      const flipY = Number(plugin.raw['Flip Movement Vertically'] ?? 0) !== 0 ? -1 : 1;
      const step = 1 / 60;

      while (!this.layout.isDestroyed(brick)) {
        const delta = guide.position;
        const dx = (delta.x - guideStart.x) * factor * flipX;
        const dy = (delta.y - guideStart.y) * factor * flipY;

        brick.moveTo(new Vector(start.x + dx, start.y + dy));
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
      const seconds = Math.max(0.001, Number(plugin.evaluate('Seconds Per Rotation')) || 1);
      const direction = plugin.raw.Direcion === 'Counterclockwise' ? -1 : 1;
      const step = 1 / 60;
      let elapsed = 0;

      while (!this.layout.isDestroyed(brick)) {
        elapsed += step;
        const angle = startAngle + direction * ((Math.PI * 2) / seconds) * elapsed;

        brick.moveTo(
          new Vector(center.x + Math.cos(angle) * radius, center.y + Math.sin(angle) * radius),
        );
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
   * @param {boolean} ease Whether to ease in and out.
   * @returns {Generator<ScriptWait, void, void>} Script generator.
   */
  *#tween(brick, from, to, duration, ease) {
    if (duration <= 0) {
      brick.moveTo(to);
      return;
    }

    const step = 1 / 60;
    let elapsed = 0;

    while (elapsed < duration && !this.layout.isDestroyed(brick)) {
      elapsed = Math.min(duration, elapsed + step);
      const linear = elapsed / duration;
      const t = ease ? linear * linear * (3 - 2 * linear) : linear;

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
