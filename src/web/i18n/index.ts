/**
 * Client internationalization, backed by TinyI18.
 *
 * English is the default locale and the only one that is always in memory.
 * Every other language lives in its own chunk and is imported only when the
 * player selects it. Switching locales rebuilds the TinyI18 instance with just
 * English + the selected locale, so the previous language is unloaded.
 *
 * @module web/i18n
 */

import TinyI18 from 'tiny-essentials/libs/text/TinyI18';

import en from './locales/en.js';

/** Default and fallback locale, always loaded. */
export const DEFAULT_LOCALE = 'en';

/** Translation parameters accepted by {@link t}. */
export type TranslateParams = Record<string, string | number | boolean | null | undefined>;

/** One locale the player can choose in Options. */
export interface LocaleDefinition {
  /** BCP 47 code stored in the settings file. */
  readonly code: string;
  /** Name shown in the language picker, in the language itself. */
  readonly label: string;
}

/** Every locale the client ships. */
export const LOCALES: readonly LocaleDefinition[] = [
  { code: 'en', label: 'English' },
  { code: 'pt-BR', label: 'Português (Brasil)' },
  { code: 'es', label: 'Español' },
];

type LocaleModule = { default: Record<string, unknown> };

/**
 * Lazy loaders for the non-default locales.
 *
 * They are dynamic imports on purpose: Vite puts each one in its own chunk and
 * a locale is only fetched when the player selects it. Never replace these
 * with static imports.
 */
const LOCALE_LOADERS: Readonly<Record<string, () => Promise<LocaleModule>>> = {
  'pt-BR': () => import('./locales/pt-BR.js'),
  es: () => import('./locales/es.js'),
};

type LocaleListener = (locale: string) => void;

const listeners = new Set<LocaleListener>();
const dumpResources: Record<string, string> = {};
let currentLocale = DEFAULT_LOCALE;
let loadToken = 0;
let instance = createInstance(DEFAULT_LOCALE, {});

/**
 * Drops empty translations so TinyI18 can fall back to English.
 *
 * @param value Raw locale value.
 * @returns The value without empty strings or empty objects.
 */
function pruneEmpty(value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') return value.trim().length > 0 ? value : undefined;
  if (typeof value !== 'object' || Array.isArray(value)) return value;

  const result: Record<string, unknown> = {};

  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const cleaned = pruneEmpty(entry);

    if (cleaned !== undefined) result[key] = cleaned;
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Builds a TinyI18 instance with English plus at most one selected locale.
 *
 * @param locale Selected locale code.
 * @param messages Messages of the selected locale.
 * @returns The new instance.
 */
function createInstance(locale: string, messages: Record<string, unknown>): TinyI18 {
  const localResources: Record<string, Record<string, unknown>> = {
    [DEFAULT_LOCALE]: { ...en, ...dumpResources },
  };

  if (locale !== DEFAULT_LOCALE) localResources[locale] = messages;

  const i18n = new TinyI18({
    mode: 'local',
    defaultLocale: DEFAULT_LOCALE,
    localResources,
    strict: false,
    acceptNullResults: false,
  });

  // Local mode resolves synchronously; the selected locale is what makes
  // TinyI18 prefer it over English and fall back to English for missing keys.
  void i18n.setLocale(locale);

  return i18n;
}

/**
 * Normalizes a locale code to one the client ships.
 *
 * @param locale Raw locale code.
 * @returns A supported locale code.
 */
export function normalizeLocale(locale: unknown): string {
  const value = String(locale ?? '').trim();

  if (value.length === 0) return DEFAULT_LOCALE;
  if (LOCALES.some((entry) => entry.code === value)) return value;

  const lower = value.toLowerCase();

  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  if (lower === 'pt' || lower.startsWith('pt-')) return 'pt-BR';
  if (lower === 'es' || lower.startsWith('es-')) return 'es';

  return DEFAULT_LOCALE;
}

/**
 * Applies the language to the document, when there is one.
 */
function applyDocumentLanguage(): void {
  if (typeof document !== 'undefined' && document.documentElement !== null) {
    document.documentElement.lang = currentLocale;
  }
}

/**
 * Loads the default locale and, when given, the saved language.
 *
 * Must run before the mod boot screen is mounted so every early screen is
 * already translated.
 *
 * @param locale Saved locale code.
 * @returns The locale that ended up loaded.
 */
export async function initI18n(locale: unknown = DEFAULT_LOCALE): Promise<string> {
  return setLocale(normalizeLocale(locale));
}

/**
 * Returns the active locale code.
 *
 * @returns The locale code.
 */
export function getLocale(): string {
  return currentLocale;
}

/**
 * Returns the locales the player can choose.
 *
 * @returns The supported locales.
 */
export function getLocales(): readonly LocaleDefinition[] {
  return LOCALES;
}

/**
 * Loads a locale and unloads the previous one.
 *
 * @param locale Locale code.
 * @returns The locale that ended up loaded.
 */
export async function setLocale(locale: unknown): Promise<string> {
  const next = normalizeLocale(locale);
  const token = ++loadToken;

  if (next === DEFAULT_LOCALE) {
    replaceInstance(DEFAULT_LOCALE, {});
    return currentLocale;
  }

  const loader = LOCALE_LOADERS[next];

  if (loader === undefined) {
    replaceInstance(DEFAULT_LOCALE, {});
    return currentLocale;
  }

  const module = await loader();

  // Another locale was selected while this chunk was loading.
  if (token !== loadToken) return currentLocale;

  const messages = (pruneEmpty(module.default) ?? {}) as Record<string, unknown>;

  replaceInstance(next, messages);

  return currentLocale;
}

/**
 * Swaps the TinyI18 instance, dropping the previous locale from memory.
 *
 * @param locale Locale to keep loaded.
 * @param messages Messages of the selected locale.
 * @returns Nothing.
 */
function replaceInstance(locale: string, messages: Record<string, unknown>): void {
  const previous = instance;

  instance = createInstance(locale, messages);
  currentLocale = locale;
  previous.destroy();
  applyDocumentLanguage();

  for (const listener of listeners) listener(currentLocale);
}

/**
 * Registers English texts that come from the game dump.
 *
 * They live in the default locale so an incomplete translation falls back to
 * the dump's own English text, never to a separate translation file.
 *
 * @param resources Flat key/value pairs.
 * @returns Nothing.
 */
export function registerDumpStrings(resources: Readonly<Record<string, string>>): void {
  const entries = Object.entries(resources);

  if (entries.length === 0) return;

  for (const [key, value] of entries) {
    dumpResources[key] = value;
  }

  instance.loadLocaleLocal(DEFAULT_LOCALE, resources);
}

/**
 * Translates one key.
 *
 * @param key Translation key.
 * @param params Interpolation parameters.
 * @param fallback Value returned when the key is missing.
 * @returns The translated string.
 */
export function t(key: string, params?: TranslateParams, fallback?: string): string {
  let value: unknown;
  const missing = (candidate: unknown): boolean =>
    candidate === undefined ||
    candidate === null ||
    candidate === '' ||
    (fallback !== undefined && candidate === key);

  try {
    value = instance.t(key, params as Record<string, unknown> | undefined);
  } catch {
    value = undefined;
  }

  if (missing(value) && currentLocale !== DEFAULT_LOCALE) {
    try {
      value = instance.t(key, params as Record<string, unknown> | undefined, {
        locale: DEFAULT_LOCALE,
      });
    } catch {
      value = undefined;
    }
  }

  if (missing(value)) {
    return fallback ?? key;
  }

  return String(value);
}

/**
 * Subscribes to locale changes.
 *
 * @param listener Callback invoked with the new locale.
 * @returns A function that removes the listener.
 */
export function onLocaleChange(listener: LocaleListener): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/**
 * Number of locales currently held by TinyI18, including English.
 *
 * @returns The loaded locale count.
 */
export function loadedLocaleCount(): number {
  return instance.stats.length;
}
