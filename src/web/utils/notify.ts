/**
 * Single toast notification instance shared by the whole client.
 *
 * Every part of the UI goes through this module so the boot messages, the
 * play flow and the catalog never create competing toast containers.
 *
 * @module web/utils/notify
 */

import TinyToastNotify from 'tiny-essentials/libs/html/notification/TinyToastNotify.js';

let toast: TinyToastNotify | undefined;

/**
 * Returns the shared toast instance, creating it on first use.
 *
 * @returns The toast notifier.
 */
function toastInstance(): TinyToastNotify {
  toast ??= new TinyToastNotify('bottom', 'right');

  return toast;
}

/**
 * Shows a short toast in the corner of the window.
 *
 * @param message Message to show.
 * @returns Nothing.
 */
export function notify(message: string): void {
  toastInstance().show(message);
}
