#!/usr/bin/env node
/**
 * Exercises every `CAudio*` node through the real `.Audio.txt` parser.
 *
 * The retail game only ships `CAudioSound` and `CAudioShuffledFromSet`
 * documents, so the other node classes are covered by fixtures written in the
 * game's own text format instead of hand-built objects. That keeps the parser,
 * the coercer and the reader on the same path a mod or a future patch uses.
 *
 * @module test/audio
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { AudioNode } from '../src/data/Audio.js';
import { Random } from '../src/data/Random.js';
import { decodeDocument } from '../src/builders/utils/document.js';
import { c, glyph, printField, printResult, printSection } from './lib/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIXTURES = join(ROOT, 'test/fixtures/audio');

/**
 * Reads and parses one `.Audio.txt` fixture through the production gateway.
 *
 * @param {string} name Fixture file name.
 * @returns {AudioNode} The parsed node.
 */
function fixture(name) {
  const text = readFileSync(join(FIXTURES, name), 'utf8');

  return AudioNode.from(decodeDocument('reflexive', text, { label: name }));
}

/**
 * @param {string} name
 * @param {boolean} condition
 * @param {string[]} failures
 * @returns {void}
 */
function check(name, condition, failures) {
  if (!condition) failures.push(name);
}

/**
 * @param {string} name
 * @param {() => void} body
 * @param {string[]} failures
 * @returns {void}
 */
function step(name, body, failures) {
  try {
    body();
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function run() {
  const started = performance.now();
  printSection('audio', 'CAudio* nodes parsed from .Audio.txt fixtures');

  /** @type {string[]} */
  const failures = [];

  step(
    'CAudioAdjustVolume',
    () => {
      const clip = fixture('adjust-volume.Audio.txt').resolve(new Random('a'));

      check('sound', clip?.sound === 'Power Ups/Volume Test', failures);
      check('volume', clip?.volume === 0.25, failures);
      check('frequency', clip?.frequency === 1, failures);
    },
    failures,
  );

  step(
    'CAudioAdjustFrequency',
    () => {
      const clip = fixture('adjust-frequency.Audio.txt').resolve(new Random('a'));

      check('sound', clip?.sound === 'Power Ups/Frequency Test', failures);
      check('frequency', clip?.frequency === 1.5, failures);
    },
    failures,
  );

  step(
    'CAudioRandomFrequency',
    () => {
      const node = fixture('random-frequency.Audio.txt');
      const random = new Random('frequency');

      for (let index = 0; index < 32; index += 1) {
        const clip = node.resolve(random);

        check('sound', clip?.sound === 'Power Ups/Random Frequency', failures);
        check('frequency range', (clip?.frequency ?? 0) >= 0.5, failures);
        check('frequency range', (clip?.frequency ?? 3) <= 2, failures);
      }
    },
    failures,
  );

  step(
    'CAudioRandomVolume',
    () => {
      const node = fixture('random-volume.Audio.txt');
      const random = new Random('volume');

      for (let index = 0; index < 32; index += 1) {
        const clip = node.resolve(random);

        check('sound', clip?.sound === 'Power Ups/Random Volume', failures);
        check('volume range', (clip?.volume ?? 0) >= 0.25, failures);
        check('volume range', (clip?.volume ?? 1) <= 0.75, failures);
      }
    },
    failures,
  );

  step(
    'CAudioArray',
    () => {
      const node = fixture('array.Audio.txt');
      const clips = node.resolveAll(new Random('array'));

      check('count', clips.length === 2, failures);
      check('left', clips[0]?.sound === 'Power Ups/Array Left', failures);
      check('right', clips[1]?.sound === 'Power Ups/Array Right', failures);
      check(
        'resolve returns first',
        node.resolve(new Random('array'))?.sound === clips[0]?.sound,
        failures,
      );
    },
    failures,
  );

  step(
    'CAudioSeriesFromSet',
    () => {
      const node = fixture('series.Audio.txt');

      check(
        'starts at Next Set Index',
        node.resolve(new Random('a'))?.sound === 'Power Ups/Series Two',
        failures,
      );
      check('wraps', node.resolve(new Random('a'))?.sound === 'Power Ups/Series One', failures);
    },
    failures,
  );

  step(
    'CAudioShuffledFromSet',
    () => {
      const node = fixture('shuffled.Audio.txt');
      const random = new Random('shuffle');
      const first = Array.from({ length: 3 }, () => node.resolve(random)?.sound);

      check('first cycle', new Set(first).size === 3, failures);

      const second = Array.from({ length: 3 }, () => node.resolve(random)?.sound);

      check('second cycle', new Set(second).size === 3, failures);
      check('no immediate repeat', first[2] !== second[0], failures);
    },
    failures,
  );

  step(
    'CAudioRandomFromSet',
    () => {
      const node = fixture('random-from-set.Audio.txt');
      const clip = node.resolve(new Random('random'));

      check(
        'sound',
        clip?.sound === 'Power Ups/Random One' || clip?.sound === 'Power Ups/Random Two',
        failures,
      );
    },
    failures,
  );

  step(
    'AudioNode.from unwraps ReflexiveDocument',
    () => {
      const node = AudioNode.from({
        key: 'x',
        class: 'CAudioSound',
        path: 'x.Audio.txt',
        data: { __class__: 'CAudioSound', Sound: 'Power Ups/Envelope' },
      });

      check('sound', node.resolve(new Random('a'))?.sound === 'Power Ups/Envelope', failures);
    },
    failures,
  );

  for (const failure of failures) {
    console.log(`  ${c.red(glyph.fail)} ${c.red(failure)}`);
  }

  const passed = failures.length === 0 ? 1 : 0;
  const failed = failures.length === 0 ? 0 : 1;
  const elapsed = performance.now() - started;

  printField('fixtures', '9 files');
  printResult({ passed, failed, elapsed });

  return { title: 'audio', passed, failed, elapsed };
}

// Allow running this file directly (`node test/audio.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
