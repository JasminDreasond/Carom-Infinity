/**
 * The official font families of the dump.
 *
 * The builder copies every `.ttf` under `Resources/Fonts/` to
 * `assets/fonts/` and writes one manifest entry per file, next to the `CFont`
 * documents that name them. This module turns that manifest into `@font-face`
 * rules and waits for the browser to decode every face, so the first frame of
 * the game already draws with the real typeface.
 *
 * @module web/utils/fonts
 */

import type { Game } from '#api/Game.js';

import { dumpUrl } from '#web/utils/cursors.js';

/** One font family loaded from the dump. */
export interface GameFont {
  /** Family name used by `@font-face`. */
  readonly family: string;
  /** Path of the TTF inside the dump. */
  readonly url: string;
}

/** Whether a manifest value looks like a font asset. */
function isFontUrl(value: unknown): value is string {
  return typeof value === 'string' && /^assets\/fonts\/.+\.(ttf|otf|woff2?)$/i.test(value);
}

/** Derives a family name from the file name of the font. */
function familyFromUrl(url: string): string {
  const file = url.split('/').pop() ?? url;

  return file.replace(/\.[^.]+$/, '') || 'CaromFont';
}

/** Collects every string of a parsed document, without assuming its shape. */
function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    out.push(value);
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);

    return;
  }

  if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) collectStrings(item, out);
  }
}

/** Reads the family name of a `CFont` document, when it has one. */
function documentFamily(document: unknown): string | undefined {
  if (document === null || typeof document !== 'object') return undefined;

  const data = (document as { data?: Record<string, unknown> }).data;
  if (data === null || typeof data !== 'object') return undefined;

  for (const key of ['Font Name', 'Family', 'Face Name', 'Name']) {
    const value = data[key];

    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  }

  return undefined;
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
    if (typeof document === 'string') {
      if (isFontUrl(document)) families.set(document, familyFromUrl(document));
      continue;
    }

    const strings: string[] = [];
    collectStrings(document, strings);

    const url = strings.find(isFontUrl);
    if (url === undefined) continue;

    families.set(url, documentFamily(document) ?? familyFromUrl(url));
  }

  return [...families].map(([url, family]) => ({ family, url }));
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

  const rules = fonts.map(
    ({ family, url }) =>
      `@font-face {\n  font-family: ${JSON.stringify(family)};\n  src: url(${JSON.stringify(dumpUrl(game.root, url))});\n  font-display: swap;\n}`,
  );

  document.querySelector('#carom-fonts')?.remove();

  const style = document.createElement('style');
  style.id = 'carom-fonts';
  style.textContent = rules.join('\n');
  document.head.append(style);

  await Promise.all(
    fonts.map(async ({ family, url }) => {
      if (typeof FontFace === 'undefined' || document.fonts === undefined) return;

      try {
        const face = new FontFace(family, `url(${JSON.stringify(dumpUrl(game.root, url))})`);

        document.fonts.add(await face.load());
      } catch {
        // The stylesheet rule stays behind: a font the browser cannot decode
        // is not worth failing the boot over.
      }
    }),
  );

  const variables = fonts.map(({ family }) => {
    const slug =
      family
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'font';

    return `  --font-${slug}: ${JSON.stringify(family)}, sans-serif;`;
  });

  if (fonts[0] !== undefined) {
    variables.push(`  --font-game: ${JSON.stringify(fonts[0].family)}, sans-serif;`);
  }

  document.querySelector('#carom-font-variables')?.remove();

  const variablesStyle = document.createElement('style');
  variablesStyle.id = 'carom-font-variables';
  variablesStyle.textContent = `:root {\n${variables.join('\n')}\n}\n`;
  document.head.append(variablesStyle);

  return fonts;
}
