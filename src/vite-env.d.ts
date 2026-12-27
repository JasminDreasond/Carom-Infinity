/// <reference types="vite/client" />

/** `true` when this build carries the test hooks (`window.carom`). */
declare const __TEST_API__: boolean;

/**
 * `catalog_url` from `ricochet.config.json`, or an empty string.
 *
 * Injected by `vite.config.ts`, so the client opens the same level server the
 * CLI talks to without a second place to configure it.
 */
declare const __CATALOG_URL__: string;

/**
 * Whether the browser tab may build `r-dump.dat` from a game folder.
 *
 * Off by default; enable it with `"browser_build": true` in
 * `ricochet.config.json`.
 */
declare const __BROWSER_BUILD__: boolean;

/** `version` of `package.json`, injected by `vite.config.ts`. */
declare const __APP_VERSION__: string;
