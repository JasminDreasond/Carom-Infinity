/**
 * Player level, backed by `TinyLevelUp` and the game's original EXP.
 *
 * The save file remains the source of truth: `Profile#experience` stores the
 * same `Experience Points` value the retail game writes to `Stats.dat`, and
 * the rank table still comes from `Ranks.Object.txt`. `TinyLevelUp` is only
 * the level calculator in front of that total; it never stores a second copy
 * of the player's progress.
 *
 * @module web/utils/level
 */

import TinyLevelUp from 'tiny-essentials/libs/game/TinyLevelUp.js';

import type { Game } from '#api/Game.js';
import { Progression } from '#data/Progression.js';

/** One row of the rank table. */
export interface LevelRank {
  /** Display name. */
  readonly name: string;
  /** Experience needed to reach the rank. */
  readonly experience: number;
  /** Ship unlocked by this rank, when any. */
  readonly ship?: string;
  /** Ball unlocked by this rank, when any. */
  readonly ball?: string;
}

/** Current level, rank and progress, ready for the UI. */
export interface LevelState {
  /** Level calculated by `TinyLevelUp`. */
  readonly level: number;
  /** Total experience in the original save. */
  readonly experience: number;
  /** Experience inside the current level. */
  readonly current: number;
  /** Experience needed to leave the current level. */
  readonly required: number;
  /** Experience still missing for the next level. */
  readonly remaining: number;
  /** Progress in `[0, 1]`. */
  readonly progress: number;
  /** Current rank from the original rank table. */
  readonly rank: LevelRank | undefined;
  /** Next rank and how far away it is. */
  readonly nextRank: { rank: LevelRank; remaining: number } | undefined;
}

/**
 * Keeps `TinyLevelUp` in sync with the original experience total.
 */
export class PlayerLevel {
  private readonly levelUp = new TinyLevelUp(1, 1);
  private user = this.levelUp.createUser();
  private ranks: LevelRank[] = [];
  private experience = 0;

  /**
   * Replaces the rank table and the experience total.
   *
   * @param ranks Rank table from `Ranks.Object.txt`.
   * @param experience Total experience from the profile.
   * @returns The new state.
   */
  configure(ranks: readonly LevelRank[], experience = this.experience): LevelState {
    this.ranks = [...ranks].sort((a, b) => a.experience - b.experience);

    return this.setExperience(experience);
  }

  /**
   * Updates the experience and recalculates the level.
   *
   * @param experience Total experience from the profile.
   * @returns The new state.
   */
  setExperience(experience: number): LevelState {
    const value = Number(experience);

    this.experience = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
    this.user = this.levelUp.createUser();
    this.levelUp.set(this.user, this.experience);
    // TinyLevelUp owns its own level curve; the game's original EXP is always
    // the total stored in the save.
    this.user.totalExp = this.experience;

    return this.state;
  }

  /**
   * Adds experience to the current total.
   *
   * @param amount Experience to add.
   * @returns The new state.
   */
  addExperience(amount: number): LevelState {
    return this.setExperience(this.experience + amount);
  }

  /**
   * The current level, including the original rank table.
   *
   * @returns The state.
   */
  get state(): LevelState {
    const progression = new Progression(this.ranks, this.experience);
    const rank = progression.rankFor();
    const nextRank = progression.nextRank();
    const required = this.levelUp.progress(this.user);

    return {
      level: this.user.level,
      experience: this.experience,
      current: this.user.exp,
      required,
      remaining: Math.max(0, required - this.user.exp),
      progress: required > 0 ? Math.min(1, this.user.exp / required) : 1,
      rank,
      nextRank,
    };
  }

  /**
   * A copy of the `TinyLevelUp` user, for tests and debug tools.
   *
   * @returns The user object.
   */
  toJSON(): { exp: number; level: number; totalExp: number } {
    return { ...this.user };
  }
}

/** The client's single level calculator. */
export const playerLevel = new PlayerLevel();

/**
 * Loads the rank table and the profile experience into the shared level.
 *
 * @param game Game whose profile and rank table are read.
 * @returns The current level state.
 */
export async function loadPlayerLevel(game: Game): Promise<LevelState> {
  const [profile, ranks] = await Promise.all([game.profile(), game.progressionRanks()]);

  return playerLevel.configure(ranks, profile.experience);
}
