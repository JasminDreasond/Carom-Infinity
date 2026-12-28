import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

/**
 * Type-checks a tree of JSON files against the ambient interfaces in
 * `src/types/`.
 *
 * The check is delegated to `tsc`: one `.ts` module per interface is generated,
 * each importing the JSON files and assigning them to the type that is supposed
 * to describe them. A field that changes type (or a folder without an
 * interface) therefore fails the build instead of reaching the game.
 *
 * The same engine backs `npm run build` and `mods check`, so a document is
 * validated the exact same way whether it came from the installation or from a
 * community archive.
 *
 * @module utils/typecheck
 */

/**
 * Resolves the TypeScript type of one file inside a mixed folder.
 *
 * @callback TypeResolver
 * @param {string} file Absolute path of the JSON file.
 * @returns {string | null} The interface, or `null` to skip the file.
 */

/**
 * Folder under `dump/data/` -> TypeScript type of one entry.
 *
 * A folder maps to a single interface, a {@link TypeResolver} when it mixes
 * shapes, or `null` when nothing in it can be typed yet.
 *
 * @type {Readonly<Record<string, string | TypeResolver | null>>}
 */
export const DUMP_TYPES = Object.freeze({
  achievements: 'ReflexiveDocument<Achievement>',
  audio: 'AssetUrl',
  audio_groups: 'ReflexiveDocument<AudioGroup>',
  backgrounds: 'Background',
  brick_styles: 'BrickStyle',
  fonts: 'ReflexiveDocument | AssetUrl',
  game_types: 'ReflexiveDocument<GameType>',
  // `data/levels/` holds the level packs plus the two indexes the level browser
  // needs, so the interface depends on the file name.
  levels: (file) => {
    const name = file.slice(file.lastIndexOf('/') + 1);

    if (name === '_packs.json') return 'LevelPackSummary[]';
    if (name === '_quests.json') return 'Record<string, Quest>';
    return 'LevelPack';
  },
  mascot_animations: 'ReflexiveDocument<MascotAnimation>',
  misc: null,
  modules: 'ReflexiveDocument<ModuleInfo>',
  movies: 'AssetUrl',
  overlays: 'ReflexiveDocument<FrameOverlay>',
  particle_systems: 'ReflexiveDocument<ParticleSystem>',
  particles: 'ReflexiveDocument<ParticleGenerator>',
  powerups: 'PowerUp',
  // `data/profile/` holds the two save documents, which have different roots.
  profile: (file) => {
    const name = file.slice(file.lastIndexOf('/') + 1);

    if (name === 'Stats.dat.json') return 'Stats';
    if (name === 'Levelsets.dat.json') return 'Levelsets';
    return null;
  },
  scc: 'SccManifestEntry',
  ship_controls: 'ReflexiveDocument<ShipControl>',
  ships: 'Ship',
  sprites: 'SpriteEntry',
  textures: 'ReflexiveDocument<Texture>',
  tutorials: 'ReflexiveDocument<Tutorial>',
  ui_options: 'ReflexiveDocument<ReflexiveObject>',
  window_skins: 'ReflexiveDocument<WindowSkin>',
});

/**
 * Every interface the build is expected to exercise.
 *
 * `ReflexiveObject` is deliberately absent: it is the catch-all for the
 * documents that have no dedicated interface yet, so requiring it would make the
 * coverage check meaningless.
 *
 * @type {readonly string[]}
 */
export const EXPECTED_TYPES = Object.freeze([
  'Achievement',
  'AssetUrl',
  'AudioGroup',
  'Background',
  'BrickStyle',
  'FrameOverlay',
  'GameType',
  'LevelPack',
  'LevelPackSummary[]',
  'Levelsets',
  'MascotAnimation',
  'ModuleInfo',
  'ParticleGenerator',
  'ParticleSystem',
  'PowerUp',
  'Record<string, Quest>',
  // `data/fonts/` mixes the `CFont` documents with the copied TTF URLs.
  'ReflexiveDocument | AssetUrl',
  'SccManifestEntry',
  'Ship',
  'ShipControl',
  'SpriteEntry',
  'Stats',
  'Texture',
  'Tutorial',
  'WindowSkin',
]);

/**
 * Interfaces exercised by the build.
 *
 * @typedef {object} TypeCoverage
 * @property {string[]} covered Interfaces that were exercised at least once.
 * @property {string[]} missing Interfaces that were never exercised.
 */

/**
 * Reports which interfaces the build actually exercised.
 *
 * A type is covered as soon as one document was validated against it, so a
 * brand-new interface that no builder writes yet (or a folder that silently
 * stopped being produced) shows up here instead of going unnoticed.
 *
 * @param {readonly string[]} types Interfaces that were exercised.
 * @returns {TypeCoverage} The covered and missing interfaces.
 */
export function typeCoverage(types) {
  const seen = new Set(types.map((type) => /^ReflexiveDocument<(.+)>$/.exec(type)?.[1] ?? type));

  return {
    covered: EXPECTED_TYPES.filter((type) => seen.has(type)),
    missing: EXPECTED_TYPES.filter((type) => !seen.has(type)),
  };
}

/**
 * Files that share one interface.
 *
 * @typedef {object} TypeGroup
 * @property {string} label Module name, also used in the report.
 * @property {string} type TypeScript type of every file in the group.
 * @property {string[]} files Absolute paths of the JSON files.
 */

/**
 * Summary of a checked group.
 *
 * @typedef {object} TypeGroupResult
 * @property {string} label Module name.
 * @property {string} type TypeScript type of the group.
 * @property {number} count Number of files checked.
 */

/**
 * Result of a full type check.
 *
 * @typedef {object} TypeCheckResult
 * @property {number} files Total number of JSON files checked.
 * @property {TypeGroupResult[]} groups One entry per module, sorted by label.
 * @property {string[]} errors One entry per `tsc` diagnostic.
 */

/**
 * Recursively lists every JSON file below a directory.
 *
 * @param {string} dir Directory to walk.
 * @param {string[]} [out] Accumulator of absolute paths.
 * @returns {string[]} Absolute paths of the JSON files.
 */
export function walkJson(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }

  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkJson(full, out);
    else if (entry.name.endsWith('.json')) out.push(full);
  }

  return out;
}

/**
 * Groups every folder of a `dump/data` tree by the interface that describes it.
 *
 * A folder that maps to a single interface produces one group. A folder with a
 * {@link TypeResolver} is split file by file, so `data/levels/` can hold the
 * level packs next to the `_packs` and `_quests` indexes.
 *
 * @param {string} dataDir Absolute path to the `data` folder.
 * @returns {TypeGroup[]} One group per interface, sorted by label.
 */
export function groupDumpByType(dataDir) {
  let folders;
  try {
    folders = readdirSync(dataDir, { withFileTypes: true });
  } catch {
    return [];
  }

  /**
   * Groups collected so far.
   *
   * @type {TypeGroup[]}
   */
  const groups = [];

  for (const entry of folders) {
    if (!entry.isDirectory()) continue;

    const type = DUMP_TYPES[entry.name];
    if (type === undefined || type === null) continue;

    const files = walkJson(join(dataDir, entry.name)).sort();
    if (files.length === 0) continue;

    if (typeof type === 'string') {
      groups.push({ label: entry.name, type, files });
      continue;
    }

    /**
     * Files grouped by the interface they resolve to.
     *
     * @type {Map<string, string[]>}
     */
    const byType = new Map();

    for (const file of files) {
      const resolved = type(file);
      if (resolved === null) continue;

      const list = byType.get(resolved) ?? [];
      list.push(file);
      byType.set(resolved, list);
    }

    for (const [resolved, list] of byType) {
      groups.push({ label: `${entry.name}:${resolved}`, type: resolved, files: list });
    }
  }

  return groups.sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Writes one `.ts` module per group.
 *
 * @param {string} outDir Directory that receives the generated modules.
 * @param {TypeGroup[]} groups Groups to write.
 * @returns {void}
 */
function writeModules(outDir, groups) {
  for (const { label, type, files } of groups) {
    if (files.length === 0) continue;

    const lines = [
      '// Generated by the type checker — do not edit.',
      `// ${files.length} file(s) -> ${type}`,
      '',
      // `resolveJsonModule` widens every literal, so `"type": "sequence"`
      // arrives as `string`. `Widen` puts the literals back so the rest of the
      // interface is still checked field by field.
      'type Widen<T> = T extends string',
      '  ? string',
      '  : T extends readonly (infer U)[]',
      '    ? Widen<U>[]',
      '    : T extends object',
      '      ? { [K in keyof T]: Widen<T[K]> }',
      '      : T;',
      '',
    ];

    files.forEach((file, index) => {
      const specifier = relative(outDir, file).split('\\').join('/');
      lines.push(
        `import entry${index} from ${JSON.stringify(`./${specifier}`)} with { type: 'json' };`,
      );
    });

    lines.push('');

    files.forEach((file, index) => {
      const label = relative(outDir, file).split('\\').join('/');
      lines.push(`const value${index}: Widen<${type}> = entry${index};`);
      lines.push(`void value${index}; // ${label}`);
    });

    lines.push('');

    const slug = `${label}-${type}`.replace(/[^A-Za-z0-9]+/g, '-');
    writeFileSync(join(outDir, `${slug}.ts`), lines.join('\n'), 'utf8');
  }
}

/**
 * Whether this runtime can run `tsc`.
 *
 * The browser build of the desktop CLI has no Node.js, so the TypeScript
 * compiler cannot be spawned there.
 *
 * @returns {boolean} `true` when the runtime is Node.js.
 */
export function supportsTypecheck() {
  return typeof process !== 'undefined' && typeof process.versions?.node === 'string';
}

/**
 * Resolves the `tsc` entry point of the local TypeScript installation.
 *
 * The build must not depend on `npx` (it can reach the network) nor on a global
 * `tsc`, so the binary that ships with the `typescript` dependency is used.
 *
 * @param {string} cwd Project root, used to resolve `node_modules`.
 * @returns {{ command: string; args: string[] }} The command and its arguments.
 */
function resolveTsc(cwd) {
  try {
    const require = createRequire(join(cwd, 'package.json'));
    // `typescript/bin/tsc` is not an exported subpath, so the binary is
    // derived from the package location instead of being resolved directly.
    const manifest = require.resolve('typescript/package.json');
    const binary = join(dirname(manifest), 'bin', 'tsc');

    if (existsSync(binary)) return { command: process.execPath, args: [binary] };
  } catch {
    // Fall through to the PATH lookup below.
  }

  return { command: 'tsc', args: [] };
}

/**
 * Type-checks every group against `src/types/`.
 *
 * The generated modules are written to `options.outDir` when it is given and to
 * a throw-away folder under the OS temp directory otherwise. The scratch folder
 * must never live inside `dump/`: the production build zips that folder into
 * `r-dump.dat` and hashes every file it contains.
 *
 * @param {TypeGroup[]} groups Groups to check.
 * @param {{ outDir?: string; typesDir: string; cwd: string }} options
 *   `outDir` receives the generated modules, `typesDir` is the `src/types`
 *   folder and `cwd` is where `tsc` runs.
 * @returns {TypeCheckResult} The result of the check.
 */
export function checkTypes(groups, options) {
  if (!supportsTypecheck()) {
    throw new Error('checkTypes: the TypeScript compiler is not available in this environment.');
  }

  const outDir = options.outDir ?? mkdtempSync(join(tmpdir(), 'carom-typecheck-'));

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  try {
    writeModules(outDir, groups);

    // The generated folder lives outside the project, so it needs its own module
    // type: without it `tsc` treats the files as CommonJS and rejects the JSON
    // import attributes.
    writeFileSync(
      join(outDir, 'package.json'),
      `${JSON.stringify({ type: 'module' }, null, 2)}\n`,
      'utf8',
    );

    writeFileSync(
      join(outDir, 'tsconfig.json'),
      `${JSON.stringify(
        {
          compilerOptions: {
            target: 'ESNext',
            module: 'NodeNext',
            moduleResolution: 'NodeNext',
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            resolveJsonModule: true,
            allowSyntheticDefaultImports: true,
            // The generated modules only import JSON, so they need no ambient
            // types. Leaving `types` empty also keeps `tsc` from looking for
            // `@types/node` next to the throw-away `tsconfig.json`.
            types: [],
          },
          include: [join(options.typesDir, '**/*.d.ts').split('\\').join('/'), './*.ts'],
        },
        null,
        2,
      )}\n`,
      'utf8',
    );

    /**
     * Diagnostics reported by `tsc`.
     *
     * @type {string[]}
     */
    let errors = [];

    try {
      const tsc = resolveTsc(options.cwd);

      execFileSync(tsc.command, [...tsc.args, '--noEmit', '-p', join(outDir, 'tsconfig.json')], {
        cwd: options.cwd,
        stdio: 'pipe',
        encoding: 'utf8',
      });
    } catch (error) {
      const failure = /** @type {{ stdout?: unknown; stderr?: unknown; message?: unknown }} */ (
        error
      );
      const output = [failure.stdout, failure.stderr]
        .filter((chunk) => typeof chunk === 'string' && chunk.length > 0)
        .join('\n');

      errors = output
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);

      // `tsc` writes every diagnostic to stdout, so a non-zero exit with
      // nothing to show means it never got to type-check anything: it was
      // killed (OOM, timeout) or could not be spawned. Reporting "no errors"
      // here would turn a crashed check into a green build, so the failure
      // becomes a diagnostic of its own.
      if (errors.length === 0) {
        errors = [`tsc did not run to completion: ${String(failure.message ?? '')}`];
      }
    }

    const results = groups
      .map(({ label, type, files }) => ({ label, type, count: files.length }))
      .sort((a, b) => a.label.localeCompare(b.label));

    return {
      files: results.reduce((total, group) => total + group.count, 0),
      groups: results,
      errors,
    };
  } finally {
    // The generated modules are an implementation detail; keeping them around
    // would leak `.ts` files into the dump (and into the production archive).
    rmSync(outDir, { recursive: true, force: true });
  }
}
