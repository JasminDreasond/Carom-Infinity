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
type ModMessages = Record<string, unknown>;

const listeners = new Set<LocaleListener>();
const dumpResources: Record<string, string> = {};
const modResources = new Map<string, ModMessages>();
let currentBaseMessages: ModMessages = {};
let currentLocale = DEFAULT_LOCALE;
let loadToken = 0;
let instance = createInstance(DEFAULT_LOCALE, {});

/**
 * Merges two locale dictionaries recursively without mutating either side.
 *
 * @param base Base messages.
 * @param patch Messages that win.
 * @returns The merged dictionary.
 */
function mergeMessages(base: unknown, patch: unknown): ModMessages {
  const left =
    base !== null && typeof base === 'object' && !Array.isArray(base) ? (base as ModMessages) : {};
  const out: ModMessages = { ...left };

  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return out;

  for (const [key, value] of Object.entries(patch as ModMessages)) {
    const current = out[key];

    out[key] =
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      current !== null &&
      typeof current === 'object' &&
      !Array.isArray(current)
        ? mergeMessages(current, value)
        : value;
  }

  return out;
}

/**
 * Normalizes a locale code for case-insensitive lookups.
 *
 * @param locale Raw locale code.
 * @returns The normalized key.
 */
function localeKey(locale: string): string {
  return locale.trim().replace(/_/g, '-').toLowerCase();
}

/**
 * Returns the mod messages for a locale, with a base-language fallback.
 *
 * @param locale Locale code.
 * @returns The merged messages, when any mod provides them.
 */
function modMessagesFor(locale: string): ModMessages | undefined {
  const key = localeKey(locale);

  if (key.length === 0) return undefined;

  let messages: ModMessages | undefined;
  const base = key.split('-')[0];

  if (base !== key) {
    const baseMessages = modResources.get(base);

    if (baseMessages !== undefined) messages = mergeMessages(messages, baseMessages);
  }

  const exact = modResources.get(key);

  if (exact !== undefined) messages = mergeMessages(messages, exact);

  return messages;
}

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
    [DEFAULT_LOCALE]: mergeMessages({ ...en, ...dumpResources }, modMessagesFor(DEFAULT_LOCALE)),
  };

  if (locale !== DEFAULT_LOCALE) {
    localResources[locale] = mergeMessages(messages, modMessagesFor(locale));
  }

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

  currentBaseMessages = messages;
  instance = createInstance(locale, messages);
  currentLocale = locale;
  previous.destroy();
  applyDocumentLanguage();

  for (const listener of listeners) listener(currentLocale);
}

/**
 * Re-applies mod translations over the current TinyI18 instance.
 *
 * Only English and the selected locale are touched, so a mod that ships an
 * `es` dictionary never causes Spanish to be loaded while another language is
 * active.
 */
function applyModTranslations(): void {
  const defaultMessages = modMessagesFor(DEFAULT_LOCALE);

  if (defaultMessages !== undefined) {
    instance.loadLocaleLocal(DEFAULT_LOCALE, defaultMessages);
  }

  if (currentLocale !== DEFAULT_LOCALE) {
    const currentMessages = modMessagesFor(currentLocale);

    if (currentMessages !== undefined) {
      instance.loadLocaleLocal(currentLocale, currentMessages);
    }
  }
}

/**
 * Registers the TinyI18 dictionaries contributed by the enabled `.red` mods.
 *
 * Mods can add or override any key with `i18n/<locale>.json`. Only English
 * and the active locale are applied to the live TinyI18 instance; the other
 * dictionaries stay in memory as plain data until the player selects them.
 *
 * @param resources Dictionaries keyed by locale.
 * @returns Nothing.
 */
export function registerModTranslations(
  resources: ReadonlyMap<string, ModMessages> | Record<string, ModMessages> | undefined,
): void {
  modResources.clear();

  if (resources !== undefined) {
    const entries = resources instanceof Map ? resources.entries() : Object.entries(resources);

    for (const [locale, messages] of entries) {
      const key = localeKey(locale);

      if (
        key.length === 0 ||
        messages === null ||
        typeof messages !== 'object' ||
        Array.isArray(messages)
      ) {
        continue;
      }

      modResources.set(key, mergeMessages(modResources.get(key), messages));
    }
  }

  replaceInstance(currentLocale, currentBaseMessages);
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
  applyModTranslations();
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
