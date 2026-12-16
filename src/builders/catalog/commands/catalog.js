import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';

import { blogger, style, symbols } from '../../../logger.js';
import { resolveCatalogUrl, resolveRoot } from '../../config.js';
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
} from '../../utils/catalog.js';
import {
  downloadLevelSet,
  fetchCatalog,
  resolveDownloadUrl,
  submitLevelSet,
  syncRatings,
} from '../client.js';
import {
  createSession,
  readSession,
  requireSession,
  sessionCatalog,
  writeSession,
} from '../session.js';

/**
 * @typedef {import('../../cli.js').CliOptions} CliOptions
 * @typedef {import('../../utils/catalog.js').Catalog} Catalog
 * @typedef {import('../../utils/catalog.js').CatalogEntry} CatalogEntry
 */

/** Columns printed by `catalog list` when the terminal is narrow. */
const LIST_COLUMNS = ['id', 'name', 'author', 'rounds', 'rating', 'downloads'];

/**
 * @param {string} message
 * @returns {void}
 */
function info(message) {
  blogger.log(`${style.blue(symbols.info)} ${message}`);
}

/**
 * @param {string} message
 * @returns {void}
 */
function success(message) {
  blogger.log(`${style.green(symbols.success)} ${message}`);
}

/**
 * Prints a JSON payload, which is the only thing `--json` writes to stdout.
 *
 * @param {unknown} payload
 * @returns<void>
 */
function printJson(payload) {
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

/**
 * Resolves the catalog URL from the CLI, the environment or the config file.
 *
 * @param {CliOptions} cli
 * @returns {string}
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
 * @param {CliOptions} cli
 * @param {string} catalogUrl
 * @returns {Promise<{ catalog: Catalog; text: string }>}
 */
async function downloadCatalog(cli, catalogUrl) {
  const buffer = await fetchCatalog(catalogUrl, { timeout: cli.timeout });
  const text = decodeCatalogText(buffer);
  const catalog = parseCatalog(text);

  const session = createSession(catalog, { catalogUrl, document: text });
  const file = await writeSession(cli.root ?? process.cwd(), session);

  if (!cli.json) {
    info(
      `Cached session ${style.gray(session.fields.SessionID ?? '?')} ` +
        `(${catalog.entries.length} level set(s)) in ${style.gray(file)}`,
    );
  }

  return { catalog, text };
}

/**
 * Reads the catalog from the cache, downloading it first when `--force` is set.
 *
 * @param {CliOptions} cli
 * @param {string} catalogUrl
 * @returns {Promise<{ catalog: Catalog; text: string }>}
 */
async function loadCachedCatalog(cli, catalogUrl) {
  if (cli.force) return downloadCatalog(cli, catalogUrl);

  const session = await requireSession(cli.root ?? process.cwd(), catalogUrl);

  return { catalog: sessionCatalog(session), text: session.document };
}

/**
 * Reads a catalog from a local file instead of the cache.
 *
 * @param {string} file
 * @returns {Promise<{ catalog: Catalog; text: string }>}
 */
async function loadCatalogFile(file) {
  const buffer = await readFile(file);
  const text = decodeCatalogText(buffer);
  return { catalog: parseCatalog(text), text };
}

/**
 * @param {Catalog} catalog
 * @param {CatalogEntry} entry
 * @returns {Record<string, string>}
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
 * @param {string} value
 * @param {number} width
 * @returns {string}
 */
function pad(value, width) {
  return value.length > width ? `${value.slice(0, width - 1)}…` : value.padEnd(width);
}

/**
 * `catalog fetch` — downloads the catalog, caches the session and writes the
 * document (raw and/or JSON) to disk.
 *
 * @param {CliOptions} cli
 * @returns {Promise<void>}
 */
async function fetchCommand(cli) {
  const catalogUrl = requireCatalogUrl(cli);
  const { catalog, text } = await downloadCatalog(cli, catalogUrl);

  if (cli.out !== undefined) {
    const destination = resolve(cli.root ?? process.cwd(), cli.out);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, encodeCatalogText(text));
    if (!cli.json) success(`Wrote ${style.gray(destination)}`);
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

  success(`${style.bold(String(catalog.entries.length))} level set(s) in the catalog.`);
}

/**
 * `catalog session` — prints the cached header fields.
 *
 * @param {CliOptions} cli
 * @returns {Promise<void>}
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

  const width = Math.max(...Object.keys(session.fields).map((key) => key.length));

  for (const [key, value] of Object.entries(session.fields)) {
    blogger.log(`  ${style.cyan(pad(key, width))}  ${value}`);
  }
}

/**
 * `catalog list` — lists the level sets of the catalog.
 *
 * @param {CliOptions} cli
 * @returns {Promise<void>}
 */
async function listCommand(cli) {
  const { catalog } = await loadCachedCatalog(cli, requireCatalogUrl(cli));
  const needle = cli.query?.toLowerCase() ?? '';

  const entries = catalog.entries.filter((entry) => {
    if (needle.length === 0) return true;
    return (
      (entry.name ?? '').toLowerCase().includes(needle) ||
      (entry.author ?? '').toLowerCase().includes(needle) ||
      (entry.tags ?? '').toLowerCase().includes(needle)
    );
  });

  const limited = cli.limit === undefined ? entries : entries.slice(0, cli.limit);

  if (cli.json) {
    printJson(limited.map((entry) => summarize(catalog, entry)));
    return;
  }

  for (const entry of limited) {
    const rating = (entry.rating ?? '0').padStart(7);
    const downloads = (entry.downloads ?? '0').padStart(7);
    blogger.log(
      `  ${style.gray((entry.id ?? '').padStart(6))}  ${style.bold(pad(entry.name ?? '', 42))} ` +
        `${pad(entry.author ?? '', 22)} ${style.gray(rating)} ${style.gray(downloads)}`,
    );
  }

  success(`${style.bold(String(limited.length))} of ${catalog.entries.length} level set(s).`);
}

/**
 * `catalog show <query>` — prints one level set.
 *
 * @param {CliOptions} cli
 * @returns {Promise<void>}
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

  const width = Math.max(...Object.keys(entry).map((key) => key.length));

  for (const [key, value] of Object.entries(entry)) {
    blogger.log(`  ${style.cyan(pad(key, width))}  ${value}`);
  }

  const image = entryImageUrl(catalog, entry);
  if (image !== null) blogger.log(`  ${style.cyan(pad('image', width))}  ${image}`);
}

/**
 * `catalog download <query...>` — downloads level sets through `Download URL`.
 *
 * @param {CliOptions} cli
 * @returns {Promise<void>}
 */
async function downloadCommand(cli) {
  const { catalog } = await loadCachedCatalog(cli, requireCatalogUrl(cli));
  const downloadUrl = getHeader(catalog, 'Download URL');

  if (downloadUrl === undefined) {
    throw new Error('The catalog does not advertise a "Download URL".');
  }

  const queries = cli.positionals.length > 0 ? cli.positionals : [];
  if (queries.length === 0) {
    throw new Error('catalog download requires at least one level set id or name.');
  }

  const outDir = resolve(cli.root ?? process.cwd(), cli.out ?? '.');
  await mkdir(outDir, { recursive: true });

  /** @type {Array<{ id: string; name: string; file: string; bytes: number }>} */
  const results = [];

  for (const query of queries) {
    const entry = findEntry(catalog, query);

    if (entry === undefined) {
      throw new Error(`No level set matches ${JSON.stringify(query)}.`);
    }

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

    if (!cli.json) success(`${style.bold(entry.name ?? fileName)} ${style.gray(destination)}`);
  }

  if (cli.json) printJson(results);
}

/**
 * `catalog image <query>` — prints the absolute URL of a thumbnail.
 *
 * @param {CliOptions} cli
 * @returns {Promise<void>}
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
 * @param {CliOptions} cli
 * @returns {Promise<void>}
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

  success(`Uploaded ${style.bold(fileName)}.`);
}

/**
 * `catalog rate` — uploads player ratings through the `Rate URL` form.
 *
 * @param {CliOptions} cli
 * @returns {Promise<void>}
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

  success(`Uploaded ${style.bold(String(rows.length))} rating(s).`);
}

/**
 * `catalog encode` / `catalog decode` — converts between the wire format and JSON.
 *
 * @param {CliOptions} cli
 * @returns {Promise<void>}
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
    success(`Wrote ${style.gray(destination)}`);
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
  success(`Wrote ${style.gray(destination)}`);
}

/**
 * Entry point of the `catalog` sub-command.
 *
 * @param {CliOptions} cli
 * @returns {Promise<void>}
 * @throws {Error} When the sub-command is unknown.
 */
export async function runCatalog(cli) {
  switch (cli.action) {
    case 'fetch':
      return fetchCommand(cli);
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
