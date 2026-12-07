/**
 * How the player last moved about the page: by Tab, or by pressing something
 * with a mouse, a finger or a pen.
 *
 * Space presses a button only when the player came to it by Tab
 * (`useGlobalKeys`). A press leaves the focus on what it pressed, in Chromium
 * and Firefox, so Space there would press it again though the player never
 * moved onto it. Pick word pressed and slid off before letting go keeps the
 * focus and the word in the well, and Space would set the word.
 *
 * Only Tab and a press change it. Typing, Enter, Escape and focus moved by
 * the page don't: a card closed with the mouse gives its chip the focus back,
 * and the player hasn't moved onto the chip by keyboard. It starts as Tab's,
 * so before any press a button keeps its Space.
 */
let byPointer = false;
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
}

/** Whether the player's last move was a press rather than Tab. */
export function movedByPointer(): boolean {
  return byPointer;
}
