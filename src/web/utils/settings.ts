/**
 * Client-side settings store.
 *
 * `Settings` in `src/api/` owns persistence; this module is the single live
 * copy the UI and the audio engine share. Every control in the Options screen
 * writes here, every consumer subscribes here, and the file is saved on each
 * change.
 *
 * @module web/utils/settings
 */

import type { Game } from '#api/Game.js';
import { DEFAULTS } from '#api/Settings.js';
import { normalizeLocale } from '#web/i18n/index.js';

/** Where the client keeps its settings. */
export const SETTINGS_FILE = 'save/settings.json';

/** Every setting the client understands. */
export type SettingKey = keyof typeof DEFAULTS;

/** Settings values keyed by name. */
export type SettingValues = { [K in SettingKey]: (typeof DEFAULTS)[K] };

/** Listener called after a setting changes. */
export type SettingsListener = (values: Readonly<SettingValues>) => void;

const BOOLEAN_KEYS = new Set<SettingKey>([
  'musicEnabled',
  'menuMusicShuffle',
  'soundEnabled',
  'showHandles',
  'snapToGrid',
  'showTutorials',
  'ballTrail',
  'gamepadAllowMouse',
]);

/** Valid TinyGamepad input modes. */
const GAMEPAD_INPUT_MODES = new Set(['both', 'keyboard-only', 'gamepad-only']);

/**
 * Clamps a value to `[0, 1]`.
 *
 * @param value Value to normalize.
 * @param fallback Value used when the input is not finite.
 * @returns A number in `[0, 1]`.
 */
export function clampVolume(value: unknown, fallback: number): number {
  const number = Number(value);

  if (!Number.isFinite(number)) return fallback;

  return Math.min(1, Math.max(0, number));
}

/**
 * Coerces one value to the type its default declares.
 *
 * @param key Setting name.
 * @param value Raw value.
 * @returns The normalized value.
 */
export function normalizeSetting<K extends SettingKey>(key: K, value: unknown): SettingValues[K] {
  const fallback = DEFAULTS[key];

  if (BOOLEAN_KEYS.has(key)) return Boolean(value) as SettingValues[K];
  if (key === 'language') return normalizeLocale(value) as SettingValues[K];

  if (
    key === 'menuMusic' ||
    key === 'menuMusicShuffleTracks' ||
    key === 'language' ||
    key === 'disabledMods' ||
    key === 'modOrder' ||
    key === 'controlScheme' ||
    key === 'gamepadExpectedId' ||
    key === 'gamepadIgnoreIds' ||
    key === 'gamepadMouseShoot' ||
    key === 'gamepadMousePull' ||
    key === 'gamepadBindings'
  ) {
    return String(value ?? '') as SettingValues[K];
  }

  if (key === 'gamepadInputMode') {
    const mode = String(value ?? '');

    return (GAMEPAD_INPUT_MODES.has(mode) ? mode : 'both') as SettingValues[K];
  }

  if (key === 'gamepadDeadZone' || key === 'gamepadAxisSensitivity') {
    const number = Number(value);

    return (
      Number.isFinite(number) ? Math.min(1, Math.max(0, number)) : fallback
    ) as SettingValues[K];
  }

  if (key === 'gamepadTimeoutComboKeys') {
    const number = Number(value);

    return (
      Number.isFinite(number) ? Math.min(10000, Math.max(0, Math.round(number))) : fallback
    ) as SettingValues[K];
  }

  if (key === 'difficulty') {
    const number = Number(value);

    return (
      Number.isFinite(number) ? Math.min(4, Math.max(0, Math.round(number))) : fallback
    ) as SettingValues[K];
  }

  return clampVolume(value, Number(fallback)) as SettingValues[K];
}

/**
 * The live settings shared by the UI and the audio engine.
 */
export class SettingsStore {
  private readonly listeners = new Set<SettingsListener>();
  private store:
    | { get(name: string): unknown; set(name: string, value: unknown): unknown; save(): boolean }
    | undefined;
  private loaded = false;

  /** Current values, defaults included. */
  readonly values: SettingValues = { ...(DEFAULTS as SettingValues) };

  /**
   * Loads the saved settings.
   *
   * @param game Game whose storage is used.
   * @returns The store, once loaded.
   */
  async load(game: Game): Promise<this> {
    const settings = await game.settings(SETTINGS_FILE);

    this.store = settings;

    for (const key of Object.keys(DEFAULTS) as SettingKey[]) {
      this.values[key] = normalizeSetting(key, settings.get(key));
    }

    this.loaded = true;
    this.emit();

    return this;
  }

  /**
   * Whether the store has been loaded.
   *
   * @returns `true` after {@link load}.
   */
  get isLoaded(): boolean {
    return this.loaded;
  }

  /**
   * Reads one setting.
   *
   * @param key Setting name.
   * @returns The value.
   */
  get<K extends SettingKey>(key: K): SettingValues[K] {
    return this.values[key];
  }

  /**
   * Writes and persists one setting.
   *
   * @param key Setting name.
   * @param value New value.
   * @returns The normalized value written.
   */
  set<K extends SettingKey>(key: K, value: unknown): SettingValues[K] {
    const normalized = normalizeSetting(key, value);

    this.values[key] = normalized;
    this.store?.set(key, normalized);
    this.store?.save();
    this.emit();

    return normalized;
  }

  /**
   * Restores settings to their defaults and persists the result.
   *
   * @param keys Settings to reset; omitted resets every setting.
   * @returns The defaults.
   */
  reset(keys?: Iterable<SettingKey>): SettingValues {
    for (const key of keys ?? (Object.keys(DEFAULTS) as SettingKey[])) {
      const value = DEFAULTS[key];

      this.values[key] = value;
      this.store?.set(key, value);
    }

    this.store?.save();
    this.emit();

    return this.values;
  }

  /**
   * Subscribes to changes.
   *
   * @param listener Callback invoked after every change.
   * @returns A function that removes the listener.
   */
  subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * The current values, safe to serialize.
   *
   * @returns A copy of the values.
   */
  toJSON(): SettingValues {
    return { ...this.values };
  }

  private emit(): void {
    const snapshot = this.toJSON();

    for (const listener of this.listeners) listener(snapshot);
  }
}

/** The single settings store of the client. */
export const settings = new SettingsStore();

/**
 * Master music volume, `0` when music is muted.
 *
 * @param values Values to read; defaults to the live store.
 * @returns A number in `[0, 1]`.
 */
export function musicVolume(values: Readonly<SettingValues> = settings.values): number {
  return values.musicEnabled ? clampVolume(values.music, 0) : 0;
}

/**
 * Master sound-effects volume, `0` when effects are muted.
 *
 * @param values Values to read; defaults to the live store.
 * @returns A number in `[0, 1]`.
 */
export function soundVolume(values: Readonly<SettingValues> = settings.values): number {
  return values.soundEnabled ? clampVolume(values.sound, 0) : 0;
}
