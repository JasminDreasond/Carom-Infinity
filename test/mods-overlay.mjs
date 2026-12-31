#!/usr/bin/env node
/**
 * Exercises the runtime `.red` overlay: archive parsing, document envelopes,
 * sprite decoding and the virtual `ModdedSource` over a base dump.
 *
 * @module test/mods-overlay
 */
import { readFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';

import { ModOverlay, mergeModValues, parseModArchive } from '../src/api/Mods.js';
import { MOD_UI_VARIABLES, ModUi } from '../src/api/ModUi.js';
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
 * Builds a tiny uncompressed 32-bit TGA.
 *
 * @param {number} width Image width.
 * @param {number} height Image height.
 * @returns {Buffer} The TGA bytes.
 */
function buildTga(width, height) {
  const header = Buffer.alloc(18);
  header[2] = 2;
  header.writeUInt16LE(width, 12);
  header.writeUInt16LE(height, 14);
  header[16] = 32;
  header[17] = 0x20;

  const pixels = Buffer.alloc(width * height * 4);

  for (let index = 0; index < width * height; index += 1) {
    pixels[index * 4] = 0x30;
    pixels[index * 4 + 1] = 0x60;
    pixels[index * 4 + 2] = 0x90;
    pixels[index * 4 + 3] = 0xff;
  }

  return Buffer.concat([header, pixels]);
}

/**
 * Builds a small in-memory `.red` archive.
 *
 * @returns {Buffer} The archive bytes.
 */
function buildArchive() {
  const sequence = container('CSequence\r\n{\r\n\tFrames Per Second=12\r\n\tUse Every=1\r\n}\r\n');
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
        name: 'Resources/Test/Test.foo',
        data: Buffer.from('CFrameOverlayOptions\r\n{\r\n\tText Font=Fonts/Test\r\n}\r\n', 'latin1'),
      },
      {
        name: 'Resources/Interface/Test.foo',
        data: Buffer.from('CFrameOverlayOptions\r\n{\r\n\tText Font=Fonts/Test\r\n}\r\n', 'latin1'),
      },
      {
        name: 'Resources/Interface/Main Menu.foo',
        data: Buffer.from('CFrameOverlayOptions\r\n{\r\n\tText Font=Fonts/Test\r\n}\r\n', 'latin1'),
      },
      {
        name: 'Resources/Interface/MyStuff/MyStuff.foo',
        data: Buffer.from('CFrameOverlayOptions\r\n{\r\n\tText Font=Fonts/Test\r\n}\r\n', 'latin1'),
      },
      {
        name: 'Resources/Interface/ShipSpecialtyOverlay.FOO',
        data: Buffer.from('CFrameOverlayOptions\r\n{\r\n\tText Font=Fonts/Test\r\n}\r\n', 'latin1'),
      },
      {
        name: 'Resources/Interface/Main Menu Options.Object.txt',
        data: Buffer.from('CMainMenuOptions\r\n{\r\n\tPlay Game=Play\r\n}\r\n', 'latin1'),
      },
      {
        name: 'Resources/Interface/Textures/Frame.txt',
        data: Buffer.from('CStandAloneFrame\r\n{\r\n\tRun Length Encode=1\r\n}\r\n', 'latin1'),
      },
      {
        name: 'Resources/Test/Textures/Frame.txt',
        data: Buffer.from('CStandAloneFrame\r\n{\r\n\tRun Length Encode=1\r\n}\r\n', 'latin1'),
      },
      { name: 'Music/Test/Track.ogg', data: Buffer.from('OggS-test', 'latin1') },
      {
        name: 'UI/menu.json',
        data: Buffer.from(
          JSON.stringify({
            version: 1,
            background: 'background.png',
            frame: 'frame.png',
            font: 'Fonts/InfinityMainMenu',
            colors: {
              accent: '#ff0000',
              panel: 'rgba(0, 0, 0, 0.5)',
              panelBorder: '#00ff00',
              text: '#ffffff',
              muted: '#cccccc',
              ignored: 'red',
            },
            variables: {
              '--color-accent': '#123456',
              '--menu-panel': 'rgba(1, 2, 3, 0.5)',
              '--not-a-token': '#000000',
            },
            layout: {
              ships: [
                {
                  id: 'S_00',
                  option: 'Player Ship/Selectable Player Ships/Lightning',
                  x: 10,
                  y: 20,
                  width: 30,
                  height: 40,
                  hidden: false,
                  opacity: 0.5,
                },
              ],
              balls: ['Ball/Selectable Player Balls/Ball'],
              shipPreview: {
                x: 100,
                y: 200,
                width: 120,
                height: 80,
                rotate: 15,
                scale: 1.2,
              },
              buttons: {
                Continue: {
                  x: 10,
                  y: 20,
                  width: 100,
                  height: 30,
                  label: 'Jogar',
                  hidden: true,
                },
              },
            },
          }),
          'utf8',
        ),
      },
      { name: 'UI/background.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
      { name: 'UI/frame.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]) },
      {
        name: 'i18n/en.json',
        data: Buffer.from(
          JSON.stringify({
            'settings.title': 'Modded Options',
            'mod.greeting': 'Hello from the mod',
          }),
          'utf8',
        ),
      },
      {
        name: 'i18n/pt-BR.json',
        data: Buffer.from(
          JSON.stringify({
            'settings.title': 'Opções do Mod',
          }),
          'utf8',
        ),
      },
      { name: 'Cache/Resources/Test/Frame.Frame', data: frame },
      { name: 'Cache/Resources/Test/Sequence.Sequence', data: Buffer.concat([sequence, mode1()]) },
      { name: 'Cache/Resources/Interface/Main Menu.Frame', data: frame },
      { name: 'Cache/Interface/Textures/Window Texture.Frame', data: frame },
      { name: 'Cache/Resources/Addon/Interface/Allowed.Frame', data: frame },
      { name: 'Cache/Resources/Test/TgaOnly.tga', data: buildTga(2, 1) },
      {
        name: 'Cache/Resources/Test/TgaOnly.txt',
        data: Buffer.from(
          'CSequence\r\n{\r\n\tFrames Per Second=12\r\n}\r\n' +
            'CSequenceFrameInfoList\r\n{\r\n\tFrame Infos=Array\r\n\t{\r\n\t\tItem Count=1\r\n' +
            '\t\tFrame Info=CFrameInfo\r\n\t\t{\r\n\t\t\tLeft=0\r\n\t\t\tTop=0\r\n' +
            '\t\t\tRight=2\r\n\t\t\tBottom=1\r\n\t\t\tUpperLeftXOffset=0\r\n' +
            '\t\t\tUpperLeftYOffset=0\r\n\t\t}\r\n\t}\r\n}\r\n',
          'latin1',
        ),
      },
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
    if (overlays?.['Test/Test'] !== 'Test/Test.foo.json') {
      throw new Error(JSON.stringify(overlays));
    }

    const overlay = mod.documents.get('data/overlays/Test/Test.foo.json');
    if (overlay?.class !== 'CFrameOverlayOptions' || overlay?.path !== 'Test/Test.foo') {
      throw new Error(JSON.stringify(overlay));
    }

    const textures = mod.documents.get('data/textures.json');
    if (textures?.['Test/Textures/Frame'] !== 'Test/Textures/Frame.txt.json') {
      throw new Error(JSON.stringify(textures));
    }

    const audio = mod.documents.get('data/audio.json');
    if (audio?.['Music/Test/Track'] !== 'Music/Test/Track.ogg.json') {
      throw new Error(JSON.stringify(audio));
    }
    if (
      mod.documents.get('data/audio/Music/Test/Track.ogg.json') !== 'assets/music/Test/Track.ogg'
    ) {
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

  test('maps TGA + CSequence text editor exports', () => {
    const sprites = mod.documents.get('data/sprites.json');
    if (sprites?.['Test/TgaOnly'] !== 'Test/TgaOnly.Sequence.json') {
      throw new Error(JSON.stringify(sprites));
    }

    const png = mod.files.get('assets/sprites/Resources/Test/TgaOnly.png');
    if (png === undefined || png[0] !== 0x89 || png[1] !== 0x50) {
      throw new Error('TGA was not decoded to PNG');
    }
    if (png.readUInt32BE(16) !== 2 || png.readUInt32BE(20) !== 1) {
      throw new Error(`unexpected TGA size ${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`);
    }
  });

  test('ignores main menu interface overrides', () => {
    const overlays = mod.documents.get('data/overlays.json') ?? {};
    const textures = mod.documents.get('data/textures.json') ?? {};
    const sprites = mod.documents.get('data/sprites.json') ?? {};
    const uiOptions = mod.documents.get('data/ui_options.json') ?? {};

    for (const key of [
      'Interface/Test',
      'Interface/Main Menu',
      'Interface/MyStuff/MyStuff',
      'Interface/ShipSpecialtyOverlay',
    ]) {
      if (key in overlays) throw new Error(`overlay leaked: ${key}`);
    }

    if ('Interface/Textures/Frame' in textures) throw new Error('texture leaked');
    if ('Interface/Main Menu Options' in uiOptions) throw new Error('ui option leaked');
    if ('Interface/Main Menu' in sprites) throw new Error('sprite leaked');
    if (mod.files.has('assets/sprites/Interface/Main Menu.png')) {
      throw new Error('main menu sprite file leaked');
    }
    if (mod.files.has('assets/sprites/Interface/Textures/Window Texture.png')) {
      throw new Error('main menu texture file leaked');
    }

    // Addon icons are not the main menu and must keep working.
    if (sprites['Addon/Interface/Allowed'] !== 'Addon/Interface/Allowed.Frame.json') {
      throw new Error(JSON.stringify(sprites));
    }
    if (!mod.files.has('assets/sprites/Resources/Addon/Interface/Allowed.png')) {
      throw new Error('addon sprite was blocked');
    }
  });

  test('reads TinyI18 dictionaries from i18n/<locale>.json', () => {
    if (mod.i18n.get('en')?.['mod.greeting'] !== 'Hello from the mod') {
      throw new Error(JSON.stringify([...mod.i18n]));
    }

    if (mod.i18n.get('pt-BR')?.['settings.title'] !== 'Opções do Mod') {
      throw new Error(JSON.stringify([...mod.i18n]));
    }
  });

  test('merges TinyI18 dictionaries in load order', () => {
    const overlay = new ModOverlay();

    overlay.add({
      name: 'first',
      files: new Map(),
      documents: new Map(),
      i18n: new Map([['pt-BR', { 'settings.title': 'Primeiro', 'mod.only': 'sim' }]]),
      menuMusic: [],
      movies: [],
    });
    overlay.add({
      name: 'second',
      files: new Map(),
      documents: new Map(),
      i18n: new Map([['pt-br', { 'settings.title': 'Segundo' }]]),
      menuMusic: [],
      movies: [],
    });

    const messages = overlay.i18n.get('pt-BR');

    if (messages?.['settings.title'] !== 'Segundo' || messages?.['mod.only'] !== 'sim') {
      throw new Error(JSON.stringify([...overlay.i18n]));
    }
  });

  test('reads the new UI/menu.json mod API', async () => {
    const ui = await ModUi.from({
      read: async (path) => {
        const value = mod.files.get(path);

        if (value === undefined) throw new Error(`missing ${path}`);

        return value;
      },
    });

    if (ui.isEmpty) throw new Error('UI theme is empty');
    if (ui.background?.path !== 'ui/background.png') throw new Error(JSON.stringify(ui.background));
    if (ui.background.mime !== 'image/png') throw new Error(ui.background.mime);
    if (ui.frame?.path !== 'ui/frame.png') throw new Error(JSON.stringify(ui.frame));
    if (ui.font !== 'Fonts/InfinityMainMenu') throw new Error(String(ui.font));
    if (ui.colors.accent !== '#ff0000') throw new Error(JSON.stringify(ui.colors));
    if (ui.colors.panelBorder !== '#00ff00') throw new Error(JSON.stringify(ui.colors));
    if (ui.colors.panel !== 'rgba(1, 2, 3, 0.5)') throw new Error(JSON.stringify(ui.colors));
    if ('ignored' in ui.colors) throw new Error('unknown color key leaked');
    if (ui.variables['--color-accent'] !== '#123456') throw new Error(JSON.stringify(ui.variables));
    if (ui.variables['--menu-accent'] !== '#ff0000') throw new Error(JSON.stringify(ui.variables));
    if (ui.variables['--menu-panel'] !== 'rgba(1, 2, 3, 0.5)') {
      throw new Error(JSON.stringify(ui.variables));
    }
    if ('--not-a-token' in ui.variables) throw new Error('unknown CSS variable leaked');
    if (ui.layout.ships?.[0]?.option !== 'Player Ship/Selectable Player Ships/Lightning') {
      throw new Error(JSON.stringify(ui.layout));
    }
    if (ui.layout.ships?.[0]?.opacity !== 0.5) throw new Error(JSON.stringify(ui.layout));
    if (ui.layout.balls?.[0]?.option !== 'Ball/Selectable Player Balls/Ball') {
      throw new Error(JSON.stringify(ui.layout));
    }
    if (ui.layout.shipPreview?.rotate !== 15 || ui.layout.shipPreview?.scale !== 1.2) {
      throw new Error(JSON.stringify(ui.layout));
    }
    if (
      ui.layout.buttons?.Continue?.label !== 'Jogar' ||
      ui.layout.buttons.Continue.hidden !== true
    ) {
      throw new Error(JSON.stringify(ui.layout));
    }

    const variablesScss = await readFile(
      new URL('../src/web/sass/_variables.scss', import.meta.url),
      'utf8',
    );
    const declared = new Set(
      [...variablesScss.matchAll(/(--[a-z][\w-]*)\s*:/gi)].map((match) => match[1]),
    );

    for (const name of MOD_UI_VARIABLES) {
      if (!declared.has(name))
        throw new Error(`ModUi variable missing from _variables.scss: ${name}`);
    }

    for (const name of declared) {
      if (!MOD_UI_VARIABLES.includes(name)) {
        throw new Error(`_variables.scss variable not allowed in ModUi: ${name}`);
      }
    }

    const empty = await ModUi.from({
      read: async () => {
        throw new Error('missing');
      },
    });

    if (!empty.isEmpty) throw new Error('missing UI/menu.json should be empty');
  });

  test('ModOverlay also filters protected paths built by hand', () => {
    const overlay = new ModOverlay();

    overlay.add({
      name: 'manual',
      files: new Map([['Resources/Interface/Main Menu.foo', new Uint8Array([1])]]),
      documents: new Map([['Resources/Interface/Main Menu.foo', { data: {} }]]),
      menuMusic: [],
      movies: [],
    });

    if (!overlay.isEmpty) throw new Error('protected files were overlaid');
    if (overlay.mods[0]?.files !== 0) throw new Error(JSON.stringify(overlay.mods));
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
    if ((await source.size('data/powerups/Test.PowerUp.json')) <= 0)
      throw new Error('size() failed');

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
