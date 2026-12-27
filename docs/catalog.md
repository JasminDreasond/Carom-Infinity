# Level catalog

The `catalog` command talks to the same level server the retail game uses. It
downloads the catalog, caches the session header, and exposes the four
gateway endpoints (`Catalog URL`, `Download URL`, `Submit URL`, `Rate URL`).

- [How the server works](#how-the-server-works)
- [User agent](#user-agent)
- [Configuration](#configuration)
- [Commands](#commands)
- [The session cache](#the-session-cache)
- [The catalog format](#the-catalog-format)
- [From the API](#from-the-api)
- [JSON output](#json-output)

## How the server works

> **You provide the server.** This project ships no default endpoint and no
> server URL: every example below uses `<URL>`, which does not
> exist. Point `catalog_url` at a server you trust.

The game only knows one URL, the **catalog**. Everything else is advertised by
the response header, so the client never hard-codes an endpoint:

```text
CCatalogWebResponse
{
  Success=1
  SessionID=343882
  Catalog URL=https://<URL>/gateway/catalog.php
  Download URL=https://<URL>/download.php?File=downloads/raw/
  Submit URL=https://<URL>/ri_submitform.php
  Image URL=https://<URL>/images/
  Rate URL=https://<URL>/gateway/syncratings.php
  Can Test PreRelease Levels=
  Can Apply Star Tags=
  New Build Message=Go to www.example.com to download an update for Ricochet Infinity
}
id,name,rounds,author,date,featured,gameversion,prerelease,required_build,imageurl,rating,downloads,description,tags,overall_rating,overall_ratings,fun_rating,fun_ratings,graphics_rating,graphics_ratings,also_like
1,Reflexive B Sides,26,Reflexive,2004-04-22,0,2,0,,images/ReflexiveBSides.jpg,4.10638,40633,...,Reflexive;Classic Style;Strategy,11.1459,755,...
```

| Header field                                        | Used for                                     |
| :-------------------------------------------------- | :------------------------------------------- |
| `SessionID`                                         | Sent back on every write request.            |
| `Catalog URL`                                       | Where the catalog came from (the cache key). |
| `Download URL`                                      | Prefix of a level set download.              |
| `Submit URL`                                        | `multipart/form-data` upload of a level set. |
| `Image URL`                                         | Prefix of every `imageurl` column.           |
| `Rate URL`                                          | `action=update` + a CSV of player ratings.   |
| `Can Test PreRelease Levels`, `Can Apply Star Tags` | Feature flags, cached verbatim.              |
| `New Build Message`                                 | Shown by the game when it is out of date.    |

The document is Windows-1252 with CRLF line endings, and the server escapes
commas as `;` inside every field, so a plain `split(',')` is lossless.

## User agent

Every request the CLI sends carries the retail game `User-Agent`, because the
gateway only accepts `Ricochet *` and `Rebound *` agents on the write endpoints
and rejects anything else. The value is the `GAME_USER_AGENT` constant exported
by [`src/utils/version.mjs`](../src/utils/version.mjs):

```js
import { GAME_USER_AGENT } from './src/utils/version.mjs';

GAME_USER_AGENT; // "Ricochet - Carom Infinity API v<version>"
```

`<version>` is read straight from `package.json` at import time, so the agent
never drifts from the released package. Do not hard-code the string anywhere
else: import `GAME_USER_AGENT` (or pass `userAgent` in the client options) so
the prefix stays intact.

## Configuration

`catalog` reads the URL from the first source that defines it:

1. `--url <url>`
2. `RI_CATALOG_URL`
3. `catalog_url` in `ricochet.config.json`
4. `.carominfinity/catalog.json` from the project (written by CLI builds)
5. The `Catalog URL` extracted from the game's `data2.dat` during a build of
   the desktop window, stored in the app data folder

```json
{
  "catalog_url": "https://<URL>/gateway/catalog.php"
}
```

## Commands

### `catalog fetch`

Downloads the catalog, refreshes the cached session and (optionally) writes the
document to disk.

```sh
carom-infinity-builder catalog fetch
carom-infinity-builder catalog fetch --out catalog.txt
carom-infinity-builder catalog fetch --json > catalog.json
```

### `catalog list [query]`

Prints one row per level set, read from the cache. `--query` filters by name,
author or tag, and `--limit` caps the output.

```sh
carom-infinity-builder catalog list --query "classic" --limit 20
```

Pass `--force` to re-download the catalog first.

#### Filtering by publication date

Every level set has a `date` column, and the same flags are accepted by
`catalog download`:

| Flag              | Keeps the level sets published…        |
| :---------------- | :------------------------------------- |
| `--on <date>`     | on `<date>` (a day, a month or a year) |
| `--from <date>`   | on or after the first day of `<date>`  |
| `--to <date>`     | on or before the last day of `<date>`  |
| `--after <date>`  | after the last day of `<date>`         |
| `--before <date>` | before the first day of `<date>`       |
| `--year <n>`      | in year `n`                            |
| `--month <n>`     | in month `n` (`1`-`12`), any year      |
| `--day <n>`       | on day `n` of the month, any month     |
| `--date <expr>`   | whatever `<expr>` says (see below)     |

`<date>` is `YYYY`, `YYYY-MM` or `YYYY-MM-DD` (slashes work too, and a full
ISO timestamp keeps its date). `--date` accepts a small expression language:

| Expression         | Matches                                  |
| :----------------- | :--------------------------------------- |
| `2020`             | the whole year 2020                      |
| `2020-05`          | May 2020                                 |
| `2020-05-17`       | that day                                 |
| `2020..2021`       | 2020-01-01 through 2021-12-31, inclusive |
| `2020-05..2020-06` | May and June 2020                        |
| `2020-05-01..`     | from 2020-05-01 onwards                  |
| `..2020-05-31`     | up to 2020-05-31                         |
| `>=2020-05`        | 2020-05-01 onwards                       |
| `>2020-05`         | 2020-06-01 onwards                       |
| `<=2020-05`        | up to 2020-05-31                         |
| `<2020-05`         | up to 2020-04-30                         |
| `2020, 2022`       | 2020 or 2022                             |

The flags compose, so `--year 2020 --month 5` is "May 2020" and
`--from 2020-01-01 --to 2020-06-30` is the first half of 2020. An entry
without a date only matches when no date filter is given.

```sh
# Everything published in 2020
carom-infinity-builder catalog list --date 2020

# May 2020
carom-infinity-builder catalog list --year 2020 --month 5

# Anything but 2021
carom-infinity-builder catalog list --date '..2020, 2022..'

# Download everything from 2020 in one go
carom-infinity-builder catalog download --date 2020 -o levels/
```

### `catalog show <id|name>`

Prints every column of one level set, plus the absolute image URL.

```sh
carom-infinity-builder catalog show "Auto Mania"
```

### `catalog image <id|name>`

Prints the absolute URL of the thumbnail, resolved against `Image URL`.

```sh
carom-infinity-builder catalog image 2
# https://<URL>/images/images/automania.jpg
```

### `catalog download <id|name...>`

Downloads one or more level sets through `Download URL`. The file name comes
from the catalog (`<name>.RicochetI` or `<name>.RicochetLW`, depending on the
`gameversion` column).

```sh
carom-infinity-builder catalog download 2 -o levels/
carom-infinity-builder catalog download "Auto Mania" "Reflexive B Sides" -o levels/
```

Instead of ids or names, it also accepts the [`--query` and date
filters](#filtering-by-publication-date), which download every match:

```sh
carom-infinity-builder catalog download --query "classic" --date 2020 -o levels/
```

### `catalog submit <file.RicochetI>`

Uploads a level set through the `Submit URL` form.

```sh
carom-infinity-builder catalog submit "My Set.RicochetI"
```

### `catalog rate <ratings.json>`

Uploads player ratings through the `Rate URL` form. The file is a JSON array of
`RatingRow` objects:

```json
[
  {
    "playerName": "PlayerAAA",
    "levelSetName": "Auto Mania",
    "overall": 15,
    "fun": 14,
    "graphics": 13,
    "tags": ["Classic Style"],
    "percentComplete": 100
  }
]
```

```sh
carom-infinity-builder catalog rate ratings.json
```

### `catalog session`

Prints the cached header fields. Fails when the catalog was never fetched.

```sh
carom-infinity-builder catalog session
```

### `catalog validate [file]`

Checks a catalog against the schema in
[`src/builders/catalog/schema.js`](../src/builders/catalog/schema.js) and exits
non-zero when it finds an error. Without an argument it validates the cached
session, which is what every other command consumes; with a path it validates
that file instead, so a captured document can be inspected before it is ever
cached.

```sh
carom-infinity-builder catalog validate
carom-infinity-builder catalog validate catalog.txt --json
```

`--strict` promotes the schema warnings (an unknown column, an unknown header
field) to errors, which is what CI should use.

### `catalog schema`

Prints the schema the validator enforces: every header field and every column,
with its type, whether it is required and a one-line description. `--json`
prints the same data as a machine-readable document.

```sh
carom-infinity-builder catalog schema
carom-infinity-builder catalog schema --json | jq '.columns[].key'
```

### `catalog decode` / `catalog encode`

Converts between the wire format and JSON without touching the network. The
round-trip is byte-for-byte, Windows-1252 encoding included.

```sh
carom-infinity-builder catalog decode catalog.txt -o catalog.json
carom-infinity-builder catalog encode catalog.json -o catalog.txt
```

## The session cache

`catalog fetch` is the **only** command that talks to the network. It stores the
whole catalog in `.carominfinity/cache/catalog-session.json`, keyed by `Catalog URL`, so
pointing the CLI at another server never mixes the two sessions up.

Every other command reads that file. When it is missing (or was written for a
different URL) they stop with:

```text
No cached catalog for https://<URL>/gateway/catalog.php
Run "carom-infinity-builder catalog fetch" first.
```

Pass `--force` to any command to refresh the cache before it runs:

```sh
carom-infinity-builder catalog list --force
```

`catalog decode` and `catalog encode` never touch the cache: they work on the
file you pass them.

## The catalog format

The codec lives in [`src/builders/utils/catalog.js`](../src/builders/utils/catalog.js):

| Function                        | Purpose                                              |
| :------------------------------ | :--------------------------------------------------- |
| `decodeCatalogText(buffer)`     | Windows-1252 → string.                               |
| `encodeCatalogText(text)`       | String → Windows-1252 `Buffer`.                      |
| `parseCatalog(text)`            | String → `{ class, eol, header, columns, entries }`. |
| `serializeCatalog(catalog)`     | The inverse of `parseCatalog()`.                     |
| `getHeader` / `setHeader`       | Read or replace one header field.                    |
| `entryFileName(entry)`          | `"Auto Mania"` → `"Auto Mania.RicochetLW"`.          |
| `entryImageUrl(catalog, entry)` | Absolute thumbnail URL.                              |
| `findEntry(catalog, query)`     | Lookup by id (exact) or name (case-insensitive).     |

## The schema

[`src/builders/catalog/schema.js`](../src/builders/catalog/schema.js) is the
single source of truth for the shape of the catalog. It describes two things:

| Export                  | Describes                                                 |
| :---------------------- | :-------------------------------------------------------- |
| `CATALOG_HEADER_SCHEMA` | The `Key=Value` block (`SessionID`, `Download URL`, ...). |
| `CATALOG_COLUMN_SCHEMA` | The CSV columns (`id`, `name`, `rating`, ...).            |

Every field has a `type` (`string`, `text`, `integer`, `number`, `url`, `date`,
`flag`, `list` or `id-list`), a `required` flag and a description. The
`validateCatalog()` helper turns a parsed catalog into a list of issues, each
with a `severity`:

- **error** — the document cannot be trusted (a required field is missing, a
  value has the wrong type, two level sets share an id, …). `catalog fetch`
  refuses to cache it and every other command refuses to read it.
- **warning** — the document is usable but the server is telling us something
  we do not know about (an extra column, an unknown header field).

The validator runs in three places, so a malformed document can never reach the
rest of the CLI:

1. **After `catalog fetch`**, before the session is written to the cache.
2. **When the cache is read** (`requireSession()`), because the cache is a file
   on disk that can be edited, truncated or written by an older version.
3. **On demand**, through `catalog validate`.

The ambient interfaces in [`src/types/catalog.d.ts`](../src/types/catalog.d.ts)
(`CatalogHeader`, `CatalogEntry`, `CatalogIssue`, …) mirror the schema, so the
same contract is available to the editor and to `tsc --noEmit`.

## From the API

The game does not shell out to the CLI: [`CatalogService`](../src/api/Catalog.js)
is the same client, as a library, and it runs in Node and in the browser.

```js
import { CatalogService } from '#api/index.js';

// The URL is `catalog_url` from `ricochet.config.json`.
const service = await CatalogService.open();

service.size; // 4769
service.sessionId; // '343882'
service.search('space').map((entry) => entry.name);

// The same date filters the CLI has, with the same expression language.
service.filter({ query: 'classic', year: 2020 });
service.filter({ from: '2020-01-01', to: '2020-06-30' });
service.byDate('2020-05, 2022');

const entry = service.find('Reflexive B Sides');
const { data } = await service.download(entry); // Uint8Array

await service.rate('Player', [{ id: entry.id, stars: 5 }]);
```

The document itself is wrapped in the
[`Catalog`](../src/data/Catalog.js) model, so an entry already carries what the
level browser draws: the absolute `url` and `image`, the `file` name of the
download, the `tags` as a list and the `gameVersion` that picks the extension.

| Method                        | Endpoint       |
| :---------------------------- | :------------- |
| `CatalogService.open(url?)`   | `Catalog URL`  |
| `CatalogService.parse(text)`  | none (offline) |
| `service.download(entry)`     | `Download URL` |
| `service.submit(name, data)`  | `Submit URL`   |
| `service.rate(name, ratings)` | `Rate URL`     |

`open()` and `parse()` are the two ways in; `parse()` is what a test or an
offline tool wants, because it never touches the network. Without an argument,
`open()` uses the catalog the host configured with
`setDefaultCatalogUrl()` — the client fills it in from `catalog_url` in
`ricochet.config.json` at build time, so `CatalogService.open()` with no
arguments is the normal call in a tab and in the desktop window alike.

The HTTP transport is the only platform-specific module
([`transport.node.js`](../src/builders/catalog/transport.node.js) over
`node:https`, so the IP family can be pinned, and
[`transport.browser.js`](../src/builders/catalog/transport.browser.js) over
`fetch`), and `package.json` picks one.

Both send the game `User-Agent`, because the gateway only answers `Ricochet *`
and `Rebound *`. A web page is not allowed to set it, so in a tab the header
is whatever the browser sends — except inside Tauri, where the request goes
through `@tauri-apps/plugin-http` (Rust) and the header is ours again. That is
also why a level server does not need to send CORS headers to be usable from
the desktop window, and does need to when the game runs in a browser tab.

## JSON output

Every command accepts `--json`, which writes a single JSON document to stdout
and nothing else, so it can be piped into `jq`:

```sh
carom-infinity-builder catalog list --limit 3 --json | jq '.[].name'
```

## Legal

This command only reads the public catalog and the level sets the server already
serves to every copy of the game. It ships no game assets and grants no rights
to the level sets it downloads.
