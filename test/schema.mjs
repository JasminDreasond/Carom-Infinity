#!/usr/bin/env node
/**
 * Exercises the runtime schema and the decode/encode gateway.
 *
 * `src/types/` is checked by `tsc`, but `resolveJsonModule` widens every JSON
 * string literal to `string`, so the union of `__class__` values, the
 * `Item Count` of a list and the arity of a `Brick Position` all slip through
 * the type checker. `src/builders/utils/schema.js` is what closes that gap, and
 * this module is what keeps *it* honest:
 *
 * 1. **The vocabulary** — no class is declared twice, and every table is
 *    reachable from {@link LEVEL_CLASSES}.
 * 2. **The validator** — every rule fires on the corruption it describes and
 *    stays quiet on the real thing.
 * 3. **The gateway** — `decodeDocument`/`encodeDocument` refuse an invalid
 *    document, and no builder is allowed to reach for the parser directly.
 *
 * Everything runs in memory, so the check works without a game installation.
 *
 * @module test/schema
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ACTION_CLASSES,
  BRICK_CLASSES,
  BRICK_STYLE_CLASSES,
  EXPRESSION_CLASSES,
  LEVEL_CLASSES,
  PLUGIN_CLASSES,
  SUPPORT_CLASSES,
  assertDocument,
  levelKindOf,
  validateDocument,
} from '../src/builders/utils/schema.js';
import { decodeDocument, encodeDocument } from '../src/builders/utils/document.js';
import { coerceTree } from '../src/builders/utils/coerce.js';
import { parseReflexiveObjectText } from '../src/builders/utils/reflexive.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';

/**
 * Builds the smallest valid level pack.
 *
 * @param {Record<string, any>} [round] Fields merged into the round.
 * @returns {Record<string, any>} A level pack.
 */
function pack(round = {}) {
  return {
    __class__: 'CRoundSetUserMade',
    'Round List': {
      __class__: 'Array',
      Round: { __class__: 'CBrickLayout', 'Display Name': 'Test', ...round },
    },
  };
}

/**
 * Builds the smallest valid brick.
 *
 * @param {Record<string, any>} [extra] Fields merged into the brick.
 * @returns {Record<string, any>} A brick.
 */
function brick(extra = {}) {
  return { __class__: 'CBrickNormal', 'Brick Position': [1, 2], 'Style Sheet': 'x', ...extra };
}

/**
 * Runs `fn` and returns what it threw.
 *
 * @param {() => unknown} fn Function to run.
 * @returns {any} The error, or `null`.
 */
function caught(fn) {
  try {
    fn();
    return null;
  } catch (error) {
    return error;
  }
}

/**
 * Asserts the vocabulary tables are self-consistent.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function vocabularyAssertions() {
  return [
    [
      'no class is declared twice',
      () => {
        const all = [
          ...BRICK_CLASSES,
          ...BRICK_STYLE_CLASSES,
          ...PLUGIN_CLASSES,
          ...EXPRESSION_CLASSES,
          ...ACTION_CLASSES,
          ...SUPPORT_CLASSES,
        ];

        if (new Set(all).size !== all.length) throw new Error('a class is declared in two tables');
      },
    ],
    [
      'every table is reachable from LEVEL_CLASSES',
      () => {
        for (const name of [...BRICK_CLASSES, ...PLUGIN_CLASSES, ...EXPRESSION_CLASSES]) {
          if (!LEVEL_CLASSES.has(name)) throw new Error(`${name} is missing from LEVEL_CLASSES`);
        }

        if (!LEVEL_CLASSES.has('Array')) throw new Error('LEVEL_CLASSES has no "Array"');
      },
    ],
    [
      'the level classes are in the vocabulary',
      () => {
        const expected = [
          'CBrickSplitN',
          'CBrickPlugAcid',
          'CBrickPlugInParticleSystem',
          'CBrickPlugInSpeedUp',
          'CExpressionAsRomanNumerals',
          'CExpressionNumber',
          'CExpressionPlayerIsRecalling',
          'CExpressionTimmedBallBouncedOffShip',
          'CFrameSelectorFromSequence',
          'CNonAnimatedFrameSelector',
        ];

        for (const name of expected) {
          if (!LEVEL_CLASSES.has(name)) throw new Error(`${name} is missing from LEVEL_CLASSES`);
        }
      },
    ],
    [
      'levelKindOf reads the root class',
      () => {
        const cases = [
          [{ __class__: 'CRoundSetUserMade' }, 'levelPack'],
          [{ __class__: 'CBrickLayout' }, 'levelRound'],
          [{ __class__: 'CQuest' }, 'quest'],
          [{ __class__: 'CTutorial' }, 'tutorial'],
          [{ __class__: 'CNope' }, 'unknown'],
          [null, 'unknown'],
          [[], 'unknown'],
        ];

        for (const [value, expected] of cases) {
          const actual = levelKindOf(value);
          if (actual !== expected) throw new Error(`${JSON.stringify(value)} -> ${actual}`);
        }
      },
    ],
  ];
}

/**
 * Asserts the validator accepts what the game ships and rejects corruption.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function validatorAssertions() {
  return [
    [
      'a valid pack passes',
      () => {
        const issues = validateDocument('levelPack', pack());
        if (issues.length > 0) throw new Error(JSON.stringify(issues));
      },
    ],
    [
      'an unknown root class is rejected',
      () => {
        const issues = validateDocument('levelPack', { __class__: 'CBrickNormal' });
        if (issues[0]?.code !== 'invalid-root') throw new Error(JSON.stringify(issues));
      },
    ],
    [
      'an unknown class is rejected',
      () => {
        const issues = validateDocument('levelPack', pack({ PlugIns: { __class__: 'CNope' } }));

        if (!issues.some((issue) => issue.code === 'unknown-class')) {
          throw new Error(JSON.stringify(issues));
        }
      },
    ],
    [
      'a pack without rounds is rejected',
      () => {
        const issues = validateDocument('levelPack', { __class__: 'CRoundSetUserMade' });

        if (!issues.some((issue) => issue.path === 'Round List')) {
          throw new Error(JSON.stringify(issues));
        }
      },
    ],
    [
      'an empty list is accepted',
      () => {
        const issues = validateDocument(
          'levelPack',
          pack({ 'Automatic Power Ups': { __class__: 'Array' } }),
        );
        if (issues.length > 0) throw new Error(JSON.stringify(issues));
      },
    ],
    [
      'a single-item list is accepted',
      () => {
        const issues = validateDocument('levelPack', {
          __class__: 'CRoundSetUserMade',
          'Round List': {
            __class__: 'Array',
            'Item Count': 1,
            Round: { __class__: 'CBrickLayout', 'Display Name': 'Only' },
          },
        });

        if (issues.length > 0) throw new Error(JSON.stringify(issues));
      },
    ],
    [
      'a wrong Item Count is rejected',
      () => {
        const issues = validateDocument(
          'levelPack',
          pack({ Bricks: { __class__: 'Array', 'Item Count': 5, Brick: [brick(), brick()] } }),
        );

        if (issues[0]?.code !== 'invalid-count') throw new Error(JSON.stringify(issues));
        if (issues[0].message !== '"Item Count" is 5 but the list has 2') {
          throw new Error(issues[0].message);
        }
      },
    ],
    [
      'an array without Item Count is rejected',
      () => {
        const issues = validateDocument(
          'levelPack',
          pack({ Bricks: { __class__: 'Array', Brick: [brick(), brick()] } }),
        );

        if (issues[0]?.code !== 'invalid-count') throw new Error(JSON.stringify(issues));
      },
    ],
    [
      'a tuple of the wrong arity is rejected',
      () => {
        const issues = validateDocument(
          'levelPack',
          pack({ Bricks: { __class__: 'Array', Brick: brick({ Tint: [1, 2] }) } }),
        );

        if (issues[0]?.code !== 'invalid-tuple') throw new Error(JSON.stringify(issues));
        if (issues[0].path !== 'Round List.Round.Bricks.Brick.Tint') {
          throw new Error(issues[0].path);
        }
      },
    ],
    [
      'a brick without a position is rejected',
      () => {
        const issues = validateDocument(
          'levelPack',
          pack({ Bricks: { __class__: 'Array', Brick: { 'Brick Position': [0, 0] } } }),
        );

        if (!issues.some((issue) => issue.code === 'missing-key')) {
          throw new Error(JSON.stringify(issues));
        }
      },
    ],
    [
      'a binary payload is a leaf',
      () => {
        const issues = validateDocument(
          'levelPack',
          pack({
            'Compressed Thumbnail': {
              __class__: '12 bytes of binary in ASCII esc',
              __binary__: [],
            },
          }),
        );

        if (issues.length > 0) throw new Error(JSON.stringify(issues));
      },
    ],
    [
      'a numeric __class__ is a version, not a class',
      () => {
        const issues = validateDocument(
          'levelPack',
          pack({ 'Dynamic Properties': { __class__: 1 } }),
        );
        if (issues.length > 0) throw new Error(JSON.stringify(issues));
      },
    ],
    [
      'a brick style is validated like a level',
      () => {
        const issues = validateDocument('brickStyle', {
          __class__: 'CBrickStyleSheetCoin',
          Name: 'Coin',
          'Collision Poly': [0, 0, 1, 0, 1, 1],
          'Break Particle Types': {
            __class__: 'Array',
            'Array Count': 1,
            'Array Item': { __class__: 'CParticleType', 'Particle Type': 'Effects/Coin' },
          },
        });

        if (issues.length > 0) throw new Error(JSON.stringify(issues));
      },
    ],
    [
      'a brick style with a wrong root is rejected',
      () => {
        const issues = validateDocument('brickStyle', { __class__: 'CBrickLayout' });

        if (issues[0]?.code !== 'invalid-root') throw new Error(JSON.stringify(issues));
      },
    ],
    [
      'a wrong legacy Array Count is rejected',
      () => {
        const issues = validateDocument('brickStyle', {
          __class__: 'CBrickStyleSheetNormal',
          'Break Particle Types': {
            __class__: 'Array',
            'Array Count': 2,
            'Array Item': [{ __class__: 'CParticleType' }],
          },
        });

        if (issues[0]?.code !== 'invalid-count') throw new Error(JSON.stringify(issues));
      },
    ],
    [
      'a brick style with an unknown class is rejected',
      () => {
        const issues = validateDocument('brickStyle', {
          __class__: 'CBrickStyleSheetNormal',
          'Break Particle Types': { __class__: 'CNope' },
        });

        if (!issues.some((issue) => issue.code === 'unknown-class')) {
          throw new Error(JSON.stringify(issues));
        }
      },
    ],
    [
      'an unknown kind is a TypeError',
      () => {
        const error = caught(() => validateDocument('nope', {}));
        if (!(error instanceof TypeError)) throw new Error('expected a TypeError');
      },
    ],
  ];
}

/**
 * Asserts the gateway validates both directions.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function gatewayAssertions() {
  const text = [
    'CRoundSetUserMade',
    '{',
    '\tRound List=Array',
    '\t{',
    '\t\tRound=CBrickLayout',
    '\t\t{',
    '\t\t\tDisplay Name=Test',
    '\t\t}',
    '\t}',
    '}',
    '',
  ].join('\r\n');

  return [
    [
      'a valid document round-trips',
      () => {
        const json = decodeDocument('levelPack', text);

        if (json['Round List'].Round['Display Name'] !== 'Test') {
          throw new Error('the round was not decoded');
        }

        if (!encodeDocument('levelPack', json).includes('CRoundSetUserMade')) {
          throw new Error('the document was not encoded');
        }
      },
    ],
    [
      'decoding an invalid document throws',
      () => {
        const error = caught(() => decodeDocument('levelPack', 'CBrickNormal\r\n{\r\n}\r\n'));

        if (error?.name !== 'SchemaError') throw new Error(String(error));
      },
    ],
    [
      'encoding an invalid document throws',
      () => {
        const error = caught(() => encodeDocument('levelPack', { __class__: 'CBrickNormal' }));

        if (error?.name !== 'SchemaError') throw new Error(String(error));
      },
    ],
    [
      'the error names the document and every issue',
      () => {
        const error = caught(() =>
          assertDocument('levelPack', { __class__: 'CRoundSetUserMade' }, { label: 'x.RicochetI' }),
        );

        if (error?.label !== 'x.RicochetI') throw new Error('the label is missing');
        if (!error.message.includes('x.RicochetI')) throw new Error(error.message);
        if (error.issues.length === 0) throw new Error('no issue was reported');
      },
    ],
    [
      'a non-object is a TypeError',
      () => {
        const error = caught(() => encodeDocument('levelPack', null));
        if (!(error instanceof TypeError)) throw new Error('expected a TypeError');
      },
    ],
  ];
}

/**
 * Asserts the vocabulary covers the retail data.
 *
 * The classes the game ships are the only ground truth for the vocabulary, and
 * a class the documentation mentions but no campaign level uses is easy to
 * miss. `CExpressionModulo` was exactly that: documented, used by
 * `Resources/Brick Layers.Object.txt`, and rejected by the validator.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function retailAssertions() {
  return [
    [
      'the level library the campaign never references is valid',
      () => {
        const file = join('extracted', 'assets', 'Resources', 'Brick Layers.Object.txt');

        // The library ships with the game, so this only runs on an installation.
        if (!existsSync(file)) return;

        const text = readFileSync(file, 'latin1');
        const json = coerceTree(parseReflexiveObjectText(text));
        const issues = validateDocument('levelPack', json);

        if (issues.length > 0) {
          throw new Error(`${issues.length} issue(s): ${issues[0].path}: ${issues[0].message}`);
        }
      },
    ],
  ];
}

/**
 * Asserts that no builder bypasses the gateway.
 *
 * `parseReflexiveObjectText` and `stringifyReflexiveObjectText` are the only
 * way in and out of the format, so a builder that calls them directly would
 * skip validation. Only the gateway is allowed to.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function isolationAssertions() {
  /** Files allowed to reach for the parser. */
  const allowed = new Set(['builders/utils/document.js', 'builders/utils/reflexive.js']);

  /**
   * Lists every `.js` file below `dir`.
   *
   * @param {string} dir Directory to walk.
   * @returns {string[]} Absolute paths.
   */
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) return walk(full);
      return entry.name.endsWith('.js') ? [full] : [];
    });

  return [
    [
      'only utils/document.js parses a document',
      () => {
        const offenders = walk('src')
          .map((file) =>
            file
              .split('\\')
              .join('/')
              .replace(/^src\//, ''),
          )
          .filter((file) => !allowed.has(file))
          .filter((file) =>
            /\b(parseReflexiveObjectText|stringifyReflexiveObjectText)\s*\(/.test(
              readFileSync(join('src', file), 'utf8'),
            ),
          );

        if (offenders.length > 0) {
          throw new Error(`reaches for the parser directly: ${offenders.join(', ')}`);
        }
      },
    ],
  ];
}

/**
 * Runs the check.
 *
 * @returns {Promise<{ title: string, passed: number, failed: number, elapsed: number }>}
 *   The result of the run.
 */
export async function run() {
  const started = performance.now();
  printSection('schema', 'runtime mirror of src/types and the decode/encode gateway');

  const assertions = [
    ...vocabularyAssertions(),
    ...validatorAssertions(),
    ...gatewayAssertions(),
    ...retailAssertions(),
    ...isolationAssertions(),
  ];

  let passed = 0;
  let failed = 0;

  for (const [label, assertion] of assertions) {
    try {
      assertion();
      passed += 1;
    } catch (error) {
      failed += 1;
      console.log(`  ${c.red(glyph.fail)} ${c.red(`${label}: ${error.message}`)}`);
    }
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'schema', passed, failed, elapsed };
}

// Allow running this file directly (`node test/schema.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
