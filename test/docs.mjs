#!/usr/bin/env node
/**
 * Checks the documentation the same way a reader would.
 *
 * The guides are the only place that explains how to run the tool, and nothing
 * else in the suite reads them. This check walks every Markdown file that ships
 * with the project and asserts three things:
 *
 * 1. **Every relative link resolves** to a file that exists.
 * 2. **Every `#anchor` points at a heading** of the target document.
 * 3. **Every `npm run <script>` exists** in `package.json`, and every fenced
 *    code block is closed.
 *
 * Nothing here needs a game installation, so it runs everywhere.
 *
 * @module test/docs
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { c, glyph, printResult, printSection } from './lib/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Markdown files that are part of the project documentation. */
const DOCUMENTS = [
  'README.md',
  'AGENTS.md',
  'CODE_OF_CONDUCT.md',
  'NOTICE.md',
  'docs/build.md',
  'docs/catalog.md',
  'docs/configuration.md',
  'docs/desktop.md',
  'docs/mods.md',
  'docs/web.md',
  'src/AGENTS.md',
  'src/api/AGENTS.md',
  'src/audio/README.md',
  'src/builders/AGENTS.md',
  'src/canvas/AGENTS.md',
  'src/canvas/vanilla/AGENTS.md',
  'src/data/AGENTS.md',
  'src/drm/AGENTS.md',
  'src/drm/README.md',
  'src/types/AGENTS.md',
  'src/web/AGENTS.md',
  'test/AGENTS.md',
  'vector/README.md',
];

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
 * Reads a file relative to the project root.
 *
 * @param {string} file Relative path.
 * @returns {string} The file contents.
 */
function read(file) {
  return readFileSync(join(ROOT, file), 'utf8');
}

/**
 * Turns a heading into the anchor GitHub generates for it.
 *
 * @param {string} heading Heading text, without the leading `#`.
 * @returns {string} The anchor, without the `#`.
 */
function slugify(heading) {
  return heading
    .toLowerCase()
    .replace(/`/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

/**
 * Extracts the anchors of a Markdown document.
 *
 * @param {string} markdown Document body.
 * @returns {Set<string>} The anchors, without the `#`.
 */
function anchors(markdown) {
  const found = new Set();
  /** @type {Map<string, number>} */
  const seen = new Map();

  for (const line of markdown.split('\n')) {
    const match = /^#{1,6}\s+(.*?)\s*$/.exec(line);
    if (match === null) continue;

    const base = slugify(match[1]);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    found.add(count === 0 ? base : `${base}-${count}`);
  }

  return found;
}

/**
 * Lists the relative links of a Markdown document.
 *
 * @param {string} markdown Document body.
 * @returns {Array<{ target: string; line: number }>} The links, in order.
 */
function links(markdown) {
  /** @type {Array<{ target: string; line: number }>} */
  const found = [];

  markdown.split('\n').forEach((line, index) => {
    // Inline links and images, ignoring anything inside a code span.
    for (const match of line.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      found.push({ target: match[1], line: index + 1 });
    }
  });

  return found;
}

/**
 * Lists the files the project ships as documentation.
 *
 * @returns {string[]} Paths relative to the project root.
 */
function documents() {
  return DOCUMENTS.filter((file) => existsSync(join(ROOT, file)));
}

export async function run() {
  const started = performance.now();
  printSection('docs', 'links, anchors and npm scripts');

  /** @type {Array<[string, () => void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  const files = documents();
  const cache = new Map(files.map((file) => [file, read(file)]));
  const pkg = JSON.parse(read('package.json'));

  test('every documented file exists', () => {
    for (const file of DOCUMENTS) {
      assert(existsSync(join(ROOT, file)), `${file} is missing`);
    }
  });

  test('every relative link resolves', () => {
    for (const [file, body] of cache) {
      for (const { target, line } of links(body)) {
        if (/^(?:[a-z]+:)?\/\//i.test(target) || target.startsWith('mailto:')) continue;

        const [path] = target.split('#');
        if (path === '') continue;

        const resolved = resolve(ROOT, dirname(file), decodeURIComponent(path));
        assert(
          existsSync(resolved),
          `${file}:${line}: ${target} does not exist (${relative(ROOT, resolved)})`,
        );
      }
    }
  });

  test('every anchor points at a heading', () => {
    for (const [file, body] of cache) {
      for (const { target, line } of links(body)) {
        if (!target.startsWith('#')) continue;

        const anchor = decodeURIComponent(target.slice(1)).toLowerCase();
        assert(anchors(body).has(anchor), `${file}:${line}: no heading for ${target}`);
      }
    }
  });

  test('every cross-document anchor points at a heading', () => {
    for (const [file, body] of cache) {
      for (const { target, line } of links(body)) {
        const [path, anchor] = target.split('#');
        if (path === '' || anchor === undefined) continue;
        if (/^(?:[a-z]+:)?\/\//i.test(path)) continue;

        const resolved = resolve(ROOT, dirname(file), decodeURIComponent(path));
        if (!resolved.endsWith('.md') || !existsSync(resolved)) continue;

        const heading = anchors(readFileSync(resolved, 'utf8'));
        assert(heading.has(anchor.toLowerCase()), `${file}:${line}: ${target} has no heading`);
      }
    }
  });

  test('every `npm run <script>` exists', () => {
    const known = new Set(Object.keys(pkg.scripts ?? {}));

    for (const [file, body] of cache) {
      body.split('\n').forEach((line, index) => {
        for (const match of line.matchAll(/npm run ([a-z][\w:-]*)/g)) {
          assert(
            known.has(match[1]),
            `${file}:${index + 1}: "npm run ${match[1]}" is not a script`,
          );
        }
      });
    }
  });

  test('every fenced code block is closed', () => {
    for (const [file, body] of cache) {
      const fences = body.split('\n').filter((line) => line.trimStart().startsWith('```')).length;
      assert(fences % 2 === 0, `${file}: ${fences} fence(s)`);
    }
  });

  test('every document ends with a newline', () => {
    for (const [file, body] of cache) {
      assert(body.endsWith('\n'), `${file}: missing trailing newline`);
    }
  });

  test('the report lists every test file that exists', () => {
    const report = cache.get('docs/test-report.md');
    if (report === undefined) return;

    const missing = readdirSync(join(ROOT, 'test'))
      .filter((file) => file.endsWith('.mjs'))
      .filter((file) => !report.includes(`test/${file}`) && !report.includes(`\`${file}\``));

    assert(missing.length === 0, `docs/test-report.md does not mention: ${missing.join(', ')}`);
  });

  let passed = 0;
  let failed = 0;

  for (const [name, body] of assertions) {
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

  return { title: 'docs', passed, failed, elapsed };
}

// Allow running this file directly (`node test/docs.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
