/**
 * The official font families of the dump.
 *
 * The builder copies every `.ttf` under `Resources/Fonts/` to
 * `assets/fonts/` and writes one manifest entry per file, next to the `CFont`
 * documents that name them. This module turns that manifest into `@font-face`
 * rules, decodes every face and exposes the game's fonts as CSS variables:
 *
 * - `--font-game` / `--font-menu`: the main `Infinity` face;
 * - `--font-body`: the `Plain` face;
 * - `--font-<name>`: one variable per `CFont` document (e.g.
 *   `Fonts/InfinityMainMenu` becomes `--font-infinity-main-menu`).
 *
 * The bytes are read through the dump, so the fonts work in a tab and inside
 * `r-dump.dat` alike.
 *
 * @module web/utils/fonts
 */

import type { Game } from '#api/Game.js';

import { loadMediaBytes } from '#web/utils/media-cache.js';

/** One font family loaded from the dump. */
export interface GameFont {
  /** Family name used by `@font-face`. */
  readonly family: string;
  /** Path of the TTF inside the dump. */
  readonly url: string;
}

/** A `CFont` document: a friendly name pointing at one of the TTF files. */
interface FontAlias {
  readonly name: string;
  readonly family: string;
}

/** Whether a manifest value looks like a font asset. */
function isFontUrl(value: unknown): value is string {
  return typeof value === 'string' && /^assets\/fonts\/.+\.(ttf|otf|woff2?)$/i.test(value);
}

/** Derives a family name from the file name of the font. */
function familyFromUrl(url: string): string {
  const file = url.split('/').pop() ?? url;
  const name = file.replace(/\.[^.]+$/, '');

  if (name === '!default') return 'Default';

  return name || 'CaromFont';
}

/** Converts a `CFont` key into a CSS custom property suffix. */
function fontSlug(name: string): string {
  return (
    name
      .replace(/^Fonts\//i, '')
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'font'
  );
}

/**
 * Builds the CSS `font-family` expression of a `CFont` key.
 *
 * @param {string | undefined} name `Text Font` value, e.g. `Fonts/Big White`.
 * @returns The CSS variable expression, or `undefined` when there is no font.
 */
export function fontVariable(name: string | undefined): string | undefined {
  if (name === undefined || name.length === 0) return undefined;

  return `var(--font-${fontSlug(name)})`;
}

/** Finds the TTF a `CFont` document points at. */
function documentFamily(document: unknown): string | undefined {
  if (document === null || typeof document !== 'object') return undefined;

  const data = (document as { data?: Record<string, unknown> }).data;
  if (data === null || typeof data !== 'object') return undefined;

  const value = data['Font Family'] ?? data['Font Name'] ?? data.Family ?? data.Name;

  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

/** Finds the TTF URL that matches a `Font Family` path. */
function matchFontUrl(urls: readonly string[], family: string): string | undefined {
  const file = (family.split('/').pop() ?? family).toLowerCase();

  return urls.find((url) => url.toLowerCase().endsWith(`/${file}`));
}

/**
 * Finds every font family the dump exposes.
 *
 * @param game Game whose font manifest is read.
 * @returns The families, keyed by their asset URL.
 */
export async function collectFonts(game: Game): Promise<GameFont[]> {
  const documents = await game.documents('fonts');
  const families = new Map<string, string>();

  for (const document of documents.values()) {
    if (isFontUrl(document)) families.set(document, familyFromUrl(document));
  }

  // A `CFont` document points at a TTF by path; add it as a family name too
  // when the manifest did not list the file directly.
  for (const document of documents.values()) {
    if (typeof document === 'string') continue;

    const family = documentFamily(document);
    if (family === undefined) continue;

    const url = matchFontUrl([...families.keys()], family);
    if (url !== undefined) families.set(url, families.get(url) ?? familyFromUrl(url));
  }

  return [...families].map(([url, family]) => ({ family, url }));
}

/** Reads the `CFont` documents, mapped to the family they render with. */
async function collectAliases(game: Game): Promise<FontAlias[]> {
  const documents = await game.documents('fonts');
  const urls = [...documents.values()].filter(isFontUrl);
  const aliases: FontAlias[] = [];

  for (const [key, document] of documents) {
    if (typeof document === 'string') continue;

    const family = documentFamily(document);
    if (family === undefined) continue;

    const url = matchFontUrl(urls, family);
    if (url === undefined) continue;

    aliases.push({ name: key, family: familyFromUrl(url) });
  }

  return aliases;
}

/**
 * Publishes the `@font-face` rules and decodes every font in memory.
 *
 * @param game Game whose dump root resolves the URLs.
 * @returns The fonts that were published.
 */
export async function loadFonts(game: Game): Promise<GameFont[]> {
  const fonts = await collectFonts(game);
  if (fonts.length === 0) return [];

  const blobUrls = new Map<string, string>();
  const rules: string[] = [];

  for (const { family, url } of fonts) {
    const blobUrl = await loadMediaBytes(
      `font:${url}`,
      'font/ttf',
      () => game.dump.source.read(url),
      { url },
    );

    blobUrls.set(url, blobUrl);
    rules.push(
      `@font-face {\n  font-family: ${JSON.stringify(family)};\n  src: url(${JSON.stringify(blobUrl)}) format("truetype");\n  font-display: swap;\n}`,
    );
  }

  document.querySelector('#carom-fonts')?.remove();

  const style = document.createElement('style');
  style.id = 'carom-fonts';
  style.textContent = rules.join('\n');
  document.head.append(style);

  await Promise.all(
    fonts.map(async ({ family, url }) => {
      if (typeof FontFace === 'undefined' || document.fonts === undefined) return;

      const blobUrl = blobUrls.get(url);
      if (blobUrl === undefined) return;

      try {
        const face = new FontFace(family, `url(${JSON.stringify(blobUrl)})`);

        document.fonts.add(await face.load());
      } catch {
        // The stylesheet rule stays behind: a font the browser cannot decode
        // is not worth failing the boot over.
      }
    }),
  );

  const aliases = await collectAliases(game);
  const variables = fonts.map(({ family }) => {
    return `  --font-${fontSlug(family)}: ${JSON.stringify(family)}, sans-serif;`;
  });

  for (const alias of aliases) {
    variables.push(
      `  --font-${fontSlug(alias.name)}: ${JSON.stringify(alias.family)}, sans-serif;`,
    );
  }

  const main =
    aliases.find((alias) => /mainmenu/i.test(alias.name))?.family ??
    fonts.find((font) => /infinity/i.test(font.family))?.family ??
    fonts[0]?.family;

  if (main !== undefined) {
    variables.push(`  --font-game: ${JSON.stringify(main)}, sans-serif;`);
    variables.push(`  --font-menu: ${JSON.stringify(main)}, sans-serif;`);
  }

  const plain = fonts.find((font) => /^plain$/i.test(font.family))?.family;

  if (plain !== undefined) {
    variables.push(`  --font-body: ${JSON.stringify(plain)}, sans-serif;`);
  }

  document.querySelector('#carom-font-variables')?.remove();

  const variablesStyle = document.createElement('style');
  variablesStyle.id = 'carom-font-variables';
  variablesStyle.textContent = `:root {\n${variables.join('\n')}\n}\n`;
  document.head.append(variablesStyle);

  return fonts;
}
