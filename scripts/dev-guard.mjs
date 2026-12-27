/**
 * Compatibility entry point for the dev guard.
 *
 * The implementation lives in `src/builders/utils/dev-guard.js` so the Node
 * CLI can import it without crossing the TypeScript `rootDir`.
 *
 * @module scripts/dev-guard
 */
export {
  DevGuardError,
  assertDevEnvironment,
  validateDevEnvironment,
} from '../src/builders/utils/dev-guard.js';
