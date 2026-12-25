/**
 * Text truncation for the client.
 *
 * Every place that has to shorten a label uses this module, which in turn
 * delegates to `truncateText` from `tiny-essentials/basics/text`. Keeping the
 * import in one file guarantees grapheme-safe truncation and a single place to
 * change the default omission/word rules.
 *
 * @module web/utils/text
 */

import { truncateText } from 'tiny-essentials/basics/text';

/** Options accepted by {@link truncate}. */
export type TruncateOptions = NonNullable<Parameters<typeof truncateText>[2]>;

/**
 * Shortens a label to at most `limit` graphemes.
 *
 * @param value Text to shorten.
 * @param limit Maximum number of graphemes, including the omission marker.
 * @param options Truncation options forwarded to `truncateText`.
 * @returns The original text or its truncated form.
 */
export function truncate(value: string, limit: number, options?: TruncateOptions): string {
  return truncateText(String(value ?? ''), Math.max(0, Math.floor(limit)), options);
}
