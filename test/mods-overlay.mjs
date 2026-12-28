#!/usr/bin/env node
/**
 * Exercises the runtime `.red` overlay: archive parsing, document envelopes,
 * sprite decoding and the virtual `ModdedSource` over a base dump.
 *
 * @module test/mods-overlay
 */
import { deflateSync } from 'node:zlib';

import { ModOverlay, mergeModValues, parseModArchive } from '../src/api/Mods.js';
import { Source } from '../src/api/source.js';
import { createZip } from '../src/builders/zip/zip-writer.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';

/**
 * Wraps Reflexive text in the 9-byte container the game uses.
 *
 * @param {string} text Reflexive object text.
 * @returns {Buffer} The container.
 */
function container(text) {
  const raw = Buffer.from(text, 'latin1');
  const body = deflateSync(raw);
  const header = Buffer.alloc(9);
  header[0] = 1;
  header.writeUInt32LE(body.length, 1);
  header.writeUInt32LE(raw.length, 5);

  return Buffer.concat([header, body]);
}

/**
 * Builds a 1x1 mode 1 image stream.
 *
 * @returns {Buffer} The image stream.
 */
function mode1() {
  const raw = Buffer.from([0, 0, 0, 255]);
  const compressed = deflateSync(raw);
  const head = Buffer.alloc(10);
  head[0] = 1;
  head.writeUInt32LE(compressed.length, 2);
  head.writeUInt32LE(raw.length, 6);

  const size = Buffer.alloc(8);
  size.writeUInt32LE(1, 0);
  size.writeUInt32LE(1, 4);

  return Buffer.concat([head, compressed, size]);
}

/**
 * Builds a small in-memory `.red` archive.
 *
 * @returns {Buffer} The archive bytes.
 */
function buildArchive() {
  const sequence = container(
    'CSequence\r\n{\r\n\tFrames Per Second=12\r\n\tUse Every=1\r\n}\r\n',
  );
  const frame = Buffer.concat([Buffer.alloc(8), mode1()]);

  return createZip(
    [
      {
        name: 'Resources/Power Ups/Test.PowerUp',
        data: Buffer.from('CPowerUpTest\r\n{\r\n\tName=Test\r\n}\r\n', 'latin1'),
      },
      {
        name: 'Resources/Brick Style Sheets/Test/Brick.BrickStyleSheet',
        data: Buffer.from('CBrickStyleSheetNormal\r\n{\r\n\tName=Brick\r\n}\r\n', 'latin1'),
      },
      {
        name: 'Resources/Interface/Test.foo',
        data: Buffer.from('CFrameOverlayOptions\r\n{\r\n\tText Font=Fonts/Test\r\n}\r\n', 'latin1'),
      },
      {
        name: 'Resources/Interface/Textures/Frame.txt',
        data: Buffer.from('CStandAloneFrame\r\n{\r\n\tRun Length Encode=1\r\n}\r\n', 'latin1'),
      },
      { name: 'Music/Test/Track.ogg', data: Buffer.from('OggS-test', 'latin1') },
      { name: 'Cache/Resources/Test/Frame.Frame', data: frame },
      { name: 'Cache/Resources/Test/Sequence.Sequence', data: Buffer.concat([sequence, mode1()]) },
    ],
    { mtime: new Date('2020-01-01T00:00:00Z') },
  );
}

/** In-memory `Source` used by the overlay test. */
class MemorySource extends Source {
  constructor(files) {
    super('/memory');
    this.files = new Map(Object.entries(files).map(([path, value]) => [path, Buffer.from(value)]));
  }

  async read(path) {
    const value = this.files.get(path);
    if (value === undefined) throw new Error(`"${path}" is not in memory.`);
    return Buffer.from(value);
  }

  async size(path) {
    return this.files.get(path)?.length ?? -1;
  }

  async has(path) {
    return this.files.has(path);
  }

  async list(prefix = '') {
    const folder = prefix.replace(/\/+$/, '');
    return [...this.files.keys()]
      .filter((path) => folder.length === 0 || path.startsWith(`${folder}/`))
      .sort()
      .map((path) => ({ path, size: this.files.get(path).length }));
  }
}

export async function run() {
  const started = performance.now();
  printSection('mods-overlay', 'runtime .red overlay');

  /** @type {Array<[string, () => Promise<void> | void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  test('mergeModValues merges objects recursively and replaces arrays', () => {
    const merged = mergeModValues(
      { a: 1, nested: { b: 2 }, list: [1, 2] },
      { nested: { c: 3 }, list: [3] },
    );

    if (JSON.stringify(merged) !== JSON.stringify({ a: 1, nested: { b: 2, c: 3 }, list: [3] })) {
      throw new Error(JSON.stringify(merged));
    }
  });

  const archive = buildArchive();
  const mod = await parseModArchive(archive, 'test');

  test('maps documents, audio and sprites into dump paths', () => {
    const index = mod.documents.get('data/powerups.json');
    if (index?.Test !== 'Test.PowerUp.json') throw new Error(JSON.stringify(index));
    if (mod.documents.get('data/powerups/Test.PowerUp.json')?.Name !== 'Test') {
      throw new Error('power-up document missing');
    }

    const overlays = mod.documents.get('data/overlays.json');
    if (overlays?.['Interface/Test'] !== 'Interface/Test.foo.json') {
      throw new Error(JSON.stringify(overlays));
    }

    const overlay = mod.documents.get('data/overlays/Interface/Test.foo.json');
    if (overlay?.class !== 'CFrameOverlayOptions' || overlay?.path !== 'Interface/Test.foo') {
      throw new Error(JSON.stringify(overlay));
    }

    const textures = mod.documents.get('data/textures.json');
    if (textures?.['Interface/Textures/Frame'] !== 'Interface/Textures/Frame.txt.json') {
      throw new Error(JSON.stringify(textures));
    }

    const audio = mod.documents.get('data/audio.json');
    if (audio?.['Music/Test/Track'] !== 'Music/Test/Track.ogg.json') {
      throw new Error(JSON.stringify(audio));
    }
    if (mod.documents.get('data/audio/Music/Test/Track.ogg.json') !== 'assets/music/Test/Track.ogg') {
      throw new Error('audio URL missing');
    }
  });

  test('decodes .Frame and .Sequence sprites to PNG', () => {
    const frame = mod.files.get('assets/sprites/Resources/Test/Frame.png');
    const sequence = mod.files.get('assets/sprites/Resources/Test/Sequence.png');

    for (const [name, png] of [
      ['frame', frame],
      ['sequence', sequence],
    ]) {
      if (png === undefined || png[0] !== 0x89 || png[1] !== 0x50) {
        throw new Error(`${name} was not decoded`);
      }
    }

    const sprites = mod.documents.get('data/sprites.json');
    if (sprites?.['Test/Frame'] !== 'Test/Frame.Frame.json') {
      throw new Error(JSON.stringify(sprites));
    }
  });

  test('ModdedSource merges JSON documents and serves files', async () => {
    const base = new MemorySource({
      'data/powerups.json': JSON.stringify({ Base: 'Base.PowerUp.json' }),
      'data/powerups/Base.PowerUp.json': JSON.stringify({ Name: 'Base' }),
      'assets/keep.txt': 'keep',
    });
    const overlay = new ModOverlay();

    overlay.add(mod);

    const source = overlay.apply(base);
    const index = JSON.parse((await source.read('data/powerups.json')).toString('utf8'));

    if (index.Base !== 'Base.PowerUp.json' || index.Test !== 'Test.PowerUp.json') {
      throw new Error(JSON.stringify(index));
    }

    const document = JSON.parse(
      (await source.read('data/powerups/Test.PowerUp.json')).toString('utf8'),
    );

    if (document.Name !== 'Test') throw new Error(JSON.stringify(document));
    if (!(await source.has('data/powerups/Test.PowerUp.json'))) throw new Error('has() failed');
    if ((await source.size('data/powerups/Test.PowerUp.json')) <= 0) throw new Error('size() failed');

    const listed = (await source.list('data/powerups')).map((entry) => entry.path);
    if (!listed.includes('data/powerups/Test.PowerUp.json')) {
      throw new Error(JSON.stringify(listed));
    }
  });

  let passed = 0;
  let failed = 0;

  for (const [name, body] of assertions) {
    try {
      await body();
      passed += 1;
    } catch (error) {
      failed += 1;
      console.log(
        `  ${c.red(glyph.fail)} ${c.red(`${name}: ${error instanceof Error ? error.message : error}`)}`,
      );
    }
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'mods-overlay', passed, failed, elapsed };
}

// Allow running this file directly (`node test/mods-overlay.mjs`).
if (import.meta.url === `file://${process.argv[1]}`) {
  run().then(
    (result) => process.exit(result.failed === 0 ? 0 : 1),
    (error) => {
      console.error(error);
      process.exit(1);
    },
  );
}