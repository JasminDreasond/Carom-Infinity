/** Duration of the modal fade-out, matching `_base.scss`. */
const FALLBACK_MS = 240;

/**
 * Plays the modal close animation and removes the overlay when it ends.
 *
 * @param element Modal overlay to close.
 * @param onClosed Called after the animation, once the element is gone.
 * @returns Nothing.
 */
export function closeModal(element: HTMLElement, onClosed: () => void): void {
  if (element.classList.contains('is-closing')) return;

  element.classList.add('is-closing');

  let done = false;

  const finish = (): void => {
    if (done) return;

    done = true;
    element.removeEventListener('animationend', onAnimationEnd);
    onClosed();
  };

  const onAnimationEnd = (event: AnimationEvent): void => {
    if (event.target === element) finish();
  };

  element.addEventListener('animationend', onAnimationEnd);
  window.setTimeout(finish, FALLBACK_MS);
}
