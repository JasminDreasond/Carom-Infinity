import { Installation } from '#drm/installation.js';
import { bigFishGames } from '#drm/big-fish-games/index.js';

/**
 * The licence check the build runs before it touches a single file.
 *
 * Ricochet Infinity is not sold by its own studio anymore: the official Reflexive
 * channels are gone, and this project treats the game as abandonware. The goal
 * here is **not** to police the player. It is the opposite. The shops that still
 * ship the game keep a try-before-you-buy build behind the same download, and a
 * trial is not a copy of the game — it is the first hour of it. A dump made from
 * one is a dump of a demo, and "the trial is free" is not a good reason for the
 * project to become a mirror of it.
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
 * @property {boolean} [folderOnly] Only inspect the game folder. Used by the
 *   browser build, which cannot read the machine's registry or home folder.
 * @property {readonly Service[]} [services] Shops to ask, in order. Defaults to
 *   {@link SERVICES}; the tests use it to describe a shop of their own.
 */

/**
 * What one shop has on this machine.
 *
 * @typedef {object} ServiceState
 * @property {boolean} installed Whether the shop is on this machine at all.
 * @property {boolean} activated Whether a copy that belongs here was paid for.
 */

/**
 * What one service knows about a copy.
 *
 * A service answers one question — was this copy paid for? — and the four
 * limits in [`README.md`](./README.md#the-four-limits) are part of the
 * contract, not a suggestion:
 *
 * 1. a licence check, and nothing else;
 * 2. only after {@link ServiceState.installed} says the shop is on the machine;
 * 3. only the licence that shop issued;
 * 4. only against that shop's own official API.
 *
 * @typedef {object} Service
 * @property {string} id Folder name under `src/drm/`.
 * @property {string} name Name of the shop, for the report.
 * @property {string} store Where the player can buy it.
 * @property {(installation: Installation, options: InstallationOptions) => ServiceState} install
 *   What the machine has installed, read from outside the game folder. This is
 *   the only place a folder may reach the network, and only once it has
 *   something to validate.
 * @property {(installation: Installation, options?: InstallationOptions) => string[]} detect
 *   What makes this folder recognisable, empty when the folder is silent. Reads
 *   the folder and nothing else. `options.folderOnly` is set by the browser
 *   build, which cannot inspect the machine.
 */

/**
 * One line of the check, in the order it happened.
 *
 * The build prints these, and only these: enough to see that the check ran and
 * what it concluded, and nothing about how it got there. A message that names
 * the file it looked for is a map of the check, and the check is not a hint
 * anyone gets for free.
 *
 * @typedef {object} LicenseStep
 * @property {'pass' | 'fail' | 'skip' | 'info'} status What the step found.
 * @property {string} message What was checked, in the player's terms.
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
 * @property {LicenseStep[]} steps What was checked, for the build to print.
 */

/**
 * The report for a copy nothing here has an opinion about.
 *
 * @param {LicenseStep[]} steps What was checked.
 * @returns {LicenseReport} A report that always allows the build.
 */
function unknown(steps) {
  return {
    detected: false,
    service: null,
    name: null,
    store: null,
    activated: true,
    detectedBy: [],
    steps,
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

  /** @type {LicenseStep[]} */
  const steps = [];
  const step = (/** @type {LicenseStep['status']} */ status, /** @type {string} */ message) => {
    steps.push({ status, message });
  };

  // The browser has no way to inspect the machine, so the only evidence
  // available is the selected game folder itself. Never ask a service to read
  // the registry, the home directory or a Wine prefix in this mode.
  if (options.folderOnly === true) {
    step('info', 'scope folder');

    const detected = (options.services ?? SERVICES)
      .map((service) => ({
        service,
        detectedBy: service.detect(installation, { ...options, folderOnly: true }),
      }))
      .filter(({ detectedBy }) => detectedBy.length > 0);

    if (detected.length === 0) {
      step('skip', 'nothing to check');

      return unknown(steps);
    }

    const owner = detected[0];

    step('pass', `${owner.service.name}: detected in the game folder`);
    step('pass', 'build allowed');

    return {
      detected: true,
      service: owner.service.id,
      name: owner.service.name,
      store: owner.service.store,
      activated: true,
      detectedBy: owner.detectedBy,
      steps,
    };
  }

  step('info', `platform ${installation.platform}`);

  if (!PLATFORMS.includes(installation.platform)) {
    step('skip', 'not a platform this project ships for');

    return unknown(steps);
  }

  // 1. What is installed on this machine? The answer comes from outside the
  //    game folder, so hiding a file cannot change it.
  const machines = (options.services ?? SERVICES)
    .map((service) => ({ service, state: service.install(installation, options) }))
    .filter(({ service, state }) => {
      step(
        state.installed ? 'pass' : 'skip',
        `${service.name}: ${state.installed ? 'installed' : 'not installed'}`,
      );

      if (!state.installed) return false;

      step(
        state.activated ? 'pass' : 'fail',
        `${service.name}: ${state.activated ? 'activated' : 'not activated'}`,
      );

      return true;
    });

  // 2. No shop on this machine: there is nothing to check.
  if (machines.length === 0) {
    step('skip', 'nothing to check');

    return unknown(steps);
  }

  // 3. Which one does the folder belong to? This is a label for the report:
  //    an empty answer means the folder is silent, not that the copy is fine.
  const owners = machines.map(({ service }) => ({
    service,
    detectedBy: service.detect(installation),
  }));
  const owner = owners.find(({ detectedBy }) => detectedBy.length > 0) ?? owners[0];

  // 4. One purchase is enough, and one shop installed without it is not.
  const activated = machines.some(({ state }) => state.activated);

  step(activated ? 'pass' : 'fail', activated ? 'build allowed' : 'build refused');

  return {
    detected: true,
    service: owner.service.id,
    name: owner.service.name,
    store: owner.service.store,
    activated,
    detectedBy: owner.detectedBy,
    steps,
  };
}

/**
 * Refuses to go on when the copy has to be activated and is not.
 *
 * The message says what is wrong and what to do about it, and nothing else: a
 * report that names the file it missed is a map of the check.
 *
 * @param {LicenseReport} report Result of {@link inspectLicense}.
 * @returns {void}
 * @throws {Error} When a recognised shop is installed and nothing was bought.
 */
export function assertLicensed(report) {
  if (!report.detected || report.activated) return;

  const store = report.store === null ? '' : ` (${report.store})`;

  throw new Error(
    `assertLicensed: this ${report.name} copy is not activated.\n` +
      `  Carom Infinity only dumps a copy that was paid for. Activate the game ` +
      `with ${report.name}${store} and run the build again.`,
  );
}

export { Installation } from '#drm/installation.js';
export { REGISTRY_KEYS } from '#drm/big-fish-games/index.js';
