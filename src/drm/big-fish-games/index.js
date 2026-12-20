import { readRegistryValue } from '#drm/windows-registry.js';

/**
 * Big Fish Games.
 *
 * The Game Manager installs the same folder for everybody and decides what the
 * player may do from two places:
 *
 * - `bfgstate.xml`, next to the executable, which says **which game** this is
 *   and what the installer was told to do with it;
 * - the per-game key the manager keeps in the registry, which is the only one
 *   of the two a player cannot edit with Notepad.
 *
 * The state file is a plain text file in a folder the player owns, so it is
 * read for the product id and for nothing else: **the purchase is only ever
 * confirmed by the registry**. A copy whose state file claims to be paid for
 * and whose registry entry is missing is a copy that was never paid for.
 *
 * Nothing here runs the game, and nothing here keeps what it reads: see
 * [`windows-registry.js`](../windows-registry.js).
 *
 * @module drm/big-fish-games
 */

/**
 * Files that only the Big Fish Games installer puts in the folder.
 *
 * The list is about *names* on purpose: it has to be readable, and it has to be
 * one line to extend the day a build shows up that is not recognised.
 *
 * @type {{ pattern: RegExp; why: string }[]}
 */
const MARKERS = [
  { pattern: /^bfgclient(\.exe)?$/i, why: 'the Game Manager client' },
  { pattern: /^bfg[^/\\]*\.(dat|ini|xml)$/i, why: 'a Game Manager file' },
  { pattern: /\.bfg$/i, why: 'a Big Fish Games launcher' },
];

/**
 * The state file the installer writes next to the game.
 *
 * @type {string}
 */
const STATE_FILE = 'bfgstate.xml';

/**
 * Where the Game Manager keeps one key per game, under its product id.
 *
 * @type {string}
 */
const GAME_DB = 'Software\\Big Fish Games\\Persistence\\GameDB';

/**
 * Value the manager writes once the game is paid for.
 *
 * @type {string}
 */
const ACTIVATED = 'Activated';

/**
 * Value the manager writes with the same meaning, in the same enum as the state
 * file. Only the "purchased" step means anything on its own, and it is named
 * here so the report can say which one it found instead of a bare number.
 *
 * @type {Readonly<Record<number, string>>}
 */
const STATES = Object.freeze({
  1: 'installed',
  2: 'trial',
  3: 'trial expired',
  4: 'trial',
  5: 'purchased',
});

/**
 * What the installer left on disk, and nothing else.
 *
 * @typedef {object} State
 * @property {string | null} product Product id, when the file names one.
 * @property {number | null} state Step of the installer state machine.
 * @property {string[]} evidence What was found, for the report.
 */

/**
 * Reads the state file the installer leaves next to the game.
 *
 * @param {import('#drm/installation.js').Installation} installation Folder to inspect.
 * @returns {State} What the file says, with `null` for what it does not.
 */
function readState(installation) {
  const text = installation.read(STATE_FILE);

  if (text === null) return { product: null, state: null, evidence: [] };

  const product = /<productID>\s*([^<]+?)\s*<\/productID>/i.exec(text);
  const state = /<state>\s*(\d+)\s*<\/state>/i.exec(text);
  const value = state === null ? null : Number(state[1]);
  const label = value === null ? null : (STATES[value] ?? `state ${value}`);

  return {
    product: product === null ? null : product[1],
    state: value,
    evidence: label === null ? [] : [`${STATE_FILE} (${label})`],
  };
}

/**
 * Whether a registry value means "yes".
 *
 * `reg query` prints a `REG_DWORD` as `0x1` and the `.reg` file of a prefix
 * stores it as `1`, so both spellings are the same answer.
 *
 * @param {string | null} value Value read from the registry.
 * @returns {boolean} `true` when it is set.
 */
function isOn(value) {
  if (value === null) return false;

  const text = value.trim().toLowerCase();

  return text === '1' || text === '0x1' || text === 'true';
}

/**
 * Asks the Game Manager's own record whether this copy was paid for.
 *
 * @param {import('#drm/installation.js').Installation} installation Folder to inspect.
 * @param {string | null} product Product id, when the state file named one.
 * @param {import('#drm/index.js').InstallationOptions} options Platform overrides.
 * @returns {{ activated: boolean; evidence: string[] }} What the registry says.
 */
function checkRegistry(installation, product, options) {
  // The folder is named after the game, which is what the manager used before
  // it started writing the product id down.
  const id = product ?? installation.dir.split(/[\\/]/).filter(Boolean).pop();

  if (id === undefined || id.length === 0) return { activated: false, evidence: [] };

  const path = `HKLM\\${GAME_DB}\\${id}`;
  const read = (/** @type {string} */ name) =>
    readRegistryValue(path, name, {
      ...options,
      platform: installation.platform,
      prefix: installation.prefix,
    });

  if (isOn(read(ACTIVATED))) {
    // The value is discarded here, on purpose: what the report names is the
    // place it came from, never the key itself.
    return { activated: true, evidence: [`${path} (${ACTIVATED})`] };
  }

  return { activated: false, evidence: [] };
}

/**
 * The Big Fish Games build of the game.
 */
export const bigFishGames = {
  id: 'big-fish-games',
  name: 'Big Fish Games',
  store: 'https://www.bigfishgames.com/',

  /**
   * Tells whether this folder came from the Big Fish Games installer.
   *
   * @param {import('#drm/installation.js').Installation} installation Folder to inspect.
   * @returns {string[]} What gave it away, empty when it is not this build.
   */
  detect(installation) {
    /** @type {string[]} */
    const evidence = [];

    for (const { pattern, why } of MARKERS) {
      for (const name of installation.find(pattern)) evidence.push(`${name} (${why})`);
    }

    if (/(^|[\\/])big ?fish( games)?([\\/]|$)/i.test(installation.dir)) {
      evidence.push('the installation lives in a Big Fish Games folder');
    }

    return evidence;
  },

  /**
   * Looks for the proof of purchase.
   *
   * The state file only says which game this is; the registry is what decides.
   * A copy whose state file was edited to say "purchased" is a copy the
   * registry has never heard of, which is the whole point.
   *
   * @param {import('#drm/installation.js').Installation} installation Folder to inspect.
   * @param {import('#drm/index.js').InstallationOptions} [options] Platform overrides.
   * @returns {{ activated: boolean; evidence: string[] }} What was found. The
   *   key itself never leaves this function.
   */
  check(installation, options = {}) {
    const state = readState(installation);
    const registry = checkRegistry(installation, state.product, options);

    if (registry.activated) return registry;

    return { activated: false, evidence: [...state.evidence, ...registry.evidence] };
  },
};
