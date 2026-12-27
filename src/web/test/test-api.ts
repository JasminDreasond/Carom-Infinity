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

import { playSelectEffect, playUnlockEffect, type EffectKind } from '#web/ui/effect.js';
import { createLoadingScreen, type LoadingScreen } from '#web/ui/loading-screen.js';
import {
  hideMobileControls,
  isMobileControlsVisible,
  showMobileControls,
  toggleMobileControls,
} from '#web/ui/mobile-controls.js';
import { isTestEnvironment } from '#web/utils/environment.js';
import { playerLevel } from '#web/utils/level.js';
import { logLoad } from '#web/utils/log.js';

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

/** One ship or ball as the unlock debug API exposes it. */
export interface UnlockOption {
  /** Whether it is a ship or a ball. */
  readonly kind: EffectKind;
  /** Name the game shows. */
  readonly name: string;
  /** Path stored in the profile. */
  readonly path: string;
  /** Whether the profile has enough experience for it. */
  readonly unlocked: boolean;
  /** Experience needed, or `Infinity` when no rank unlocks it. */
  readonly experience: number;
  /** Whether it is the starter option. */
  readonly starter?: boolean;
}

/** One step of {@link UnlockTestApi.demo}. */
export interface UnlockDemoStep {
  /** Zero-based position in the demo. */
  readonly index: number;
  /** Total number of effects that will be played. */
  readonly total: number;
  /** Whether the ship or the ball is being unlocked. */
  readonly kind: EffectKind;
  /** The option about to be shown. */
  readonly option: UnlockOption;
}

/** Options accepted by {@link UnlockTestApi.demo}. */
export interface UnlockDemoOptions {
  /** Play only ships or only balls. Defaults to both, ships first. */
  readonly kind?: EffectKind;
  /** Pause between effects in milliseconds. Defaults to `600`. */
  readonly delay?: number;
  /** Aborts the demo after the effect that is currently playing. */
  readonly signal?: AbortSignal;
  /** Called before each unlock effect starts. */
  readonly onStep?: (step: UnlockDemoStep) => void;
}

/** The unlock tools, for testing the menu without playing a campaign. */
export interface UnlockTestApi {
  /** Lists every ship and ball with its unlock state. */
  list(): Promise<{ ships: UnlockOption[]; balls: UnlockOption[] }>;
  /**
   * Reads or writes the profile experience.
   *
   * @param value New experience; omitted to read it.
   * @returns The experience after the call.
   */
  experience(value?: number): Promise<number>;
  /**
   * Raises the profile experience until a ship or ball is unlocked.
   *
   * @param kind Whether to unlock a ship or a ball.
   * @param name Name or path of the option.
   * @returns The option, or `undefined` when it does not exist.
   */
  unlock(kind: EffectKind, name: string): Promise<UnlockOption | undefined>;
  /**
   * Unlocks every ship and ball by raising the profile experience.
   *
   * @returns The experience after the call.
   */
  unlockAll(): Promise<number>;
  /**
   * Selects a ship or a ball, saving the profile.
   *
   * @param kind Whether to pick a ship or a ball.
   * @param name Name or path of the option.
   * @returns The option, or `undefined` when it is unknown or locked.
   */
  select(kind: EffectKind, name: string): Promise<UnlockOption | undefined>;
  /**
   * Plays a select or unlock effect.
   *
   * @param kind Whether the effect is for a ship or a ball.
   * @param mode Which effect to play.
   * @returns Resolves once the effect has been requested.
   */
  effect(kind: EffectKind, mode?: 'select' | 'unlock'): Promise<void>;
  /**
   * Plays the unlock effect of every ship and ball in sequence so a developer
   * can check the lock system and its animations without unlocking them by
   * hand.
   *
   * @param options Which options to play and how long to pause between them.
   * @returns The options that were played, in order.
   */
  demo(options?: UnlockDemoOptions): Promise<UnlockOption[]>;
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

/** Manual control of the optional touch HUD. */
export interface MobileTestApi {
  /** Shows the mobile controls. */
  show(): void;
  /** Hides the mobile controls. */
  hide(): void;
  /** Toggles the mobile controls and returns the new state. */
  toggle(): boolean;
  /** Whether the mobile controls are currently visible. */
  isVisible(): boolean;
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

/** The developer CLI, as the browser vs Node.js tests drive it. */
export interface CliTestApi {
  /** Runs a CLI command in the virtual file system. */
  run(argv: string[]): Promise<{ code: number; output: string }>;
  /** Creates a folder in the virtual file system. */
  mkdir(path: string): Promise<void>;
  /** Writes a file in the virtual file system. */
  writeFile(path: string, data: Uint8Array): Promise<void>;
  /** Reads a file from the virtual file system. */
  readFile(path: string): Promise<Uint8Array>;
  /** Lists a folder of the virtual file system. */
  list(path: string): Promise<string[]>;
  /** Runs the licence gate against a folder. */
  inspectLicense(dir: string, options?: { platform?: string; home?: string }): Promise<unknown>;
}

/** The in-browser builder, as the browser vs Node.js tests drive it. */
export interface BuildTestApi {
  /** Runs the full browser build and returns its `hash.json`. */
  dump(
    files: Array<{ path: string; size: number }>,
    baseUrl?: string,
  ): Promise<{ hash: unknown; bytes: number }>;
}

/** What {@link installTestApi} hangs off `window`. */
export interface TestApi {
  /** Always `true`, so a test can tell the hooks apart from a stray global. */
  readonly test: true;
  /** The level server. */
  readonly catalog: CatalogTestApi;
  /** The developer CLI. */
  readonly cli: CliTestApi;
  /** The in-browser builder. */
  readonly build: BuildTestApi;
  /** The live game, once `main.ts` has opened it. */
  readonly game: Game | undefined;
  /** The loading screen, for testing transitions. */
  readonly loading: LoadingTestApi;
  /** The unlock tools, for testing the ship and ball pickers. */
  readonly unlock: UnlockTestApi;
  /** The optional touch HUD, hidden until enabled from the console. */
  readonly mobile: MobileTestApi;
}

/**
 * The live game, or a helpful error when the hooks are used too early.
 *
 * @returns The game `main.ts` booted with.
 */
function liveGame(): Game {
  if (currentGame === undefined) {
    throw new Error('carom: the game is not loaded yet.');
  }

  return currentGame;
}

/**
 * Converts one API option into the shape the debug API exposes.
 *
 * @param kind Whether it is a ship or a ball.
 * @param option Option to convert.
 * @returns The debug option.
 */
function toUnlockOption(
  kind: EffectKind,
  option: {
    name: string;
    path: string;
    unlocked: boolean;
    experience: number;
    starter?: boolean;
  },
): UnlockOption {
  return {
    kind,
    name: option.name,
    path: option.path,
    unlocked: option.unlocked,
    experience: option.experience,
    ...(option.starter === undefined ? {} : { starter: option.starter }),
  };
}

/**
 * Reads both lists with their debug shape.
 *
 * @param game Game to read.
 * @returns The ships and the balls.
 */
async function listUnlockables(
  game: Game,
): Promise<{ ships: UnlockOption[]; balls: UnlockOption[] }> {
  const selectables = await game.selectables();

  return {
    ships: selectables.ships.options.map((option) => toUnlockOption('ship', option)),
    balls: selectables.balls.options.map((option) => toUnlockOption('ball', option)),
  };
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
    cli: {
      async run(argv) {
        const { runCli } = await import('#builders/browser/cli.js');

        return runCli(argv);
      },
      async mkdir(path) {
        const { mkdir } = await import('#builders/browser/vfs.js');

        await mkdir(path, { recursive: true });
      },
      async writeFile(path, data) {
        const { writeFile } = await import('#builders/browser/vfs.js');

        await writeFile(path, data);
      },
      async readFile(path) {
        const { readFile } = await import('#builders/browser/vfs.js');
        const data = await readFile(path);

        return typeof data === 'string' ? new TextEncoder().encode(data) : data;
      },
      async list(path) {
        const { readdirSync } = await import('#builders/browser/vfs.js');

        return readdirSync(path).map((entry) => (typeof entry === 'string' ? entry : entry.name));
      },
      async inspectLicense(dir, options) {
        const { inspectLicense } = await import('#drm/index.js');

        return inspectLicense(dir, options);
      },
    },
    build: {
      async dump(files, baseUrl = '') {
        const [{ buildDumpInBrowser }, { listZipEntries, readZipEntry }] = await Promise.all([
          import('#builders/browser/index.js'),
          import('#builders/zip/zip.js'),
        ]);
        const archive = await buildDumpInBrowser({
          files,
          read: async (path) =>
            new Uint8Array(
              await (await fetch(`${baseUrl}/file?path=${encodeURIComponent(path)}`)).arrayBuffer(),
            ),
        });
        const buffer = Buffer.from(archive);
        const entry = listZipEntries(buffer).find((item) => item.name === 'hash.json');

        if (entry === undefined) throw new Error('hash.json is missing from the archive');

        const hash = JSON.parse(new TextDecoder().decode(await readZipEntry(buffer, entry)));

        return { hash, bytes: buffer.length };
      },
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
    mobile: {
      show: showMobileControls,
      hide: hideMobileControls,
      toggle: toggleMobileControls,
      isVisible: isMobileControlsVisible,
    },
    unlock: {
      async list() {
        return listUnlockables(liveGame());
      },
      async experience(value?: number): Promise<number> {
        const game = liveGame();
        const profile = await game.profile();

        if (value !== undefined) {
          profile.experience = value;

          if (!(await game.save())) {
            throw new Error('carom.unlock.experience: could not save the profile.');
          }

          playerLevel.setExperience(profile.experience);
        }

        return profile.experience;
      },
      async unlock(kind: EffectKind, name: string): Promise<UnlockOption | undefined> {
        const game = liveGame();
        const selectables = await game.selectables();
        const list = kind === 'ship' ? selectables.ships : selectables.balls;
        const option = list.options.find(
          (candidate) => candidate.name === name || candidate.path === name,
        );

        if (option === undefined) return undefined;

        if (!option.unlocked) {
          const profile = await game.profile();

          profile.experience = Math.max(profile.experience, option.experience);

          if (!(await game.save())) {
            throw new Error('carom.unlock.unlock: could not save the profile.');
          }

          playerLevel.setExperience(profile.experience);
          await playUnlockEffect(game, kind);

          const updated = await game.selectables();
          const list = kind === 'ship' ? updated.ships : updated.balls;
          const unlocked = list.options.find((candidate) => candidate.path === option.path);

          return unlocked === undefined ? undefined : toUnlockOption(kind, unlocked);
        }

        return toUnlockOption(kind, option);
      },
      async unlockAll(): Promise<number> {
        const game = liveGame();
        const selectables = await game.selectables();
        const options = [...selectables.ships.options, ...selectables.balls.options];
        const max = options.reduce(
          (best, option) =>
            Number.isFinite(option.experience) ? Math.max(best, option.experience) : best,
          0,
        );
        const profile = await game.profile();

        profile.experience = Math.max(profile.experience, max);

        if (!(await game.save())) {
          throw new Error('carom.unlock.unlockAll: could not save the profile.');
        }

        playerLevel.setExperience(profile.experience);

        return profile.experience;
      },
      async select(kind: EffectKind, name: string): Promise<UnlockOption | undefined> {
        const picked = await liveGame().select(kind, name);

        return picked === undefined ? undefined : toUnlockOption(kind, picked);
      },
      async effect(kind: EffectKind, mode: 'select' | 'unlock' = 'select'): Promise<void> {
        const game = liveGame();

        if (mode === 'unlock') await playUnlockEffect(game, kind);
        else await playSelectEffect(game, kind);
      },
      async demo(options: UnlockDemoOptions = {}): Promise<UnlockOption[]> {
        const game = liveGame();
        const selectables = await game.selectables();
        const kinds: EffectKind[] = options.kind === undefined ? ['ship', 'ball'] : [options.kind];
        const delay = options.delay ?? 600;
        const steps: Array<{ kind: EffectKind; option: UnlockOption }> = [];

        for (const kind of kinds) {
          const list = kind === 'ship' ? selectables.ships : selectables.balls;

          for (const option of list.options as Array<{
            name: string;
            path: string;
            unlocked: boolean;
            experience: number;
            starter?: boolean;
          }>) {
            steps.push({ kind, option: toUnlockOption(kind, option) });
          }
        }

        const played: UnlockOption[] = [];
        const aborted = (): boolean => options.signal?.aborted === true;

        for (const [index, { kind, option }] of steps.entries()) {
          if (aborted()) break;

          options.onStep?.({ index, total: steps.length, kind, option });
          logLoad(`unlock.demo: [${index + 1}/${steps.length}] ${kind} ${option.name}`);

          const anchor = Array.from(
            document.querySelectorAll<HTMLElement>(`.menu__slot--${kind}`),
          ).find((element) => element.dataset.path === option.path);

          await playUnlockEffect(game, kind, anchor);
          played.push(option);

          if (delay > 0 && index < steps.length - 1 && !aborted()) {
            await new Promise((resolve) => window.setTimeout(resolve, delay));
          }
        }

        return played;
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
