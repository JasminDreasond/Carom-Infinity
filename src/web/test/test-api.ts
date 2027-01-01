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

import { t } from '#web/i18n/index.js';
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
import { notifyProfileChanged } from '#web/utils/profile-events.js';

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
   * Marks every story planet and level as completed.
   *
   * @param questKey Optional quest file name to unlock only one campaign.
   * @returns How many story planets were unlocked.
   */
  unlockStory(questKey?: string): Promise<number>;
  /**
   * Marks one story level as completed or not, unlocking the next one.
   *
   * @param roundSet Round set path or file name.
   * @param level Zero-based level index.
   * @param completed Whether the level should be marked as completed.
   * @returns The new number of completed rounds in the set.
   */
  unlockLevel(roundSet: string, level: number, completed?: boolean): Promise<number>;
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

/** Manual control of the game save. */
export interface SaveTestApi {
  /**
   * Deletes the local save and restores the profile shipped by the dump.
   *
   * @param options.reload Reload the window after resetting.
   * @returns Resolves once the next profile read sees the restored save.
   */
  reset(options?: { reload?: boolean }): Promise<void>;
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

/** One file produced by the browser build. */
export interface BuildTestFile {
  /** Path inside `r-dump.dat`, POSIX style. */
  readonly path: string;
  /** File size in bytes. */
  readonly size: number;
  /** SHA-256 of the file bytes. */
  readonly hash: string;
  /** Decoded pixel fingerprint for PNG files. */
  readonly image?: {
    readonly width: number;
    readonly height: number;
    readonly pixelHash: string;
    readonly signature: number[];
  };
}

/** The in-browser builder, as the browser vs Node.js tests drive it. */
export interface BuildTestApi {
  /** Runs the full browser build and returns its `hash.json` and file manifest. */
  dump(
    files: Array<{ path: string; size: number }>,
    baseUrl?: string,
  ): Promise<{ hash: unknown; bytes: number; files: BuildTestFile[] }>;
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
  /** The game save, for resetting progress. */
  readonly save: SaveTestApi;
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

/**
 * Marks every story planet and level as completed in the live profile.
 *
 * @param game Game whose profile is updated.
 * @param {string} [questKey] Restrict the unlock to one quest.
 * @returns How many story planets were unlocked.
 */
async function markStoryComplete(game: Game, questKey?: string): Promise<number> {
  const profile = await game.profile();
  const player = profile.player;
  const container = player['Stats For Round Sets'] ?? {
    __class__: 'Array' as const,
    'Round Set': [] as PlayerRoundSetStats[],
  };
  const rawList = container['Round Set'];
  const list: PlayerRoundSetStats[] = Array.isArray(rawList)
    ? rawList
    : rawList === undefined
      ? []
      : [rawList];
  const quests = await game.quests();
  const selected =
    questKey === undefined
      ? [...quests.values()]
      : [quests.get(questKey)].filter((quest) => quest !== undefined);

  if (questKey !== undefined && selected.length === 0) {
    throw new Error(`carom.unlock: quest ${JSON.stringify(questKey)} was not found.`);
  }

  let count = 0;

  for (const quest of selected) {
    for (const planet of quest.planets) {
      const pack = await game.pack(planet.roundSet);
      const leaf = planet.roundSet.split('/').pop() ?? planet.roundSet;
      let entry = list.find(
        (candidate) =>
          candidate['Round Set Name'] === leaf || candidate['Round Set Name'] === planet.roundSet,
      );

      if (entry === undefined) {
        entry = {
          __class__: 'CPlayerStatsForRoundSet',
          'Round Set Name': leaf,
        };
        list.push(entry);
      }

      entry['Number Of Rounds Completed'] = pack.length;
      entry['Last Selected Starting Round'] = Math.max(0, pack.length - 1);
      entry['Has Been Revealed'] = 1;
      entry['Has Been Check Marked'] = 1;
      count += 1;
    }
  }

  container['Round Set'] = list;
  player['Stats For Round Sets'] = container;

  return count;
}

/**
 * Saves the live profile and refreshes the UI that mirrors it.
 *
 * @param game Game to save.
 * @returns Resolves once the profile is persisted.
 */
async function saveProfile(game: Game): Promise<void> {
  if (!(await game.save())) {
    throw new Error('carom: could not save the profile.');
  }

  const profile = await game.profile();

  playerLevel.setExperience(profile.experience);
  notifyProfileChanged();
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
        const entries = listZipEntries(buffer);
        const hashEntry = entries.find((item) => item.name === 'hash.json');

        if (hashEntry === undefined) throw new Error('hash.json is missing from the archive');

        const hash = JSON.parse(new TextDecoder().decode(await readZipEntry(buffer, hashEntry)));

        const toHex = (value: ArrayBuffer): string =>
          Array.from(new Uint8Array(value), (byte) => byte.toString(16).padStart(2, '0')).join('');

        const sha256 = async (bytes: Uint8Array): Promise<string> =>
          toHex(await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource));

        const pngInfo = async (
          bytes: Uint8Array,
        ): Promise<
          { width: number; height: number; pixelHash: string; signature: number[] } | undefined
        > => {
          const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

          if (bytes.length < 24 || !signature.every((byte, index) => bytes[index] === byte)) {
            return undefined;
          }

          const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
          const width = view.getUint32(16);
          const height = view.getUint32(20);

          if (width === 0 || height === 0) {
            throw new Error('PNG has an empty size');
          }

          const bitmap = await createImageBitmap(
            new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
          );

          try {
            if (bitmap.width !== width || bitmap.height !== height) {
              throw new Error(
                `PNG dimensions disagree: IHDR ${width}x${height}, decoded ${bitmap.width}x${bitmap.height}`,
              );
            }

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;

            const context = canvas.getContext('2d');

            if (context === null) throw new Error('2D canvas is not available');

            context.drawImage(bitmap, 0, 0);

            const image = context.getImageData(0, 0, width, height).data;
            const normalized = new Uint8Array(image.length);

            for (let index = 0; index < image.length; index += 4) {
              const alpha = image[index + 3];

              // Compare premultiplied pixels: the canvas stores premultiplied
              // alpha internally, so un-premultiplying and multiplying back
              // again would only add rounding noise at low alpha.
              normalized[index] = Math.round((image[index] * alpha) / 255);
              normalized[index + 1] = Math.round((image[index + 1] * alpha) / 255);
              normalized[index + 2] = Math.round((image[index + 2] * alpha) / 255);
              normalized[index + 3] = alpha;
            }

            // Canvas stores premultiplied alpha, so decoding and re-encoding a
            // semi-transparent pixel can move RGB by one unit. A small block
            // signature lets the test compare images across runtimes without
            // ever depending on the PNG encoder bytes.
            const blocks: number[] = [];
            const size = 8;

            for (let blockY = 0; blockY < size; blockY += 1) {
              for (let blockX = 0; blockX < size; blockX += 1) {
                const startX = Math.floor((blockX * width) / size);
                const endX = Math.max(startX + 1, Math.floor(((blockX + 1) * width) / size));
                const startY = Math.floor((blockY * height) / size);
                const endY = Math.max(startY + 1, Math.floor(((blockY + 1) * height) / size));
                const sum = [0, 0, 0, 0];
                let count = 0;

                for (let y = startY; y < Math.min(endY, height); y += 1) {
                  for (let x = startX; x < Math.min(endX, width); x += 1) {
                    const offset = (y * width + x) * 4;

                    sum[0] += normalized[offset];
                    sum[1] += normalized[offset + 1];
                    sum[2] += normalized[offset + 2];
                    sum[3] += normalized[offset + 3];
                    count += 1;
                  }
                }

                for (const total of sum) blocks.push(count === 0 ? 0 : Math.round(total / count));
              }
            }

            return { width, height, pixelHash: await sha256(normalized), signature: blocks };
          } finally {
            bitmap.close();
          }
        };

        const manifest: BuildTestFile[] = [];

        for (const entry of entries) {
          const data = new Uint8Array(await readZipEntry(buffer, entry));
          const image = entry.name.toLowerCase().endsWith('.png') ? await pngInfo(data) : undefined;

          if (entry.name.toLowerCase().endsWith('.png') && image === undefined) {
            throw new Error(`Invalid PNG in archive: ${entry.name}`);
          }

          manifest.push({
            path: entry.name,
            size: data.byteLength,
            hash: await sha256(data),
            ...(image === undefined ? {} : { image }),
          });
        }

        manifest.sort((left, right) => left.path.localeCompare(right.path));

        return { hash, bytes: buffer.length, files: manifest };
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
    save: {
      async reset(options: { reload?: boolean } = {}): Promise<void> {
        const game = liveGame();
        const profile = await game.profile();

        if (profile.playerCount === 0) {
          profile.createPlayer(t('play.player'));
        } else if (!profile.resetPlayer()) {
          throw new Error('carom.save.reset: could not reset the selected profile.');
        }

        await saveProfile(game);
        logLoad('test-api: selected profile reset to a new save');

        if (options.reload === true) window.location.reload();
      },
    },
    unlock: {
      async list() {
        return listUnlockables(liveGame());
      },
      async experience(value?: number): Promise<number> {
        const game = liveGame();
        const profile = await game.profile();

        if (value !== undefined) {
          if (!Number.isFinite(value) || value < 0) {
            throw new Error('carom.unlock.experience: experience must be a non-negative number.');
          }

          profile.experience = value;
          await saveProfile(game);
        }

        return profile.experience;
      },
      async unlock(kind: EffectKind, name: string): Promise<UnlockOption | undefined> {
        if (kind !== 'ship' && kind !== 'ball') {
          throw new Error(`carom.unlock.unlock: unknown kind ${JSON.stringify(kind)}.`);
        }

        const game = liveGame();
        const selectables = await game.selectables();
        const list = kind === 'ship' ? selectables.ships : selectables.balls;
        const option = list.options.find(
          (candidate) => candidate.name === name || candidate.path === name,
        );

        if (option === undefined) return undefined;
        if (option.unlocked) return toUnlockOption(kind, option);
        if (!Number.isFinite(option.experience)) {
          throw new Error(`carom.unlock.unlock: ${option.name} has no unlock rank.`);
        }

        const profile = await game.profile();

        profile.experience = Math.max(profile.experience, option.experience);
        await saveProfile(game);
        await playUnlockEffect(game, kind);

        const updated = await game.selectables();
        const updatedList = kind === 'ship' ? updated.ships : updated.balls;
        const unlocked = updatedList.options.find((candidate) => candidate.path === option.path);

        return unlocked === undefined ? undefined : toUnlockOption(kind, unlocked);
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

        await markStoryComplete(game);
        profile.experience = Math.max(profile.experience, max);
        await saveProfile(game);

        return profile.experience;
      },
      async unlockStory(questKey?: string): Promise<number> {
        const game = liveGame();
        const count = await markStoryComplete(game, questKey);

        await saveProfile(game);

        return count;
      },
      async unlockLevel(roundSet: string, level: number, completed = true): Promise<number> {
        const game = liveGame();
        const pack = await game.pack(roundSet);
        const leaf = roundSet.split('/').pop() ?? roundSet;
        const profile = await game.profile();
        const player = profile.player;
        const container = player['Stats For Round Sets'] ?? {
          __class__: 'Array' as const,
          'Round Set': [] as PlayerRoundSetStats[],
        };
        const rawList = container['Round Set'];
        const list: PlayerRoundSetStats[] = Array.isArray(rawList)
          ? rawList
          : rawList === undefined
            ? []
            : [rawList];
        let entry = list.find(
          (candidate) =>
            candidate['Round Set Name'] === leaf || candidate['Round Set Name'] === roundSet,
        );

        if (entry === undefined) {
          entry = { __class__: 'CPlayerStatsForRoundSet', 'Round Set Name': leaf };
          list.push(entry);
        }

        const index = Math.max(0, Math.trunc(level));
        const current = Number(entry['Number Of Rounds Completed'] ?? 0) || 0;
        const next = Math.min(
          pack.length,
          Math.max(0, completed ? Math.max(current, index + 1) : Math.min(current, index)),
        );

        entry['Number Of Rounds Completed'] = next;
        entry['Last Selected Starting Round'] = Math.min(
          Math.max(0, pack.length - 1),
          Math.max(0, next),
        );
        entry['Has Been Revealed'] = 1;
        entry['Has Been Check Marked'] = 1;
        container['Round Set'] = list;
        player['Stats For Round Sets'] = container;
        await saveProfile(game);

        return next;
      },
      async select(kind: EffectKind, name: string): Promise<UnlockOption | undefined> {
        if (kind !== 'ship' && kind !== 'ball') {
          throw new Error(`carom.unlock.select: unknown kind ${JSON.stringify(kind)}.`);
        }

        const picked = await liveGame().select(kind, name);

        if (picked !== undefined) notifyProfileChanged();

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
