/**
 * The rules behind the Play Game flow.
 *
 * The campaign, the community catalog and the level picker all read the same
 * progress documents (`Stats.dat` + `Levelsets.dat`), so the unlock rules live
 * here instead of inside a screen: a level is playable when it was already
 * completed or it is the first one after the last completed level.
 *
 * @module web/utils/play
 */

import type { Profile } from '#api/Profile.js';

/** One level of a level set, with its lock state. */
export interface LevelState {
  /** Zero-based position in the level set. */
  readonly index: number;
  /** One-based number shown to the player. */
  readonly number: number;
  /** Whether the player may start it. */
  readonly unlocked: boolean;
  /** Whether the player already finished it. */
  readonly completed: boolean;
}

/** The progress of one level set. */
export interface LevelProgress {
  /** Round set the progress belongs to. */
  readonly roundSet: string;
  /** Total number of levels. */
  readonly total: number;
  /** How many levels were completed. */
  readonly completed: number;
  /** How many levels are unlocked. */
  readonly unlocked: number;
  /** Completion percentage, rounded from `0` to `100`. */
  readonly percent: number;
  /** Last level the player selected, zero based. */
  readonly lastSelected: number;
  /** One entry per level. */
  readonly levels: readonly LevelState[];
}

/** A suspended game that can be resumed. */
export interface SuspendedCheckpoint {
  /** Round set of the suspended game. */
  readonly roundSet: string;
  /** Zero-based level the player stopped at. */
  readonly round: number;
}

/** One entry shown by the community catalog. */
export interface CatalogRow {
  /** Stable identifier of the level set. */
  readonly id: string;
  /** Display name. */
  readonly name: string;
  /** Author name. */
  readonly author: string;
  /** Description shown in the details panel. */
  readonly description: string;
  /** Preview image URL, when the catalog has one. */
  readonly image: string;
  /** Download file name, extension included. */
  readonly file: string;
  /** Number of rounds. */
  readonly rounds: number;
  /** Average rating, `0`-`15`. */
  readonly rating: number;
  /** Average overall rating, `0`-`15`. */
  readonly overallRating: number;
  /** Average gameplay rating, `0`-`15`. */
  readonly gameplayRating: number;
  /** Average visuals rating, `0`-`15`. */
  readonly visualsRating: number;
  /** Number of times the set was rated. */
  readonly ratings: number;
  /** Rings collected by the profile in this set. */
  readonly rings: number;
  /** Download count. */
  readonly downloads: number;
  /** Publication date, `YYYY-MM-DD`. */
  readonly date: string;
  /** Tags the author gave the set. */
  readonly tags: readonly string[];
  /** `2` for Lost Worlds, `3` for Ricochet Infinity. */
  readonly gameVersion: string;
  /** Whether the server features the set. */
  readonly featured: boolean;
  /** Whether the level set is stored locally. */
  readonly local: boolean;
  /** Whether the level set is already downloaded. */
  readonly downloaded: boolean;
  /** Percentage played by the profile, from `0` to `100`. */
  readonly played: number;
}

/** How the catalog list can be sorted. */
export type CatalogSort =
  | 'rating'
  | 'name'
  | 'author'
  | 'gameplay'
  | 'visuals'
  | 'dateDesc'
  | 'dateAsc'
  | 'downloads'
  | 'installed'
  | 'playedDesc'
  | 'playedAsc'
  | 'ringsDesc'
  | 'ringsAsc'
  | 'ratings'
  | 'roundsAsc'
  | 'roundsDesc'
  | 'rounds'
  | 'date'
  | 'played';

/** Filters the catalog list understands. */
export interface CatalogQuery {
  /** Free text matched against name, author, description and tags. */
  readonly search?: string;
  /** Category filter: `all`, `featured` or a tag name. */
  readonly category?: string;
  /** Game version (`all`, `2` or `3`). */
  readonly gameVersion?: string;
  /** Played state filter. */
  readonly played?: 'all' | 'played' | 'unplayed' | 'never' | 'partial' | 'finished';
  /** Minimum rating in stars, `0` to `5`. */
  readonly minRating?: number;
  /** First publication day, inclusive. */
  readonly dateFrom?: string;
  /** Last publication day, inclusive. */
  readonly dateTo?: string;
  /** Field to sort by. */
  readonly sort?: CatalogSort;
  /** Sort direction. */
  readonly direction?: 'asc' | 'desc';
}

/**
 * Normalises a round set so `Rounds/Foo/Bar` and `Bar` compare equal.
 *
 * @param value Round set name or path.
 * @returns Lower-case leaf name.
 */
export function roundSetKey(value: string): string {
  const normalized = value.replace(/\\/g, '/').replace(/\/+$/, '');
  const leaf = normalized.split('/').pop() ?? normalized;

  return leaf.trim().toLowerCase();
}

/**
 * Clamps a number to an integer range.
 *
 * @param value Raw value.
 * @param min Minimum, inclusive.
 * @param max Maximum, inclusive.
 * @returns The clamped integer.
 */
function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;

  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/**
 * Reads the progress of one level set.
 *
 * The original game unlocks a level when the player finished the one before
 * it. A brand new level set therefore has its first level open and the rest
 * locked; a finished set keeps every level open so it can be replayed.
 *
 * @param profile Profile to read.
 * @param roundSet Round set name or path.
 * @param totalLevels Number of levels in the set.
 * @returns The progress, with one entry per level.
 */
export function levelProgress(
  profile: Profile,
  roundSet: string,
  totalLevels: number,
): LevelProgress {
  const total = Math.max(0, Math.trunc(Number(totalLevels) || 0));
  const entry = profile.roundSet(roundSet);
  const rawCompleted = Number(entry?.['Number Of Rounds Completed'] ?? 0);
  const completed = clampInt(rawCompleted, 0, total);
  const rawLast = Number(entry?.['Last Selected Starting Round'] ?? 0);
  const lastSelected = clampInt(rawLast, 0, Math.max(0, total - 1));
  const unlocked = total === 0 ? 0 : Math.min(total, Math.max(completed, lastSelected) + 1);
  const levels: LevelState[] = Array.from({ length: total }, (_, index) => ({
    index,
    number: index + 1,
    unlocked: index < unlocked,
    completed: index < completed,
  }));

  return {
    roundSet,
    total,
    completed,
    unlocked,
    percent: total === 0 ? 0 : Math.round((completed / total) * 100),
    lastSelected,
    levels,
  };
}

/**
 * Reads one `Suspended Game` node, whichever shape the save uses.
 *
 * @param raw Raw `Suspended Game` value.
 * @param roundSet Round set that owns the node.
 * @returns The checkpoint, or `undefined` when there is none.
 */
function readSuspendedGame(raw: unknown, roundSet: string): SuspendedCheckpoint | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;

  if (typeof raw === 'string') {
    try {
      return readSuspendedGame(JSON.parse(raw), roundSet);
    } catch {
      // The retail game stores an opaque path here for some saves.
      return { roundSet, round: 0 };
    }
  }

  if (typeof raw !== 'object' || Array.isArray(raw)) return undefined;

  const record = raw as Record<string, unknown>;
  const name =
    typeof record['Round Set Name'] === 'string' && record['Round Set Name'].length > 0
      ? record['Round Set Name']
      : roundSet;
  const round = Number(record['Starting Round Number'] ?? 0);

  return {
    roundSet: name,
    round: Math.max(0, Number.isFinite(round) ? Math.trunc(round) : 0),
  };
}

/**
 * Reads the suspended game of a level set, when there is one.
 *
 * The save can hold one suspended game per level set, so the specific round
 * set is read first instead of only looking at the first one `Profile` finds.
 *
 * @param profile Profile to read.
 * @param roundSet Round set the player is about to open.
 * @returns The checkpoint, or `undefined` when there is nothing to resume.
 */
export function suspendedCheckpoint(
  profile: Profile,
  roundSet?: string,
): SuspendedCheckpoint | undefined {
  if (roundSet !== undefined) {
    const entry = profile.roundSet(roundSet);

    if (entry !== undefined) {
      return readSuspendedGame(entry['Suspended Game'], roundSet);
    }
  }

  const suspended = profile.suspended;

  if (!suspended.exists) return undefined;

  if (
    roundSet !== undefined &&
    suspended.roundSet.length > 0 &&
    roundSetKey(suspended.roundSet) !== roundSetKey(roundSet)
  ) {
    return undefined;
  }

  return {
    roundSet: suspended.roundSet.length > 0 ? suspended.roundSet : (roundSet ?? ''),
    round: Math.max(0, Math.trunc(Number(suspended.round) || 0)),
  };
}

/**
 * Filters and sorts the community catalog.
 *
 * @param entries Entries to filter.
 * @param query Filter and sort criteria.
 * @returns A new sorted array.
 */
export function filterCatalog(
  entries: readonly CatalogRow[],
  query: CatalogQuery = {},
): CatalogRow[] {
  const needle = (query.search ?? '').trim().toLowerCase();
  const category = (query.category ?? 'all').trim();
  const version = (query.gameVersion ?? 'all').trim();
  const played = query.played ?? 'all';
  const minRating = Number.isFinite(query.minRating) ? Number(query.minRating) : 0;
  const dateFrom = (query.dateFrom ?? '').trim();
  const dateTo = (query.dateTo ?? '').trim();

  const filtered = entries.filter((entry) => {
    if (needle.length > 0) {
      const haystack = `${entry.name}\n${entry.author}\n${entry.description}\n${entry.tags.join('\n')}`;
      if (!haystack.toLowerCase().includes(needle)) return false;
    }

    if (category === 'featured' && !entry.featured) return false;
    if (
      category.length > 0 &&
      category !== 'all' &&
      category !== 'featured' &&
      !entry.tags.includes(category)
    ) {
      return false;
    }

    if (version.length > 0 && version !== 'all' && entry.gameVersion !== version) return false;
    if (played === 'played' && entry.played <= 0) return false;
    if ((played === 'unplayed' || played === 'never') && entry.played > 0) return false;
    if (played === 'partial' && (entry.played <= 0 || entry.played >= 100)) return false;
    if (played === 'finished' && entry.played < 100) return false;
    if (minRating > 0) {
      const rating = entry.overallRating > 0 ? entry.overallRating / 3 : entry.rating;

      if (rating < minRating) return false;
    }
    if (dateFrom.length > 0 && (entry.date.length === 0 || entry.date < dateFrom)) return false;
    if (dateTo.length > 0 && (entry.date.length === 0 || entry.date > dateTo)) return false;

    return true;
  });

  const sort = query.sort ?? 'rating';
  const direction =
    query.direction === 'asc'
      ? 1
      : query.direction === 'desc'
        ? -1
        : sort === 'name' || sort === 'author' || sort === 'dateAsc' || sort === 'playedAsc'
          ? 1
          : -1;

  return [...filtered].sort((left, right) => {
    const localOrder =
      Number(Boolean(right.local || right.downloaded)) -
      Number(Boolean(left.local || left.downloaded));

    if (localOrder !== 0) return localOrder;

    switch (sort) {
      case 'name':
        return left.name.localeCompare(right.name) * direction;
      case 'author':
        return left.author.localeCompare(right.author) * direction;
      case 'gameplay':
        return (left.gameplayRating - right.gameplayRating) * direction;
      case 'visuals':
        return (left.visualsRating - right.visualsRating) * direction;
      case 'dateDesc':
        return right.date.localeCompare(left.date);
      case 'dateAsc':
        return left.date.localeCompare(right.date);
      case 'date':
        return left.date.localeCompare(right.date) * direction;
      case 'downloads':
        return (left.downloads - right.downloads) * direction;
      case 'installed':
        return (
          Number(Boolean(right.local || right.downloaded)) -
          Number(Boolean(left.local || left.downloaded))
        );
      case 'playedDesc':
        return right.played - left.played;
      case 'playedAsc':
        return left.played - right.played;
      case 'played':
        return (left.played - right.played) * direction;
      case 'ringsDesc':
        return right.rings - left.rings;
      case 'ringsAsc':
        return left.rings - right.rings;
      case 'ratings':
        return right.ratings - left.ratings;
      case 'roundsAsc':
        return left.rounds - right.rounds;
      case 'roundsDesc':
        return right.rounds - left.rounds;
      case 'rounds':
        return (left.rounds - right.rounds) * direction;
      case 'rating':
      default:
        return (left.rating - right.rating) * direction;
    }
  });
}

/**
 * Lists the game versions present in a catalog list.
 *
 * @param entries Catalog entries.
 * @returns Sorted version codes, without `all`.
 */
export function catalogVersions(entries: readonly CatalogRow[]): string[] {
  return [
    ...new Set(entries.map((entry) => entry.gameVersion).filter((value) => value.length > 0)),
  ].sort((left, right) => left.localeCompare(right));
}

/**
 * Formats seconds as `HH:MM:SS`.
 *
 * @param seconds Time in seconds.
 * @returns The formatted duration.
 */
export function formatPlayTime(seconds: number): string {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;

  return [hours, minutes, rest].map((value) => String(value).padStart(2, '0')).join(':');
}

/**
 * Formats a score with thousands separators.
 *
 * @param value Score to format.
 * @returns The formatted score.
 */
export function formatScore(value: number): string {
  return Math.max(0, Math.round(Number(value) || 0)).toLocaleString('en-US');
}
