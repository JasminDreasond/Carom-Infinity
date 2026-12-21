import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';

import {
  logCatalogFields,
  logCatalogInfo,
  logCatalogSuccess,
  logCatalogTable,
  style,
} from '#utils/logger.js';
import { resolveCatalogUrl, resolveRoot } from '#builders/config.js';
import {
  decodeCatalogText,
  encodeCatalogText,
  entryExtension,
  entryFileName,
  entryImageUrl,
  findEntry,
  getHeader,
  parseCatalog,
  serializeCatalog,
} from '#builders/utils/catalog.js';
import {
  downloadLevelSet,
  fetchCatalog,
  resolveDownloadUrl,
  submitLevelSet,
  syncRatings,
} from '#builders/catalog/client.js';
import {
  createSession,
  readSession,
  requireSession,
  sessionCatalog,
  writeSession,
} from '#builders/catalog/session.js';
import {
  createDateFilter,
  describeDateFilter,
  intersectDateFilters,
  isDateFilterEmpty,
  matchesDateFilter,
  parseDateFilter,
} from '#builders/catalog/dates.js';
import {
  assertValidCatalog,
  describeSchema,
  formatIssues,
  validateCatalog,
} from '#builders/catalog/schema.js';

/**
 * The parsed command line.
 *
 * @typedef {import('#builders/cli.js').CliOptions} CliOptions
 */

/**
 * Parsed catalog document.
 *
 * @typedef {import('#builders/utils/catalog.js').Catalog} Catalog
 */

/**
 * One catalog row.
 *
 * @typedef {import('#builders/utils/catalog.js').CatalogEntry} CatalogEntry
 */

/** Columns printed by `catalog list` when the terminal is narrow. */
const LIST_COLUMNS = ['id', 'name', 'author', 'rounds', 'rating', 'downloads'];

/**
 * Prints a JSON payload, which is the only thing `--json` writes to stdout.
 *
 * @param {unknown} payload Value to serialise.
 * @returns {void}
 */
function printJson(payload) {
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

/**
 * Resolves the catalog URL from the CLI, the environment or the config file.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {string} The catalog URL.
 * @throws {Error} When no catalog URL is configured.
 */
function requireCatalogUrl(cli) {
  const url = resolveCatalogUrl(resolveRoot(cli), cli.catalogUrl);

  if (url === null) {
    throw new Error(
      'No catalog URL configured.\n' +
        'Set "catalog_url" in ricochet.config.json, pass --url <url>, or set RI_CATALOG_URL.',
    );
  }

  return url;
}

/**
 * Downloads the catalog and refreshes the cached session.
 *
 * This is the **only** function that touches the network. Every other command
 * goes through {@link loadCachedCatalog}.
 *
 * @param {CliOptions} cli The parsed command line.
 * @param {string} catalogUrl Catalog URL.
 * @returns {Promise<{ catalog: Catalog; text: string }>} The catalog and its raw text.
 */
async function downloadCatalog(cli, catalogUrl) {
  if (!cli.json) logCatalogInfo(`Downloading ${style.gray(catalogUrl)}`);

  const buffer = await fetchCatalog(catalogUrl, { timeout: cli.timeout });
  const text = decodeCatalogText(buffer);
  const catalog = parseCatalog(text);

  // The document comes from the network: never cache (or return) something the
  // rest of the CLI cannot trust.
  if (!cli.json)
    logCatalogInfo(`Validating ${style.bold(String(catalog.entries.length))} level set(s)`);
  assertValidCatalog(catalog, { source: catalogUrl, strict: cli.strict });

  const session = createSession(catalog, { catalogUrl, document: text });
  const file = await writeSession(cli.root ?? process.cwd(), session);

  if (!cli.json) {
    logCatalogInfo(
      `Cached session ${style.gray(session.fields.SessionID ?? '?')} ` +
        `(${catalog.entries.length} level set(s)) in ${style.gray(file)}`,
    );
  }

  return { catalog, text };
}

/**
 * Reads the catalog from the cache, downloading it first when `--force` is set.
 *
 * @param {CliOptions} cli The parsed command line.
 * @param {string} catalogUrl Catalog URL.
 * @returns {Promise<{ catalog: Catalog; text: string }>} The catalog and its raw text.
 */
async function loadCachedCatalog(cli, catalogUrl) {
  if (cli.force) return downloadCatalog(cli, catalogUrl);

  if (!cli.json) logCatalogInfo('Reading the cached catalog');

  const session = await requireSession(cli.root ?? process.cwd(), catalogUrl, {
    strict: cli.strict,
  });

  return { catalog: sessionCatalog(session), text: session.document };
}

/**
 * Reads a catalog from a local file instead of the cache.
 *
 * @param {string} file Path to the catalog file.
 * @returns {Promise<{ catalog: Catalog; text: string }>} The catalog and its raw text.
 */
async function loadCatalogFile(file) {
  const buffer = await readFile(file);
  const text = decodeCatalogText(buffer);
  return { catalog: parseCatalog(text), text };
}

/**
 * Builds the summary of one catalog entry.
 *
 * @param {Catalog} catalog Catalog that owns the entry.
 * @param {CatalogEntry} entry Entry to summarise.
 * @returns {Record<string, string>} The summary row.
 */
function summarize(catalog, entry) {
  return {
    id: entry.id ?? '',
    name: entry.name ?? '',
    author: entry.author ?? '',
    rounds: entry.rounds ?? '',
    date: entry.date ?? '',
    rating: entry.rating ?? '',
    downloads: entry.downloads ?? '',
    tags: entry.tags ?? '',
    file: entryFileName(entry),
    image: entryImageUrl(catalog, entry) ?? '',
  };
}

/**
 * Builds the publication-date filter described by the command line.
 *
 * Every flag is parsed on its own and the results are intersected, so the
 * pieces compose: `--year 2020 --month 5` is "May 2020" and
 * `--date '2020, 2022'` is "2020 or 2022". The heavy lifting lives in
 * [`dates.js`](../dates.js); this function only maps flags onto it.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {import('#builders/catalog/dates.js').DateFilter} The filter.
 * @throws {Error} When one of the values is not a date.
 */
function buildDateFilter(cli) {
  /** @type {import('#builders/catalog/dates.js').DateFilter[]} */
  const filters = [];

  /**
   * Adds a date expression, ignoring the empty ones.
   *
   * @param {string | undefined} expression Expression to parse.
   * @returns {void}
   */
  const add = (expression) => {
    if (expression === undefined) return;

    const text = String(expression).trim();
    if (text.length > 0) filters.push(parseDateFilter(text));
  };

  add(cli.date);
  add(cli.from === undefined ? undefined : `>=${cli.from}`);
  add(cli.to === undefined ? undefined : `<=${cli.to}`);
  add(cli.after === undefined ? undefined : `>${cli.after}`);
  add(cli.before === undefined ? undefined : `<${cli.before}`);
  add(cli.on);

  if (cli.year !== undefined || cli.month !== undefined || cli.day !== undefined) {
    filters.push(createDateFilter({ year: cli.year, month: cli.month, day: cli.day }));
  }

  return filters.reduce(intersectDateFilters, createDateFilter());
}

/**
 * Answers whether an entry matches the free-text filter.
 *
 * @param {CatalogEntry} entry Entry to test.
 * @param {string} needle Lower-case text to look for.
 * @returns {boolean} `true` when the entry matches.
 */
function matchesQuery(entry, needle) {
  if (needle.length === 0) return true;

  return (
    (entry.name ?? '').toLowerCase().includes(needle) ||
    (entry.author ?? '').toLowerCase().includes(needle) ||
    (entry.tags ?? '').toLowerCase().includes(needle)
  );
}

/**
 * Applies `--query` and the date flags to the catalog.
 *
 * @param {Catalog} catalog Catalog to filter.
 * @param {CliOptions} cli The parsed command line.
 * @param {import('#builders/catalog/dates.js').DateFilter} [dateFilter] Pre-built date filter.
 * @returns {CatalogEntry[]} The matching entries, in server order.
 */
function selectEntries(catalog, cli, dateFilter = buildDateFilter(cli)) {
  const needle = cli.query?.toLowerCase() ?? '';

  return catalog.entries.filter(
    (entry) => matchesDateFilter(entry.date ?? '', dateFilter) && matchesQuery(entry, needle),
  );
}

/**
 * `catalog fetch` — downloads the catalog, caches the session and writes the
 * document (raw and/or JSON) to disk.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>} Resolves once the command finishes.
 */
async function fetchCommand(cli) {
  const catalogUrl = requireCatalogUrl(cli);
  const { catalog, text } = await downloadCatalog(cli, catalogUrl);

  if (cli.out !== undefined) {
    const destination = resolve(cli.root ?? process.cwd(), cli.out);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, encodeCatalogText(text));
    if (!cli.json) logCatalogSuccess(`Wrote ${style.gray(destination)}`);
  }

  if (cli.json) {
    printJson({
      catalogUrl,
      class: catalog.class,
      header: Object.fromEntries(catalog.header.map((field) => [field.key, field.value])),
      columns: catalog.columns,
      count: catalog.entries.length,
      entries: catalog.entries.map((entry) => summarize(catalog, entry)),
    });
    return;
  }

  logCatalogSuccess(`${style.bold(String(catalog.entries.length))} level set(s) in the catalog.`);
}

/**
 * `catalog session` — prints the cached header fields.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>} Resolves once the command finishes.
 */
async function sessionCommand(cli) {
  const catalogUrl = requireCatalogUrl(cli);
  const session = await readSession(cli.root ?? process.cwd(), catalogUrl);

  if (session === null) {
    throw new Error(`No cached session for ${catalogUrl}. Run "catalog fetch" first.`);
  }

  if (cli.json) {
    printJson(session);
    return;
  }

  logCatalogFields(session.fields);
}

/**
 * `catalog list` — lists the level sets of the catalog.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>} Resolves once the command finishes.
 */
async function listCommand(cli) {
  const { catalog } = await loadCachedCatalog(cli, requireCatalogUrl(cli));
  const dateFilter = buildDateFilter(cli);
  const entries = selectEntries(catalog, cli, dateFilter);
  const limited = cli.limit === undefined ? entries : entries.slice(0, cli.limit);

  if (cli.json) {
    printJson(limited.map((entry) => summarize(catalog, entry)));
    return;
  }

  logCatalogTable({
    columns: LIST_COLUMNS,
    rows: limited.map((entry) => ({
      id: entry.id ?? '',
      name: entry.name ?? '',
      author: entry.author ?? '',
      rounds: entry.rounds ?? '',
      rating: entry.rating ?? '',
      downloads: entry.downloads ?? '',
    })),
    align: { id: 'right', rounds: 'right', rating: 'right', downloads: 'right' },
  });

  const suffix = isDateFilterEmpty(dateFilter) ? '' : ` (${describeDateFilter(dateFilter)})`;

  logCatalogSuccess(
    `${style.bold(String(limited.length))} of ${catalog.entries.length} level set(s)${suffix}.`,
  );
}

/**
 * `catalog show <query>` — prints one level set.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>} Resolves once the command finishes.
 */
async function showCommand(cli) {
  const query = cli.positionals[0];

  if (query === undefined) {
    throw new Error('catalog show requires the id or the name of a level set.');
  }

  const { catalog } = await loadCachedCatalog(cli, requireCatalogUrl(cli));
  const entry = findEntry(catalog, query);

  if (entry === undefined) {
    throw new Error(`No level set matches ${JSON.stringify(query)}.`);
  }

  if (cli.json) {
    printJson({ ...entry, file: entryFileName(entry), image: entryImageUrl(catalog, entry) });
    return;
  }

  const image = entryImageUrl(catalog, entry);
  logCatalogFields(image === null ? entry : { ...entry, image });
}

/**
 * `catalog download <query...>` — downloads level sets through `Download URL`.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>} Resolves once the command finishes.
 */
async function downloadCommand(cli) {
  const { catalog } = await loadCachedCatalog(cli, requireCatalogUrl(cli));
  const downloadUrl = getHeader(catalog, 'Download URL');

  if (downloadUrl === undefined) {
    throw new Error('The catalog does not advertise a "Download URL".');
  }

  const queries = cli.positionals;
  const filtered = queries.length === 0;
  const dateFilter = buildDateFilter(cli);

  if (filtered && cli.query === undefined && isDateFilterEmpty(dateFilter)) {
    throw new Error(
      'catalog download requires at least one level set id or name, or a --query/date filter.',
    );
  }

  const selected = filtered
    ? selectEntries(catalog, cli)
    : queries.map((query) => {
        const entry = findEntry(catalog, query);

        if (entry === undefined) {
          throw new Error(`No level set matches ${JSON.stringify(query)}.`);
        }

        return entry;
      });

  const outDir = resolve(cli.root ?? process.cwd(), cli.out ?? '.');
  await mkdir(outDir, { recursive: true });

  /**
   * Files downloaded so far.
   *
   * @type {Array<{ id: string; name: string; file: string; bytes: number }>}
   */
  const results = [];

  for (const entry of selected) {
    const fileName = entryFileName(entry);
    const { data } = await downloadLevelSet(downloadUrl, fileName, { timeout: cli.timeout });
    const destination = resolve(outDir, fileName);

    await writeFile(destination, data);
    results.push({
      id: entry.id ?? '',
      name: entry.name ?? '',
      file: destination,
      bytes: data.length,
    });

    if (!cli.json)
      logCatalogSuccess(`${style.bold(entry.name ?? fileName)} ${style.gray(destination)}`);
  }

  if (cli.json) printJson(results);
}

/**
 * `catalog image <query>` — prints the absolute URL of a thumbnail.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>} Resolves once the command finishes.
 */
async function imageCommand(cli) {
  const query = cli.positionals[0];

  if (query === undefined) {
    throw new Error('catalog image requires the id or the name of a level set.');
  }

  const { catalog } = await loadCachedCatalog(cli, requireCatalogUrl(cli));
  const entry = findEntry(catalog, query);

  if (entry === undefined) {
    throw new Error(`No level set matches ${JSON.stringify(query)}.`);
  }

  const url = entryImageUrl(catalog, entry);

  if (url === null) {
    throw new Error(`${entry.name} has no image.`);
  }

  if (cli.json) {
    printJson({ id: entry.id ?? '', name: entry.name ?? '', image: url });
    return;
  }

  process.stdout.write(`${url}\n`);
}

/**
 * `catalog submit <file>` — uploads a level set through the `Submit URL` form.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>} Resolves once the command finishes.
 */
async function submitCommand(cli) {
  const source = cli.positionals[0];

  if (source === undefined) {
    throw new Error('catalog submit requires the path to a .RicochetI file.');
  }

  const { catalog } = await loadCachedCatalog(cli, requireCatalogUrl(cli));
  const submitUrl = getHeader(catalog, 'Submit URL');

  if (submitUrl === undefined) {
    throw new Error('The catalog does not advertise a "Submit URL".');
  }

  const path = resolve(cli.root ?? process.cwd(), source);
  const data = await readFile(path);
  const fileName = basename(path);

  if (!fileName.endsWith('.RicochetI')) {
    throw new Error('The file name must end with a .RicochetI extension.');
  }

  const session = await readSession(cli.root ?? process.cwd(), requireCatalogUrl(cli));
  const result = await submitLevelSet(
    submitUrl,
    { fileName, data, sessionId: session?.fields.SessionID },
    { timeout: cli.timeout },
  );

  if (cli.json) {
    printJson(result);
    return;
  }

  if (!result.success) {
    throw new Error(result.error.length > 0 ? result.error : 'The server rejected the upload.');
  }

  logCatalogSuccess(`Uploaded ${style.bold(fileName)}.`);
}

/**
 * `catalog rate` — uploads player ratings through the `Rate URL` form.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>} Resolves once the command finishes.
 */
async function rateCommand(cli) {
  const source = cli.positionals[0];

  if (source === undefined) {
    throw new Error('catalog rate requires the path to a JSON file with the ratings.');
  }

  const { catalog } = await loadCachedCatalog(cli, requireCatalogUrl(cli));
  const rateUrl = getHeader(catalog, 'Rate URL');

  if (rateUrl === undefined) {
    throw new Error('The catalog does not advertise a "Rate URL".');
  }

  const path = resolve(cli.root ?? process.cwd(), source);
  const rows = JSON.parse(await readFile(path, 'utf8'));

  if (!Array.isArray(rows)) {
    throw new Error(`${source} must contain a JSON array of ratings.`);
  }

  const session = await readSession(cli.root ?? process.cwd(), requireCatalogUrl(cli));
  const result = await syncRatings(rateUrl, rows, {
    sessionId: session?.fields.SessionID,
    timeout: cli.timeout,
  });

  if (cli.json) {
    printJson({ status: result.status, ratings: rows.length });
    return;
  }

  logCatalogSuccess(`Uploaded ${style.bold(String(rows.length))} rating(s).`);
}

/**
 * `catalog encode` / `catalog decode` — converts between the wire format and JSON.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>} Resolves once the command finishes.
 */
async function convertCommand(cli) {
  const source = cli.positionals[0];

  if (source === undefined) {
    throw new Error(`catalog ${cli.action} requires the path to a file.`);
  }

  const path = resolve(cli.root ?? process.cwd(), source);

  if (cli.action === 'decode') {
    const { catalog } = await loadCatalogFile(path);
    const payload = {
      class: catalog.class,
      header: catalog.header,
      columns: catalog.columns,
      entries: catalog.entries,
    };

    const serialized = `${JSON.stringify(payload, null, 2)}\n`;

    if (cli.out === undefined) {
      process.stdout.write(serialized);
      return;
    }

    const destination = resolve(cli.root ?? process.cwd(), cli.out);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, serialized, 'utf8');
    logCatalogSuccess(`Wrote ${style.gray(destination)}`);
    return;
  }

  const payload = JSON.parse(await readFile(path, 'utf8'));
  const text = serializeCatalog({
    class: payload.class ?? 'CCatalogWebResponse',
    eol: '\r\n',
    header: payload.header ?? [],
    columns: payload.columns ?? [],
    entries: payload.entries ?? [],
  });

  const destination = resolve(cli.root ?? process.cwd(), cli.out ?? `${path}.txt`);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, encodeCatalogText(text));
  logCatalogSuccess(`Wrote ${style.gray(destination)}`);
}

/**
 * `catalog validate [file]` - checks a catalog against the schema.
 *
 * Without an argument it validates the cached session, which is what every
 * other command consumes. With a path it validates that file instead, so a
 * captured document can be inspected before it is ever cached.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>}
 * @throws {Error} When the catalog is not valid.
 */
async function validateCommand(cli) {
  const source = cli.positionals[0];

  /**
   * Catalog to validate.
   *
   * @type {Catalog}
   */
  let catalog;
  /**
   * Label used in the report.
   *
   * @type {string}
   */
  let label;

  if (source === undefined) {
    const catalogUrl = requireCatalogUrl(cli);
    const session = await readSession(cli.root ?? process.cwd(), catalogUrl);

    if (session === null) {
      throw new Error(`No cached session for ${catalogUrl}. Run "catalog fetch" first.`);
    }

    catalog = sessionCatalog(session);
    label = catalogUrl;
  } else {
    const loaded = await loadCatalogFile(resolve(cli.root ?? process.cwd(), source));
    catalog = loaded.catalog;
    label = source;
  }

  if (!cli.json) logCatalogInfo(`Validating ${style.gray(label)}`);

  const result = validateCatalog(catalog);
  const errors = result.issues.filter((issue) => issue.severity === 'error');
  const warnings = result.issues.filter((issue) => issue.severity === 'warning');

  if (cli.json) {
    printJson({ source: label, ...result });
  } else {
    for (const line of formatIssues(result)) logCatalogInfo(line);
    logCatalogSuccess(
      `${style.bold(String(catalog.entries.length))} level set(s), ` +
        `${result.checked} value(s) checked, ` +
        `${errors.length} error(s), ${warnings.length} warning(s).`,
    );
  }

  if (!result.ok || (cli.strict === true && warnings.length > 0)) {
    throw new Error(`${label} is not a valid catalog.`);
  }
}

/**
 * `catalog schema` - prints the schema the validator enforces.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {void}
 */
function schemaCommand(cli) {
  const schema = describeSchema();

  if (cli.json) {
    printJson(schema);
    return;
  }

  for (const [section, fields] of Object.entries(schema)) {
    logCatalogInfo(style.bold(section));
    logCatalogTable({
      columns: ['key', 'type', 'required', 'description'],
      rows: fields.map((field) => ({
        key: field.key,
        type: field.type,
        required: field.required ? 'yes' : 'no',
        description: field.description,
      })),
    });
  }
}

/**
 * Entry point of the `catalog` sub-command.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>}
 * @throws {Error} When the sub-command is unknown.
 */
export async function runCatalog(cli) {
  switch (cli.action) {
    case 'fetch':
      return fetchCommand(cli);
    case 'validate':
      return validateCommand(cli);
    case 'schema':
      return schemaCommand(cli);
    case 'list':
      return listCommand(cli);
    case 'show':
      return showCommand(cli);
    case 'download':
      return downloadCommand(cli);
    case 'image':
      return imageCommand(cli);
    case 'submit':
      return submitCommand(cli);
    case 'rate':
      return rateCommand(cli);
    case 'session':
      return sessionCommand(cli);
    case 'decode':
    case 'encode':
      return convertCommand(cli);
    default:
      throw new Error(`Unknown catalog sub-command: ${cli.action}`);
  }
}

export { LIST_COLUMNS, resolveDownloadUrl, entryExtension };
