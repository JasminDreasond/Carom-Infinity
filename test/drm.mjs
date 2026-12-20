#!/usr/bin/env node
/**
 * Exercises the licence gate in `src/drm/`.
 *
 * The gate is the one part of the project that is allowed to say "no" to a
 * build, so it is checked with a shop of its own: the test registers a service
 * that reads one file, and asserts the whole contract — unknown copy, trial,
 * purchase, first match wins — against it. No store is named here and no
 * fixture ships with the project, which is also what keeps the gate honest:
 * what is being tested is the rule, not the shop that happens to be in it.
 *
 * @module test/drm
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assertLicensed, inspectLicense, PLATFORMS, SERVICES } from '../src/drm/index.js';
import { readWineRegistryValue, winePrefixOf } from '../src/drm/wine.js';
import { readRegistryValue } from '../src/drm/windows-registry.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

/** File the fake service looks for. */
const MARKER = 'receipt.txt';

/**
 * A shop that reads one file: `paid` when it says so, a trial otherwise.
 *
 * @type {import('../src/drm/index.js').Service}
 */
const shop = {
  id: 'test-shop',
  name: 'Test Shop',
  store: 'https://example.com',
  detect: (installation) => (installation.has(MARKER) ? [`${MARKER} (marker)`] : []),
  check: (installation) => ({
    activated: installation.read(MARKER) === 'paid',
    evidence: [],
  }),
};

/**
 * A second shop, to prove the first match wins.
 *
 * @type {import('../src/drm/index.js').Service}
 */
const other = { ...shop, id: 'other-shop', name: 'Other Shop' };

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
      'a copy from an unknown shop builds',
      () => {
        const dir = folder(join(root, 'retail'), { 'data.dat': 'x' });
        const report = inspectLicense(dir, { services: [shop] });

        assert(report.detected === false, 'a retail copy was detected as a shop');
        assert(report.activated === true, 'a retail copy was not allowed to build');
        assertLicensed(report);
      },
    ],
    [
      'a folder that does not exist builds',
      () => {
        const report = inspectLicense(join(root, 'nope'), { services: [shop] });

        assert(report.detected === false, 'a missing folder was detected as a shop');
        assertLicensed(report);
      },
    ],
    [
      'a trial does not build',
      () => {
        const dir = folder(join(root, 'trial'), { [MARKER]: 'trial' });
        const report = inspectLicense(dir, { services: [shop] });

        assert(report.detected === true, 'the shop was not detected');
        assert(report.service === shop.id, report.service ?? 'no service');
        assert(report.activated === false, 'a trial was accepted');
        assertThrows(() => assertLicensed(report), 'the trial was allowed to build');
      },
    ],
    [
      'a purchase builds',
      () => {
        const dir = folder(join(root, 'paid'), { [MARKER]: 'paid' });
        const report = inspectLicense(dir, { services: [shop] });

        assert(report.detected === true, 'the shop was not detected');
        assert(report.activated === true, 'a purchase was rejected');
        assertLicensed(report);
      },
    ],
    [
      'the first shop that matches wins',
      () => {
        const dir = folder(join(root, 'both'), { [MARKER]: 'paid' });
        const report = inspectLicense(dir, { services: [other, shop] });

        assert(report.service === other.id, report.service ?? 'no service');
      },
    ],
    [
      'the error names the shop and what was found',
      () => {
        const dir = folder(join(root, 'message'), { [MARKER]: 'trial' });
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
      'the report only carries the documented keys',
      () => {
        const report = inspectLicense(join(root, 'nope'), { services: [shop] });
        const allowed = [
          'detected',
          'service',
          'name',
          'store',
          'activated',
          'detectedBy',
          'evidence',
        ];

        for (const key of Object.keys(report)) {
          assert(allowed.includes(key), `unexpected key "${key}" in the report`);
        }
      },
    ],
    [
      'a platform the project does not ship for is not inspected',
      () => {
        const dir = folder(join(root, 'other-platform'), { [MARKER]: 'trial' });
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

          assert(typeof service.detect === 'function', `${service.id} has no detect()`);
          assert(typeof service.check === 'function', `${service.id} has no check()`);

          const empty = inspectLicense(join(root, 'nope'), { services: [service] });

          assert(empty.detected === false, `${service.id} detects an empty folder`);
        }
      },
    ],
    [
      'a shop can take its verdict from the registry of a prefix',
      () => {
        const prefix = join(root, 'verdict-prefix');

        mkdirSync(join(prefix, 'drive_c'), { recursive: true });
        writeFileSync(
          join(prefix, 'system.reg'),
          [
            'WINE REGISTRY Version 2',
            '',
            '[Software\\\\Vendor\\\\Game] 1',
            '"Activated"=dword:00000001',
            '',
          ].join('\n'),
        );

        const game = join(prefix, 'drive_c', 'game');

        mkdirSync(game, { recursive: true });
        writeFileSync(join(game, MARKER), 'paid');

        // The folder says "paid"; only the registry can confirm it.
        const fromRegistry = {
          ...shop,
          check: (installation) => ({
            activated:
              readRegistryValue('HKLM\\Software\\Vendor\\Game', 'Activated', {
                platform: 'win32',
                prefix: installation.prefix,
              }) === '1',
            evidence: [],
          }),
        };

        assert(inspectLicense(game, { services: [fromRegistry] }).activated === true, 'no verdict');

        const lying = { ...shop, check: () => ({ activated: false, evidence: [] }) };

        assert(inspectLicense(game, { services: [lying] }).activated === false, 'the file decided');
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
