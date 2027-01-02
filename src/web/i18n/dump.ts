/**
 * English texts that belong to the game dump.
 *
 * They are not translated in the locale files: they are read from the dump
 * and registered in TinyI18's default (English) locale, so an incomplete
 * translation falls back to the original game text.
 *
 * @module web/i18n/dump
 */

import type { Game } from '#api/Game.js';

import { dumpKeys } from '#web/i18n/dump-keys.js';
import { registerDumpStrings } from '#web/i18n/index.js';

export { dumpKeys };

/**
 * Extracts the raw text overlays of one help page.
 *
 * @param page Parsed overlay document.
 * @returns The texts, in draw order.
 */
export function helpPageTexts(page: unknown): string[] {
  const root = page as { data?: Record<string, unknown> } | null | undefined;
  const data = (root?.data ?? root ?? {}) as Record<string, unknown>;
  const overlays = data['Text Overlays'] as Record<string, unknown> | undefined;
  const raw = overlays?.['Array Item'];
  const items = (Array.isArray(raw) ? raw : raw ? [raw] : []) as Array<Record<string, unknown>>;
  const texts: string[] = [];

  for (const item of items) {
    if (item?.__class__ !== 'CFrameOverlayTextOverlay') continue;
    if (typeof item['Text String'] !== 'string') continue;

    const text = item['Text String'].trim();

    if (text.length > 0) texts.push(text);
  }

  return texts;
}

/**
 * Reads every dump text the client shows and registers it as English.
 *
 * @param game Game whose dump is read.
 * @returns Resolves once every text is registered.
 */
export async function loadDumpStrings(game: Game): Promise<void> {
  const strings: Record<string, string> = {};
  const add = (key: string, value: unknown): void => {
    if (typeof value === 'string' && value.length > 0) strings[key] = value;
  };

  const [achievements, selectables, catalogue, layout, specialty] = await Promise.all([
    game.achievements().catch(() => new Map()),
    game.selectables().catch(() => undefined),
    game.catalogue().catch(() => undefined),
    game.myStuff().catch(() => undefined),
    game.shipSpecialty().catch(() => undefined),
  ]);

  for (const achievement of achievements.values()) {
    add(dumpKeys.achievementName(achievement.name), achievement.name);
    add(dumpKeys.achievementDescription(achievement.name), achievement.description);
    add(dumpKeys.achievementEarnedDescription(achievement.name), achievement.earnedDescription);
  }

  for (const option of [
    ...(selectables?.ships.options ?? []),
    ...(selectables?.balls.options ?? []),
  ]) {
    add(dumpKeys.selectableName(option.path), option.name);
  }

  for (const powerUp of catalogue?.all ?? []) {
    add(dumpKeys.powerUpName(powerUp.name), powerUp.name);
    add(dumpKeys.powerUpDescription(powerUp.name), powerUp.description);
  }

  for (const button of layout?.buttons ?? []) {
    add(dumpKeys.myStuffTitle(button.id), button.title);
    add(dumpKeys.myStuffTooltip(button.id), button.toolTip);
  }

  for (const slot of [...(layout?.ships ?? []), ...(layout?.balls ?? [])]) {
    add(dumpKeys.myStuffTitle(slot.id), slot.title);
    add(dumpKeys.myStuffTooltip(slot.id), slot.toolTip);
  }

  if (layout?.shipOverlay !== undefined) {
    add(dumpKeys.myStuffTooltip('SHIP'), layout.shipOverlay.toolTip);
  }

  if (layout?.ballOverlay !== undefined) {
    add(dumpKeys.myStuffTooltip('BALL'), layout.ballOverlay.toolTip);
  }

  if (specialty?.title !== undefined) {
    add(dumpKeys.myStuffTitle('ShipSpecialty'), specialty.title.text);
  }

  const product = await game
    .document<ReflexiveObject>('uiOptions', 'Product Info')
    .catch(() => undefined);
  const productData = (product?.data ?? product ?? {}) as ReflexiveObject;
  add(dumpKeys.helpProductName, productData['Product Name']);

  const helpOptions = await game
    .document<ReflexiveObject>('uiOptions', 'Interface/HelpMenu/Help Menu Options')
    .catch(() => undefined);
  const helpData = (helpOptions?.data ?? helpOptions ?? {}) as ReflexiveObject;
  const pageOverlays = helpData['Page Frame Overlays List'] as ReflexiveObject | undefined;
  const pageList = pageOverlays?.['Page Frame Overlay'];
  let pages = (Array.isArray(pageList) ? pageList : pageList ? [pageList] : []).map(String);

  if (pages.length === 0) {
    pages = (await game.keys('overlays')).filter((key) => key.startsWith('Interface/HelpMenu/'));
  }

  await Promise.all(
    pages.map(async (page) => {
      const document = await game.document('overlays', page).catch(() => undefined);

      helpPageTexts(document).forEach((text, index) => {
        add(dumpKeys.helpPage(page, index), text);
      });
    }),
  );

  const credits = await game.credits().catch(() => []);
  credits.forEach((entry, index) => {
    if (entry.type === 'text') add(dumpKeys.credits(index), entry.value);
  });

  const schemes = await game.shipControls().catch(() => new Map());

  for (const [key, scheme] of schemes) {
    add(dumpKeys.controlScheme(key), scheme.description);
  }

  registerDumpStrings(strings);
}
