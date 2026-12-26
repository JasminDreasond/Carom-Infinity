/**
 * `node:module` in the window.
 *
 * Only `typecheck.js` needs `createRequire`, and the browser build skips the
 * type check entirely, so the import only has to resolve.
 *
 * @module builders/browser/module
 */

/**
 * Returns a `require()` that explains the browser build has no modules to load.
 *
 * @returns {(id: string) => never} A function that throws.
 */
export function createRequire() {
  return (id) => {
    throw new Error(`Cannot require "${id}" in the browser build.`);
  };
}
