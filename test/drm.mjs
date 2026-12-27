#!/usr/bin/env node
/**
 * Exercises the licence gate in `src/drm/`.
 *
 * The gate is the one part of the project that is allowed to say "no" to a
 * build, so it is checked with a shop of its own: the test registers a service
 * that reads one file, and asserts the whole contract against it. No store is
 * named here and no fixture ships with the project, which is also what keeps
 * the gate honest — what is being tested is the rule, not the shop in it.
 *
 * The shop below models the two halves of the real thing on purpose: `install()`
 * answers from *outside* the game folder (the machine) and `detect()` from
 * inside it (the folder). Most of the cases are about the folder lying.
 *
 * @module test/drm
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assertLicensed, inspectLicense, PLATFORMS, SERVICES } from '../src/drm/index.js';
import {
  hasWineRegistryKey,
  listWineRegistryKeys,
  readWineRegistryValue,
  winePrefixOf,
} from '../src/drm/wine.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

/** File the fake shop looks for inside the game folder. */
const MARKER = 'receipt.txt';

/**
 * The machine, as the fake shop sees it: two flags next to the game folder, so
 * a test can install a shop without touching the folder being inspected.
 *
 * @typedef {object} Machine
 * @property {boolean} [installed] Whether the shop is on the machine.
 * @property {boolean} [activated] Whether it was paid for.
 */

/**
 * A shop that reads the machine from `root` and the folder from `MARKER`.
 *
 * @param {string} root Where the machine flags live.
 * @param {Machine} [machine] What the machine has.
 * @returns {import('../src/drm/index.js').Service} The service.
 */
function shopAt(root, machine = {}) {
  return {
    id: 'test-shop',
    name: 'Test Shop',
    store: 'https://example.com',
    install: () => ({
      installed: machine.installed ?? false,
      activated: machine.activated ?? false,
    }),
    detect: (installation) => (installation.has(MARKER) ? [`${MARKER} (marker)`] : []),
  };
}

/**
 * Asserts a condition.
 *
 * @param {unknown condition Condition to assert.
 * @param {string} message Message to throw.
 * @returns {void}
 */
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Asserts that a function throws.
 *
 * @param {() => void} body Body that must throw.
 * @param {string} message Message to throw when it does not.
 * @returns {void}
 */
function assertThrows(body, message) {
  try {
    body();
  } catch {
    return;
  }

  throw new Error(message);
}

/**
 * Builds a throw-away folder.
 *
 * @param {string} dir Folder to create.
 * @param {Record<string, string>} [files] Files to write inside it.
 * @returns {string} The folder.
 */
function folder(dir, files = {}) {
  mkdirSync(dir, { recursive: true });

  for (const [name, contents] of Object.entries(files)) {
    writeFileSync(join(dir, name), contents);
  }

  return dir;
}

/**
 * The checks, one per case.
 *
 * @param {string} root Sandbox root.
 * @returns {Array<[string, () => void]>} The assertions.
 */
function cases(root) {
  return [
    [
      'a machine with no shop installed builds',
      () => {
        const dir = folder(join(root, 'retail'), { 'data.dat': 'x' });
        const report = inspectLicense(dir, { services: [shopAt(root)] });

        assert(report.detected === false, 'a machine with no shop was detected');
        assert(report.activated === true, 'a retail copy was not allowed to build');
        assertLicensed(report);
      },
    ],
    [
      'a folder that does not exist builds',
      () => {
        const report = inspectLicense(join(root, 'nope'), { services: [shopAt(root)] });

        assert(report.detected === false, 'a missing folder was detected as a shop');
        assertLicensed(report);
      },
    ],
    [
      'a purchase builds',
      () => {
        const shop = shopAt(root, { installed: true, activated: true });
        const dir = folder(join(root, 'paid'), { [MARKER]: 'x' });
        const report = inspectLicense(dir, { services: [shop] });

        assert(report.detected === true, 'the shop was not detected');
        assert(report.activated === true, 'a purchase was rejected');
        assertLicensed(report);
      },
    ],
    [
      'a trial does not build',
      () => {
        const shop = shopAt(root, { installed: true });
        const dir = folder(join(root, 'trial'), { [MARKER]: 'x' });
        const report = inspectLicense(dir, { services: [shop] });

        assert(report.detected === true, 'the shop was not detected');
        assert(report.activated === false, 'a trial was accepted');
        assertThrows(() => assertLicensed(report), 'the trial was allowed to build');
      },
    ],
    [
      'a trial with the markers deleted still does not build',
      () => {
        // The whole point of asking the machine first: the folder is silent,
        // and the copy is still refused.
        const shop = shopAt(root, { installed: true });
        const dir = folder(join(root, 'hidden'), { 'data.dat': 'x' });
        const report = inspectLicense(dir, { services: [shop] });

        assert(report.detected === true, 'the machine was not asked');
        assert(report.detectedBy.length === 0, 'the folder is not supposed to have markers');
        assert(report.activated === false, 'hiding the markers was enough to build');
      },
    ],
    [
      'a shop that was uninstalled still counts as installed',
      () => {
        // The machine remembers the shop even when the game is gone: an
        // uninstall that leaves a key behind is not a machine without the
        // shop, and the folder being silent must not be a way out.
        let installed = true;
        const shop = {
          ...shopAt(root),
          install: () => ({ installed, activated: false }),
        };
        const dir = folder(join(root, 'uninstalled'), { 'data.dat': 'x' });

        assert(inspectLicense(dir, { services: [shop] }).activated === false, 'not blocked');

        installed = false;

        assert(inspectLicense(dir, { services: [shop] }).activated === true, 'blocked forever');
      },
    ],
    [
      'one purchase is enough when two shops are installed',
      () => {
        const dir = folder(join(root, 'two-shops'), { [MARKER]: 'x' });
        const report = inspectLicense(dir, {
          services: [
            shopAt(root, { installed: true }),
            { ...shopAt(root, { installed: true, activated: true }), id: 'other-shop' },
          ],
        });

        assert(report.activated === true, 'a second shop was not enough');
      },
    ],
    [
      'folder-only mode never asks the machine',
      () => {
        let asked = false;
        const shop = {
          ...shopAt(root, { installed: true }),
          install: () => {
            asked = true;
            return { installed: true, activated: false };
          },
        };
        const dir = folder(join(root, 'folder-only'), { [MARKER]: 'x' });
        const report = inspectLicense(dir, { folderOnly: true, services: [shop] });

        assert(!asked, 'install() was called in folder-only mode');
        assert(report.detected === true, 'the folder was not inspected');
        assert(report.activated === true, 'folder-only mode blocked the build');
        assert(report.detectedBy.length > 0, 'the folder evidence was lost');
      },
    ],
    [
      'folder-only mode allows a clean folder',
      () => {
        const shop = shopAt(root, { installed: true, activated: false });
        const dir = folder(join(root, 'folder-only-clean'), { 'data.dat': 'x' });
        const report = inspectLicense(dir, { folderOnly: true, services: [shop] });

        assert(report.detected === false, 'a clean folder was detected as a shop');
        assert(report.activated === true, 'a clean folder was blocked');
      },
    ],
    [
      'browser mode requires a complete Big Fish Games folder',
      () => {
        const dir = folder(join(root, 'bfg-browser-ok'), {
          'bfgstate.xml':
            '<state><name>Ricochet: Infinity</name><productID>F2138T1L1</productID></state>',
          'data.dat': 'game',
          'LaunchGame.bfg': 'launcher',
        });
        mkdirSync(join(dir, 'Rounds'), { recursive: true });

        const report = inspectLicense(dir, { folderOnly: true });

        assert(report.detected === true, 'a complete Big Fish folder was not detected');
        assert(report.service === 'big-fish-games', String(report.service));
        assert(report.activated === true, 'the browser folder was blocked');
        assert(
          report.detectedBy.some((entry) => entry.includes('bfgstate.xml')),
          'the state file evidence is missing',
        );
      },
    ],
    [
      'browser mode rejects a lone Big Fish marker',
      () => {
        const dir = folder(join(root, 'bfg-browser-fake'), {
          'LaunchGame.bfg': 'not a game',
          'bfgstate.xml': '<state><productID>F2138T1L1</productID></state>',
        });
        const report = inspectLicense(dir, { folderOnly: true });

        assert(report.detected === false, 'a folder with no game data was accepted');
        assert(report.activated === true, 'a non-installation was blocked');
      },
    ],
    [
      'browser mode rejects a folder name with no Big Fish state',
      () => {
        const dir = folder(join(root, 'Big Fish Games', 'Ricochet Infinity'), {
          'data.dat': 'game',
          'LaunchGame.bfg': 'launcher',
        });
        mkdirSync(join(dir, 'Rounds'), { recursive: true });

        const report = inspectLicense(dir, { folderOnly: true });

        assert(report.detected === false, 'the path alone was accepted as evidence');
      },
    ],
    [
      'the folder names the shop, and only the shop',
      () => {
        const silent = shopAt(root, { installed: true, activated: true });
        const named = { ...silent, id: 'other-shop', name: 'Other Shop' };
        const dir = folder(join(root, 'attributed'), { [MARKER]: 'x' });

        // Both shops are installed and paid for; the folder says nothing, so
        // the first one answers and the report still allows the build.
        const report = inspectLicense(dir, { services: [silent, named] });

        assert(report.service === 'test-shop', report.service ?? 'no service');
        assert(report.detectedBy.length > 0, 'the folder was not read');
        assert(report.activated === true, 'a purchase was rejected');
      },
    ],
    [
      'the error names the shop and what was found',
      () => {
        const shop = shopAt(root, { installed: true });
        const dir = folder(join(root, 'message'), { [MARKER]: 'x' });
        const report = inspectLicense(dir, { services: [shop] });

        try {
          assertLicensed(report);
        } catch (error) {
          const message = error instanceof Error ? error.message : '';

          assert(message.includes(shop.name), 'the error does not name the shop');
          assert(message.includes(shop.store), 'the error does not say where to buy it');

          return;
        }

        throw new Error('the trial was allowed to build');
      },
    ],
    [
      'the report explains every step it took',
      () => {
        const shop = shopAt(root, { installed: true });
        const dir = folder(join(root, 'steps'), { [MARKER]: 'x' });
        const report = inspectLicense(dir, { services: [shop] });
        const statuses = report.steps.map((step) => step.status);

        assert(report.steps.length > 0, 'no steps');
        assert(statuses.includes('fail'), 'the failure is not in the steps');
        assert(
          report.steps.some((step) => step.message.includes(shop.name)),
          'the shop is not named',
        );
        assert(
          report.steps.every((step) => typeof step.message === 'string' && step.message.length > 0),
          'a step without a message',
        );

        const clean = inspectLicense(join(root, 'nope'), { services: [shopAt(root)] });

        assert(clean.steps.length > 0, 'a build with nothing to check has no steps');
        assert(!clean.steps.some((step) => step.status === 'fail'), 'a clean build has a failure');
      },
    ],
    [
      'the steps never say how the check works',
      () => {
        const shop = shopAt(root, { installed: true });
        const dir = folder(join(root, 'quiet'), { [MARKER]: 'x' });
        const report = inspectLicense(dir, { services: [shop] });

        // A step names the shop and what it concluded. The moment it names a
        // key, a path or a file, the log became a map of the check.
        for (const { message } of report.steps) {
          for (const leak of ['HKLM', 'HKCU', 'HKEY', '\\\\', '/', '.reg', '.xml']) {
            assert(!message.includes(leak), `"${message}" gives the check away`);
          }
        }
      },
    ],
    [
      'the report only carries the documented keys',
      () => {
        const report = inspectLicense(join(root, 'nope'), { services: [shopAt(root)] });
        const allowed = [
          'detected',
          'service',
          'name',
          'store',
          'activated',
          'detectedBy',
          'steps',
        ];

        for (const key of Object.keys(report)) {
          assert(allowed.includes(key), `unexpected key "${key}" in the report`);
        }
      },
    ],
    [
      'a platform the project does not ship for is not inspected',
      () => {
        const shop = shopAt(root, { installed: true });
        const dir = folder(join(root, 'other-platform'), { [MARKER]: 'x' });
        const report = inspectLicense(dir, { platform: 'aix', services: [shop] });

        assert(report.detected === false, 'an unsupported platform was inspected');
        assert(PLATFORMS.includes('win32'), 'Windows is not a supported platform');
        assert(PLATFORMS.includes('linux'), 'Linux is not a supported platform');
      },
    ],
    [
      'every shipped shop is a complete service',
      () => {
        for (const service of SERVICES) {
          for (const key of ['id', 'name', 'store']) {
            assert(typeof service[key] === 'string' && service[key].length > 0, `${key} missing`);
          }

          assert(typeof service.install === 'function', `${service.id} has no install()`);
          assert(typeof service.detect === 'function', `${service.id} has no detect()`);

          const empty = inspectLicense(join(root, 'nope'), { services: [service] });

          assert(empty.detected === false, `${service.id} detects an empty folder`);
        }
      },
    ],
    [
      'a Windows path outside a prefix has no prefix',
      () => {
        assert(winePrefixOf('/opt/game', {}) === null, 'invented a prefix');
        assert(
          winePrefixOf('/home/me/.wine/drive_c/game', {}) === '/home/me/.wine',
          'did not find the prefix',
        );
        assert(
          winePrefixOf('/opt/game', { WINEPREFIX: '/tmp/p' }) === '/tmp/p',
          'ignored WINEPREFIX',
        );
      },
    ],
    [
      'a registry inside a Wine prefix is read from the prefix',
      () => {
        const prefix = join(root, 'wine-prefix');

        mkdirSync(prefix, { recursive: true });
        writeFileSync(
          join(prefix, 'user.reg'),
          [
            'WINE REGISTRY Version 2',
            ';; All keys relative to \\\\User\\\\S-1-5-21',
            '',
            '[Software\\\\Vendor\\\\Game] 1694842627',
            '#time=1d9e85fd509c5ba',
            '"License"="ABC-123"',
            '"Enabled"=dword:00000001',
            '',
          ].join('\n'),
        );

        const key = 'HKCU\\Software\\Vendor\\Game';

        assert(readWineRegistryValue(prefix, key, 'License') === 'ABC-123', 'string value');
        assert(readWineRegistryValue(prefix, key, 'Enabled') === '1', 'dword value');
        assert(readWineRegistryValue(prefix, key, 'Missing') === null, 'invented a value');
        assert(readWineRegistryValue(prefix, 'HKCU\\Nope', 'X') === null, 'invented a key');

        // The two questions the gate asks about a machine: is the shop here,
        // and which games does it know about.
        assert(hasWineRegistryKey(prefix, key), 'a key that is there is missing');
        assert(hasWineRegistryKey(prefix, 'HKCU\\Software\\Vendor'), 'a parent key is missing');
        assert(!hasWineRegistryKey(prefix, 'HKCU\\Software\\Nope'), 'invented a key');

        assert(
          listWineRegistryKeys(prefix, 'HKCU\\Software\\Vendor').join() === 'game',
          'wrong sub-keys',
        );
        assert(listWineRegistryKeys(prefix, 'HKCU\\Nope').length === 0, 'invented sub-keys');
      },
    ],
  ];
}

export async function run() {
  const started = performance.now();
  printSection('drm', 'licence gate for the shops that sold the game');

  const root = tempDir('carom-drm-');
  let passed = 0;
  let failed = 0;

  for (const [name, body] of cases(root)) {
    try {
      body();
      passed += 1;
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  ${c.red(glyph.fail)} ${c.red(`${name}: ${message}`)}`);
    }
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'drm', passed, failed, elapsed };
}

// Allow running this file directly (`node test/drm.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
