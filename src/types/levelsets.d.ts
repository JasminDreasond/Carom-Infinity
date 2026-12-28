/// <reference path="./reflexive.d.ts" />

/**
 * One entry of the `Levelsets.dat` cache (`CRoundSetInfoCacheItem`).
 *
 * The game keeps one entry per level set it has seen so the level browser can
 * list it without opening every level pack.
 */
interface LevelsetEntry extends ReflexiveObject {
  __class__?: 'CRoundSetInfoCacheItem';
  /** File name of the level set, without extension. */
  'File Name'?: string;
  /** Author shown by the level browser. */
  Author?: string;
  /** Description shown by the level browser. */
  Description?: string;
  /** Number of rounds the level set contains. */
  'Total Rounds In Set'?: number;
}

/**
 * The `Levelsets.dat` level set cache (`CRoundSetInfoCache`).
 *
 * The list is a {@link ReflexiveList}: `Level Set` is a single object when the
 * cache has one entry and an array otherwise.
 */
interface Levelsets extends ReflexiveObject {
  __class__?: 'CRoundSetInfoCache';
  /** Cached level sets, in file order. */
  'Level Sets'?: {
    __class__?: 'Array';
    'Item Count'?: number;
    'Level Set'?: LevelsetEntry | LevelsetEntry[];
  };
}
