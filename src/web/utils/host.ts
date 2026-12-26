/**
 * Host details the browser CLI cannot read from a webview.
 *
 * The Tauri OS plugin gives the real platform and the shell plugin reads the
 * Windows registry the licence gate asks for, so the CLI behaves exactly like
 * the Node one without a single custom command in Rust.
 *
 * @module web/utils/host
 */

import { homeDir } from '@tauri-apps/api/path';
import { platform } from '@tauri-apps/plugin-os';
import { Command } from '@tauri-apps/plugin-shell';

import { REGISTRY_KEYS } from '#drm/index.js';
import { isTauri } from '#web/utils/environment.js';

/** Details of the host the browser CLI needs. */
export interface HostInfo {
  /** Node.js platform name (`linux`, `win32`, `darwin`, ...). */
  readonly platform: string;
  /** Home directory of the user running the window. */
  readonly home: string;
  /** `reg query <key> /s` output, keyed by root key (Windows only). */
  readonly registry: Record<string, string>;
}

/** Cached host information, filled on first use. */
let cached: Promise<HostInfo | undefined> | undefined;

/**
 * Maps the Tauri OS name to the Node.js one.
 *
 * @param value Value returned by `platform()`.
 * @returns `win32`, `darwin` or the name itself.
 */
function nodePlatform(value: string): string {
  if (value === 'windows') return 'win32';
  if (value === 'macos') return 'darwin';

  return value;
}

/**
 * Snapshots the Windows registry keys the licence gate reads.
 *
 * @returns The output of `reg query` keyed by root key.
 */
async function readRegistry(): Promise<Record<string, string>> {
  const registry: Record<string, string> = {};

  for (const key of REGISTRY_KEYS) {
    try {
      const output = await Command.create('reg', ['query', key, '/s']).execute();

      if (output.code === 0) registry[key] = output.stdout;
    } catch {
      // The key does not exist on this machine, which is a valid answer.
    }
  }

  return registry;
}

/**
 * Reads the host details once.
 *
 * @returns The host details, or `undefined` outside the desktop window.
 */
export function hostInfo(): Promise<HostInfo | undefined> {
  if (!isTauri()) return Promise.resolve(undefined);

  cached ??= (async () => {
    const name = nodePlatform(platform());
    const [home, registry] = await Promise.all([
      homeDir().catch(() => ''),
      name === 'win32' ? readRegistry() : Promise.resolve({}),
    ]);

    return { platform: name, home, registry };
  })();

  return cached;
}
