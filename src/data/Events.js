/**
 * What happens while the round is played.
 *
 * The bricks talk to each other through a tiny message bus: a `CActionSendMessage`
 * names a brick and a string, the engine delivers it, and whatever was waiting
 * for that string wakes up. The game has one `C*Message` class per kind of
 * event, and this module is the bus plus the queue of the events that are not
 * addressed to anyone in particular.
 *
 * ```js
 * const events = new Events();
 *
 * events.on('brick-destroyed', (brick) => console.log(brick.name));
 * events.emit('brick-destroyed', brick);
 * ```
 *
 * @module game/Events
 */

/**
 * The events the engine raises on its own.
 *
 * A level can listen to any of them with a `CBrickPlugInWaitForMessage` node
 * whose message is the name below, which is why they are part of the level
 * contract and not an implementation detail.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const GAME_EVENTS = Object.freeze({
  /** The player lost the ball. */
  BallLost: 'Ball Lost',
  /** Every ball is gone and the player has a life left. */
  BallReset: 'Ball Reset',
  /** A brick was destroyed, by the ball or by a script. */
  BrickDestroyed: 'Brick Destroyed',
  /** A brick was hit but survived. */
  BrickHit: 'Brick Hit',
  /** The player picked a power-up up. */
  PowerUpCollected: 'Power Up Collected',
  /** The round started. */
  RoundStarted: 'Round Started',
  /** The last required brick was destroyed. */
  RoundCleared: 'Round Cleared',
  /** The player lost their last life. */
  GameOver: 'Game Over',
});

/**
 * A message bus, plus the queue of the events that already fired.
 *
 * The queue exists so a level can be replayed: {@link Events#drain} hands the
 * events of a run to a test, and {@link Events#replay} feeds them back.
 */
export class Events {
  /**
   * @param {object} [options] Bus options.
   * @param {number} [options.limit] How many events to remember.
   */
  constructor(options = {}) {
    /** Listeners, keyed by event name. */
    /** @type {Map<string, Set<(payload?: unknown) => void>>} */
    this.listeners = new Map();
    /** Events that already fired, oldest first.
     *
     * @type {Array<{ name: string, payload: unknown }>}
     */
    this.history = [];
    /** How many events to remember. */
    this.limit = options.limit ?? 1000;
  }

  /**
   * Registers a listener.
   *
   * @param {string} name Event to listen to.
   * @param {(payload?: unknown) => void} listener Callback.
   * @returns {() => void} A function that removes the listener.
   */
  on(name, listener) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name)?.add(listener);

    return () => this.off(name, listener);
  }

  /**
   * Registers a listener that fires once.
   *
   * @param {string} name Event to listen to.
   * @param {(payload?: unknown) => void} listener Callback.
   * @returns {() => void} A function that removes the listener.
   */
  once(name, listener) {
    const off = this.on(name, (payload) => {
      off();
      listener(payload);
    });

    return off;
  }

  /**
   * Removes a listener.
   *
   * @param {string} name Event the listener is attached to.
   * @param {(payload?: unknown) => void} listener Callback to remove.
   * @returns {void}
   */
  off(name, listener) {
    this.listeners.get(name)?.delete(listener);
  }

  /**
   * Raises an event.
   *
   * @param {string} name Event to raise.
   * @param {unknown} [payload] Anything the listener needs.
   * @returns {number} How many listeners ran.
   */
  emit(name, payload) {
    this.history.push({ name, payload });

    if (this.history.length > this.limit) this.history.shift();

    let called = 0;

    for (const listener of this.listeners.get(name) ?? []) {
      listener(payload);
      called += 1;
    }

    return called;
  }

  /**
   * Returns the events that fired, oldest first.
   *
   * @param {string} [name] Only return the events with this name.
   * @returns {Array<{ name: string; payload: unknown }>} The events.
   */
  drain(name) {
    if (name === undefined) return [...this.history];

    return this.history.filter((event) => event.name === name);
  }

  /**
   * Raises a list of events again, in order.
   *
   * @param {Array<{ name: string; payload?: unknown }>} events Events to replay.
   * @returns {number} How many events were raised.
   */
  replay(events) {
    for (const event of events) this.emit(event.name, event.payload);

    return events.length;
  }

  /**
   * Forgets every listener and every event.
   *
   * @returns {void}
   */
  clear() {
    this.listeners.clear();
    this.history = [];
  }
}
