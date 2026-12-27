import { hasRegistryKey, listRegistryKeys, readRegistryValue } from '#drm/windows-registry.js';

/**
 * Big Fish Games.
 *
 * The Game Manager keeps one key per game in the registry, and that is the only
 * thing this module trusts. The files next to the executable are read for one
 * purpose — knowing *which* game this is — because a text file in a folder the
 * player owns is a text file the player can delete.
 *
 * ```text
 * HKLM\Software\Big Fish Games\Client                 ← the shop, installed
 * HKLM\Software\Big Fish Games\Persistence\GameDB\F2138T1L1
 *   Activated      = 1
 *   ExecutablePath = C:\Program Files\Ricochet - Infinity\ljgtqlz.exe
 *   Name           = Ricochet: Infinity
 * ```
 *
 * The shop counts as installed when **either** key is there: a manager with an
 * empty game list is still a manager, and deleting the game from it does not
 * uninstall anything.
 *
 * Nothing here runs the game, and nothing here keeps what it reads: see
 * [`windows-registry.js`](../windows-registry.js).
 *
 * @module drm/big-fish-games
 */

/**
 * Files that only the Big Fish Games installer puts in the folder.
 *
 * Used to attribute a folder to this shop for the report, never to decide
 * whether the copy may build: a player who deletes them changes what the build
 * says, not what it does.
 *
 * @type {{ pattern: RegExp; why: string }[]}
 */
const MARKERS = [
  { pattern: /^bfgclient(\.exe)?$/i, why: 'the Game Manager client' },
  { pattern: /^bfg[^/\\]*\.(dat|ini|xml)$/i, why: 'a Game Manager file' },
  { pattern: /\.bfg$/i, why: 'a Big Fish Games launcher' },
];

/**
 * The state file the installer writes next to the game. Read for the product
 * id and for nothing else.
 *
 * @type {string}
 */
const STATE_FILE = 'bfgstate.xml';

/**
 * Machine-wide keys the Game Manager writes under.
 *
 * A 32-bit manager on a 64-bit Windows lands in `WOW6432Node`; a Wine prefix
 * keeps everything under `Software`. Both are the same shop.
 *
 * @type {readonly string[]}
 */
export const MACHINE_KEYS = Object.freeze([
  'HKLM\\Software\\Big Fish Games',
  'HKLM\\Software\\WOW6432Node\\Big Fish Games',
]);

/**
 * Per-user key. Nothing removes it but the player, which is why an uninstall
 * leaves it behind — and why it counts as the shop having been here.
 *
 * @type {string}
 */
export const USER_KEY = 'HKCU\\Software\\Big Fish Games';

/**
 * Every registry root the licence gate reads, in the order it checks them.
 *
 * The Developer CLI snapshots exactly these keys through `@tauri-apps/plugin-shell`
 * so the browser build sees the same registry as the Node one.
 *
 * @type {readonly string[]}
 */
export const REGISTRY_KEYS = Object.freeze([...MACHINE_KEYS, USER_KEY]);

/**
 * Value the manager writes once the game is paid for.
 *
 * @type {string}
 */
const ACTIVATED = 'Activated';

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
 * The name of the folder the game is installed in, lower-cased.
 *
 * @param {import('#drm/installation.js').Installation} installation Folder to inspect.
 * @returns {string} The last segment of the path.
 */
function folderOf(installation) {
  return (installation.dir.split(/[\\/]/).filter(Boolean).pop() ?? '').toLowerCase();
}

/**
 * Reads the product id from `bfgstate.xml`.
 *
 * @param {string | null} text Contents of the state file.
 * @returns {string | null} The product id, when it is well formed.
 */
function productIdOf(text) {
  if (text === null) return null;

  const match = /<productID>\s*([^<]+?)\s*<\/productID>/i.exec(text);
  const product = match === null ? '' : match[1].trim();

  return /^[A-Z0-9-]{4,64}$/i.test(product) ? product : null;
}

/**
 * Stronger folder-only detection used by the browser build.
 *
 * The desktop gate asks the registry, so a folder marker is only a label. The
 * browser has no registry to ask: it must not trust a single `.bfg` file or a
 * folder named "Big Fish Games" either. Require a valid `bfgstate.xml` plus
 * real game data, and report every independent piece of evidence.
 *
 * @param {import('#drm/installation.js').Installation} installation Folder to inspect.
 * @returns {string[]} Evidence that passed the validation.
 */
function detectBrowserInstallation(installation) {
  const state = installation.read(STATE_FILE);
  const product = productIdOf(state);

  if (product === null) return [];

  const evidence = [`${STATE_FILE} (product ${product})`];

  if (installation.isFile('data.dat')) evidence.push('data.dat');
  if (installation.isFile('data2.dat')) evidence.push('data2.dat');
  if (installation.isDirectory('Rounds')) evidence.push('Rounds/');
  if (installation.isFile('activation_info.xml')) evidence.push('activation_info.xml');

  const launchers = installation.find(/\.bfg$/i);
  if (launchers.length > 0) evidence.push(`${launchers[0]} (launcher)`);

  const executables = installation.find(/\.exe$/i);
  if (executables.length > 0) evidence.push(`${executables[0]} (executable)`);

  const hasGameData =
    evidence.includes('data.dat') || evidence.includes('data2.dat') || evidence.includes('Rounds/');

  // A valid state file plus two independent installation markers is the
  // minimum for the browser build; a folder with only a copied marker file is
  // not a Big Fish Games installation.
  if (!hasGameData || evidence.length < 3) return [];

  return evidence;
}

/**
 * Reads the product id the installer wrote next to the game.
 *
 * @param {import('#drm/installation.js').Installation} installation Folder to inspect.
 * @returns {string | null} The product id, when the file is still there.
 */
function productOf(installation) {
  const text = installation.read(STATE_FILE);

  if (text === null) return null;

  const match = /<productID>\s*([^<]+?)\s*<\/productID>/i.exec(text);

  return match === null ? null : match[1].toLowerCase();
}

/**
 * The Big Fish Games build of the game.
 */
export const bigFishGames = {
  id: 'big-fish-games',
  name: 'Big Fish Games',
  store: 'https://www.bigfishgames.com/',

  /**
   * Reads what the Game Manager has on this machine.
   *
   * The shop counts as installed as soon as it left a trace: the client, a
   * game, or the keys an uninstall forgets. Removing the game from the
   * manager uninstalls nothing, uninstalling the manager leaves the per-user
   * key behind, and a machine the shop was ever installed on is a machine the
   * shop was installed on.
   *
   * The game the folder belongs to is picked by product id, then by the folder
   * the manager recorded, and only then by taking the whole database: an
   * installation whose files were removed from the folder still shows up here,
   * which is the whole point of asking the machine first.
   *
   * @param {import('#drm/installation.js').Installation} installation Folder to inspect.
   * @param {import('#drm/index.js').InstallationOptions} [options] Platform overrides.
   * @returns {import('#drm/index.js').ServiceState} What the machine says.
   */
  install(installation, options = {}) {
    const settings = {
      ...options,
      platform: installation.platform,
      prefix: installation.prefix,
    };

    const read = (/** @type {string} */ key, /** @type {string} */ name) =>
      readRegistryValue(key, name, settings);

    // Everything the manager ever wrote, machine-wide and per user.
    const roots = REGISTRY_KEYS.filter((key) => hasRegistryKey(key, settings));

    const games = MACHINE_KEYS.flatMap((root) => {
      const db = `${root}\\Persistence\\GameDB`;

      return listRegistryKeys(db, settings).map((id) => ({
        path: `${db}\\${id}`,
        id,
        executable: read(`${db}\\${id}`, 'ExecutablePath'),
        activated: isOn(read(`${db}\\${id}`, ACTIVATED)),
      }));
    });

    if (roots.length === 0 && games.length === 0) return { installed: false, activated: false };

    const product = productOf(installation);
    const folder = folderOf(installation);
    const own = games.filter(
      (game) =>
        game.id.toLowerCase() === product || (game.executable ?? '').toLowerCase().includes(folder),
    );

    // The folder is a hint, not a permission: when it names nothing the whole
    // database is in scope, so deleting a file cannot make the check smaller.
    const scope = own.length > 0 ? own : games;

    return { installed: true, activated: scope.some((game) => game.activated) };
  },

  /**
   * Tells whether this folder came from the Big Fish Games installer.
   *
   * In the desktop build this only names the shop in the report: the registry
   * decides. The browser build passes `folderOnly`, so it has no registry to
   * ask and uses the stronger folder validation instead.
   *
   * @param {import('#drm/installation.js').Installation} installation Folder to inspect.
   * @param {import('#drm/index.js').InstallationOptions} [options] Detection mode.
   * @returns {string[]} What gave it away, empty when the folder is silent.
   */
  detect(installation, options = {}) {
    if (options.folderOnly === true) return detectBrowserInstallation(installation);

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
};
