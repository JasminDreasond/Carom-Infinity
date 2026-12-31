/**
 * The opening movie of the game.
 *
 * The movie plays before any asset is decoded, and any key skips it. A movie
 * that cannot play never blocks the game: the overlay resolves and the boot
 * continues.
 *
 * @module web/ui/intro-movie
 */

import type { Game } from '#api/Game.js';

import { t } from '#web/i18n/index.js';
import { logLoad } from '#web/utils/log.js';
import { loadMediaBytes, releaseMedia } from '#web/utils/media-cache.js';

/** Matches the logical key of the opening reel. */
const INTRO_KEY = /(^|\/)(intro|opening|startup|splash)$/i;

/** The opening movie of the dump, with its manifest key. */
interface IntroMovie {
  readonly key: string;
  readonly path: string;
}

/** Picks the opening movie out of the movie manifest. */
async function findIntro(game: Game): Promise<IntroMovie | undefined> {
  const movies = await game.documents<string>('movies');
  const entries = [...movies.entries()];

  if (entries.length === 0) return undefined;

  const intro =
    entries.find(([key]) => INTRO_KEY.test(key)) ??
    entries.find(([key]) => /intro|opening/i.test(key)) ??
    entries[0];

  return intro === undefined ? undefined : { key: intro[0], path: intro[1] };
}

/** Checks whether a mod movie is meant to replace the opening reel. */
function isIntroName(name: string, key: string | undefined): boolean {
  return INTRO_KEY.test(name) || (key !== undefined && name.toLowerCase() === key.toLowerCase());
}

/** Cache key of a movie in the shared media cache. */
function movieKey(path: string): string {
  return `movie:${path}`;
}

/** Reads the movie through the dump so it works from a folder and an archive. */
async function movieUrl(game: Game, path: string): Promise<string> {
  return loadMediaBytes(movieKey(path), 'video/mp4', () => game.dump.source.read(path), { path });
}

/**
 * Plays the opening movie, resolving when it ends or the player skips it.
 *
 * @param game Game whose movie manifest is played.
 * @returns Resolves when the movie ends, is skipped or cannot be played.
 */
export async function playIntroMovie(game: Game): Promise<void> {
  let intro: IntroMovie | undefined;

  try {
    intro = await findIntro(game);
  } catch (error) {
    logLoad('movie: could not read the movie manifest', error);

    return;
  }

  const modMovie = game.modIntroMovie();
  let path: string | undefined;

  if (modMovie?.kind === 'video') {
    path = modMovie.file;
  } else if (modMovie?.kind === 'swf' && isIntroName(modMovie.name, intro?.key)) {
    // A webview cannot decode Flash, so a mod that replaces the intro SWF
    // (including the tiny "skip intro" SWF) skips the movie instead of
    // playing the original one the player wanted to replace.
    logLoad(`movie: mod ${modMovie.mod} replaces ${modMovie.file}; skipping the intro`);

    return;
  } else {
    path = intro?.path;
  }

  if (path === undefined) {
    logLoad('movie: no opening movie in the dump');

    return;
  }

  let url: string;

  try {
    url =
      modMovie?.kind === 'video' && modMovie.file === path
        ? await loadMediaBytes(
            movieKey(path),
            modMovie.mime,
            () => Promise.resolve(modMovie.data),
            { path },
          )
        : await movieUrl(game, path);
  } catch (error) {
    logLoad('movie: could not read the opening movie', error);

    return;
  }

  logLoad('movie: playing', path);

  await new Promise<void>((resolve) => {
    const overlay = document.createElement('div');
    const video = document.createElement('video');
    const hint = document.createElement('p');

    overlay.className = 'movie';
    video.className = 'movie__video';
    hint.className = 'movie__hint';
    hint.textContent = t('intro.skip');

    video.src = url;
    video.autoplay = true;
    video.playsInline = true;
    video.preload = 'auto';
    overlay.append(video, hint);
    document.body.append(overlay);

    let finished = false;

    const finish = (): void => {
      if (finished) return;
      finished = true;

      window.removeEventListener('keydown', onKey, true);
      overlay.removeEventListener('click', onClick);
      video.pause();
      video.removeAttribute('src');
      video.load();
      overlay.remove();
      releaseMedia(movieKey(path));
      resolve();
    };

    const onKey = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      finish();
    };

    const onClick = (): void => finish();

    window.addEventListener('keydown', onKey, true);
    overlay.addEventListener('click', onClick);
    video.addEventListener('ended', finish, { once: true });
    video.addEventListener('error', finish, { once: true });

    // Autoplay with sound is not always allowed: the intro is more important
    // than its audio, so a refused play falls back to a muted one.
    void video.play().catch(() => {
      video.muted = true;
      void video.play().catch(finish);
    });
  });

  logLoad('movie: finished');
}
