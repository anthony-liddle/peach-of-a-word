import { useEffect, useId, useRef } from 'react';
import type { Theme } from '../useTheme.ts';
import { MISSED_COPY, type EndingBoard } from '../themeCopy.ts';

/*
 * Seeing what you missed (decided 10 December 2026): after a first find, a
 * button under the word list's key ends the board and shows the basket words
 * not found, the peach of a word among them if it was missed. It asks first.
 */

/**
 * The question before the board ends, on End's question's pattern: a small
 * card, the way on first and Cancel focused, so Enter or Escape ends nothing.
 * It says what ends before what shows.
 */
export function MissedAsk({
  theme,
  rank,
  board,
  onEnd,
  onCancel,
}: {
  theme: Theme;
  rank: string;
  board: EndingBoard;
  onEnd: () => void;
  onCancel: () => void;
}) {
  const headingId = useId();
  const msgId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const words = MISSED_COPY[theme];
  useEffect(() => {
    cancelRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);
  return (
    <div className="reveal-backdrop endask-backdrop">
      <div
        className="endask"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={headingId}
        aria-describedby={msgId}
      >
        <h2 className="endask__title" id={headingId}>
          {words.title}
        </h2>
        <p className="endask__msg" id={msgId}>
          {words.body(rank, board)}
        </p>
        <div className="endask__buttons">
          <button type="button" className="btn btn--utility" onClick={onEnd}>
            {words.button}
          </button>
          <button
            ref={cancelRef}
            type="button"
            className="btn btn--primary"
            onClick={onCancel}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The button under the key: a small pill, centred, in the soft ink, so it
 * stays out of the way of the list. The button around the pill is the target,
 * at least 44 by 44, even where the pill is drawn smaller.
 */
export function MissedButton({
  theme,
  onClick,
}: {
  theme: Theme;
  onClick: (trigger: HTMLElement) => void;
}) {
  return (
    <div className="missed-offer">
      <button
        type="button"
        className="missed-offer__button"
        onClick={(e) => onClick(e.currentTarget)}
      >
        <span className="missed-offer__pill">{MISSED_COPY[theme].button}</span>
      </button>
    </div>
  );
}
