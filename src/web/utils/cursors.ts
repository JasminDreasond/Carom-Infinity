/**
 * The mouse cursor of the page, taken from the game.
 *
 * The browser draws its own cursor, so the only way to wear the game's art is
 * to hand every image to the stylesheet, which cannot find them on its own:
 * the files live in the dump, and the dump is not part of the repository.
 *
 * This module is the bridge. It walks the catalogue
 * [`Game#cursors()`](../api/Game.js) hands out and publishes one custom
 * property per cursor, named after it, that
 * [`sass/_cursors.scss`](../sass/_cursors.scss) reads:
 *
 * ```ts
 * applyCursors(await game.cursors(), { root: game.root });
 * ```
 *
 * ```css
 * html {
 *   cursor: var(--cursor-mouse-cursor), auto;
 * }
 * ```
 *
 * The value is the whole `<image> <x> <y>` triple, hot spot included: where
 * the tip of the arrow is, is a property of the image and not of the rule
 * that uses it, so a rule never repeats a number.
 *
 * @module web/utils/cursors
 */

import type { Cursor, CursorCatalogue } from '#data/Cursor.js';

import { cacheMediaBytes, releaseMedia } from '#web/utils/media-cache.js';

/** Prefix of every custom property this module writes. */
export const CURSOR_PROPERTY = '--cursor-';

/**
 * Name of the custom property of a cursor.
 *
 * `MouseCursor` becomes `--cursor-mouse-cursor`, and `Can Move X Cursor`
 * becomes `--cursor-can-move-x-cursor`: the name the game gives the cursor,
 * kebab-cased, so the stylesheet can be read next to the game.
 *
 * @param {string} name Name of the cursor, as the game writes it.
 * @returns {string} The custom property, `--` included.
 */
export function cursorProperty(name: string): string {
  const slug = name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  return `${CURSOR_PROPERTY}${slug}`;
}

/**
 * Joins the root of the dump and a path inside it.
 *
 * A plain concatenation: the root may be an absolute URL, an absolute path or
 * a relative one, and `new URL()` would reject the last two.
 *
 * @param {string} root Root of the dump, as `Game#root` reports it.
 * @param {string} path Path relative to that root, POSIX separators.
 * @returns {string} The URL of the file.
 */
export function dumpUrl(root: string, path: string): string {
  if (root.length === 0) return path;

  return `${root.endsWith('/') ? root : `${root}/`}${path.replace(/^\/+/, '')}`;
}

/**
 * The `cursor` value of a cursor: the image, and where its tip is.
 *
 * @param {Cursor} cursor Cursor to draw.
 * @param {string} root Root of the dump, as `Game#root` reports it.
 * @returns {string} An `<image> <x> <y>` value, ready for the `cursor` rule.
 */
export function cursorValue(cursor: Cursor, root: string): string {
  const { x, y } = cursor.hotspot;

  return `url("${dumpUrl(root, cursor.url)}") ${x} ${y}`;
}

/**
 * Publishes every cursor of the game as a custom property.
 *
 * The properties land in a `<style id="carom-cursors">` in the document head,
 * under `:root`, so the element itself is never touched.
 *
 * @param {CursorCatalogue} cursors The catalogue, from `Game#cursors()`.
 * @param {object} options Where the images are.
 * @param {string} options.root Root of the dump, from `Game#root`.
 * @returns {Map<string, string>} The properties written, keyed by name.
 */
export function applyCursors(
  cursors: CursorCatalogue,
  { root }: { root: string },
): Map<string, string> {
  const applied = new Map<string, string>();

  for (const cursor of cursors.all) {
    const property = cursorProperty(cursor.name);
    const value = cursorValue(cursor, root);

    applied.set(property, value);
  }

  publishCursorStyle(applied);

  return applied;
}

/** Id of the `<style>` that carries the cursor custom properties. */
const CURSOR_STYLE = 'carom-cursors';

/** Cache keys created by {@link loadCursors}, so they can be released. */
const cursorKeys: string[] = [];

/**
 * Removes the game cursors and returns to the operating system's own pointer.
 *
 * The error screen calls this: a crash must never leave the player without a
 * pointer or with a half-loaded theme.
 *
 * @returns Nothing.
 */
export function resetCursors(): void {
  document.querySelector(`#${CURSOR_STYLE}`)?.remove();
  document.body?.classList.remove('cursor-hidden');

  while (cursorKeys.length > 0) {
    const key = cursorKeys.pop();
    if (key !== undefined) releaseMedia(key);
  }
}

/**
 * Writes the cursor custom properties into a stylesheet in the document head.
 *
 * @param properties Properties to publish, keyed by custom property name.
 * @returns Nothing.
 */
function publishCursorStyle(properties: Map<string, string>): void {
  let style = document.querySelector<HTMLStyleElement>(`#${CURSOR_STYLE}`);

  if (style === null) {
    style = document.createElement('style');
    style.id = CURSOR_STYLE;
    document.head.append(style);
  }

  const rules = [...properties].map(([property, value]) => `  ${property}: ${value};`).join('\n');

  style.textContent = `:root {\n${rules}\n}\n`;
}

/**
 * Publishes the game's cursors using the sprite bytes of the dump.
 *
 * Unlike {@link applyCursors}, this works for an archive too: each PNG is read
 * through `Game#sprite()` and handed to the stylesheet as a `blob:` URL, so
 * the browser never needs a URL that points at the disk.
 *
 * @param game Game whose cursor sprites are published.
 * @returns {Promise<Map<string, string>>} The properties written, keyed by name.
 */
export async function loadCursors(game: {
  cursors(): Promise<CursorCatalogue>;
  sprite(key: string): Promise<Uint8Array>;
}): Promise<Map<string, string>> {
  const applied = new Map<string, string>();
  const catalogue = await game.cursors();

  for (const cursor of catalogue.all) {
    try {
      const bytes = await game.sprite(cursor.sprite);
      const cacheKey = `cursor:${cursor.sprite}`;
      const url = cacheMediaBytes(cacheKey, bytes, 'image/png', { sprite: cursor.sprite });
      const { x, y } = cursor.hotspot;

      cursorKeys.push(cacheKey);
      const property = cursorProperty(cursor.name);
      const value = `url("${url}") ${x} ${y}`;

      applied.set(property, value);
    } catch {
      // A cursor the dump cannot decode must not take the whole theme down.
    }
  }

  publishCursorStyle(applied);

  return applied;
}
