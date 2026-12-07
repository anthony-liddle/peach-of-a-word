import { useEffect, useRef, type RefObject } from 'react';
import type { PlayApi } from './useGame.ts';
import { listenForMoves, reachedByKeyboard } from './lastMove.ts';

/**
 * Full keyboard play: type letters, Enter to set, Backspace to delete.
 *
 * A chip or the well's line, marked `data-opens-card`, keeps its own Enter, as
 * any native button does, so Enter on one opens that word's card. A letter
 * typed on one hands focus back to the letter tiles, so the next Enter sets
 * the word. Every other button leaves Enter to the page.
 *
 * The refused word's flag, marked `data-refused-flag`, keeps its own Enter
 * too, so Enter on it opens its popup as Space does, as with any button
 * (Antoine, 23 November). Cancel has the focus there, so a second Enter
 * cancels and nothing sends by accident. The flag only has focus once the
 * player has gone to it: typing and setting words never moves focus there.
 * A letter typed on it hands focus back to the tiles, since the flag goes
 * with the refusal the letter clears.
 *
 * Space shuffles (Bea, 6 December). Not Tab, which is how a keyboard or a
 * screen reader moves between controls. A button or a link the player came
 * to by keyboard keeps its Space, as it did: the button is pressed, and on a
 * link the page scrolls. One the player pressed with a mouse or a finger,
 * which leaves the focus there, leaves Space to the shuffle (`lastMove.ts`).
 * Anywhere else, the tiles or nowhere, Space no longer scrolls the page. Held
 * down, it shuffles once.
 */
export function useGlobalKeys(
  game: PlayApi,
  suppressed: boolean,
  tiles: RefObject<HTMLElement | null>,
) {
  const ref = useRef(game);
  ref.current = game;
  const suppressedRef = useRef(suppressed);
  suppressedRef.current = suppressed;

  useEffect(() => {
    listenForMoves();
    const onKey = (e: KeyboardEvent) => {
      const g = ref.current;
      // The reveal or the explainer popup owns the keyboard while it is open.
      if (g.state.revealOpen || suppressedRef.current) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const onOpener =
        e.target instanceof Element &&
        e.target.closest('[data-opens-card]') !== null;
      const onRefusedFlag =
        e.target instanceof Element &&
        e.target.closest('[data-refused-flag]') !== null;

      if (e.key === 'Enter') {
        if (onOpener || onRefusedFlag) return;
        e.preventDefault();
        g.submit();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        g.removeLast();
      } else if (e.key === 'Escape') {
        g.clear();
      } else if (e.key === ' ') {
        if (onControl(e.target) && reachedByKeyboard(e.target)) return;
        e.preventDefault();
        if (!e.repeat) g.shuffle();
      } else if (/^[a-zA-Z]$/.test(e.key)) {
        // The page stays put, as it did before focus moved: a plain focus()
        // scrolls the tiles' top edge into view in Chromium and WebKit,
        // leaving the well above the screen at a phone's width, and Firefox
        // doesn't scroll at all.
        if (onOpener || onRefusedFlag) {
          tiles.current?.focus({ preventScroll: true });
        }
        g.addLetter(e.key.toLowerCase());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tiles]);
}

/** What keeps its own Space: a button, a link or a field, unless it's off. */
const CONTROL =
  'button, a[href], input, select, textarea, summary, [role="button"], [role="link"]';

function onControl(target: EventTarget | null): boolean {
  const control = target instanceof Element ? target.closest(CONTROL) : null;
  return control !== null && !control.matches(':disabled');
}
