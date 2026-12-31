/**
 * Stable TinyI18 keys for the texts that come from the game dump.
 *
 * English is registered at runtime by `loadDumpStrings()`; other locales can
 * translate any of these keys by adding them to their locale file.
 *
 * @module web/i18n/dump-keys
 */

const encode = (value: string): string => encodeURIComponent(value);

/** Keys used to store dump texts in TinyI18. */
export const dumpKeys = {
  achievementName: (name: string): string => `dump.achievement.${encode(name)}.name`,
  achievementDescription: (name: string): string => `dump.achievement.${encode(name)}.description`,
  achievementEarnedDescription: (name: string): string =>
    `dump.achievement.${encode(name)}.earnedDescription`,
  mainMenuTitle: (id: string): string => `dump.mainMenu.${encode(id)}.title`,
  mainMenuTooltip: (id: string): string => `dump.mainMenu.${encode(id)}.tooltip`,
  myStuffTitle: (id: string): string => `dump.myStuff.${encode(id)}.title`,
  myStuffTooltip: (id: string): string => `dump.myStuff.${encode(id)}.tooltip`,
  selectableName: (path: string): string => `dump.selectable.${encode(path)}.name`,
  powerUpName: (name: string): string => `dump.powerUp.${encode(name)}.name`,
  powerUpDescription: (name: string): string => `dump.powerUp.${encode(name)}.description`,
  helpProductName: 'dump.help.productName',
  helpPage: (page: string, index: number): string => `dump.help.${encode(page)}.${index}`,
  credits: (index: number): string => `dump.credits.${index}`,
  controlScheme: (key: string): string => `dump.control.${encode(key)}.description`,
  menuTrack: (value: string): string => `dump.music.${encode(value)}.label`,
};
