/**
 * The "Resume Game" question shown when a level set has a suspended game.
 *
 * @module web/ui/resume-game
 */

import { t } from '#web/i18n/index.js';
import { closeModal } from '#web/utils/modal.js';

/** Options accepted by {@link showResumeGameDialog}. */
export interface ResumeGameOptions {
  /** Called when the player wants to continue the suspended game. */
  readonly onResume: () => void;
  /** Called when the player wants to start from any played level. */
  readonly onNewGame: () => void;
  /** Called when the player cancels. */
  readonly onCancel?: () => void;
}

/**
 * Shows the resume-game question.
 *
 * @param options Callbacks for the three choices.
 * @returns The overlay element.
 */
export function showResumeGameDialog(options: ResumeGameOptions): HTMLElement {
  const overlay = document.createElement('div');
  const panel = document.createElement('section');
  const title = document.createElement('h2');
  const text = document.createElement('p');
  const actions = document.createElement('div');
  const cancel = document.createElement('button');
  const startNew = document.createElement('button');
  const resume = document.createElement('button');
  let closed = false;

  overlay.className = 'play-flow resume-game';
  overlay.setAttribute('role', 'alertdialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'resume-game-title');

  panel.className = 'play-flow__panel resume-game__panel';
  title.className = 'resume-game__title';
  title.id = 'resume-game-title';
  title.textContent = t('resume.title');
  text.className = 'resume-game__text';
  text.textContent = t('resume.text');
  actions.className = 'resume-game__actions';

  cancel.type = 'button';
  cancel.className = 'play-flow__link resume-game__cancel';
  cancel.textContent = t('resume.cancel');
  startNew.type = 'button';
  startNew.className = 'play-flow__link';
  startNew.textContent = t('resume.newGame');
  resume.type = 'button';
  resume.className = 'play-flow__link';
  resume.textContent = t('resume.resume');

  const close = (callback?: () => void): void => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKeyDown);
    closeModal(overlay, () => {
      overlay.remove();
      callback?.();
    });
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;

    event.preventDefault();
    close(options.onCancel);
  };

  cancel.addEventListener('click', () => close(options.onCancel));
  startNew.addEventListener('click', () => close(options.onNewGame));
  resume.addEventListener('click', () => close(options.onResume));

  actions.append(cancel, startNew, resume);
  panel.append(title, text, actions);
  overlay.append(panel);
  document.body.append(overlay);
  window.addEventListener('keydown', onKeyDown);
  resume.focus({ preventScroll: true });

  return overlay;
}
