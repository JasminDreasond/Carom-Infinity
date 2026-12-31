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

import { t } from '#web/i18n/index.js';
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
  eyebrow.textContent = t('app.name');
  title.className = 'mod-boot__title';
  title.textContent = t('modBoot.loadingTitle');
  summary.className = 'mod-boot__summary';
  summary.textContent = t('modBoot.summary', {
    count: mods.length,
    s: mods.length === 1 ? '' : 's',
  });
  track.className = 'mod-boot__track';
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', '0');
  bar.className = 'mod-boot__bar';
  track.append(bar);
  current.className = 'mod-boot__current';
  current.textContent = t('modBoot.reading');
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
    status.textContent = t('modBoot.waiting');
    item.append(name, status);
    list.append(item);
    rows.set(mod.file, { item, status });
  }

  hint.className = 'mod-boot__hint';
  hint.textContent = t('modBoot.hint');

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
      row.status.textContent = t('modBoot.waiting');
    } else if (entry.status === 'loading') {
      row.status.textContent = t('modBoot.loading');
    } else if (entry.status === 'error') {
      row.status.textContent = t('modBoot.failed', {
        error: entry.error ?? t('modBoot.unknownError'),
      });
      row.item.title = entry.error ?? '';
    } else {
      const files = entry.files ?? 0;
      const documents = entry.documents ?? 0;
      const extras: string[] = [];

      if ((entry.menuMusic ?? 0) > 0) {
        extras.push(t('modBoot.tracks', { count: entry.menuMusic ?? 0 }));
      }
      if ((entry.movies ?? 0) > 0) {
        extras.push(t('modBoot.movies', { count: entry.movies ?? 0 }));
      }

      row.status.textContent = [
        t('modBoot.files', { count: files, s: files === 1 ? '' : 's' }),
        t('modBoot.documents', { count: documents, s: documents === 1 ? '' : 's' }),
        ...extras,
      ].join(' · ');
      row.item.title = t('modBoot.total', {
        file: entry.file,
        total,
        s: total === 1 ? '' : 's',
      });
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
        current.textContent = t('modBoot.loadingFile', { file: active.file });
      } else if (finished >= total && total > 0) {
        current.textContent =
          progress.failed > 0
            ? t('modBoot.finishedWithErrors', { count: progress.failed })
            : t('modBoot.allLoaded');
      } else {
        current.textContent = t('modBoot.preparingNext');
      }

      summary.textContent =
        total === 0
          ? t('modBoot.noMods')
          : t('modBoot.processed', {
              finished,
              total,
              s: total === 1 ? '' : 's',
            }) + (progress.failed > 0 ? t('modBoot.failedCount', { count: progress.failed }) : '');
    },

    async done(): Promise<void> {
      if (closing) return;
      title.textContent = t('modBoot.loadedTitle');
      current.textContent = t('modBoot.starting');
      await close();
    },

    async fail(error: unknown): Promise<void> {
      if (closing) return;
      title.textContent = t('modBoot.failedTitle');
      summary.textContent = errorMessage(error);
      current.textContent = t('modBoot.failedHint');
      await close();
    },
  };
}
