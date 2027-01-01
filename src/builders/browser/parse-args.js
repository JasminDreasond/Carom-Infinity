/**
 * The subset of `node:util` `parseArgs` the CLI uses.
 *
 * The `util` polyfill shipped for the browser is Node 12-era and has no
 * `parseArgs`, so the CLI parser could not run in the window. The contract
 * lives in `src/builders/cli.js`: string/boolean options, short aliases,
 * defaults, `--name=value`, `--name value`, `--` and optional positionals.
 *
 * @module builders/browser/parse-args
 */

/**
 * Thrown when the command line is invalid.
 *
 * @param {string} code Error code, matching `node:util`.
 * @param {string} message Human readable message.
 * @returns {Error} The error.
 */
function parseError(code, message) {
  const error = /** @type {NodeJS.ErrnoException} */ (new Error(message));

  error.code = code;

  return error;
}

/**
 * @typedef {object} OptionConfig
 * @property {'string' | 'boolean'} type Value kind.
 * @property {string} [short] Single-letter alias.
 * @property {unknown} [default] Default value.
 * @property {boolean} [multiple] Collect repeated string options into an array.
 */

/**
 * Finds the option descriptor for a long name.
 *
 * @param {Record<string, OptionConfig>} options Option table.
 * @param {string} name Option name, without dashes.
 * @returns {{ name: string, config: OptionConfig } | undefined} The option, if known.
 */
function findLong(options, name) {
  return Object.prototype.hasOwnProperty.call(options, name)
    ? { name, config: options[name] }
    : undefined;
}

/**
 * Finds the option descriptor for a short name.
 *
 * @param {Record<string, OptionConfig>} options Option table.
 * @param {string} short Short name, without the dash.
 * @returns {{ name: string, config: OptionConfig } | undefined} The option, if known.
 */
function findShort(options, short) {
  for (const [name, config] of Object.entries(options)) {
    if (config.short === short) return { name, config };
  }

  return undefined;
}

/**
 * Parses command line arguments.
 *
 * @param {object} config Parser configuration.
 * @param {string[]} config.args Arguments to parse.
 * @param {Record<string, OptionConfig>} [config.options] Option table.
 * @param {boolean} [config.allowPositionals] Whether positional arguments are accepted.
 * @param {boolean} [config.strict] Reject unknown options and positionals.
 * @returns {{ values: Record<string, unknown>, positionals: string[] }} The parsed arguments.
 */
export function parseArgs({ args, options = {}, allowPositionals = false, strict = true }) {
  /** @type {Record<string, unknown>} */
  const values = {};
  /** @type {string[]} */
  const positionals = [];

  for (const [name, config] of Object.entries(options)) {
    if (config.multiple === true) values[name] = [];
    else if (Object.prototype.hasOwnProperty.call(config, 'default')) values[name] = config.default;
  }

  /**
   * Stores a value, rejecting `--flag=value` on booleans the same way Node does.
   *
   * @param {{ name: string, config: OptionConfig }} option Option being set.
   * @param {string | true} raw Value, or `true` for a bare flag.
   * @returns void
   */
  const assign = (option, raw) => {
    if (option.config.type === 'boolean') {
      if (raw !== true) {
        throw parseError(
          'ERR_PARSE_ARGS_INVALID_OPTION_VALUE',
          `Option '--${option.name}' does not take an argument.`,
        );
      }

      values[option.name] = true;
      return;
    }

    if (raw === true) {
      throw parseError(
        'ERR_PARSE_ARGS_INVALID_OPTION_VALUE',
        `Option '--${option.name} <value>' argument missing.`,
      );
    }

    if (option.config.multiple === true) {
      const current = values[option.name];
      const list = /** @type {unknown[]} */ (Array.isArray(current) ? current : []);

      list.push(raw);
      values[option.name] = list;
      return;
    }

    values[option.name] = raw;
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === '--') {
      const rest = args.slice(index + 1);

      if (rest.length > 0 && !allowPositionals) {
        if (strict) {
          throw parseError(
            'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL',
            `Unexpected argument '${rest[0]}'.`,
          );
        }
      }

      positionals.push(...rest);
      break;
    }

    if (arg.startsWith('--')) {
      const body = arg.slice(2);
      const equals = body.indexOf('=');
      const name = equals === -1 ? body : body.slice(0, equals);
      const inline = equals === -1 ? undefined : body.slice(equals + 1);
      const option = findLong(options, name);

      if (option === undefined) {
        if (!strict) continue;

        throw parseError('ERR_PARSE_ARGS_UNKNOWN_OPTION', `Unknown option '--${name}'.`);
      }

      if (option.config.type === 'string' && inline === undefined) {
        const next = args[index + 1];

        if (next === undefined) {
          throw parseError(
            'ERR_PARSE_ARGS_INVALID_OPTION_VALUE',
            `Option '--${name} <value>' argument missing.`,
          );
        }

        assign(option, next);
        index += 1;
        continue;
      }

      assign(option, inline === undefined ? true : inline);
      continue;
    }

    if (arg.startsWith('-') && arg.length > 1) {
      const body = arg.slice(1);
      const equals = body.indexOf('=');
      const short = equals === -1 ? body : body.slice(0, equals);
      const inline = equals === -1 ? undefined : body.slice(equals + 1);
      const option = findShort(options, short);

      if (option === undefined) {
        if (!strict) continue;

        throw parseError('ERR_PARSE_ARGS_UNKNOWN_OPTION', `Unknown option '-${short}'.`);
      }

      if (option.config.type === 'string' && inline === undefined) {
        const next = args[index + 1];

        if (next === undefined) {
          throw parseError(
            'ERR_PARSE_ARGS_INVALID_OPTION_VALUE',
            `Option '-${short} <value>' argument missing.`,
          );
        }

        assign(option, next);
        index += 1;
        continue;
      }

      assign(option, inline === undefined ? true : inline);
      continue;
    }

    if (!allowPositionals && strict) {
      throw parseError('ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL', `Unexpected argument '${arg}'.`);
    }

    positionals.push(arg);
  }

  return { values, positionals };
}
