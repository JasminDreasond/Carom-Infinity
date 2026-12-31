/**
 * Entry point of the client.
 *
 * Everything the browser needs starts here: find the canvas, find the game,
 * report the environment, and hand the frame over to the renderer. Nothing in
 * this file knows how a level is drawn — that is `src/canvas/` — nor where the
 * data came from — that is `src/api/`.
 *
 * @module web/main
 */

import TinyToastNotify from 'tiny-essentials/libs/html/notification/TinyToastNotify.js';

import 'tiny-essentials/css/TinyNotify.min.css';

import { setDefaultCatalogUrl } from '#api/Catalog.js';

import { playMenuMusic } from '#web/audio/music.js';
import { loadDumpStrings } from '#web/i18n/dump.js';
import { initI18n, registerModTranslations, t } from '#web/i18n/index.js';
import { installContextMenu } from '#web/input/context-menu.js';
import { gameInput } from '#web/input/gamepad.js';
import { installMenuNavigation } from '#web/input/menu-navigation.js';
import { installShortcuts } from '#web/input/shortcuts.js';
import { promptForDump } from '#web/ui/dump-prompt.js';
import { installErrorScreen } from '#web/ui/error-screen.js';
import { playIntroMovie } from '#web/ui/intro-movie.js';
import { createLoadingScreen } from '#web/ui/loading-screen.js';
import { showMainMenu } from '#web/ui/main-menu.js';
import { mountMobileControls } from '#web/ui/mobile-controls.js';
import { needsPlayerName, promptForPlayerName } from '#web/ui/player-name.js';
import { showSelectKindMenu } from '#web/ui/select-menu.js';
import { showSettingsMenu } from '#web/ui/settings-menu.js';
import { playSplashScreen } from '#web/ui/splash-screen.js';
import { hydrateCatalogUrl } from '#web/utils/catalog.js';
import { loadCursors } from '#web/utils/cursors.js';
import { forgetDump, locateDump } from '#web/utils/dump.js';
import { closeWindow, isTauri, notifyReady } from '#web/utils/environment.js';
import { loadFonts } from '#web/utils/fonts.js';
import { applyGameMods, openGame } from '#web/utils/game.js';
import { loadPlayerLevel } from '#web/utils/level.js';
import { logLoad } from '#web/utils/log.js';
import { preloadGame } from '#web/utils/preload.js';
import { installGameScrollbars } from '#web/utils/scrollbar.js';
import { settings } from '#web/utils/settings.js';

// Before anything else: from here on, a failure the client cannot recover from
// is a screen that says so, and not a black window.
const fail = installErrorScreen();

/**
 * Where the client says what it is doing.
 *
 * A toast instead of a line under the board: the page is the game, so a status
 * line would either move the canvas or sit on top of it forever.
 */
const notify = new TinyToastNotify('bottom', 'right');

window.addEventListener('carom:sprite-warning', (event) => {
  const message = (event as CustomEvent<{ message?: string }>).detail?.message;

  if (message !== undefined) notify.show(message);
});

/**
 * The canvas the game is drawn on.
 *
 * `index.html` owns the element, so a missing one is a broken build and not a
 * state this file has to survive.
 */
const canvas = document.querySelector<HTMLCanvasElement>('#game');

if (canvas === null) {
  throw new Error('main: <canvas id="game"> is missing from index.html.');
}

// The level server is the one thing the build knows and the page does not: it
// comes from `ricochet.config.json`, through `vite.config.ts`.
setDefaultCatalogUrl(__CATALOG_URL__);

// The page is the game: the right button belongs to the board, and the two
// keys the browser keeps for itself are the two a game needs.
installContextMenu(canvas);
installShortcuts((error) => notify.show(t('app.shortcutFailed', { error: String(error) })));
installMenuNavigation();
installGameScrollbars();
mountMobileControls();

// `__TEST_API__` is the constant `vite.config.ts` injects, and it is read
// directly (instead of through a helper) on purpose: a release build has to be
// able to drop this branch, and the chunk behind it, before it is ever
// parsed. A shipped client never carries `window.carom`.
if (__TEST_API__) {
  void import('#web/test/test-api.js').then(({ installTestApi }) => installTestApi());
}

/**
 * The test hooks, loaded once when this is a development build.
 *
 * `boot()` publishes the live game through them, so `carom.game` is the same
 * instance the renderer uses.
 */
const testApi = __TEST_API__ ? import('#web/test/test-api.js') : undefined;

/**
 * Boots the client.
 *
 * The game is the model: the shell asks it for what it draws and never reads
 * a game file itself.
 *
 * @param {HTMLCanvasElement} screen Canvas the game is drawn on.
 * @returns {Promise<void>}
 */
async function boot(screen: HTMLCanvasElement): Promise<void> {
  const { width, height } = screen;

  // English is always ready before anything else is drawn; the saved language
  // is loaded again after settings.load() and before the mod boot screen.
  await initI18n();

  logLoad('boot: starting');

  // The archive is the game: without it there is nothing to open, so the
  // shell asks for it before anything else and only once.
  const located = await locateDump();

  logLoad(located === undefined ? 'boot: archive not found' : 'boot: archive located', located);

  const path = located ?? (await promptForDump());

  logLoad('boot: opening game', path);
  notifyReady();

  const game = await openGame(path).catch(async (error: unknown) => {
    // An archive the client cannot open is not the game, and keeping it would
    // fail the same way on every boot: the panel asks for another one.
    logLoad('boot: could not open game', error);
    await forgetDump();

    throw error;
  });

  await settings.load(game);

  // TinyI18 starts before the mod boot screen: English is always loaded and
  // the saved language is fetched before any early screen is mounted.
  await initI18n(settings.get('language'));

  await applyGameMods(game);
  await loadDumpStrings(game);
  registerModTranslations(game.modI18n());
  await gameInput.load(game);
  settings.subscribe((values) => {
    const controlScheme = String(values.controlScheme ?? '');

    if (controlScheme.length > 0 && controlScheme !== (gameInput.scheme?.key ?? '')) {
      void gameInput.setScheme(controlScheme);
    }
  });

  // The intro plays before anything else is decoded: the loading screen is
  // the next thing the player sees, not the first. The pointer stays hidden
  // until the game's own cursors are in place.
  document.body.classList.add('cursor-hidden');

  try {
    await playIntroMovie(game);

    // The game's cursors come immediately after the movie, so even the splash
    // and the loading screen already wear the game's pointer.
    logLoad('boot: applying cursors');
    await loadCursors(game);
  } finally {
    document.body.classList.remove('cursor-hidden');
  }

  // Fonts come before the splash and the loading screen so both already draw
  // with the game's own typefaces and CSS can use them through `--font-*`.
  const fonts = await loadFonts(game);

  logLoad(`boot: ${fonts.length} font(s) ready`);

  await playSplashScreen(game, () => {
    void playMenuMusic(game);
  });

  const loading = await createLoadingScreen(game);

  try {
    await preloadGame(game, ({ label, loaded, total }) => {
      loading.update(label, loaded, total);
    });
  } finally {
    await loading.done();
  }

  if (testApi !== undefined) {
    const { setTestGame } = await testApi;

    setTestGame(game);
  }

  const profile = await game.profile();

  await loadPlayerLevel(game);

  if (needsPlayerName(profile)) {
    await promptForPlayerName(game);
  }

  logLoad('boot: ready');
  const openCli = (): void => {
    void import('#web/ui/cli-console.js').then(({ showCliConsole }) => showCliConsole());
  };
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'F10' || event.repeat) return;

    event.preventDefault();
    openCli();
  });
  await showMainMenu(game, {
    onAction: (action) => {
      if (action === 'select') {
        showSelectKindMenu(game);
      } else if (action === 'options') {
        void showSettingsMenu(game);
      } else if (action === 'exit') {
        void closeWindow();
      }
    },
  });
  notify.show(t('app.ready', { width, height }));
}

async function start(screen: HTMLCanvasElement): Promise<void> {
  if (isTauri()) {
    await hydrateCatalogUrl();

    const { installCliBridge } = await import('#web/utils/terminal.js');

    if (await installCliBridge()) return;
  }

  await boot(screen)
    .catch((error: unknown) => {
      fail(error, t('app.loadError'));
    })
    .finally(notifyReady);
}

void start(canvas);
