#!/usr/bin/env node
/**
 * Exercises the `catalog` command end to end.
 *
 * `test/catalog-client.mjs` covers the HTTP client and `test/catalog-schema.mjs`
 * the schema; this file is the glue between them. Every sub-command is driven
 * through `runCatalog()` against a throw-away project root and a local HTTP
 * server, so the check covers the argument handling, the on-disk session cache
 * and the exact text the user sees.
 *
 * Nothing here touches the network: the server binds to `127.0.0.1:0`.
 *
 * @module test/catalog-command
 */
import { createServer } from 'node:http';
import { readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runCatalog } from '../src/builders/catalog/commands/catalog.js';
import { sessionFile } from '../src/builders/catalog/session.js';
import { serializeCatalog } from '../src/builders/utils/catalog.js';
import { captureConsole, stripAnsi } from './lib/console.mjs';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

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
 * Asserts that a promise rejects with a message containing `needle`.
 *
 * @param {() => Promise<unknown>} body Call to run.
 * @param {string} needle Expected substring.
 * @returns {Promise<void>}
 */
async function rejects(body, needle) {
  try {
    await body();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    if (!message.includes(needle)) {
      throw new Error(`expected ${JSON.stringify(needle)}, got ${JSON.stringify(message)}`);
    }

    return;
  }

  throw new Error(`expected a rejection containing ${JSON.stringify(needle)}`);
}

/**
 * Builds a valid catalog document.
 *
 * @param {string} base Base URL of the fake gateway.
 * @returns {string} The serialised document.
 */
function document(base) {
  return serializeCatalog({
    class: 'CCatalogWebResponse',
    eol: '\r\n',
    header: [
      { key: 'Success', value: '1' },
      { key: 'SessionID', value: '4242' },
      { key: 'Catalog URL', value: `${base}/catalog.php` },
      { key: 'Download URL', value: `${base}/download?File=downloads/raw/` },
      { key: 'Submit URL', value: `${base}/submit` },
      { key: 'Image URL', value: `${base}/images/` },
      { key: 'Rate URL', value: `${base}/rate` },
    ],
    columns: [
      'id',
      'name',
      'rounds',
      'author',
      'date',
      'gameversion',
      'imageurl',
      'rating',
      'downloads',
      'tags',
    ],
    entries: [
      {
        id: '1',
        name: 'Alpha Pack',
        rounds: '10',
        author: 'Alice',
        date: '2020-01-02',
        gameversion: '3',
        imageurl: 'alpha.jpg',
        rating: '4.5',
        downloads: '12',
        tags: 'easy;fun',
      },
      {
        id: '2',
        name: 'Beta Pack',
        rounds: '20',
        author: 'Bob',
        date: '2021-02-03',
        gameversion: '2',
        imageurl: 'beta.jpg',
        rating: '3',
        downloads: '7',
        tags: 'hard',
      },
    ],
  });
}

/**
 * Starts a fake gateway and returns its base URL and a request log.
 *
 * @returns {Promise<{ base: string; requests: Array<{ method: string; url: string; body: Buffer }>; close: () => Promise<void> }>}
 *   The server handle.
 */
async function gateway() {
  /** @type {Array<{ method: string; url: string; body: Buffer }>} */
  const requests = [];

  /** @type {string} */
  let base = '';

  const server = createServer((req, res) => {
    /** @type {Buffer[]} */
    const chunks = [];

    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      requests.push({ method: req.method ?? 'GET', url: req.url ?? '/', body });

      if (req.url === '/catalog.php') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end(Buffer.from(document(base), 'latin1'));
        return;
      }

      if (req.url?.startsWith('/download')) {
        res.writeHead(302, { Location: `${base}/files/Alpha%20Pack.RicochetI` });
        res.end();
        return;
      }

      if (req.url === '/files/Alpha%20Pack.RicochetI') {
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        res.end(Buffer.from('level-bytes'));
        return;
      }

      if (req.url === '/submit') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('Success=1\nErrorMessage=\n');
        return;
      }

      if (req.url === '/rate') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('ok');
        return;
      }

      res.writeHead(404);
      res.end();
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const address = /** @type {import('node:net').AddressInfo} */ (server.address());
  base = `http://127.0.0.1:${address.port}`;

  return {
    base,
    requests,
    close: () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error === undefined ? resolve() : reject(error))),
      ),
  };
}

export async function run() {
  const started = performance.now();
  printSection('catalog-command', 'the catalog sub-commands and their session cache');

  const root = tempDir('carom-catalog-cmd-');
  const previousAppData = process.env.RI_APP_DATA_DIR;

  process.env.RI_APP_DATA_DIR = join(root, 'appdata');

  const server = await gateway();
  const catalogUrl = `${server.base}/catalog.php`;

  /**
   * Builds a `CliOptions` object.
   *
   * @param {Record<string, unknown>} overrides Fields to override.
   * @returns {any} The options.
   */
  const cli = (overrides = {}) => ({
    command: 'catalog',
    action: 'list',
    positionals: [],
    root,
    out: undefined,
    json: false,
    force: false,
    strict: false,
    catalogUrl,
    query: undefined,
    limit: undefined,
    timeout: 5_000,
    ...overrides,
  });

  /**
   * Runs a command and returns everything it printed.
   *
   * @param {Record<string, unknown>} options CLI options.
   * @returns {Promise<string>} The captured output.
   */
  async function exec(options) {
    const { text } = await captureConsole(() => runCatalog(cli(options)));
    return stripAnsi(text);
  }

  /** @type {Array<[string, () => Promise<void> | void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  try {
    // ---------------------------------------------------------- fetch
    test('fetch caches the session', async () => {
      const output = await exec({ action: 'fetch' });
      assert(output.includes('2 level set(s)'), output);
      assert(readFileSync(sessionFile(root), 'utf8').includes('4242'), 'no session file');
    });

    test('fetch --json prints the catalog', async () => {
      const output = await exec({ action: 'fetch', json: true, force: true });
      const payload = JSON.parse(output.slice(output.indexOf('{')));
      assert(payload.count === 2, `count = ${payload.count}`);
      assert(payload.entries[0].name === 'Alpha Pack', 'wrong entry');
      assert(payload.entries[0].file === 'Alpha Pack.RicochetI', 'wrong file name');
      assert(payload.header.SessionID === '4242', 'wrong session');
    });

    test('fetch writes the document when --out is given', async () => {
      const out = join(root, 'copy.txt');
      await exec({ action: 'fetch', out: 'copy.txt', force: true });
      assert(readFileSync(out, 'utf8').includes('Alpha Pack'), 'no document');
    });

    // ----------------------------------------------------------- list
    test('list reads the cache', async () => {
      const output = await exec({ action: 'list' });
      assert(output.includes('Alpha Pack'), output);
      assert(output.includes('2 of 2 level set(s)'), output);
    });

    test('list filters by name, author and tag', async () => {
      assert((await exec({ action: 'list', query: 'beta' })).includes('1 of 2'), 'name');
      assert((await exec({ action: 'list', query: 'alice' })).includes('1 of 2'), 'author');
      assert((await exec({ action: 'list', query: 'hard' })).includes('1 of 2'), 'tag');
      assert((await exec({ action: 'list', query: 'zzz' })).includes('0 of 2'), 'no match');
    });

    test('list honours --limit', async () => {
      const output = await exec({ action: 'list', limit: 1 });
      assert(output.includes('1 of 2 level set(s)'), output);
    });

    test('list filters by publication date', async () => {
      const year = await exec({ action: 'list', date: '2020' });
      assert(year.includes('Alpha Pack'), year);
      assert(!year.includes('Beta Pack'), year);

      const month = await exec({ action: 'list', date: '2021-02' });
      assert(month.includes('Beta Pack'), month);
      assert(!month.includes('Alpha Pack'), month);

      const day = await exec({ action: 'list', date: '2020-01-02' });
      assert(day.includes('Alpha Pack'), day);
      assert(!day.includes('Beta Pack'), day);

      const union = await exec({ action: 'list', date: '2020, 2021' });
      assert(union.includes('2 of 2 level set(s)'), union);
    });

    test('list combines the date flags', async () => {
      const from = await exec({ action: 'list', from: '2021-01-01' });
      assert(from.includes('Beta Pack'), from);
      assert(!from.includes('Alpha Pack'), from);

      const to = await exec({ action: 'list', to: '2020-12-31' });
      assert(to.includes('Alpha Pack'), to);
      assert(!to.includes('Beta Pack'), to);

      const after = await exec({ action: 'list', after: '2021-01-01' });
      assert(after.includes('Beta Pack'), after);
      assert(!after.includes('Alpha Pack'), after);

      const before = await exec({ action: 'list', before: '2020-02-01' });
      assert(before.includes('Alpha Pack'), before);
      assert(!before.includes('Beta Pack'), before);

      const on = await exec({ action: 'list', on: '2021-02-03' });
      assert(on.includes('Beta Pack'), on);
      assert(!on.includes('Alpha Pack'), on);

      const components = await exec({ action: 'list', year: '2021', month: '2', day: '3' });
      assert(components.includes('Beta Pack'), components);
      assert(!components.includes('Alpha Pack'), components);
    });

    test('list rejects an invalid date', async () => {
      await rejects(() => exec({ action: 'list', date: 'nope' }), 'is not a date');
    });

    test('list --json prints the summary', async () => {
      const output = await exec({ action: 'list', json: true });
      const payload = JSON.parse(output.slice(output.indexOf('[')));
      assert(payload.length === 2, 'wrong length');
      assert(payload[1].file === 'Beta Pack.RicochetLW', payload[1].file);
      assert(payload[0].image.endsWith('/images/alpha.jpg'), payload[0].image);
    });

    // ----------------------------------------------------------- show
    test('show accepts an id and a name', async () => {
      const byId = await exec({ action: 'show', positionals: ['1'] });
      assert(byId.includes('Alpha Pack'), byId);

      const byName = await exec({ action: 'show', positionals: ['beta pack'] });
      assert(byName.includes('Beta Pack'), byName);
    });

    test('show --json includes the resolved file and image', async () => {
      const output = await exec({ action: 'show', positionals: ['1'], json: true });
      const payload = JSON.parse(output.slice(output.indexOf('{')));
      assert(payload.file === 'Alpha Pack.RicochetI', payload.file);
      assert(payload.image.endsWith('/images/alpha.jpg'), payload.image);
    });

    test('show without a query fails', async () => {
      await rejects(() => exec({ action: 'show' }), 'requires the id or the name');
    });

    test('show with an unknown query fails', async () => {
      await rejects(() => exec({ action: 'show', positionals: ['nope'] }), 'No level set matches');
    });

    // ---------------------------------------------------------- image
    test('image prints the absolute URL', async () => {
      const output = await exec({ action: 'image', positionals: ['1'] });
      assert(output.includes('/images/alpha.jpg'), output);
    });

    test('image --json wraps the URL', async () => {
      const output = await exec({ action: 'image', positionals: ['1'], json: true });
      const payload = JSON.parse(output.slice(output.indexOf('{')));
      assert(payload.image.endsWith('/images/alpha.jpg'), payload.image);
    });

    test('image without a query fails', async () => {
      await rejects(() => exec({ action: 'image' }), 'requires the id or the name');
    });

    // ------------------------------------------------------- download
    test('download follows the redirect and writes the file', async () => {
      const output = await exec({
        action: 'download',
        positionals: ['1'],
        out: 'downloads',
      });

      assert(output.includes('Alpha Pack'), output);
      const file = join(root, 'downloads', 'Alpha Pack.RicochetI');
      assert(readFileSync(file, 'utf8') === 'level-bytes', 'wrong contents');
    });

    test('download --json returns the written paths', async () => {
      const output = await exec({
        action: 'download',
        positionals: ['1'],
        out: 'downloads-json',
        json: true,
      });
      const payload = JSON.parse(output.slice(output.indexOf('[')));
      assert(payload.length === 1, 'wrong length');
      assert(payload[0].bytes === 'level-bytes'.length, 'wrong size');
    });

    test('download accepts a date filter instead of a query', async () => {
      const output = await exec({
        action: 'download',
        date: '2020',
        out: 'downloads-filtered',
        json: true,
      });
      const payload = JSON.parse(output.slice(output.indexOf('[')));
      assert(payload.length === 1, 'wrong length');
      assert(payload[0].name === 'Alpha Pack', payload[0].name);
    });

    test('download without a query fails', async () => {
      await rejects(() => exec({ action: 'download' }), 'requires at least one');
    });

    // --------------------------------------------------------- submit
    test('submit uploads a .RicochetI file', async () => {
      const file = join(root, 'Upload.RicochetI');
      writeFileSync(file, 'payload');

      const output = await exec({ action: 'submit', positionals: ['Upload.RicochetI'] });
      assert(output.includes('Uploaded'), output);
    });

    test('submit rejects another extension', async () => {
      writeFileSync(join(root, 'Upload.zip'), 'payload');
      await rejects(() => exec({ action: 'submit', positionals: ['Upload.zip'] }), '.RicochetI');
    });

    test('submit requires a path', async () => {
      await rejects(() => exec({ action: 'submit' }), 'requires the path');
    });

    // ----------------------------------------------------------- rate
    test('rate uploads the ratings', async () => {
      const file = join(root, 'ratings.json');
      writeFileSync(
        file,
        JSON.stringify([{ playerName: 'player', levelSetName: 'Alpha Pack', overall: 10 }]),
      );

      const output = await exec({ action: 'rate', positionals: ['ratings.json'] });
      assert(output.includes('1 rating(s)'), output);
    });

    test('rate rejects a payload that is not an array', async () => {
      writeFileSync(join(root, 'ratings-object.json'), '{}');
      await rejects(
        () => exec({ action: 'rate', positionals: ['ratings-object.json'] }),
        'must contain a JSON array',
      );
    });

    test('rate requires a path', async () => {
      await rejects(() => exec({ action: 'rate' }), 'requires the path');
    });

    // -------------------------------------------------------- session
    test('session prints the cached fields', async () => {
      const output = await exec({ action: 'session' });
      assert(output.includes('4242'), output);
      assert(output.includes('Download URL'), output);
    });

    test('session --json prints the raw session', async () => {
      const output = await exec({ action: 'session', json: true });
      const payload = JSON.parse(output.slice(output.indexOf('{')));
      assert(payload.catalogUrl === catalogUrl, payload.catalogUrl);
      assert(payload.entries === 2, String(payload.entries));
    });

    // -------------------------------------------------------- convert
    test('decode writes JSON and encode restores the document', async () => {
      const source = join(root, 'Alpha.Pack.txt');
      writeFileSync(source, document(server.base), 'latin1');

      await exec({ action: 'decode', positionals: ['Alpha.Pack.txt'], out: 'decoded.json' });

      const decoded = JSON.parse(readFileSync(join(root, 'decoded.json'), 'utf8'));
      assert(decoded.class === 'CCatalogWebResponse', 'wrong class');
      assert(decoded.entries.length === 2, 'wrong entry count');

      await exec({ action: 'encode', positionals: ['decoded.json'], out: 'encoded.txt' });
      const round = readFileSync(join(root, 'encoded.txt'), 'latin1');
      assert(round.includes('Alpha Pack'), 'lost the entries');
      assert(round.includes('\r\n'), 'lost the line endings');
    });

    test('decode without a path fails', async () => {
      await rejects(() => exec({ action: 'decode' }), 'requires the path');
    });

    // --------------------------------------------------------- schema
    test('schema --json describes the schema', async () => {
      const output = await exec({ action: 'schema', json: true });
      const payload = JSON.parse(output.slice(output.indexOf('{')));
      assert(payload.header.length > 0, 'no header');
      assert(
        payload.columns.some((field) => field.key === 'rating'),
        'no rating column',
      );
    });

    test('schema prints a table', async () => {
      const output = await exec({ action: 'schema' });
      assert(output.includes('SessionID'), output);
      assert(output.includes('Download URL'), output);
    });

    // ------------------------------------------------------- validate
    test('validate checks a file', async () => {
      const output = await exec({ action: 'validate', positionals: ['Alpha.Pack.txt'] });
      assert(output.includes('2 level set(s)'), output);
      assert(output.includes('0 error(s)'), output);
    });

    test('validate --json returns the issues', async () => {
      const output = await exec({
        action: 'validate',
        positionals: ['Alpha.Pack.txt'],
        json: true,
      });
      const payload = JSON.parse(output.slice(output.indexOf('{')));
      assert(payload.ok === true, 'not ok');
      assert(Array.isArray(payload.issues), 'no issues array');
    });

    test('validate rejects a broken catalog', async () => {
      writeFileSync(
        join(root, 'broken.txt'),
        'CCatalogWebResponse\r\n{\r\nSuccess=1\r\n}\r\nid,name\r\n',
      );

      await rejects(
        () => exec({ action: 'validate', positionals: ['broken.txt'] }),
        'not a valid catalog',
      );
    });

    test('validate without a cache and without a file fails', async () => {
      const empty = tempDir('carom-catalog-empty-');

      try {
        await rejects(() => exec({ action: 'validate', root: empty }), 'No cached session');
      } finally {
        rmSync(empty, { recursive: true, force: true });
      }
    });

    // -------------------------------------------------------- unknown
    test('an unknown action fails', async () => {
      await rejects(() => exec({ action: 'nope' }), 'Unknown catalog sub-command');
    });

    test('a missing catalog URL fails with a hint', async () => {
      const empty = tempDir('carom-catalog-nourl-');

      try {
        await rejects(
          () => exec({ action: 'list', root: empty, catalogUrl: undefined }),
          'No catalog URL configured',
        );
      } finally {
        rmSync(empty, { recursive: true, force: true });
      }
    });
  } finally {
    // The server is closed once every case has run.
  }

  let passed = 0;
  let failed = 0;

  for (const [name, body] of assertions) {
    try {
      await body();
      passed += 1;
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  ${c.red(glyph.fail)} ${c.red(`${name}: ${message}`)}`);
    }
  }

  rmSync(root, { recursive: true, force: true });
  if (previousAppData === undefined) delete process.env.RI_APP_DATA_DIR;
  else process.env.RI_APP_DATA_DIR = previousAppData;
  await server.close();

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'catalog-command', passed, failed, elapsed };
}

// Allow running this file directly (`node test/catalog-command.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
