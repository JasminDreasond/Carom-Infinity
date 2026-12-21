/**
 * The favicon set the website ships.
 *
 * One list, two readers: [`scripts/icons.mjs`](../icons.mjs) renders every entry
 * from `vector/logo.png`, and [`scripts/manifest.mjs`](../manifest.mjs) turns the
 * same entries into the `icons` array of the web app manifest. A size is added
 * (or removed) here and nowhere else.
 *
 * This module is pure data on purpose: `vite.config.ts` imports it on every
 * `vite` and `vite build`, so it must never pull in `sharp` or touch the disk.
 *
 * @module scripts/lib/favicons
 */

/**
 * @typedef {object} Favicon
 * @property {string} file Name of the file, written to `src/web/` and served from `/`.
 * @property {number} size Side of the square, in pixels.
 * @property {string} purpose Value of the manifest's `purpose` member.
 * @property {string} label What the file is for, used by the icon generator's log.
 */

/**
 * Every PNG the browser is offered, smallest first.
 *
 * @type {readonly Favicon[]}
 */
export const FAVICONS = [
  { file: 'favicon-16x16.png', size: 16, purpose: 'any', label: 'tab' },
  { file: 'favicon-32x32.png', size: 32, purpose: 'any', label: 'tab (retina)' },
  { file: 'favicon-48x48.png', size: 48, purpose: 'any', label: 'shortcut' },
  { file: 'apple-touch-icon.png', size: 180, purpose: 'any', label: 'iOS home screen' },
  { file: 'icon-192x192.png', size: 192, purpose: 'any', label: 'Android home screen' },
  { file: 'icon-512x512.png', size: 512, purpose: 'any', label: 'splash screen' },
];

/**
 * The multi-resolution `favicon.ico` legacy browsers and Windows ask for.
 *
 * @type {string}
 */
export const FAVICON_ICO = 'favicon.ico';

/**
 * Sizes packed into `favicon.ico`.
 *
 * @type {readonly number[]}
 */
export const FAVICON_ICO_SIZES = [16, 24, 32, 48, 64];
