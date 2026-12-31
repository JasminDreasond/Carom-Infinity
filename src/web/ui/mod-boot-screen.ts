/**
 * The black screen shown while the enabled `.red` mods are being loaded.
 *
 * Mods can be large and parsing them happens before the game window is ready,
 * so the player must see exactly what is happening: every mod is listed, its
 * current state is shown and the screen only fades out after the whole batch
 * has finished (or failed).
 *
 * @module web/ui/mod-boot-screen
 */

import type { ModInfo, ModLoadEntry, ModLoadProgress } from '#web/utils/mods.js';

/** Handle of the boot screen. */
export interface ModBootScreen {
  /**
   * Applies a new loading snapshot.
   *
   * @param progress Snapshot reported by `loadGameMods()`.
   * @returns Nothing.
   */
  update(progress: ModLoadProgress): void;
  /** Fades the screen out after a successful load. */
  done(): Promise<void>;
  /**
   * Shows the failure and removes the screen so the error screen is visible.
   *
   * @param error Error that aborted the load.
   * @returns Resolves once the screen is gone.
   */
  fail(error: unknown): Promise<void>;
}

/** Duration of the fade out, matching `_mod-boot.scss`. */
const FADE_MS = 320;

/** Human readable error message. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Creates and mounts the mod boot screen.
 *
 * @param mods Enabled mods, in load order.
 * @returns The screen handle.
 */
export async function createModBootScreen(mods: readonly ModInfo[]): Promise<ModBootScreen> {
  const screen = document.createElement('div');
  const panel = document.createElement('div');
  const eyebrow = document.createElement('p');
  const title = document.createElement('h1');
  const summary = document.createElement('p');
  const track = document.createElement('div');
  const bar = document.createElement('div');
  const current = document.createElement('p');
  const list = document.createElement('ul');
  const hint = document.createElement('p');
  const rows = new Map<string, { item: HTMLLIElement; status: HTMLSpanElement }>();

  screen.className = 'mod-boot';
  screen.setAttribute('role', 'status');
  screen.setAttribute('aria-live', 'polite');
  screen.setAttribute('aria-busy', 'true');

  panel.className = 'mod-boot__panel';
  eyebrow.className = 'mod-boot__eyebrow';
  eyebrow.textContent = 'Carom Infinity';
  title.className = 'mod-boot__title';
  title.textContent = 'Loading mods';
  summary.className = 'mod-boot__summary';
  summary.textContent = `Preparing ${mods.length} mod${mods.length === 1 ? '' : 's'}…`;
  track.className = 'mod-boot__track';
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', '0');
  bar.className = 'mod-boot__bar';
  track.append(bar);
  current.className = 'mod-boot__current';
  current.textContent = 'Reading the mod list…';
  list.className = 'mod-boot__list';

  for (const mod of mods) {
    const item = document.createElement('li');
    const name = document.createElement('span');
    const status = document.createElement('span');

    item.className = 'mod-boot__item mod-boot__item--pending';
    name.className = 'mod-boot__name';
    name.textContent = mod.file;
    name.title = mod.file;
    status.className = 'mod-boot__status';
    status.textContent = 'Waiting';
    item.append(name, status);
    list.append(item);
    rows.set(mod.file, { item, status });
  }

  hint.className = 'mod-boot__hint';
  hint.textContent = 'The game will continue automatically when every mod is loaded.';

  panel.append(eyebrow, title, summary, track, current, list, hint);
  screen.append(panel);
  document.body.append(screen);

  await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
  screen.classList.add('mod-boot--visible');

  let closing = false;

  const close = async (): Promise<void> => {
    if (closing) return;
    closing = true;
    screen.setAttribute('aria-busy', 'false');
    screen.classList.remove('mod-boot--visible');
    screen.classList.add('mod-boot--done');
    await new Promise<void>((resolve) => window.setTimeout(resolve, FADE_MS));
    screen.remove();
  };

  const setRow = (entry: ModLoadEntry, total: number): void => {
    const row = rows.get(entry.file);
    if (row === undefined) return;

    row.item.classList.remove(
      'mod-boot__item--pending',
      'mod-boot__item--loading',
      'mod-boot__item--done',
      'mod-boot__item--error',
    );
    row.item.classList.add(`mod-boot__item--${entry.status}`);

    if (entry.status === 'pending') {
      row.status.textContent = 'Waiting';
    } else if (entry.status === 'loading') {
      row.status.textContent = 'Loading…';
    } else if (entry.status === 'error') {
      row.status.textContent = `Failed: ${entry.error ?? 'unknown error'}`;
      row.item.title = entry.error ?? '';
    } else {
      const files = entry.files ?? 0;
      const documents = entry.documents ?? 0;
      const extras: string[] = [];

      if ((entry.menuMusic ?? 0) > 0) extras.push(`${entry.menuMusic} track(s)`);
      if ((entry.movies ?? 0) > 0) extras.push(`${entry.movies} movie(s)`);

      row.status.textContent = [
        `${files} file${files === 1 ? '' : 's'}`,
        `${documents} document${documents === 1 ? '' : 's'}`,
        ...extras,
      ].join(' · ');
      row.item.title = `${entry.file} (${total} mod${total === 1 ? '' : 's'} in total)`;
    }
  };

  return {
    update(progress: ModLoadProgress): void {
      if (closing) return;

      const total = progress.total;
      const finished = progress.loaded + progress.failed;
      const percent = total === 0 ? 100 : Math.round((finished / total) * 100);
      const active = progress.mods.find((mod) => mod.status === 'loading');

      for (const entry of progress.mods) setRow(entry, total);

      track.setAttribute('aria-valuenow', String(percent));
      bar.style.width = `${percent}%`;

      if (active !== undefined) {
        current.textContent = `Loading ${active.file}…`;
      } else if (finished >= total && total > 0) {
        current.textContent =
          progress.failed > 0
            ? `Finished with ${progress.failed} error${progress.failed === 1 ? '' : 's'}.`
            : 'All mods loaded.';
      } else {
        current.textContent = 'Preparing the next mod…';
      }

      summary.textContent =
        total === 0
          ? 'No mods to load.'
          : `${finished} / ${total} mod${total === 1 ? '' : 's'} processed` +
            (progress.failed > 0 ? ` · ${progress.failed} failed` : '');
    },

    async done(): Promise<void> {
      if (closing) return;
      title.textContent = 'Mods loaded';
      current.textContent = 'Starting the game…';
      await close();
    },

    async fail(error: unknown): Promise<void> {
      if (closing) return;
      title.textContent = 'Could not load mods';
      summary.textContent = errorMessage(error);
      current.textContent = 'The game will show the error details.';
      await close();
    },
  };
}
