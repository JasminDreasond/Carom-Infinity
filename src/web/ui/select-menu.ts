import type { Game } from '#api/Game.js';

import { t } from '#web/i18n/index.js';
import { showSelectableMenu } from '#web/ui/selectable-menu.js';
import { closeModal } from '#web/utils/modal.js';

/**
 * Opens the ship/ball chooser. Picking one opens its picker on top; the
 * picker's Back button returns to this chooser because the chooser stays
 * mounted underneath it.
 *
 * @param game Game whose profile is updated.
 * @returns The overlay element.
 */
export function showSelectKindMenu(game: Game): HTMLElement {
  const overlay = document.createElement('div');
  const panel = document.createElement('section');
  const title = document.createElement('h2');
  const text = document.createElement('p');
  const actions = document.createElement('div');
  const ship = document.createElement('button');
  const ball = document.createElement('button');
  const exit = document.createElement('button');
  let closing = false;

  overlay.className = 'select-kind';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'select-kind-title');

  panel.className = 'select-kind__panel';
  title.className = 'select-kind__title';
  title.id = 'select-kind-title';
  title.textContent = t('selectKind.title');
  text.className = 'select-kind__text';
  text.textContent = t('selectKind.text');

  ship.type = 'button';
  ship.className = 'select-kind__button';
  ship.textContent = t('selectKind.ship');
  ship.addEventListener('click', () => {
    void showSelectableMenu(game, 'ship');
  });

  ball.type = 'button';
  ball.className = 'select-kind__button';
  ball.textContent = t('selectKind.ball');
  ball.addEventListener('click', () => {
    void showSelectableMenu(game, 'ball');
  });

  exit.type = 'button';
  exit.className = 'select-kind__button select-kind__button--ghost';
  exit.textContent = t('selectKind.exit');
  exit.addEventListener('click', close);

  actions.className = 'select-kind__actions';
  actions.append(ship, ball, exit);
  panel.append(title, text, actions);
  overlay.append(panel);
  document.body.append(overlay);

  function close(): void {
    if (closing) return;
    closing = true;
    window.removeEventListener('keydown', onKeyDown);
    closeModal(overlay, () => overlay.remove());
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    if (document.querySelector('.selectable-menu') !== null) return;

    close();
  }

  window.addEventListener('keydown', onKeyDown);

  return overlay;
}
