/**
 * Gameplay input, powered by `TinyGamepad`.
 *
 * The dump describes how the ship is controlled in `ShipControlMethod`
 * documents (`ShipControlStyleSheets/*.ShipControlMethod.txt`). This module
 * turns those documents into `TinyGamepad` mappings, so the Control Options
 * screen, the saved `controlScheme` setting and the input layer all speak the
 * same language.
 *
 * @module web/input/gamepad
 */

import TinyGamepad from 'tiny-essentials/libs/game/TinyGamepad.js';

import type { Game } from '#api/Game.js';

import { t } from '#web/i18n/index.js';
import { logLoad } from '#web/utils/log.js';
import { settings } from '#web/utils/settings.js';

/** One logical action the game can bind to physical inputs. */
export type GameAction = 'shoot' | 'rotate' | 'pull' | 'move' | 'pointer' | (string & {});

/** Phase of a gameplay action. */
export type GameActionPhase = 'start' | 'end';

/** Payload delivered to {@link GameInput.onAction} listeners. */
export interface GameActionEvent {
  /** Logical action that changed. */
  readonly action: GameAction;
  /** Whether the action started or ended. */
  readonly phase: GameActionPhase;
  /** Optional analog value (for example joystick X). */
  readonly value?: number;
  /** Optional secondary analog value (for example joystick Y). */
  readonly value2?: number;
}

/** Relative pointer movement delivered to {@link GameInput.onPointerMove} listeners. */
export interface GamePointerMovement {
  /** Horizontal movement reported by `TinyGamepad` (`MouseMove`). */
  readonly x: number;
  /** Vertical movement reported by `TinyGamepad` (`MouseMove`). */
  readonly y: number;
}

/** Listener for gameplay actions. */
export type GameActionHandler = (event: GameActionEvent) => void;

/** Listener for relative pointer movement. */
export type GamePointerHandler = (movement: GamePointerMovement) => void;

/** Raw physical input event, before it is mapped to a gameplay action. */
export interface GameRawInputEvent {
  /** Physical input identifier (`ArrowDown`, `Button0`, `Mouse0`, …). */
  readonly key: string;
  /** Whether the input was pressed or released. */
  readonly phase: 'start' | 'end';
}

/** Listener for raw physical input events. */
export type GameRawInputHandler = (event: GameRawInputEvent) => void;

/** One control entry of a `ShipControlMethod` document. */
export interface ParsedControl {
  /** Logical action the control maps to. */
  readonly action: GameAction;
  /** Original `__class__` of the dump entry. */
  readonly className: string;
  /** Raw `Which Button` value, when the module has one. */
  readonly button?: string;
  /** Physical inputs the control was translated to. */
  readonly inputs: readonly string[];
  /** Human-readable summary for the Control Options screen. */
  readonly label: string;
  /** Original dump node, kept for callers that need an unmodelled field. */
  readonly raw: Record<string, unknown>;
}

/** One `ShipControlMethod` document ready to be applied. */
export interface ControlScheme {
  /** Document key inside the `shipControls` manifest. */
  readonly key: string;
  /** Description shown in Control Options. */
  readonly description: string;
  /** Controls in dump order. */
  readonly controls: readonly ParsedControl[];
}

/** Valid `TinyGamepad` input modes. */
export const GAMEPAD_INPUT_MODES = ['both', 'keyboard-only', 'gamepad-only'] as const;

/** One `TinyGamepad` input mode. */
export type GameInputMode = (typeof GAMEPAD_INPUT_MODES)[number];

/** Devices that can own a gameplay binding. */
export const GAMEPAD_DEVICES = ['keyboard', 'gamepad', 'mouse'] as const;

/** One device that can trigger a gameplay action. */
export type GameInputDevice = (typeof GAMEPAD_DEVICES)[number];

/** Inputs bound to one action, split by device. */
export interface ActionBinding {
  /** Keyboard codes (`KeyW`, `Space`, …). */
  keyboard: string[];
  /** Gamepad buttons or axes (`Button0`, `Axis0`, …). */
  gamepad: string[];
  /** Mouse buttons (`Mouse0`–`Mouse2`). */
  mouse: string[];
}

/** Every action and its per-device bindings. */
export type GameBindings = Record<string, ActionBinding>;

/** Built-in actions always shown by Control Options. */
export const GAMEPAD_ACTIONS = ['shoot', 'rotate', 'pull', 'move', 'pointer'] as const;

/** Runtime options applied to the live `TinyGamepad` instance. */
export interface GameInputConfig {
  /** Keyboard/gamepad combination accepted by the input layer. */
  readonly inputMode: GameInputMode;
  /** Whether mouse buttons and movement are listened to. */
  readonly allowMouse: boolean;
  /** Analog dead zone, from `0` to `1`. */
  readonly deadZone: number;
  /** Analog axis activation threshold, from `0` to `1`. */
  readonly axisActiveSensitivity: number;
  /** Milliseconds allowed between combo inputs. */
  readonly timeoutComboKeys: number;
  /** Optional gamepad ID filter. */
  readonly expectedId: string;
  /** Gamepad IDs ignored by the input layer. */
  readonly ignoreIds: readonly string[];
  /** Mouse button mapped to `shoot`; empty disables it. */
  readonly mouseShoot: string;
  /** Mouse button mapped to `pull`; empty disables it. */
  readonly mousePull: string;
  /** Raw JSON overrides for the binding editor. */
  readonly bindings: string;
}

/** Keyboard fallback for the left/right module, which has no button. */
const MOVE_INPUTS = ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'] as const;

/**
 * Mouse bindings that are always merged with the dump controls.
 *
 * `TinyGamepad` only reports `Mouse0`/`Mouse1`/`Mouse2`/`MouseMove` when
 * `allowMouse` is on; keeping the defaults here makes the mouse part of the
 * same action map as the keyboard and the gamepad.
 */
export const DEFAULT_MOUSE_BINDINGS: Readonly<Record<string, readonly string[]>> = {
  shoot: ['Mouse0'],
  pull: ['Mouse2'],
  pointer: ['MouseMove'],
};

/** Dump button names mapped to the standard gamepad button indices. */
const DUMP_BUTTONS: Readonly<Record<string, string>> = {
  'button a': 'Button0',
  'button b': 'Button1',
  'button x': 'Button2',
  'button y': 'Button3',
  'left bumper': 'Button4',
  'right bumper': 'Button5',
  'analog lefttrigger': 'Button6',
  'analog righttrigger': 'Button7',
  'button back': 'Button8',
  'button start': 'Button9',
  'left thumb': 'Button10',
  'right thumb': 'Button11',
  'd-pad up': 'Button12',
  'd-pad down': 'Button13',
  'd-pad left': 'Button14',
  'd-pad right': 'Button15',
  'mouse left': 'Mouse0',
  'left click': 'Mouse0',
  'mouse middle': 'Mouse1',
  'middle click': 'Mouse1',
  'mouse right': 'Mouse2',
  'right click': 'Mouse2',
  'mouse move': 'MouseMove',
  'mouse movement': 'MouseMove',
};

/**
 * Translates a dump button name to a `TinyGamepad` input identifier.
 *
 * @param button `Which Button` value from a ship control document.
 * @returns The physical input, or `undefined` when the module has no button.
 */
export function mapDumpButton(button: string | undefined): string | undefined {
  if (typeof button !== 'string') return undefined;

  const value = button.trim();

  if (value.length === 0) return undefined;
  if (/^(Button|Axis)\d+$/.test(value)) return value;
  if (/^Mouse([0-2]|Move)$/.test(value)) return value;

  return DUMP_BUTTONS[value.toLowerCase()];
}

/**
 * Translates one dump control into a logical action.
 *
 * @param control Raw control entry.
 * @returns The action name.
 */
function actionOf(control: Record<string, unknown>): GameAction {
  switch (control.__class__) {
    case 'CShootButtonModule':
      return 'shoot';
    case 'CRotateAllBallsInDirectionModule':
      return 'rotate';
    case 'CPullAllBallsInDirectionModule':
      return 'pull';
    case 'CSimpleLeftRightModule':
      return 'move';
    default:
      return String(control.__class__ ?? 'control')
        .replace(/^C/, '')
        .replace(/Module$/, '')
        .toLowerCase();
  }
}

/**
 * Formats one control module for the Control Options screen.
 *
 * @param control Parsed control module.
 * @returns A human readable line.
 */
export function describeControl(control: Record<string, unknown>): string {
  const button = typeof control['Which Button'] === 'string' ? control['Which Button'] : '';

  const suffix = button.length > 0 ? ` — ${button}` : '';

  switch (control.__class__) {
    case 'CShootButtonModule':
      return `${t('input.shoot')}${suffix}`;
    case 'CRotateAllBallsInDirectionModule':
      return `${t('input.rotate')}${suffix}`;
    case 'CPullAllBallsInDirectionModule':
      return `${t('input.pull')}${suffix}`;
    case 'CSimpleLeftRightModule':
      return t('input.move');
    default:
      return `${String(control.__class__ ?? t('input.control')).replace(/^C/, '')}${suffix}`;
  }
}

/**
 * Parses one `ShipControlMethod` document.
 *
 * @param key Document key inside the manifest.
 * @param document Raw document as the API returns it.
 * @returns The parsed scheme.
 */
export function parseControlScheme(key: string, document: unknown): ControlScheme {
  const data = ((document as { data?: Record<string, unknown> } | null)?.data ??
    document ??
    {}) as Record<string, unknown>;
  const rawList = (data?.['Controls List'] as { Controls?: unknown } | undefined)?.Controls;
  const list = (Array.isArray(rawList) ? rawList : rawList === undefined ? [] : [rawList]).filter(
    (entry: unknown): entry is Record<string, unknown> =>
      entry !== null && typeof entry === 'object',
  );
  const controls = list.map((raw) => {
    const button = typeof raw['Which Button'] === 'string' ? raw['Which Button'] : undefined;
    const action = actionOf(raw);
    const mapped = mapDumpButton(button);
    const inputs = mapped !== undefined ? [mapped] : action === 'move' ? [...MOVE_INPUTS] : [];

    return {
      action,
      className: String(raw.__class__ ?? 'Control'),
      ...(button === undefined ? {} : { button }),
      inputs,
      label: describeControl(raw),
      raw,
    } satisfies ParsedControl;
  });

  return {
    key,
    description: String(data?.Description ?? key),
    controls,
  };
}

/**
 * Reads every ship control scheme in the dump.
 *
 * @param game Game whose `shipControls` manifest is read.
 * @returns The schemes, in manifest order.
 */
export async function readControlSchemes(game: Game): Promise<ControlScheme[]> {
  const documents = await game.documents('shipControls');

  return [...documents.entries()].map(([key, document]) => parseControlScheme(key, document));
}

/**
 * Reads the TinyGamepad configuration from the shared settings store.
 *
 * @returns The normalized configuration.
 */
function readConfig(): GameInputConfig {
  const mode = String(settings.get('gamepadInputMode') ?? 'both');

  return {
    inputMode: (GAMEPAD_INPUT_MODES as readonly string[]).includes(mode)
      ? (mode as GameInputMode)
      : 'both',
    allowMouse: Boolean(settings.get('gamepadAllowMouse')),
    deadZone: Number(settings.get('gamepadDeadZone')),
    axisActiveSensitivity: Number(settings.get('gamepadAxisSensitivity')),
    timeoutComboKeys: Number(settings.get('gamepadTimeoutComboKeys')),
    expectedId: String(settings.get('gamepadExpectedId') ?? '').trim(),
    ignoreIds: String(settings.get('gamepadIgnoreIds') ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id.length > 0),
    mouseShoot: String(settings.get('gamepadMouseShoot') ?? ''),
    mousePull: String(settings.get('gamepadMousePull') ?? ''),
    bindings: String(settings.get('gamepadBindings') ?? ''),
  };
}

/**
 * Parses the saved binding overrides.
 *
 * @param raw Raw JSON string from settings.
 * @returns Parsed overrides, or an empty object.
 */
function parseBindings(
  raw: string,
): Partial<Record<string, Partial<Record<GameInputDevice, string[]>>>> {
  if (raw.trim().length === 0) return {};

  try {
    const parsed = JSON.parse(raw) as unknown;

    return parsed !== null && typeof parsed === 'object'
      ? (parsed as Partial<Record<string, Partial<Record<GameInputDevice, string[]>>>>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Classifies a physical input into the device that owns it.
 *
 * @param input Physical input identifier.
 * @returns The device.
 */
function deviceOf(input: string): GameInputDevice {
  if (input.startsWith('Mouse')) return 'mouse';
  if (input.startsWith('Button') || input.startsWith('Axis')) return 'gamepad';

  return 'keyboard';
}

/**
 * Owns the live `TinyGamepad` instance and the active control scheme.
 */
export class GameInput {
  private gamepad: TinyGamepad | undefined;
  private current: ControlScheme | undefined;
  private game: Game | undefined;
  private config: GameInputConfig = readConfig();
  private configSnapshot = JSON.stringify(this.config);
  private readonly actionHandlers = new Set<GameActionHandler>();
  private readonly pointerHandlers = new Set<GamePointerHandler>();
  private readonly rawInputHandlers = new Set<GameRawInputHandler>();
  private readonly virtualActions = new Set<string>();

  constructor() {
    settings.subscribe(() => {
      this.syncConfig();
    });
  }

  /**
   * The options currently applied to `TinyGamepad`.
   *
   * @returns A copy of the configuration.
   */
  get configuration(): Readonly<GameInputConfig> {
    return this.config;
  }

  /**
   * Every action and its per-device bindings.
   *
   * @returns A copy of the active bindings.
   */
  get actionBindings(): GameBindings {
    return this.resolveBindings(this.current);
  }

  /**
   * Every action and the physical inputs currently mapped to it.
   *
   * @returns A copy of the active bindings.
   */
  get bindings(): Readonly<Record<string, readonly string[]>> {
    const result: Record<string, string[]> = {};

    for (const [action, devices] of Object.entries(this.actionBindings)) {
      result[action] = [...new Set([...devices.keyboard, ...devices.gamepad, ...devices.mouse])];
    }

    return result;
  }

  /**
   * The active control scheme, when one was loaded.
   *
   * @returns The scheme or `undefined`.
   */
  get scheme(): ControlScheme | undefined {
    return this.current;
  }

  /**
   * The underlying gamepad instance, created on first use.
   *
   * @returns The gamepad.
   */
  get instance(): TinyGamepad {
    if (this.gamepad === undefined) {
      this.gamepad = new TinyGamepad({
        inputMode: this.config.inputMode,
        deadZone: this.config.deadZone,
        axisActiveSensitivity: this.config.axisActiveSensitivity,
        timeoutComboKeys: this.config.timeoutComboKeys,
        expectedId: this.config.expectedId.length > 0 ? this.config.expectedId : null,
        ignoreIds: [...this.config.ignoreIds],
        allowMouse: this.config.allowMouse,
        elementBase: window,
      });

      this.gamepad.onMappedInputStart(({ logicalName }) => {
        this.emitAction({ action: logicalName, phase: 'start' });
      });
      this.gamepad.onMappedInputEnd(({ logicalName }) => {
        this.emitAction({ action: logicalName, phase: 'end' });
      });
      this.gamepad.onInputMove('pointer', (payload) => {
        const movement: GamePointerMovement = { x: payload.value, y: payload.value2 };

        for (const handler of this.pointerHandlers) handler(movement);
      });
      this.gamepad.onMappedKeyStart((payload) => {
        const { key } = payload as unknown as { key: string };

        this.emitRawInput({ key, phase: 'start' });
      });
      this.gamepad.onMappedKeyEnd((payload) => {
        const { key } = payload as unknown as { key: string };

        this.emitRawInput({ key, phase: 'end' });
      });
    }

    return this.gamepad;
  }

  /**
   * Rebuilds the gamepad when a `gamepad*` setting changes.
   *
   * @returns Nothing.
   */
  private syncConfig(): void {
    const next = readConfig();
    const snapshot = JSON.stringify(next);

    if (snapshot === this.configSnapshot) return;

    const scheme = this.current;

    this.config = next;
    this.configSnapshot = snapshot;
    this.resetInstance();

    if (scheme !== undefined) this.apply(scheme);
  }

  /**
   * Destroys the live `TinyGamepad` without dropping listeners or the scheme.
   *
   * @returns Nothing.
   */
  private resetInstance(): void {
    this.gamepad?.destroy();
    this.gamepad = undefined;
  }

  /**
   * Resolves every action to the inputs it should listen to, split by device.
   *
   * @param scheme Active control scheme, when one is loaded.
   * @returns The resolved bindings.
   */
  private resolveBindings(scheme: ControlScheme | undefined): GameBindings {
    const bindings: GameBindings = {};
    const ensure = (action: string): ActionBinding => {
      bindings[action] ??= { keyboard: [], gamepad: [], mouse: [] };

      return bindings[action];
    };
    const add = (action: string, device: GameInputDevice, physical: readonly string[]): void => {
      const target = ensure(action)[device];

      for (const input of physical) {
        if (input.length > 0 && !target.includes(input)) target.push(input);
      }
    };

    for (const action of GAMEPAD_ACTIONS) ensure(action);

    add('shoot', 'keyboard', ['Space']);
    add('rotate', 'keyboard', ['KeyQ', 'KeyE']);
    add('pull', 'keyboard', ['ShiftLeft']);
    add('move', 'keyboard', ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD']);
    add('move', 'gamepad', ['Button14', 'Button15']);
    add('shoot', 'mouse', this.config.mouseShoot ? [this.config.mouseShoot] : []);
    add('pull', 'mouse', this.config.mousePull ? [this.config.mousePull] : []);
    add('pointer', 'mouse', ['MouseMove']);

    for (const control of scheme?.controls ?? []) {
      for (const input of control.inputs) {
        add(control.action, deviceOf(input), [input]);
      }
    }

    const overrides = parseBindings(this.config.bindings);

    for (const [action, devices] of Object.entries(overrides)) {
      const target = ensure(action);

      for (const device of GAMEPAD_DEVICES) {
        if (Array.isArray(devices?.[device])) {
          target[device] = [...new Set(devices[device] ?? [])];
        }
      }
    }

    return bindings;
  }

  /**
   * Resolves every action to the physical inputs it should listen to.
   *
   * @param scheme Active control scheme, when one is loaded.
   * @returns Action-to-inputs map.
   */
  private resolveInputs(scheme: ControlScheme | undefined): Map<string, string[]> {
    const inputs = new Map<string, string[]>();

    for (const [action, devices] of Object.entries(this.resolveBindings(scheme))) {
      const physical = [...new Set([...devices.keyboard, ...devices.gamepad, ...devices.mouse])];

      if (physical.length > 0) inputs.set(action, physical);
    }

    return inputs;
  }

  /**
   * Persists a full binding map.
   *
   * @param bindings New bindings.
   * @returns Nothing.
   */
  private persistBindings(bindings: GameBindings): void {
    settings.set('gamepadBindings', JSON.stringify(bindings));
  }

  /**
   * Adds one physical input to an action.
   *
   * @param action Action to change.
   * @param device Device that owns the input.
   * @param input Physical input identifier.
   * @returns Nothing.
   */
  addBinding(action: string, device: GameInputDevice, input: string): void {
    const bindings = this.actionBindings;
    const list = bindings[action]?.[device] ?? [];

    if (!list.includes(input)) list.push(input);
    bindings[action] = {
      ...(bindings[action] ?? { keyboard: [], gamepad: [], mouse: [] }),
      [device]: list,
    };
    this.persistBindings(bindings);
  }

  /**
   * Removes one physical input from an action.
   *
   * @param action Action to change.
   * @param device Device that owns the input.
   * @param input Physical input identifier.
   * @returns Nothing.
   */
  removeBinding(action: string, device: GameInputDevice, input: string): void {
    const bindings = this.actionBindings;
    const current = bindings[action]?.[device];

    if (current === undefined) return;
    bindings[action] = {
      ...(bindings[action] ?? { keyboard: [], gamepad: [], mouse: [] }),
      [device]: current.filter((candidate) => candidate !== input),
    };
    this.persistBindings(bindings);
  }

  /**
   * Clears every custom binding override.
   *
   * @returns Nothing.
   */
  resetBindings(): void {
    settings.set('gamepadBindings', '');
  }

  /**
   * Captures the next input of one device, for the Control Options editor.
   *
   * @param device Device to capture.
   * @param timeout Maximum wait in milliseconds.
   * @returns The captured input, or `undefined` on timeout/Escape.
   */
  async captureBinding(device: GameInputDevice, timeout = 8000): Promise<string | undefined> {
    const gamepad = this.instance;
    const deadline = performance.now() + timeout;
    let attempt = 0;

    while (performance.now() < deadline) {
      const eventName = `CaromCapture${Date.now()}_${attempt++}`;
      const result = await gamepad.awaitInputMapping({
        timeout: Math.max(1, deadline - performance.now()),
        eventName,
      });

      gamepad.unmapInput(eventName);

      if (result.key === null || result.source === null) return undefined;
      if (result.key === 'Escape') return undefined;

      const matches =
        (device === 'keyboard' && result.source === 'keyboard') ||
        (device === 'gamepad' &&
          (result.source === 'gamepad-button' || result.source === 'gamepad-analog')) ||
        (device === 'mouse' && result.source === 'mouse');

      if (matches) return result.key;
    }

    return undefined;
  }

  /**
   * Subscribes to gameplay action start/end events.
   *
   * This is the single entry point for keyboard, gamepad and mouse actions.
   *
   * @param handler Callback invoked with the logical action and phase.
   * @returns Function that removes the listener.
   */
  onAction(handler: GameActionHandler): () => void {
    this.actionHandlers.add(handler);

    return () => {
      this.actionHandlers.delete(handler);
    };
  }

  /**
   * Subscribes to relative pointer movement.
   *
   * @param handler Callback invoked with the movement reported by `TinyGamepad`.
   * @returns Function that removes the listener.
   */
  onPointerMove(handler: GamePointerHandler): () => void {
    this.pointerHandlers.add(handler);

    return () => {
      this.pointerHandlers.delete(handler);
    };
  }

  /**
   * Subscribes to raw physical inputs, before gameplay mapping.
   *
   * Menu navigation uses this so keyboard and gamepad can drive every screen.
   *
   * @param handler Callback invoked for every physical input.
   * @returns Function that removes the listener.
   */
  onRawInput(handler: GameRawInputHandler): () => void {
    this.rawInputHandlers.add(handler);

    return () => {
      this.rawInputHandlers.delete(handler);
    };
  }

  /**
   * Dispatches one raw physical input to every listener.
   *
   * @param event Raw input event.
   * @returns Nothing.
   */
  private emitRawInput(event: GameRawInputEvent): void {
    for (const handler of this.rawInputHandlers) handler(event);
  }

  /**
   * Dispatches one action to every listener.
   *
   * @param event Action and phase.
   * @returns Nothing.
   */
  private emitAction(event: GameActionEvent): void {
    for (const handler of this.actionHandlers) handler(event);
  }

  /**
   * Injects a virtual gameplay action, used by the mobile touch controls.
   *
   * The event follows the same `onAction()` path as keyboard, gamepad and
   * mouse, so game code never needs to know the input came from a touch
   * screen.
   *
   * @param action Logical action to press or release.
   * @param active Whether the action is active.
   * @param value Optional analog value.
   * @param value2 Optional secondary analog value.
   * @returns Nothing.
   */
  setVirtualAction(action: GameAction, active: boolean, value?: number, value2?: number): void {
    if (active) {
      this.virtualActions.add(action);
    } else {
      if (!this.virtualActions.has(action)) return;
      this.virtualActions.delete(action);
    }

    this.emitAction({
      action,
      phase: active ? 'start' : 'end',
      ...(value === undefined ? {} : { value }),
      ...(value2 === undefined ? {} : { value2 }),
    });
  }

  /**
   * Releases every virtual action currently held by the mobile controls.
   *
   * @returns Nothing.
   */
  releaseVirtualActions(): void {
    for (const action of [...this.virtualActions]) {
      this.setVirtualAction(action, false);
    }
  }

  /**
   * Loads the selected scheme, or the first one when none is saved.
   *
   * @param game Game whose `shipControls` manifest is read.
   * @param schemeKey Optional scheme key overriding the saved setting.
   * @returns The applied scheme, if the dump has one.
   */
  async load(game: Game, schemeKey?: string): Promise<ControlScheme | undefined> {
    this.game = game;

    const schemes = await readControlSchemes(game);

    if (schemes.length === 0) {
      this.current = undefined;
      return undefined;
    }

    const wanted = schemeKey ?? settings.get('controlScheme');
    const scheme = schemes.find((candidate) => candidate.key === wanted) ?? schemes[0];

    return this.apply(scheme);
  }

  /**
   * Applies one scheme to the gamepad.
   *
   * @param scheme Scheme to apply.
   * @returns The same scheme.
   */
  apply(scheme: ControlScheme): ControlScheme {
    const gamepad = this.instance;
    const inputs = this.resolveInputs(scheme);

    gamepad.clearMapInputs();
    for (const [action, physical] of inputs) {
      gamepad.mapInput(action, physical.length === 1 ? physical[0] : physical);
    }

    this.current = scheme;
    logLoad(`gamepad: ${scheme.key} (${scheme.controls.length} control(s))`);

    return scheme;
  }

  /**
   * Applies a scheme by key.
   *
   * @param key Document key of the scheme.
   * @returns The applied scheme, or `undefined` when there is no game loaded.
   */
  async setScheme(key: string): Promise<ControlScheme | undefined> {
    if (this.game === undefined) return undefined;

    return this.load(this.game, key);
  }

  /**
   * Stops listening for input.
   *
   * @returns Nothing.
   */
  destroy(): void {
    this.resetInstance();
    this.current = undefined;
    this.game = undefined;
    this.actionHandlers.clear();
    this.pointerHandlers.clear();
    this.rawInputHandlers.clear();
    this.virtualActions.clear();
  }
}

/** The client's single gamepad manager. */
export const gameInput = new GameInput();
