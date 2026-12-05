import TinyDebugger from 'tiny-essentials/libs/tools/TinyDebugger';

/**
 * Console wrappers used by the CLI.
 *
 * `TinyDebugger` prints a banner on construction, which would corrupt the
 * machine-readable output of `--json`. It is disabled in that case so stdout
 * only carries the JSON payload.
 */
const quiet = process.argv.find((value) => value.trim() === '--json');

/**
 * @param {string} id
 * @returns {ReturnType<typeof TinyDebugger.prototype.toConsole>}
 */
function createLogger(id) {
  const logger = new TinyDebugger({
    logger: {},
    id: `[_main_class_${id}_reset_]`,
    debugMode: !quiet,
    useLogColors: true,
  });

  return logger.toConsole();
}

export const blogger = createLogger('build');
export const alogger = createLogger('app');
export const mlogger = createLogger('mod');
