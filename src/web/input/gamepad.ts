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
export function describeControl(control: Record<string, any>): string {
  const button = typeof control['Which Button'] === 'string' ? control['Which Button'] : '';

  switch (control.__class__) {
    case 'CShootButtonModule':
      return `Shoot${button.length > 0 ? ` — ${button}` : ''}`;
    case 'CRotateAllBallsInDirectionModule':
      return `Rotate ball${button.length > 0 ? ` — ${button}` : ''}`;
    case 'CPullAllBallsInDirectionModule':
      return `Pull ball${button.length > 0 ? ` — ${button}` : ''}`;
    case 'CSimpleLeftRightModule':
      return 'Move left / right';
    default:
      return `${String(control.__class__ ?? 'Control').replace(/^C/, '')}${button.length > 0 ? ` — ${button}` : ''}`;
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
    {}) as Record<string, any>;
  const rawList = data?.['Controls List']?.Controls;
  const list = (Array.isArray(rawList) ? rawList : rawList === undefined ? [] : [rawList]).filter(
    (entry: unknown): entry is Record<string, any> => entry !== null && typeof entry === 'object',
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
 * Owns the live `TinyGamepad` instance and the active control scheme.
 */
export class GameInput {
  private gamepad: TinyGamepad | undefined;
  private current: ControlScheme | undefined;
  private game: Game | undefined;
  private readonly actionHandlers = new Set<GameActionHandler>();
  private readonly pointerHandlers = new Set<GamePointerHandler>();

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
        inputMode: 'both',
        deadZone: 0.15,
        allowMouse: true,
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
    }

    return this.gamepad;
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
   * Dispatches one action to every listener.
   *
   * @param event Action and phase.
   * @returns Nothing.
   */
  private emitAction(event: GameActionEvent): void {
    for (const handler of this.actionHandlers) handler(event);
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
    const inputs = new Map<string, string[]>();

    for (const [action, physical] of Object.entries(DEFAULT_MOUSE_BINDINGS)) {
      inputs.set(action, [...physical]);
    }

    for (const control of scheme.controls) {
      if (control.inputs.length === 0) continue;

      const current = inputs.get(control.action) ?? [];

      for (const input of control.inputs) {
        if (!current.includes(input)) current.push(input);
      }
      inputs.set(control.action, current);
    }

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
    this.gamepad?.destroy();
    this.gamepad = undefined;
    this.current = undefined;
    this.game = undefined;
    this.actionHandlers.clear();
    this.pointerHandlers.clear();
  }
}

/** The client's single gamepad manager. */
export const gameInput = new GameInput();
