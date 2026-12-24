/**
 * Console output of the client's loading pipeline.
 *
 * Every step that finds, reads, validates or opens a file goes through the
 * shared logger (`src/utils/logger.js`), so the client speaks with the same
 * voice as the rest of the project.
 *
 * @module web/utils/log
 */

import { alogger } from '#utils/logger.js';

/**
 * Writes one step of the file loading process to the console.
 *
 * @param message What the client is doing.
 * @param details Optional values to show next to the message.
 * @returns Nothing.
 */
export function logLoad(message: string, ...details: unknown[]): void {
  alogger.log(message, ...details);
}
