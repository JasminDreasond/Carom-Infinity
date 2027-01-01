/**
 * The community level set catalog.
 *
 * The screen is the same one the retail game opens from "Other Galactic
 * Adventures": a filterable list on top, the selected set details and actions
 * below, and the rating/stats screen of the selected set.
 *
 * @module web/ui/catalog-menu
 */

import type { Game } from '#api/Game.js';
import { CatalogService } from '#api/Catalog.js';
import type { Profile } from '#api/Profile.js';
import { countRings } from '#api/Rings.js';
import { thumbnailFromRound } from '#builders/utils/thumbnail.js';
import type { LevelPack } from '#data/LevelPack.js';

import { t } from '#web/i18n/index.js';
import { showLevelSelect, startLevel } from '#web/ui/level-select.js';
import { showResumeGameDialog } from '#web/ui/resume-game.js';
import {
  downloadLevelSet,
  listDownloadedLevelSets,
  loadDownloadedLevelSet,
  loadLevelSetThumbnail,
  releaseCatalogThumbnail,
  scanLocalLevelSets,
  type CatalogThumbnail,
} from '#web/utils/catalog-library.js';
import { logLoad } from '#web/utils/log.js';
import { closeModal } from '#web/utils/modal.js';
import { notify } from '#web/utils/notify.js';
import {
  filterCatalog,
  formatPlayTime,
  suspendedCheckpoint,
  type CatalogRow,
  type CatalogSort,
} from '#web/utils/play.js';
import { createAnimatedSpriteElement, spriteUrl } from '#web/utils/sprites.js';

/** Navigation callbacks for the community catalog. */
export interface CatalogMenuOptions {
  /** Called when the player closes the catalog. */
  readonly onBack?: () => void;
  /** Called when a level is started from the catalog. */
  readonly onPlay?: () => void;
}

/** Shape of the fields the catalog screen reads from the server row. */
interface RawCatalogEntry {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly author?: unknown;
  readonly description?: unknown;
  readonly image?: unknown;
  readonly file?: unknown;
  readonly rounds?: unknown;
  readonly rating?: unknown;
  readonly overall_rating?: unknown;
  readonly overallRating?: unknown;
  readonly fun_rating?: unknown;
  readonly gameplayRating?: unknown;
  readonly graphics_rating?: unknown;
  readonly visualsRating?: unknown;
  readonly overall_ratings?: unknown;
  readonly ratings?: unknown;
  readonly featured?: unknown;
  readonly downloads?: unknown;
  readonly date?: unknown;
  readonly tags?: unknown;
  readonly gameVersion?: unknown;
}

/** Counts the rings the profile collected in a round set. */
function profileRings(profile: Profile, roundSet: string, name: string): number {
  const entry = profile.roundSet(roundSet) ?? profile.roundSet(name);
  const raw = entry?.['Which Rings Found Each Round']?.['Which Rings Found'];
  const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];

  return list.reduce((total, mask) => total + countRings(Number(mask) || 0), 0);
}

/** Converts the 0-15 overall rating into the original rank badge. */
function ratingGrade(rating: number): string {
  const value = rating > 5 ? rating : rating * 3;

  if (value >= 14.5) return 'A+';
  if (value >= 13.5) return 'A';
  if (value >= 12.5) return 'A-';
  if (value >= 11.5) return 'B+';
  if (value >= 10.5) return 'B';
  if (value >= 9.5) return 'B-';
  if (value >= 8.5) return 'C+';
  if (value >= 7.5) return 'C';
  if (value >= 6.5) return 'C-';
  if (value >= 5.5) return 'D+';
  if (value >= 4.5) return 'D';
  if (value >= 3.5) return 'D-';
  return 'F';
}

/** Profile key of a community level set: the file name without its extension. */
function roundSetName(row: Pick<CatalogRow, 'name' | 'file'>): string {
  const base = row.file.replace(/\\/g, '/').split('/').pop() ?? '';
  const withoutExtension = base.replace(/\.[^.]+$/, '');

  return withoutExtension.length > 0 ? withoutExtension : row.name;
}

/** Converts a server row into the view model. */
function toRow(raw: RawCatalogEntry, profile: Profile, downloaded: Set<string>): CatalogRow {
  const id = String(raw.id ?? '');
  const name = String(raw.name ?? '');
  const file = String(raw.file ?? (name.length > 0 ? `${name}.RicochetI` : ''));
  const rounds = Number(raw.rounds ?? 0) || 0;
  const key = roundSetName({ name, file });
  const entry = profile.roundSet(key) ?? profile.roundSet(name);
  const completed = Number(entry?.['Number Of Rounds Completed'] ?? 0) || 0;
  const played = rounds > 0 ? Math.min(100, Math.round((completed / rounds) * 100)) : 0;
  const isDownloaded = downloaded.has(id) || downloaded.has(file) || downloaded.has(name);

  return {
    id: id.length > 0 ? id : file,
    name,
    author: String(raw.author ?? ''),
    description: String(raw.description ?? ''),
    image: String(raw.image ?? ''),
    file,
    rounds,
    rating: Number(raw.rating ?? 0) || 0,
    overallRating: Number(raw.overall_rating ?? raw.overallRating ?? 0) || 0,
    gameplayRating: Number(raw.fun_rating ?? raw.gameplayRating ?? 0) || 0,
    visualsRating: Number(raw.graphics_rating ?? raw.visualsRating ?? 0) || 0,
    ratings: Number(raw.overall_ratings ?? raw.ratings ?? 0) || 0,
    rings: profileRings(profile, key, name),
    downloads: Number(raw.downloads ?? 0) || 0,
    date: String(raw.date ?? ''),
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    gameVersion: String(raw.gameVersion ?? ''),
    featured: Boolean(raw.featured),
    local: isDownloaded,
    downloaded: isDownloaded,
    played,
  };
}

/**
 * Opens the community catalog.
 *
 * @param game Game whose profile and dump are read.
 * @returns The overlay element.
 */
export async function showCatalogMenu(
  game: Game,
  options: CatalogMenuOptions = {},
): Promise<HTMLElement> {
  const existing = document.querySelector<HTMLElement>('.catalog:not(.is-closing)');

  if (existing !== null) return existing;

  const profile = await game.profile();
  let service: CatalogService | undefined;
  let rows: CatalogRow[] = [];
  let selectedId: string | undefined;
  let search = '';
  let category = 'all';
  let gameVersion = 'all';
  let sort: CatalogSort = 'rating';
  let playedFilter: 'all' | 'never' | 'partial' | 'finished' = 'all';
  let minRating = 0;
  let dateFilter = 'all';
  let extraColumn1 = 'blank';
  let extraColumn2 = 'blank';
  let status = '';
  let catalogState: 'loading' | 'ready' | 'error' = 'loading';
  let catalogError = '';
  let busy = false;
  let filteredRows: CatalogRow[] = [];
  let renderedCount = 0;
  let pageSize = 100;
  let localLevelCount = 0;
  let catalogLoadingTitle = '';
  let catalogLoadingDetail = '';
  let catalogLoadingTitleElement: HTMLParagraphElement | undefined;
  let catalogLoadingDetailElement: HTMLParagraphElement | undefined;
  let offlineMode = false;
  let previewToken = 0;
  let previewThumbnail: { readonly id: string; readonly thumbnail: CatalogThumbnail } | undefined;
  const localFiles = new Map<string, string>();

  const releasePreviewThumbnail = (): void => {
    if (previewThumbnail === undefined) return;

    releaseCatalogThumbnail(previewThumbnail.thumbnail);
    previewThumbnail = undefined;
  };

  const overlay = document.createElement('div');
  const panel = document.createElement('section');
  const heading = document.createElement('header');
  const title = document.createElement('h2');
  const subtitle = document.createElement('p');
  const statePanel = document.createElement('div');
  const toolbar = document.createElement('div');
  const categoryLabel = document.createElement('label');
  const categorySelect = document.createElement('select');
  const sortLabel = document.createElement('label');
  const sortSelect = document.createElement('select');
  const searchLabel = document.createElement('label');
  const searchInput = document.createElement('input');
  const clearSearch = document.createElement('button');
  const list = document.createElement('div');
  const details = document.createElement('div');
  const actions = document.createElement('footer');

  overlay.className = 'play-flow catalog';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'catalog-title');
  panel.className = 'play-flow__panel catalog__panel';

  title.className = 'play-flow__title';
  title.id = 'catalog-title';
  title.textContent = t('catalog.title');
  subtitle.className = 'catalog__subtitle';
  heading.className = 'catalog__header';
  heading.append(title, subtitle);

  toolbar.className = 'catalog__toolbar';
  categoryLabel.className = 'catalog__filter';
  categoryLabel.textContent = t('catalog.category');
  categorySelect.className = 'catalog__select';
  categorySelect.setAttribute('aria-label', t('catalog.categoryAria'));
  sortLabel.className = 'catalog__filter';
  sortLabel.textContent = t('catalog.sortBy');
  sortSelect.className = 'catalog__select';
  sortSelect.setAttribute('aria-label', t('catalog.sortAria'));
  searchLabel.className = 'catalog__search';
  searchInput.type = 'search';
  searchInput.className = 'catalog__input';
  searchInput.placeholder = t('catalog.search');
  searchInput.setAttribute('aria-label', t('catalog.searchAria'));
  clearSearch.type = 'button';
  clearSearch.className = 'catalog__clear';
  clearSearch.textContent = '×';
  clearSearch.setAttribute('aria-label', t('catalog.clearSearch'));
  searchLabel.append(searchInput, clearSearch);

  for (const [value, key] of [
    ['rating', 'catalog.sort.rating'],
    ['name', 'catalog.sort.name'],
    ['author', 'catalog.sort.author'],
    ['gameplay', 'catalog.sort.gameplay'],
    ['visuals', 'catalog.sort.visuals'],
    ['dateDesc', 'catalog.sort.dateDesc'],
    ['dateAsc', 'catalog.sort.dateAsc'],
    ['downloads', 'catalog.sort.downloads'],
    ['installed', 'catalog.sort.installed'],
    ['playedDesc', 'catalog.sort.playedDesc'],
    ['playedAsc', 'catalog.sort.playedAsc'],
    ['ringsDesc', 'catalog.sort.ringsDesc'],
    ['ringsAsc', 'catalog.sort.ringsAsc'],
    ['ratings', 'catalog.sort.ratings'],
    ['roundsAsc', 'catalog.sort.roundsAsc'],
    ['roundsDesc', 'catalog.sort.roundsDesc'],
  ] as const) {
    const option = document.createElement('option');

    option.value = value;
    option.textContent = t(key);
    sortSelect.append(option);
  }

  toolbar.append(categoryLabel, categorySelect, sortLabel, sortSelect, searchLabel);
  statePanel.className = 'catalog__state';
  statePanel.setAttribute('role', 'status');
  list.className = 'catalog__list';
  details.className = 'catalog__details';
  actions.className = 'catalog__actions';

  const stateCleanups: Array<() => void> = [];
  const [loadingBall, downloadBall] = await Promise.all([
    createAnimatedSpriteElement(game, 'Ball/Selectable Player Balls/Ball', {
      className: 'catalog__state-ball',
      cleanups: stateCleanups,
    }),
    createAnimatedSpriteElement(game, 'Ball/Selectable Player Balls/Ball', {
      className: 'catalog__state-ball',
      cleanups: stateCleanups,
    }),
  ]);
  const disposeState = (): void => {
    for (const cleanup of stateCleanups.splice(0)) cleanup();
  };
  const downloadOverlay = document.createElement('div');
  const downloadMessage = document.createElement('p');

  downloadOverlay.className = 'catalog__downloading';
  downloadOverlay.hidden = true;
  downloadMessage.className = 'catalog__state-title';
  if (downloadBall !== undefined) downloadOverlay.append(downloadBall);
  downloadOverlay.append(downloadMessage);

  const setLoading = (name: string, mode: 'download' | 'local' = 'download'): void => {
    downloadOverlay.hidden = name.length === 0;
    if (name.length > 0) {
      downloadMessage.textContent = t(
        mode === 'local' ? 'catalog.opening' : 'catalog.downloading',
        { name },
      );
    }
  };

  const setLoadingStatus = (title: string, detail = ''): void => {
    catalogLoadingTitle = title;
    catalogLoadingDetail = detail;

    if (catalogLoadingTitleElement !== undefined) {
      catalogLoadingTitleElement.textContent = title;
    }

    if (catalogLoadingDetailElement !== undefined) {
      catalogLoadingDetailElement.textContent = detail;
      catalogLoadingDetailElement.hidden = detail.length === 0;
    }
  };

  const localCatalogRows = async (
    onProgress?: (file: string, index: number, total: number) => void,
  ): Promise<CatalogRow[]> => {
    const entries = await scanLocalLevelSets({ onProgress });

    localFiles.clear();

    return entries.map((entry) => {
      const key = roundSetName(entry);
      const stats = profile.roundSet(key) ?? profile.roundSet(entry.name);
      const completed = Number(stats?.['Number Of Rounds Completed'] ?? 0) || 0;

      localFiles.set(entry.id, entry.file);
      localFiles.set(entry.name, entry.file);
      localFiles.set(entry.file, entry.file);

      return {
        id: entry.id,
        name: entry.name,
        author: entry.author,
        description: entry.description,
        image: entry.image ?? '',
        file: entry.file,
        rounds: entry.rounds,
        rating: entry.rating ?? 0,
        overallRating: entry.overallRating ?? 0,
        gameplayRating: entry.gameplayRating ?? 0,
        visualsRating: entry.visualsRating ?? 0,
        ratings: entry.ratings ?? 0,
        rings: profileRings(profile, key, entry.name),
        downloads: entry.downloads ?? 0,
        date: entry.date ?? entry.downloadedAt.slice(0, 10),
        tags: [...(entry.tags ?? [])],
        gameVersion: entry.gameVersion ?? '',
        featured: entry.featured ?? false,
        local: true,
        downloaded: true,
        played: entry.rounds > 0 ? Math.min(100, Math.round((completed / entry.rounds) * 100)) : 0,
      };
    });
  };

  const localFileFor = (row: Pick<CatalogRow, 'id' | 'name' | 'file'>): string | undefined =>
    localFiles.get(row.id) ?? localFiles.get(row.name) ?? localFiles.get(row.file);

  const selectedRow = (): CatalogRow | undefined =>
    rows.find((row) => row.id === selectedId) ?? rows[0];

  let closed = false;
  const closeOverlay = (after?: () => void, back = true): void => {
    if (closed) return;
    closed = true;
    previewToken += 1;
    releasePreviewThumbnail();
    window.removeEventListener('keydown', onKeyDown);
    closeModal(overlay, () => {
      disposeState();
      overlay.remove();
      if (back) options.onBack?.();
      after?.();
    });
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    if (overlay.hidden) return;
    if (overlay.querySelector('.catalog__choice') !== null) return;
    if (document.querySelector('.resume-game') !== null) return;

    const top = overlay.querySelector<HTMLElement>('.catalog__options, .catalog__stats');

    if (top !== null) {
      event.preventDefault();
      top.remove();
      return;
    }

    event.preventDefault();
    closeOverlay();
  };

  window.addEventListener('keydown', onKeyDown);

  const openLevels = async (row: CatalogRow, pack: LevelPack): Promise<void> => {
    const levels = pack.rounds.map((round) => round.name);
    const backgrounds = pack.rounds.map((round) => round.background);
    const thumbnails = pack.rounds.map((round) => thumbnailFromRound(round.toJSON()));
    const roundSet = roundSetName(row);
    const checkpoint = suspendedCheckpoint(profile, roundSet);
    const open = async (): Promise<void> => {
      await showLevelSelect(game, {
        title: row.name,
        roundSet,
        levels,
        backgrounds,
        thumbnails,
        onBack: () => {
          overlay.hidden = false;
          const scrollTop = list.scrollTop;

          render();
          list.scrollTop = scrollTop;
        },
        onPlay: () => {
          previewToken += 1;
          releasePreviewThumbnail();
          window.removeEventListener('keydown', onKeyDown);
          disposeState();
          overlay.remove();
          options.onPlay?.();
        },
      });
      overlay.hidden = true;
    };

    if (checkpoint !== undefined && checkpoint.round < levels.length) {
      showResumeGameDialog({
        onResume: () => {
          closeOverlay(() => {
            options.onPlay?.();
            startLevel(game, {
              roundSet,
              level: checkpoint.round,
              name: levels[checkpoint.round] ?? '',
              difficulty: profile.difficulty.id,
            });
          }, false);
        },
        onNewGame: () => {
          void open();
        },
      });
      return;
    }

    await open();
  };

  const playRow = async (row: CatalogRow): Promise<void> => {
    if (busy) return;

    const entry = listDownloadedLevelSets().find(
      (candidate) =>
        candidate.id === row.id || candidate.file === row.file || candidate.name === row.name,
    );
    const localFile = localFileFor(row) ?? (row.local ? row.file : undefined);

    busy = true;
    setLoading(row.name, entry === undefined && localFile === undefined ? 'download' : 'local');

    try {
      await new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => resolve());
      });

      let pack: LevelPack;

      if (entry !== undefined || localFile !== undefined) {
        try {
          ({ pack } = await loadDownloadedLevelSet(entry?.id ?? row.id, entry?.file ?? localFile));
        } catch (error) {
          logLoad(`catalog: local level set ${row.name} is unavailable`, error);

          if (service === undefined) {
            throw error;
          }

          setLoading(row.name, 'download');
          ({ pack } = await downloadLevelSet(service, row));
          row = { ...row, local: true, downloaded: true };
          rows = rows.map((candidate) => (candidate.id === row.id ? row : candidate));
        }
      } else {
        if (service === undefined) {
          throw new Error(t('catalog.offline'));
        }

        ({ pack } = await downloadLevelSet(service, row));
        row = { ...row, local: true, downloaded: true };
        rows = rows.map((candidate) => (candidate.id === row.id ? row : candidate));
      }

      await openLevels(row, pack);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      status = t('catalog.downloadFailed', { error: message });
      logLoad(`catalog: could not open ${row.name}`, error);
      notify(status);
      render();
    } finally {
      busy = false;
      setLoading('');
    }
  };

  const renderToolbar = (): void => {
    const tags = [...new Set(rows.flatMap((row) => row.tags))].sort((left, right) =>
      left.localeCompare(right),
    );
    const options = ['all', ...tags];

    categorySelect.replaceChildren();

    for (const value of options) {
      const option = document.createElement('option');

      option.value = value;
      option.textContent = value === 'all' ? t('catalog.allCategories') : value;
      option.selected = value === category;
      categorySelect.append(option);
    }

    sortSelect.value = sort;
  };

  const calculatePageSize = (): number => {
    const listHeight = list.clientHeight;
    const rowHeight =
      list
        .querySelector<HTMLElement>('.catalog__row:not(.catalog__row--header)')
        ?.getBoundingClientRect().height || 30;
    const visibleRows =
      listHeight > 0 ? Math.max(1, Math.ceil(listHeight / Math.max(1, rowHeight))) : 10;

    return Math.max(10, visibleRows * 10);
  };

  type ExtraColumn = {
    readonly key: string;
    readonly label: string;
    readonly value: (row: CatalogRow) => string;
  };

  const columnDefinition = (key: string): ExtraColumn | undefined => {
    switch (key) {
      case 'author':
        return { key, label: t('catalog.column.author'), value: (row) => row.author };
      case 'gameplay':
        return {
          key,
          label: t('catalog.column.gameplay'),
          value: (row) => row.gameplayRating.toFixed(1),
        };
      case 'visuals':
        return {
          key,
          label: t('catalog.column.visuals'),
          value: (row) => row.visualsRating.toFixed(1),
        };
      case 'date':
        return { key, label: t('catalog.column.date'), value: (row) => row.date };
      case 'downloads':
        return { key, label: t('catalog.column.downloads'), value: (row) => String(row.downloads) };
      case 'installed':
        return {
          key,
          label: t('catalog.column.installed'),
          value: (row) => (row.local || row.downloaded ? t('catalog.installed') : '—'),
        };
      case 'rings':
        return { key, label: t('catalog.column.rings'), value: (row) => String(row.rings) };
      case 'ratings':
        return { key, label: t('catalog.column.ratings'), value: (row) => String(row.ratings) };
      case 'levels':
        return { key, label: t('catalog.column.levels'), value: (row) => String(row.rounds) };
      default:
        return undefined;
    }
  };

  const sortColumnKey = (): string | undefined => {
    switch (sort) {
      case 'author':
        return 'author';
      case 'gameplay':
        return 'gameplay';
      case 'visuals':
        return 'visuals';
      case 'date':
      case 'dateDesc':
      case 'dateAsc':
        return 'date';
      case 'downloads':
        return 'downloads';
      case 'installed':
        return 'installed';
      case 'ringsDesc':
      case 'ringsAsc':
        return 'rings';
      case 'ratings':
        return 'ratings';
      case 'rounds':
      case 'roundsAsc':
      case 'roundsDesc':
        return 'levels';
      default:
        return undefined;
    }
  };

  const activeExtraColumns = (): ExtraColumn[] => {
    const keys = [extraColumn1, extraColumn2];
    const sorted = sortColumnKey();

    if (sorted !== undefined && !keys.includes(sorted)) keys.push(sorted);

    return [...new Set(keys)].flatMap((key) => {
      const column = columnDefinition(key);

      return column === undefined ? [] : [column];
    });
  };

  const createRow = (row: CatalogRow, extras: readonly ExtraColumn[]): HTMLButtonElement => {
    const item = document.createElement('button');
    const name = document.createElement('span');
    const versionIcon = document.createElement('img');
    const label = document.createElement('span');
    const played = document.createElement('span');
    const rating = document.createElement('span');

    item.type = 'button';
    item.className = 'catalog__row';
    item.style.gridTemplateColumns = [
      'minmax(0, 1fr)',
      '5rem',
      '4.5rem',
      ...extras.map(() => 'minmax(5.5rem, 7rem)'),
    ].join(' ');
    item.dataset.id = row.id;
    item.classList.toggle('is-selected', row.id === selectedId);
    name.className = 'catalog__row-name';
    versionIcon.className = 'catalog__row-version';
    versionIcon.alt = '';
    versionIcon.draggable = false;
    versionIcon.setAttribute('aria-hidden', 'true');
    void spriteUrl(
      game,
      row.gameVersion === '2'
        ? 'Interface/Roundset Stats and Rating/IconLostWorlds'
        : 'Interface/Roundset Stats and Rating/IconInfinity',
    ).then((url) => {
      if (url !== undefined) versionIcon.src = url;
    });
    label.className = 'catalog__row-label';
    label.textContent = row.name;
    name.append(label);
    if (row.local) {
      const downloaded = document.createElement('span');

      downloaded.className = 'catalog__row-downloaded';
      downloaded.textContent = '↻';
      downloaded.title = t('catalog.downloaded');
      downloaded.setAttribute('aria-label', t('catalog.downloaded'));
      name.append(downloaded);
    }
    name.prepend(versionIcon);
    played.className = 'catalog__row-played';
    played.textContent = `${row.played}%`;
    rating.className = 'catalog__row-rating';
    rating.textContent = row.rating > 0 ? row.rating.toFixed(1) : '—';
    item.append(name, played, rating);

    for (const extra of extras) {
      const value = document.createElement('span');

      value.className = 'catalog__row-extra';
      value.textContent = extra.value(row);
      item.append(value);
    }

    item.addEventListener('click', () => {
      selectedId = row.id;
      status = '';
      for (const element of list.querySelectorAll<HTMLElement>('.catalog__row[data-id]')) {
        element.classList.toggle('is-selected', element.dataset.id === row.id);
      }
      renderDetails();
    });
    item.addEventListener('dblclick', () => {
      void playRow(row);
    });

    return item;
  };

  const appendRows = (): void => {
    const next = filteredRows.slice(renderedCount, renderedCount + pageSize);
    const extras = activeExtraColumns();

    if (next.length === 0) return;

    const fragment = document.createDocumentFragment();

    for (const row of next) fragment.append(createRow(row, extras));
    renderedCount += next.length;
    list.append(fragment);
  };

  const renderList = (reset = true): void => {
    const dateDays: Record<string, number> = {
      '3d': 3,
      '7d': 7,
      '2w': 14,
      '1m': 30,
      '3m': 90,
      '6m': 180,
      '1y': 365,
    };
    const days = dateDays[dateFilter];
    const dateFrom =
      days === undefined ? '' : new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
    const visible = filterCatalog(rows, {
      search,
      category,
      gameVersion,
      played: playedFilter,
      minRating,
      dateFrom,
      sort,
    });

    filteredRows = visible;
    subtitle.textContent = t('catalog.summary', {
      sets: rows.length,
      levels: rows.reduce((total, row) => total + row.rounds, 0),
    });
    list.replaceChildren();
    list.scrollTop = 0;

    if (visible.length === 0) {
      const message = document.createElement('p');

      message.className = 'catalog__empty';
      message.textContent = t('catalog.empty');
      list.append(message);
      return;
    }

    const header = document.createElement('div');
    const extras = activeExtraColumns();

    header.className = 'catalog__row catalog__row--header';
    header.style.gridTemplateColumns = [
      'minmax(0, 1fr)',
      '5rem',
      '4.5rem',
      ...extras.map(() => 'minmax(5.5rem, 7rem)'),
    ].join(' ');
    header.append(
      Object.assign(document.createElement('span'), { textContent: t('catalog.column.name') }),
      Object.assign(document.createElement('span'), { textContent: t('catalog.column.played') }),
      Object.assign(document.createElement('span'), { textContent: t('catalog.column.rating') }),
    );
    for (const extra of extras) {
      header.append(Object.assign(document.createElement('span'), { textContent: extra.label }));
    }
    list.append(header);
    renderedCount = 0;

    if (reset) {
      pageSize = calculatePageSize();
    }

    renderedCount = 0;
    appendRows();
  };

  const openOptions = (): void => {
    const options = document.createElement('div');
    const card = document.createElement('section');
    const optionsTitle = document.createElement('h3');
    const close = document.createElement('button');
    const fields: Array<[string, HTMLSelectElement]> = [];
    const rows: HTMLElement[] = [];

    options.className = 'catalog__options';
    card.className = 'catalog__options-card';
    optionsTitle.textContent = t('catalog.filters');
    close.type = 'button';
    close.className = 'play-flow__link';
    close.textContent = t('common.close');
    close.addEventListener('click', () => options.remove());

    const addSelect = (
      label: string,
      values: Array<{ value: string; label: string }>,
      value: string,
    ): void => {
      const row = document.createElement('label');
      const select = document.createElement('select');

      row.className = 'catalog__option-row';
      row.textContent = label;
      select.className = 'catalog__select';
      for (const entry of values) {
        const option = document.createElement('option');

        option.value = entry.value;
        option.textContent = entry.label;
        option.selected = entry.value === value;
        select.append(option);
      }
      row.append(select);
      fields.push([label, select]);
      rows.push(row);
    };

    const extraColumnOptions = [
      { value: 'blank', label: t('catalog.blank') },
      { value: 'author', label: t('catalog.column.author') },
      { value: 'gameplay', label: t('catalog.column.gameplay') },
      { value: 'visuals', label: t('catalog.column.visuals') },
      { value: 'date', label: t('catalog.column.date') },
      { value: 'downloads', label: t('catalog.column.downloads') },
      { value: 'installed', label: t('catalog.column.installed') },
      { value: 'rings', label: t('catalog.column.rings') },
      { value: 'ratings', label: t('catalog.column.ratings') },
      { value: 'levels', label: t('catalog.column.levels') },
    ];

    addSelect(
      t('catalog.filter.gameVersion'),
      [
        { value: 'all', label: t('catalog.allGames') },
        { value: '2', label: t('catalog.gameVersion2Only') },
        { value: '3', label: t('catalog.gameVersion3Only') },
      ],
      gameVersion,
    );
    addSelect(
      t('catalog.filter.date'),
      [
        { value: 'all', label: t('catalog.dateAll') },
        { value: '3d', label: t('catalog.date3Days') },
        { value: '7d', label: t('catalog.date7Days') },
        { value: '2w', label: t('catalog.date2Weeks') },
        { value: '1m', label: t('catalog.date1Month') },
        { value: '3m', label: t('catalog.date3Months') },
        { value: '6m', label: t('catalog.date6Months') },
        { value: '1y', label: t('catalog.date1Year') },
      ],
      dateFilter,
    );
    addSelect(
      t('catalog.filter.played'),
      [
        { value: 'all', label: t('catalog.anyStatus') },
        { value: 'never', label: t('catalog.playedNever') },
        { value: 'partial', label: t('catalog.playedPartial') },
        { value: 'finished', label: t('catalog.playedFinished') },
      ],
      playedFilter,
    );
    addSelect(
      t('catalog.filter.rating'),
      [
        { value: '0', label: t('catalog.anyRating') },
        { value: '2.5', label: t('catalog.ratingCOrHigher') },
        { value: '3.5', label: t('catalog.ratingBOrHigher') },
        { value: '4.5', label: t('catalog.ratingAOrHigher') },
      ],
      String(minRating),
    );
    addSelect(t('catalog.filter.extra1'), extraColumnOptions, extraColumn1);
    addSelect(t('catalog.filter.extra2'), extraColumnOptions, extraColumn2);

    const apply = (): void => {
      const values = fields.map(([, select]) => select.value);

      gameVersion = values[0] ?? 'all';
      dateFilter = values[1] ?? 'all';
      playedFilter = (values[2] as 'all' | 'never' | 'partial' | 'finished') ?? 'all';
      minRating = Number(values[3] ?? 0) || 0;
      extraColumn1 = values[4] ?? 'blank';
      extraColumn2 = values[5] ?? 'blank';
      options.remove();
      render();
    };

    close.addEventListener('click', apply);
    card.append(optionsTitle, ...rows, close);
    options.append(card);
    overlay.append(options);
  };

  const openStats = (row: CatalogRow): void => {
    const stats = profile.statsFor(roundSetName(row));
    const showRatingResult = (success: boolean, message: string): void => {
      const result = document.createElement('div');
      const resultCard = document.createElement('section');
      const resultTitle = document.createElement('h3');
      const resultMessage = document.createElement('p');
      const resultClose = document.createElement('button');

      result.className = 'catalog__stats';
      resultCard.className = 'catalog__stats-card';
      resultTitle.textContent = success
        ? t('catalog.ratingSuccessTitle')
        : t('catalog.ratingErrorTitle');
      resultMessage.textContent = message;
      resultClose.type = 'button';
      resultClose.className = 'play-flow__link';
      resultClose.textContent = t('catalog.continue');
      resultClose.addEventListener('click', () => result.remove());
      resultCard.append(resultTitle, resultMessage, resultClose);
      result.append(resultCard);
      overlay.append(result);
    };
    const modal = document.createElement('div');
    const card = document.createElement('section');
    const modalTitle = document.createElement('h3');
    const subtitleElement = document.createElement('p');
    const grid = document.createElement('div');
    const left = document.createElement('div');
    const right = document.createElement('div');
    const continueButton = document.createElement('button');

    modal.className = 'catalog__stats';
    card.className = 'catalog__stats-card';
    modalTitle.textContent = t('catalog.infoTitle');
    subtitleElement.className = 'catalog__stats-subtitle';
    subtitleElement.textContent = row.name;
    grid.className = 'catalog__stats-grid';
    left.className = 'catalog__stats-box';
    right.className = 'catalog__stats-box';

    const statRows: Array<[string, string]> = [
      [t('catalog.stats.player'), profile.name],
      [t('catalog.stats.score'), String(stats.score)],
      [t('catalog.stats.bestScore'), String(stats.score)],
      [t('catalog.stats.timePlayed'), formatPlayTime(stats.totalTimePlayed)],
      [t('catalog.stats.bricks'), String(stats.bricksDestroyed)],
      [t('catalog.stats.livesLost'), String(stats.ballsLost)],
      [t('catalog.stats.progress'), `${row.played}%`],
    ];

    for (const [label, value] of statRows) {
      const line = document.createElement('p');

      line.textContent = `${label}: ${value}`;
      left.append(line);
    }

    const rateTitle = document.createElement('h4');
    const rateText = document.createElement('p');
    const ratings = document.createElement('div');
    const submit = document.createElement('button');
    const statusLine = document.createElement('p');
    const tagRow = document.createElement('label');
    const tagSelect = document.createElement('select');

    rateTitle.textContent = t('catalog.rateTitle');
    rateText.textContent = t('catalog.rateText');
    ratings.className = 'catalog__ratings';
    const ratingSelects: HTMLSelectElement[] = [];

    for (const label of [
      t('catalog.overallRating'),
      t('catalog.gameplayRating'),
      t('catalog.visualsRating'),
    ]) {
      const field = document.createElement('label');
      const select = document.createElement('select');

      field.className = 'catalog__option-row';
      field.textContent = label;
      select.className = 'catalog__select';
      for (const [value, text] of [
        ['0', t('catalog.cannotRate')],
        ['1', '★'],
        ['2', '★★'],
        ['3', '★★★'],
        ['4', '★★★★'],
        ['5', '★★★★★'],
      ]) {
        const option = document.createElement('option');

        option.value = value;
        option.textContent = text;
        select.append(option);
      }
      field.append(select);
      ratings.append(field);
      ratingSelects.push(select);
    }

    tagRow.className = 'catalog__option-row';
    tagRow.textContent = t('catalog.tagsLabel');
    tagSelect.className = 'catalog__select';
    for (const tag of [t('catalog.cannotAddTag'), ...row.tags]) {
      const option = document.createElement('option');

      option.value = tag;
      option.textContent = tag;
      tagSelect.append(option);
    }
    tagRow.append(tagSelect);

    submit.type = 'button';
    submit.className = 'play-flow__link';
    submit.textContent = t('catalog.submitRating');
    submit.addEventListener('click', () => {
      const stars = Number(ratingSelects[0]?.value ?? 0);

      if (service === undefined || row.local || stars <= 0) {
        const message = t('catalog.ratingLocal');

        statusLine.textContent = message;
        showRatingResult(false, message);

        return;
      }

      submit.disabled = true;
      void service
        .rate(profile.name.trim().slice(0, 13) || t('play.player'), [{ id: row.id, stars }])
        .then(() => {
          statusLine.textContent = t('catalog.ratingSent');
          showRatingResult(true, t('catalog.ratingSent'));
        })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);

          statusLine.textContent = message;
          showRatingResult(false, t('catalog.ratingError', { error: message }));
        })
        .finally(() => {
          submit.disabled = false;
        });
    });

    right.append(rateTitle, rateText, ratings, tagRow, submit, statusLine);

    const playedTitle = document.createElement('h4');
    const playedText = document.createElement('p');
    const relatedTitle = document.createElement('h4');
    const related = document.createElement('p');
    const tags = document.createElement('p');

    playedTitle.textContent = t('catalog.justPlayed');
    playedText.textContent = `${row.name} — ${row.author}`;
    relatedTitle.textContent = t('catalog.alsoEnjoyed');
    related.textContent = rows
      .filter((candidate) => candidate.id !== row.id && candidate.gameVersion === row.gameVersion)
      .slice(0, 4)
      .map((candidate) => candidate.name)
      .join(', ');
    tags.textContent = row.tags.length > 0 ? `${t('catalog.sameTags')} ${row.tags.join(', ')}` : '';

    left.append(playedTitle, playedText, tags);
    right.append(relatedTitle, related);
    continueButton.type = 'button';
    continueButton.className = 'play-flow__link';
    continueButton.textContent = t('catalog.continue');
    continueButton.addEventListener('click', () => modal.remove());
    grid.append(left, right);
    card.append(modalTitle, subtitleElement, grid, continueButton);
    modal.append(card);
    overlay.append(modal);
  };

  const renderDetails = (): void => {
    const row = selectedRow();
    const token = ++previewToken;

    if (previewThumbnail !== undefined && previewThumbnail.id !== row?.id) {
      releasePreviewThumbnail();
    }

    details.replaceChildren();
    actions.replaceChildren();

    if (row === undefined) {
      const empty = document.createElement('p');

      empty.className = 'catalog__empty';
      empty.textContent = t('catalog.select');
      details.append(empty);
    } else {
      const preview = document.createElement('div');
      const info = document.createElement('div');
      const titleRow = document.createElement('div');
      const name = document.createElement('h3');
      const versionIcon = document.createElement('img');
      const author = document.createElement('p');
      const tags = document.createElement('p');
      const description = document.createElement('p');
      const count = document.createElement('p');
      const rank = document.createElement('div');
      const rankBackground = document.createElement('img');
      const rankGrade = document.createElement('img');
      const versionLabel =
        row.gameVersion === '2' ? t('catalog.gameVersion2') : t('catalog.gameVersion3');

      preview.className = 'catalog__preview';
      const appendThumbnail = (thumbnail: CatalogThumbnail): void => {
        const image = document.createElement('img');

        image.src = thumbnail.url;
        image.alt = '';
        image.draggable = false;
        preview.append(image);
      };

      if (previewThumbnail?.id === row.id) {
        appendThumbnail(previewThumbnail.thumbnail);
      } else {
        void loadLevelSetThumbnail(row.id, row.image, localFileFor(row))
          .then((thumbnail) => {
            if (thumbnail === undefined) return;

            if (token !== previewToken) {
              releaseCatalogThumbnail(thumbnail);

              return;
            }

            releasePreviewThumbnail();
            previewThumbnail = { id: row.id, thumbnail };
            appendThumbnail(thumbnail);
          })
          .catch((error: unknown) => {
            logLoad(`catalog: could not load the thumbnail of ${row.name}`, error);
          });
      }
      titleRow.className = 'catalog__title-row';
      info.className = 'catalog__info';
      name.textContent = row.name;
      versionIcon.className = 'catalog__version-icon';
      versionIcon.alt = '';
      versionIcon.title = versionLabel;
      versionIcon.draggable = false;
      versionIcon.setAttribute('aria-hidden', 'true');
      void spriteUrl(
        game,
        row.gameVersion === '2'
          ? 'Interface/Roundset Stats and Rating/IconLostWorlds'
          : 'Interface/Roundset Stats and Rating/IconInfinity',
      ).then((url) => {
        if (url !== undefined) versionIcon.src = url;
      });
      titleRow.append(versionIcon, name);
      author.textContent = t('catalog.by', { author: row.author || t('catalog.unknownAuthor') });
      tags.className = 'catalog__tags';
      tags.textContent = row.tags.length > 0 ? row.tags.join(' · ') : t('catalog.noTags');
      description.className = 'catalog__description';
      description.textContent = row.description;
      count.textContent = t('catalog.levels', { count: row.rounds });
      info.append(titleRow, author, tags, description, count);
      details.append(preview, info);

      const hasRating = row.ratings > 0 || row.rating > 0 || row.overallRating > 0;

      if (hasRating) {
        rank.className = 'catalog__rank';
        rankBackground.className = 'catalog__rank-image';
        rankBackground.alt = '';
        rankBackground.draggable = false;
        rankGrade.className = 'catalog__rank-grade';
        rankGrade.alt = ratingGrade(row.overallRating || row.rating * 3);
        rankGrade.title = rankGrade.alt;
        rankGrade.draggable = false;
        void Promise.all([
          spriteUrl(game, 'Interface/Roundset Stats and Rating/Rating'),
          spriteUrl(game, `Interface/Roundset Stats and Rating/Rating ${rankGrade.alt}`),
        ]).then(([background, grade]) => {
          if (background !== undefined) rankBackground.src = background;
          if (grade !== undefined) rankGrade.src = grade;
        });
        rank.append(rankBackground, rankGrade);
        details.append(rank);
      }
    }

    const play = document.createElement('button');
    const stats = document.createElement('button');
    const options = document.createElement('button');
    const close = document.createElement('button');
    const update = document.createElement('button');

    play.type = 'button';
    play.className = 'play-flow__link catalog__play';
    play.textContent = t('catalog.play');
    play.disabled = busy || row === undefined;
    play.addEventListener('click', () => {
      if (row !== undefined) void playRow(row);
    });
    stats.type = 'button';
    stats.className = 'play-flow__link';
    stats.textContent = t('catalog.statsRate');
    stats.disabled = row === undefined;
    stats.addEventListener('click', () => {
      if (row !== undefined) openStats(row);
    });
    options.type = 'button';
    options.className = 'play-flow__link';
    options.textContent = t('catalog.options');
    options.addEventListener('click', openOptions);
    close.type = 'button';
    close.className = 'play-flow__link';
    close.textContent = t('common.close');
    close.addEventListener('click', () => closeOverlay());
    update.type = 'button';
    update.className = 'play-flow__link';
    update.textContent = t('catalog.updateList');
    update.disabled = busy;
    update.addEventListener('click', () => {
      void load(offlineMode ? 'offline' : 'online');
    });
    actions.append(play, stats, options, close, update);
  };

  const renderState = (): void => {
    statePanel.replaceChildren();

    if (catalogState !== 'loading') {
      catalogLoadingTitleElement = undefined;
      catalogLoadingDetailElement = undefined;
    }

    if (catalogState === 'loading') {
      const loading = document.createElement('div');
      const text = document.createElement('div');
      const message = document.createElement('p');
      const detail = document.createElement('p');

      loading.className = 'catalog__state-loading';
      text.className = 'catalog__state-loading-text';
      message.className = 'catalog__state-title';
      message.textContent = catalogLoadingTitle || t('catalog.loading');
      detail.className = 'catalog__state-message catalog__state-detail';
      detail.textContent = catalogLoadingDetail;
      detail.hidden = catalogLoadingDetail.length === 0;
      catalogLoadingTitleElement = message;
      catalogLoadingDetailElement = detail;
      if (loadingBall !== undefined) loading.append(loadingBall);
      text.append(message, detail);
      loading.append(text);
      statePanel.append(loading);
      return;
    }

    if (catalogState === 'error') {
      const heading = document.createElement('p');
      const message = document.createElement('p');
      const buttons = document.createElement('div');
      const retry = document.createElement('button');
      const back = document.createElement('button');

      heading.className = 'catalog__state-title';
      heading.textContent = t('catalog.loadErrorTitle');
      message.className = 'catalog__state-message';
      message.textContent = t('catalog.loadError', { error: catalogError });
      buttons.className = 'catalog__state-actions';
      const offline = document.createElement('button');

      if (localLevelCount > 0) {
        offline.type = 'button';
        offline.className = 'play-flow__link';
        offline.textContent = t('catalog.offlineMode');
        offline.addEventListener('click', () => {
          void load('offline');
        });
        buttons.append(offline);
      }

      retry.type = 'button';
      retry.className = 'play-flow__link';
      retry.textContent = t('catalog.retry');
      retry.addEventListener('click', () => {
        void load('online');
      });
      back.type = 'button';
      back.className = 'play-flow__link';
      back.textContent = t('catalog.back');
      back.addEventListener('click', () => closeOverlay());
      buttons.append(retry, back);
      statePanel.append(heading, message, buttons);
    }
  };

  const askStartMode = (): Promise<'online' | 'offline'> =>
    new Promise((resolve) => {
      const modal = document.createElement('div');
      const card = document.createElement('section');
      const heading = document.createElement('h3');
      const message = document.createElement('p');
      const actions = document.createElement('div');
      const offline = document.createElement('button');
      const online = document.createElement('button');

      modal.className = 'catalog__stats catalog__choice';
      card.className = 'catalog__stats-card';
      heading.textContent = t('catalog.startMode.title');
      message.className = 'catalog__state-message';
      message.textContent = t('catalog.startMode.message');
      actions.className = 'catalog__state-actions';
      offline.type = 'button';
      offline.className = 'play-flow__link';
      offline.textContent = t('catalog.startMode.offline');
      online.type = 'button';
      online.className = 'play-flow__link';
      online.textContent = t('catalog.startMode.online');
      offline.addEventListener('click', () => {
        modal.remove();
        resolve('offline');
      });
      online.addEventListener('click', () => {
        modal.remove();
        resolve('online');
      });
      actions.append(offline, online);
      card.append(heading, message, actions);
      modal.append(card);
      overlay.append(modal);
      online.focus({ preventScroll: true });
    });

  const render = (): void => {
    const ready = catalogState === 'ready';

    if (!ready) subtitle.textContent = '';
    statePanel.hidden = ready;
    toolbar.hidden = !ready;
    list.hidden = !ready;
    details.hidden = !ready;
    actions.hidden = !ready;

    if (!ready) {
      renderState();
      return;
    }

    statePanel.replaceChildren();
    renderToolbar();
    renderList();
    renderDetails();

    if (status.length > 0) {
      const line = document.createElement('p');

      line.className = 'catalog__status';
      line.textContent = status;
      actions.append(line);
    }
  };

  const load = async (mode: 'online' | 'offline' = 'online'): Promise<void> => {
    offlineMode = mode === 'offline';
    catalogState = 'loading';
    catalogError = '';
    status = '';
    setLoadingStatus(t('catalog.loadingStatus.catalog'));
    render();

    const downloaded = new Set(
      listDownloadedLevelSets().flatMap((entry) => [entry.id, entry.file, entry.name]),
    );

    const local = await localCatalogRows((file, index, total) => {
      setLoadingStatus(t('catalog.loadingStatus.local', { current: index + 1, total }), file);
    });

    localLevelCount = local.length;

    if (offlineMode) {
      service = undefined;
      rows = local;
      if (selectedId === undefined || !rows.some((row) => row.id === selectedId)) {
        selectedId = rows[0]?.id;
      }
      catalogState = 'ready';
      render();
      return;
    }

    setLoadingStatus(t('catalog.loadingStatus.catalog'));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    try {
      const nextService = await CatalogService.open();

      setLoadingStatus(t('catalog.loadingStatus.merging'));
      await new Promise<void>((resolve) => setTimeout(resolve, 0));

      const remote = (nextService.entries as unknown as RawCatalogEntry[]).map((entry) =>
        toRow(entry, profile, downloaded),
      );
      const remoteById = new Map(remote.map((row) => [row.id, row]));
      const remoteByFile = new Map(remote.map((row) => [row.file.toLowerCase(), row]));
      const remoteByName = new Map(remote.map((row) => [row.name.toLowerCase(), row]));
      const localRows = local.map((row) => {
        const match =
          remoteById.get(row.id) ??
          remoteByFile.get(row.file.toLowerCase()) ??
          remoteByName.get(row.name.toLowerCase());

        if (match === undefined) return row;

        return {
          ...row,
          image: row.image.length > 0 ? row.image : match.image,
          author: row.author.length > 0 ? row.author : match.author,
          description: row.description.length > 0 ? row.description : match.description,
          tags: row.tags.length > 0 ? row.tags : match.tags,
          gameVersion: row.gameVersion.length > 0 ? row.gameVersion : match.gameVersion,
          rating: row.rating || match.rating,
          overallRating: row.overallRating || match.overallRating,
          gameplayRating: row.gameplayRating || match.gameplayRating,
          visualsRating: row.visualsRating || match.visualsRating,
          ratings: row.ratings || match.ratings,
          downloads: row.downloads || match.downloads,
          date: row.date.length > 0 ? row.date : match.date,
          featured: row.featured || match.featured,
        };
      });
      const localKeys = new Set(
        localRows.flatMap((row) => [row.id, row.file.toLowerCase(), row.name.toLowerCase()]),
      );

      service = nextService;
      rows = [
        ...localRows,
        ...remote.filter(
          (row) =>
            !localKeys.has(row.id) &&
            !localKeys.has(row.file.toLowerCase()) &&
            !localKeys.has(row.name.toLowerCase()),
        ),
      ];
      if (selectedId === undefined || !rows.some((row) => row.id === selectedId)) {
        selectedId = rows[0]?.id;
      }
      catalogState = 'ready';
    } catch (error) {
      catalogError = error instanceof Error ? error.message : String(error);
      catalogState = 'error';
      logLoad('catalog: could not load the level catalog', error);
    }

    render();
  };

  categorySelect.addEventListener('change', () => {
    category = categorySelect.value;
    render();
  });
  sortSelect.addEventListener('change', () => {
    sort = sortSelect.value as CatalogSort;
    render();
  });
  searchInput.addEventListener('input', () => {
    search = searchInput.value;
    render();
  });
  clearSearch.addEventListener('click', () => {
    search = '';
    searchInput.value = '';
    render();
  });
  list.addEventListener('scroll', () => {
    if (catalogState !== 'ready') return;
    if (list.scrollTop + list.clientHeight >= list.scrollHeight - 80) appendRows();
  });
  window.addEventListener('resize', () => {
    if (catalogState === 'ready') pageSize = calculatePageSize();
  });

  panel.append(heading, statePanel, toolbar, list, details, actions);
  overlay.append(panel, downloadOverlay);
  document.body.append(overlay);
  setLoadingStatus(t('catalog.loading'));
  render();
  const mode = await askStartMode();
  await load(mode);

  return overlay;
}
