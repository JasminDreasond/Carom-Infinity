#!/usr/bin/env node
/**
 * Validates the JSON Schemas that ship in the repository root.
 *
 * There are two, and neither is read by the runtime:
 *
 * - `ricochet.config.schema.json` is what gives an editor autocomplete for
 *   `ricochet.config.json`. If it drifts from `src/builders/config.js`, the
 *   editor is confidently wrong, which is worse than no schema at all.
 * - `dump.schema.json` describes everything the builders write under
 *   `dump/data/`. It is the only machine-readable contract for a consumer that
 *   is not the TypeScript build.
 *
 * The check has three layers:
 *
 * 1. **Well-formed** — both files parse, use draft-07 and resolve every `$ref`.
 * 2. **Self-consistent** — every `required` names a declared property, every
 *    definition is reachable, and every property is documented.
 * 3. **In sync with the code** — every key `config.js` reads from the file is
 *    in the schema, the example config validates, and the repository's own
 *    `ricochet.config.json` does too.
 *
 * @module test/schemas
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { c, glyph, printResult, printSection } from './lib/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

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
 * Reads and parses a JSON file.
 *
 * @param {string} name File name, relative to the project root.
 * @returns {any} The parsed document.
 */
function readJson(name) {
  return JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'));
}

/**
 * Collects every `$ref` in a schema.
 *
 * @param {unknown node Node to walk.
 * @param {string[]} [out] Accumulator.
 * @returns {string[]} The references, in document order.
 */
function collectRefs(node, out = []) {
  if (node === null || typeof node !== 'object') return out;

  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, out);
    return out;
  }

  for (const [key, value] of Object.entries(node)) {
    if (key === '$ref' && typeof value === 'string') out.push(value);
    else collectRefs(value, out);
  }

  return out;
}

/**
 * Collects every named definition and property that has no `description`.
 *
 * Array `items` are skipped on purpose: `{ "type": "string" }` is already the
 * most specific thing that can be said about an item, and forcing a
 * description there is noise.
 *
 * @param {any} schema Schema to walk.
 * @param {string} [path] Current JSON pointer, for the error message.
 * @returns {string[]} The paths without a description.
 */
function undocumented(schema, path = '#') {
  if (schema === null || typeof schema !== 'object') return [];

  /** @type {string[]} */
  const missing = [];

  for (const [name, definition] of Object.entries(schema.definitions ?? {})) {
    if (typeof definition?.description !== 'string') missing.push(`${path}/definitions/${name}`);
    missing.push(...undocumented(definition, `${path}/definitions/${name}`));
  }

  for (const [name, property] of Object.entries(schema.properties ?? {})) {
    if (typeof property?.description !== 'string') missing.push(`${path}/properties/${name}`);
    missing.push(...undocumented(property, `${path}/properties/${name}`));
  }

  return missing;
}

/**
 * Resolves a local `#/definitions/Name` reference.
 *
 * @param {any} schema Schema that owns the definitions.
 * @param {string} ref Reference to resolve.
 * @returns {unknown} The referenced sub-schema.
 */
function resolveRef(schema, ref) {
  if (!ref.startsWith('#/')) throw new Error(`not a local reference: ${ref}`);

  return ref
    .slice(2)
    .split('/')
    .reduce((node, key) => (node === undefined ? undefined : node[key]), schema);
}

/**
 * Minimal draft-07 validator for the subset the config schema uses.
 *
 * @param {any} schema Schema to enforce.
 * @param {unknown value Value to validate.
 * @param {string} [path] JSON pointer, for the error message.
 * @returns {string[]} One message per violation.
 */
function validate(schema, value, path = '$') {
  if (schema === true || schema === undefined) return [];
  if (schema === false) return [`${path}: schema is false`];

  if (schema.$ref !== undefined) {
    throw new Error(`${path}: nested $ref is not supported by this checker`);
  }

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;

    if (!types.includes(actual)) {
      return [`${path}: expected ${types.join('|')}, got ${actual}`];
    }
  }

  if (schema.enum !== undefined && !schema.enum.includes(value)) {
    return [`${path}: ${JSON.stringify(value)} is not one of ${schema.enum.join(', ')}`];
  }

  if (schema.format === 'uri' && typeof value === 'string') {
    try {
      new URL(value);
    } catch {
      return [`${path}: ${JSON.stringify(value)} is not a URL`];
    }
  }

  if (schema.type === 'object' || schema.properties !== undefined) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return [];

    const errors = [];
    const properties = schema.properties ?? {};

    for (const key of schema.required ?? []) {
      if (!(key in value)) errors.push(`${path}.${key}: required`);
    }

    for (const [key, child] of Object.entries(value)) {
      if (properties[key] !== undefined) {
        errors.push(...validate(properties[key], child, `${path}.${key}`));
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}.${key}: not allowed`);
      }
    }

    return errors;
  }

  return [];
}

export async function run() {
  const started = performance.now();
  printSection('schemas', 'the JSON Schemas in the repository root');

  /** @type {Array<[string, () => void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  const configSchema = readJson('ricochet.config.schema.json');
  const dumpSchema = readJson('dump.schema.json');

  // ------------------------------------------------------------ shared
  test('both schemas are draft-07 documents', () => {
    for (const [name, schema] of [
      ['ricochet.config.schema.json', configSchema],
      ['dump.schema.json', dumpSchema],
    ]) {
      assert(
        schema.$schema === 'http://json-schema.org/draft-07/schema#',
        `${name}: unexpected $schema`,
      );
      assert(typeof schema.$id === 'string', `${name}: missing $id`);
      assert(typeof schema.title === 'string', `${name}: missing title`);
      assert(typeof schema.description === 'string', `${name}: missing description`);
    }
  });

  test('every $ref points at a definition that exists', () => {
    for (const [name, schema] of [
      ['ricochet.config.schema.json', configSchema],
      ['dump.schema.json', dumpSchema],
    ]) {
      for (const ref of collectRefs(schema)) {
        assert(resolveRef(schema, ref) !== undefined, `${name}: ${ref} does not resolve`);
      }
    }
  });

  test('every typed node is documented', () => {
    for (const [name, schema] of [
      ['ricochet.config.schema.json', configSchema],
      ['dump.schema.json', dumpSchema],
    ]) {
      const missing = undocumented(schema);
      assert(missing.length === 0, `${name}: no description at ${missing.join(', ')}`);
    }
  });

  // ----------------------------------------------------------- config
  test('every required config property is declared', () => {
    for (const [key, property] of Object.entries(configSchema.properties)) {
      assert(property !== null && typeof property === 'object', `${key}: not an object`);
    }

    for (const key of configSchema.required ?? []) {
      assert(key in configSchema.properties, `${key}: required but not declared`);
    }
  });

  test('the config schema refuses unknown keys', () => {
    assert(configSchema.additionalProperties === false, 'additionalProperties must be false');
  });

  test('every key config.js reads from the file is in the schema', () => {
    const source = readFileSync(new URL('../src/builders/config.js', import.meta.url), 'utf8');
    const keys = new Set(
      [...source.matchAll(/fileConfig\.([A-Za-z_][A-Za-z0-9_]*)/g)].map((match) => match[1]),
    );

    assert(keys.size > 0, 'no fileConfig.<key> read found');

    for (const key of keys) {
      assert(key in configSchema.properties, `config.js reads "${key}" but the schema omits it`);
    }
  });

  test('the example config is valid', () => {
    const example = readJson('ricochet.config.example.json');
    const errors = validate(configSchema, example);
    assert(errors.length === 0, errors.join('\n'));
  });

  test('the example config points at the schema next to it', () => {
    const example = readJson('ricochet.config.example.json');
    assert(example.$schema === './ricochet.config.schema.json', 'unexpected $schema');
  });

  test("the repository's own config is valid", () => {
    if (!existsSync(new URL('../ricochet.config.json', import.meta.url))) return;

    const config = readJson('ricochet.config.json');
    const errors = validate(configSchema, config);
    assert(errors.length === 0, errors.join('\n'));
  });

  test('the schema rejects an unknown key and a wrong type', () => {
    assert(validate(configSchema, { nope: true }).length > 0, 'accepted an unknown key');
    assert(validate(configSchema, { clean: 'yes' }).length > 0, 'accepted a string for a boolean');
    assert(validate(configSchema, { mode: 'fast' }).length > 0, 'accepted an unknown mode');
    assert(validate(configSchema, { catalog_url: 'not a url' }).length > 0, 'accepted a bad URL');
  });

  // ------------------------------------------------------------- dump
  test('every dump definition is reachable from the root', () => {
    const definitions = Object.keys(dumpSchema.definitions);
    const reachable = new Set();

    /**
     * Marks a definition and everything it references.
     *
     * @param {string} name Definition name.
     * @returns {void}
     */
    const visit = (name) => {
      if (reachable.has(name)) return;
      reachable.add(name);

      for (const ref of collectRefs(dumpSchema.definitions[name])) {
        const target = ref.replace('#/definitions/', '');
        if (target !== name) visit(target);
      }
    };

    for (const ref of collectRefs(dumpSchema.anyOf)) {
      visit(ref.replace('#/definitions/', ''));
    }

    const orphans = definitions.filter((name) => !reachable.has(name));
    assert(orphans.length === 0, `unreachable definition(s): ${orphans.join(', ')}`);
  });

  test('every dump "required" names a declared property', () => {
    for (const [name, definition] of Object.entries(dumpSchema.definitions)) {
      for (const key of definition.required ?? []) {
        assert(
          definition.properties !== undefined && key in definition.properties,
          `${name}.${key}: required but not declared`,
        );
      }
    }
  });

  test('every dump definition has a description', () => {
    for (const [name, definition] of Object.entries(dumpSchema.definitions)) {
      assert(
        typeof definition.description === 'string' && definition.description.length > 0,
        `${name}: missing description`,
      );
    }
  });

  // ------------------------------------------------------------ report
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

  return { title: 'schemas', passed, failed, elapsed };
}

// Allow running this file directly (`node test/schemas.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
