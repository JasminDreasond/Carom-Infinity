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

import { logLoad } from '#web/utils/log.js';
import { cacheMediaBytes, releaseMedia } from '#web/utils/media-cache.js';

/** Matches the logical key of the opening reel. */
const INTRO_KEY = /(^|\/)(intro|opening|startup|splash)$/i;

/** Picks the opening movie out of the movie manifest. */
async function findIntro(game: Game): Promise<string | undefined> {
  const movies = await game.documents('movies');
  const entries = [...movies.entries()];

  if (entries.length === 0) return undefined;

  const intro =
    entries.find(([key]) => INTRO_KEY.test(key)) ??
    entries.find(([key]) => /intro|opening/i.test(key)) ??
    entries[0];

  return intro?.[1];
}

/** Cache key of a movie in the shared media cache. */
function movieKey(path: string): string {
  return `movie:${path}`;
}

/** Reads the movie through the dump so it works from a folder and an archive. */
async function movieUrl(game: Game, path: string): Promise<string> {
  const bytes = await game.dump.source.read(path);

  return cacheMediaBytes(movieKey(path), bytes, 'video/mp4', { path });
}

/**
 * Plays the opening movie, resolving when it ends or the player skips it.
 *
 * @param game Game whose movie manifest is played.
 * @returns Resolves when the movie ends, is skipped or cannot be played.
 */
export async function playIntroMovie(game: Game): Promise<void> {
  let path: string | undefined;

  try {
    path = await findIntro(game);
  } catch (error) {
    logLoad('movie: could not read the movie manifest', error);

    return;
  }

  if (path === undefined) {
    logLoad('movie: no opening movie in the dump');

    return;
  }

  let url: string;

  try {
    url = await movieUrl(game, path);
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
    hint.textContent = 'Press any key to skip';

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
