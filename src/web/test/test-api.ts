/**
 * The test hooks, hung off `window`.
 *
 * The level server is the one part of the client that cannot be reached from
 * the dump, so it is the one part a test cannot exercise through the UI yet.
 * This module publishes it as `window.carom`, and nothing else: the game never
 * reads it, and {@link installTestApi} is a no-op unless the build was made
 * with the hooks in (`__TEST_API__`, see `vite.config.ts`).
 *
 * ```js
 * // In the console, or in a WebDriver session, with `npm run dev`:
 * const catalog = await carom.catalog.open('https://<URL>/gateway/catalog.php');
 * catalog.search('space').map((entry) => entry.name);
 * carom.game.packKeys();
 *
 * // Loading screen, to exercise transitions:
 * const loading = await carom.loading.show();
 * loading.update('Testing…', 1, 2);
 * await carom.loading.hide();
 * ```
 *
 * The API is deliberately one object per area of the client rather than a flat
 * bag of names: `window.carom.catalog` and `window.carom.game` today,
 * `window.carom.<area>` as the other layers become reachable. `carom.game` is
 * the live {@link Game} instance the client booted with, not a new one.
 *
 * @module web/test/test-api
 */

import type { Game } from '#api/Game.js';

import { CatalogService } from '#api/Catalog.js';
import { Catalog, Rating } from '#data/Catalog.js';

import { createLoadingScreen, type LoadingScreen } from '#web/ui/loading-screen.js';
import { isTestEnvironment } from '#web/utils/environment.js';

/** Property of `window` the API is installed under. */
export const TEST_API = 'carom';

/** The level server, as a test drives it. */
export interface CatalogTestApi {
  /** The document, as the game reads it. */
  readonly Catalog: typeof Catalog;
  /** One rating the player sent back. */
  readonly Rating: typeof Rating;
  /** The client that speaks to the gateway. */
  readonly CatalogService: typeof CatalogService;
  /**
   * Downloads a catalog.
   *
   * @param url `Catalog URL`.
   * @param options Request options.
   * @returns The catalog, ready to answer.
   */
  open(url: string, options?: { timeout?: number }): Promise<CatalogService>;
}

/** The loading screen driven by tests, when one is open. */
let activeLoading: LoadingScreen | undefined;

/** The loading screen, as a test drives it. */
export interface LoadingTestApi {
  /**
   * Opens the game's loading screen.
   *
   * @returns The screen handle, so a test can call `update()`.
   */
  show(): Promise<LoadingScreen>;
  /** Fades the loading screen out and removes it. */
  hide(): Promise<void>;
}

/** The live game the client booted with. */
let currentGame: Game | undefined;

/**
 * Publishes the game the client just opened.
 *
 * The API exposes the instance `main.ts` is actually playing, never a second
 * one: the console sees the same state the renderer does.
 *
 * @param game The game that finished booting.
 * @returns Nothing.
 */
export function setTestGame(game: Game): void {
  currentGame = game;
}

/** What {@link installTestApi} hangs off `window`. */
export interface TestApi {
  /** Always `true`, so a test can tell the hooks apart from a stray global. */
  readonly test: true;
  /** The level server. */
  readonly catalog: CatalogTestApi;
  /** The live game, once `main.ts` has opened it. */
  readonly game: Game | undefined;
  /** The loading screen, for testing transitions. */
  readonly loading: LoadingTestApi;
}

declare global {
  interface Window {
    carom?: TestApi;
  }
}

/**
 * Builds the test API.
 *
 * @returns A fresh API, not installed anywhere.
 */
export function createTestApi(): TestApi {
  return {
    test: true,
    catalog: {
      Catalog,
      Rating,
      CatalogService,
      open: (url, options) => CatalogService.open(url, options),
    },
    get game() {
      return currentGame;
    },
    loading: {
      async show(): Promise<LoadingScreen> {
        if (activeLoading !== undefined) return activeLoading;
        if (currentGame === undefined) {
          throw new Error('carom.loading: the game is not loaded yet.');
        }

        activeLoading = await createLoadingScreen(currentGame);

        return activeLoading;
      },
      async hide(): Promise<void> {
        const screen = activeLoading;

        activeLoading = undefined;
        if (screen !== undefined) await screen.done();
      },
    },
  };
}

/**
 * Publishes the test API on `window`, unless this is not a test.
 *
 * Installing twice keeps the object the first call returned, so a test can
 * re-run the bootstrap without losing the handles it already has.
 *
 * @param target Window to install on, for a test of the test API itself.
 * @returns The installed API, or `undefined` when this is not a test.
 */
export function installTestApi(target: Window = window): TestApi | undefined {
  if (!isTestEnvironment()) return undefined;
  if (target.carom !== undefined) return target.carom;

  const api = createTestApi();

  target.carom = api;

  return api;
}
