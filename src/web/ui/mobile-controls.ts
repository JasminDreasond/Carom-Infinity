/**
 * Touch controls for the mobile layout.
 *
 * The mobile HUD is intentionally opt-in: gameplay is still under development,
 * so nothing is mounted as visible until `window.carom.mobile.show()` (or
 * `toggle()`) is called from the console.
 *
 * Every button and the virtual stick emit actions through
 * `gameInput.setVirtualAction()`, which is the same path used by keyboard,
 * gamepad and mouse input.
 *
 * @module web/ui/mobile-controls
 */

import { t } from '#web/i18n/index.js';
import { gameInput, type GameAction } from '#web/input/gamepad.js';

let root: HTMLDivElement | undefined;
let stick: HTMLDivElement | undefined;
let knob: HTMLDivElement | undefined;
let visible = false;
let movePointer: number | undefined;
let moveX = 0;
let moveY = 0;

/** Radius of the virtual stick in pixels. */
const STICK_RADIUS = 48;

/** Minimum movement before the stick emits `move`. */
const DEAD_ZONE = 0.18;

/**
 * Releases every action currently held by the touch controls.
 *
 * @returns Nothing.
 */
function releaseAll(): void {
  movePointer = undefined;
  moveX = 0;
  moveY = 0;

  if (knob !== undefined) knob.style.transform = 'translate3d(0, 0, 0)';

  gameInput.setVirtualAction('move', false, 0, 0);
  gameInput.releaseVirtualActions();
}

/**
 * Updates the virtual stick from a pointer event.
 *
 * @param event Pointer event to read.
 * @returns Nothing.
 */
function updateStick(event: PointerEvent): void {
  if (stick === undefined || knob === undefined) return;

  const rect = stick.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const rawX = event.clientX - centerX;
  const rawY = event.clientY - centerY;
  const length = Math.hypot(rawX, rawY);
  const scale = length > STICK_RADIUS ? STICK_RADIUS / length : 1;
  const x = (rawX * scale) / STICK_RADIUS;
  const y = (rawY * scale) / STICK_RADIUS;

  knob.style.transform = `translate3d(${x * STICK_RADIUS}px, ${y * STICK_RADIUS}px, 0)`;

  const magnitude = Math.hypot(x, y);

  if (magnitude < DEAD_ZONE) {
    moveX = 0;
    moveY = 0;
    gameInput.setVirtualAction('move', false, 0, 0);
    return;
  }

  moveX = x;
  moveY = y;
  gameInput.setVirtualAction('move', true, moveX, moveY);
}

/**
 * Binds one press-and-hold action button.
 *
 * @param button Button to bind.
 * @param action Action emitted while pressed.
 * @returns Nothing.
 */
function bindActionButton(button: HTMLButtonElement, action: GameAction): void {
  const release = (event: PointerEvent): void => {
    if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId);

    button.classList.remove('is-pressed');
    gameInput.setVirtualAction(action, false);
  };

  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    button.classList.add('is-pressed');
    gameInput.setVirtualAction(action, true);
  });
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', () => {
    button.classList.remove('is-pressed');
    gameInput.setVirtualAction(action, false);
  });
  button.addEventListener('contextmenu', (event) => event.preventDefault());
}

/**
 * Creates the mobile controls DOM once.
 *
 * @returns The root element.
 */
function createMobileControls(): HTMLDivElement {
  const element = document.createElement('div');
  const stickBase = document.createElement('div');
  const stickKnob = document.createElement('div');
  const stickLabel = document.createElement('span');
  const actions = document.createElement('div');

  element.className = 'mobile-controls';
  element.dataset.menuNavigation = 'ignore';
  element.setAttribute('aria-hidden', 'true');
  element.hidden = true;

  stickBase.className = 'mobile-controls__stick';
  stickKnob.className = 'mobile-controls__knob';
  stickLabel.className = 'mobile-controls__label';
  stickLabel.textContent = t('mobile.move');
  stickBase.append(stickKnob, stickLabel);
  stickKnob.tabIndex = -1;
  stickBase.tabIndex = -1;

  stickBase.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    movePointer = event.pointerId;
    stickBase.setPointerCapture(event.pointerId);
    updateStick(event);
  });
  stickBase.addEventListener('pointermove', (event) => {
    if (event.pointerId === movePointer) updateStick(event);
  });
  const endStick = (event: PointerEvent): void => {
    if (event.pointerId !== movePointer) return;

    if (stickBase.hasPointerCapture(event.pointerId)) {
      stickBase.releasePointerCapture(event.pointerId);
    }

    movePointer = undefined;
    moveX = 0;
    moveY = 0;
    stickKnob.style.transform = 'translate3d(0, 0, 0)';
    gameInput.setVirtualAction('move', false, 0, 0);
  };
  stickBase.addEventListener('pointerup', endStick);
  stickBase.addEventListener('pointercancel', endStick);
  stickBase.addEventListener('contextmenu', (event) => event.preventDefault());

  actions.className = 'mobile-controls__actions';
  for (const [action, label] of [
    ['rotate', t('mobile.rotate')],
    ['pull', t('mobile.pull')],
    ['shoot', t('mobile.shoot')],
  ] as const) {
    const button = document.createElement('button');

    button.type = 'button';
    button.className = `mobile-controls__button mobile-controls__button--${action}`;
    button.textContent = label;
    button.tabIndex = -1;
    bindActionButton(button, action);
    actions.append(button);
  }

  element.append(stickBase, actions);
  document.body.append(element);
  return element;
}

/**
 * Shows the mobile controls.
 *
 * @returns Nothing.
 */
export function showMobileControls(): void {
  root ??= createMobileControls();
  root.hidden = false;
  root.setAttribute('aria-hidden', 'false');
  visible = true;
}

/**
 * Hides the mobile controls and releases held inputs.
 *
 * @returns Nothing.
 */
export function hideMobileControls(): void {
  releaseAll();

  if (root !== undefined) {
    root.hidden = true;
    root.setAttribute('aria-hidden', 'true');
  }

  visible = false;
}

/**
 * Toggles the mobile controls.
 *
 * @returns `true` when they are visible after toggling.
 */
export function toggleMobileControls(): boolean {
  if (visible) hideMobileControls();
  else showMobileControls();

  return visible;
}

/**
 * Whether the mobile controls are visible.
 *
 * @returns `true` while the touch HUD is mounted.
 */
export function isMobileControlsVisible(): boolean {
  return visible;
}

/**
 * Mounts the mobile controls hidden.
 *
 * @returns Nothing.
 */
export function mountMobileControls(): void {
  if (root === undefined) root = createMobileControls();
}
