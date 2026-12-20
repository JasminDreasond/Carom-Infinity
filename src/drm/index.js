import { Installation } from '#drm/installation.js';
import { bigFishGames } from '#drm/big-fish-games/index.js';

/**
 * The licence check the build runs before it touches a single file.
 *
 * Ricochet Infinity is not sold anymore, and this project treats it as
 * abandonware: the goal here is **not** to police the player. It is the
 * opposite. The shops that still ship the game keep a try-before-you-buy build
 * behind the same download, and a trial is not a copy of the game — it is the
 * first hour of it. A dump made from one is a dump of a demo, and "the trial is
 * free" is not a good reason for the project to become a mirror of it.
 *
 * The order below is the whole design, and it is the opposite of the obvious
 * one:
 *
 * 1. **Ask the machine what it has installed.** The answer comes from outside
 *    the game folder, so deleting a file cannot change it.
 * 2. **A machine with a shop installed and nothing bought is refused**, even
 *    when the folder looks like it belongs to nobody. That is the case a
 *    folder-first check gets wrong: hide the markers and you are a stranger.
 * 3. **Only then look at the folder**, to say *which* shop the copy came from.
 *    That is a label on the report, never the decision.
 *
 * Every other distribution — the retail CD, a folder a player assembled
 * themselves, a machine with no shop installed at all — is not detected by
 * anything here and builds without a question.
 *
 * The rules, in the order they matter:
 *
 * 1. **Nothing is ever executed.** No file in the game folder is run, loaded or
 *    inspected as code; the check is `readdir`, `stat` and `readFile`.
 * 2. **Nothing is ever stored.** A key is read, compared and dropped. It is not
 *    logged, not hashed into a file, not sent anywhere.
 * 3. **A doubt is not a pass.** Anything that is not positive evidence of a
 *    purchase leaves the copy unactivated, and the build says why.
 *
 * Adding a shop is a folder in `src/drm/<service-name>/` exporting an object
 * shaped like {@link Service}, plus one line in {@link SERVICES}. Read
 * [`README.md`](./README.md) before writing one: the folder is not open to new
 * shops.
 *
 * @module drm
 */

/**
 * Options every service and {@link inspectLicense} accept.
 *
 * They exist so a test can describe a machine that is not this one.
 *
 * @typedef {object} InstallationOptions
 * @property {NodeJS.Platform | string} [platform] Platform to answer for.
 * @property {NodeJS.ProcessEnv} [env] Environment of the player.
 * @property {string} [home] Home directory of the player.
 * @property {string | null} [prefix] Wine prefix to read the registry from.
 * @property {typeof import('node:child_process').execFileSync} [run] Registry reader.
 * @property {readonly Service[]} [services] Shops to ask, in order. Defaults to
 *   {@link SERVICES}; the tests use it to describe a shop of their own.
 */

/**
 * What one shop has on this machine.
 *
 * @typedef {object} ServiceState
 * @property {boolean} installed Whether the shop is on this machine at all.
 * @property {boolean} activated Whether a copy that belongs here was paid for.
 * @property {string[]} evidence What was found, for the report.
 */

/**
 * What one service knows about a copy.
 *
 * @typedef {object} Service
 * @property {string} id Folder name under `src/drm/`.
 * @property {string} name Name of the shop, for the report.
 * @property {string} store Where the player can buy it.
 * @property {(installation: Installation, options: InstallationOptions) => ServiceState} install
 *   What the machine has installed, read from outside the game folder.
 * @property {(installation: Installation) => string[]} detect
 *   What makes this folder recognisable, empty when the folder is silent.
 */

/**
 * The shops this build knows how to recognise.
 *
 * @type {readonly Service[]}
 */
export const SERVICES = Object.freeze([bigFishGames]);

/**
 * Platforms this gate knows how to read.
 *
 * A shop is a folder plus, at most, a registry, and those are the two shapes
 * below: `reg query` on Windows, a Wine prefix everywhere else. Anywhere else
 * is a platform this project does not ship for, so there is nothing to gate.
 *
 * @type {readonly string[]}
 */
export const PLATFORMS = Object.freeze(['win32', 'linux']);

/**
 * The result of {@link inspectLicense}.
 *
 * @typedef {object} LicenseReport
 * @property {boolean} detected Whether a known shop is installed on this machine.
 * @property {string | null} service Service id, `null` when none matched.
 * @property {string | null} name Name of the shop, `null` when none matched.
 * @property {string | null} store Where to buy it, `null` when none matched.
 * @property {boolean} activated Whether the copy may be dumped.
 * @property {string[]} detectedBy What in the folder gave the shop away.
 * @property {string[]} evidence What the machine says. Never a key.
 */

/**
 * The report for a copy nothing here has an opinion about.
 *
 * @returns {LicenseReport} A report that always allows the build.
 */
function unknown() {
  return {
    detected: false,
    service: null,
    name: null,
    store: null,
    activated: true,
    detectedBy: [],
    evidence: [],
  };
}

/**
 * Works out whether the copy on this machine was paid for.
 *
 * @param {string} gameDir Folder the build reads the game from.
 * @param {InstallationOptions} [options] Platform overrides, for the tests.
 * @returns {LicenseReport} What was found.
 */
export function inspectLicense(gameDir, options = {}) {
  const installation = new Installation(gameDir, options);

  if (!PLATFORMS.includes(installation.platform)) return unknown();

  // 1. What is installed on this machine? The answer comes from outside the
  //    game folder, so hiding a file cannot change it.
  const machines = (options.services ?? SERVICES)
    .map((service) => ({ service, state: service.install(installation, options) }))
    .filter(({ state }) => state.installed);

  // 2. No shop on this machine: there is nothing to check.
  if (machines.length === 0) return unknown();

  // 3. Which one does the folder belong to? This is a label for the report:
  //    an empty answer means the folder is silent, not that the copy is fine.
  const owners = machines.map(({ service }) => ({
    service,
    detectedBy: service.detect(installation),
  }));
  const owner = owners.find(({ detectedBy }) => detectedBy.length > 0) ?? owners[0];

  // 4. One purchase is enough, and one shop installed without it is not.
  return {
    detected: true,
    service: owner.service.id,
    name: owner.service.name,
    store: owner.service.store,
    activated: machines.some(({ state }) => state.activated),
    detectedBy: owner.detectedBy,
    evidence: machines.flatMap(({ state }) => state.evidence),
  };
}

/**
 * Refuses to go on when the copy has to be activated and is not.
 *
 * @param {LicenseReport} report Result of {@link inspectLicense}.
 * @returns {void}
 * @throws {Error} When a recognised shop is installed and nothing was bought.
 */
export function assertLicensed(report) {
  if (!report.detected || report.activated) return;

  const store = report.store === null ? '' : ` (${report.store})`;
  const evidence = report.evidence.length === 0 ? '' : `\n  Found: ${report.evidence.join(', ')}.`;

  throw new Error(
    `assertLicensed: this ${report.name} copy is not activated.${evidence}\n` +
      `  Carom Infinity only dumps a copy that was paid for: activate the game with ` +
      `${report.name}${store} and run the build again.`,
  );
}

export { Installation } from '#drm/installation.js';
