/**
 * Whether the player came to the focused button by keyboard, so Space is
 * its own and not the shuffle's (`useGlobalKeys`).
 *
 * A press with a mouse, a finger or a pen leaves the focus on what it
 * pressed, in Chromium and Firefox, and Space there would press it again
 * though the player never moved onto it. Pick word pressed and slid off
 * before letting go keeps the focus and the word in the well, and Space would
 * set the word.
 *
 * The player came by keyboard if either holds:
 *
 * - **The browser marked the focus `:focus-visible` as it arrived:** Tab, an
 *   arrow key, Escape giving it back, or a screen reader moving it, as the
 *   browser judges (Antoine, 7 December). Read as it arrives, not as Space is
 *   pressed: Chromium marks a clicked button once the player types.
 * - **The player's last move was Tab, not a press.** Firefox doesn't mark the
 *   focus a card gives back on Escape, so a keyboard player's chip would
 *   lose its Space there. Typing, Enter, Escape and focus moved by the page
 *   don't change the last move; it starts as Tab's, so before any press a
 *   button keeps its Space.
 */
let byPointer = false;
let markedOnArrival: Element | null = null;
let listening = false;

/** Starts listening, once for the page: the board and the run share it. */
export function listenForMoves(): void {
  if (listening) return;
  listening = true;
  window.addEventListener(
    'pointerdown',
    () => {
      byPointer = true;
    },
    true,
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Tab') byPointer = false;
    },
    true,
  );
  window.addEventListener(
    'focusin',
    (e) => {
      const el = e.target instanceof Element ? e.target : null;
      markedOnArrival = el?.matches(':focus-visible') ? el : null;
    },
    true,
  );
}

/** Whether the player came to `target`, which has the focus, by keyboard. */
export function reachedByKeyboard(target: EventTarget | null): boolean {
  return target === markedOnArrival || !byPointer;
}
