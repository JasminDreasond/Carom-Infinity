/**
 * Helpers shared by the checks that drive a real browser.
 *
 * @module test/lib/browser
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Finds an executable in `PATH`.
 *
 * @param {string[]} names Candidate file names.
 * @returns {string | undefined} Absolute path of the first match.
 */
function findInPath(names) {
  const paths = (process.env.PATH ?? '').split(process.platform === 'win32' ? ';' : ':');
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];

  for (const name of names) {
    for (const folder of paths) {
      if (folder.length === 0) continue;

      for (const extension of extensions) {
        const candidate = join(folder, `${name}${extension}`);

        if (existsSync(candidate)) return candidate;
      }
    }
  }

  return undefined;
}

/**
 * Finds a Chromium-compatible browser.
 *
 * @returns {string | undefined} Absolute path of the browser, if any.
 */
export function findBrowser() {
  for (const key of ['CHROMIUM_PATH', 'CHROME_PATH', 'BROWSER_PATH']) {
    const value = process.env[key];
    if (value !== undefined && existsSync(value)) return value;
  }

  if (process.platform === 'darwin') {
    const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    if (existsSync(chrome)) return chrome;
  }

  return findInPath([
    'chromium',
    'chromium-browser',
    'google-chrome',
    'google-chrome-stable',
    'microsoft-edge',
    'msedge',
    'chrome',
  ]);
}
