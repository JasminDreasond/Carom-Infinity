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
 * The properties land on the document element by default, which is where
 * `:root` reads them from, and are inherited from there: a caller that passes
 * its own `target` gets the same set on that subtree instead.
 *
 * @param {CursorCatalogue} cursors The catalogue, from `Game#cursors()`.
 * @param {object} options Where the images are.
 * @param {string} options.root Root of the dump, from `Game#root`.
 * @param {HTMLElement} [options.target] Element to write the properties on.
 * @returns {Map<string, string>} The properties written, keyed by name.
 */
export function applyCursors(
  cursors: CursorCatalogue,
  { root, target }: { root: string; target?: HTMLElement },
): Map<string, string> {
  const style = (target ?? document.documentElement).style;
  const applied = new Map<string, string>();

  for (const cursor of cursors.all) {
    const property = cursorProperty(cursor.name);
    const value = cursorValue(cursor, root);

    style.setProperty(property, value);
    applied.set(property, value);
  }

  return applied;
}
