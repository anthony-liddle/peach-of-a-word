import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { SourceEntry } from '@/data/types.ts';
import type { CostumeId } from '../costumes.ts';
import { copy, revealKicker } from '../themeCopy.ts';
import type { Theme } from '../useTheme.ts';
import { creditFor } from '../../data/glossProvenance.ts';
import { PeachMark, SaysWhatThePeachWears } from './PeachMark.tsx';
import { FlagControl } from './FlagControl.tsx';

export type QuietCategory = 'set' | 'uncommon' | 'rare' | 'mythic';

type RevealProps = {
  onClose: () => void;
  returnFocusTo?: HTMLElement | null;
  /**
   * The close button's words in place of the theme's: "Close" for a card
   * opened from a run's result, which closes onto the result, not the basket.
   */
  closeLabel?: string | undefined;
  // Both registers now: the close button speaks the theme's vocabulary, and
  // that button is shared. The kicker below is still crown-only.
  theme: Theme;
} & (
  | {
      register: 'crown';
      word: string;
      entry: SourceEntry | undefined;
      /** What the peach is wearing on this board, if anything. See costumes.ts. */
      costume?: CostumeId | null;
      /**
       * Share, under the way out in the pinned bar: the found list's own
       * control, quiet. Only the peach card has one; a found word's card
       * doesn't.
       */
      share?: ReactNode;
    }
  | {
      register: 'quiet';
      word: string;
      category: QuietCategory;
      status: 'loading' | 'ready';
      definition: string | null;
    }
);

const NO_DEFINITION = 'No definition on hand for this one. It still counts.';

export function Reveal(props: RevealProps) {
  const { onClose, returnFocusTo } = props;
  const wordId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const capturedRef = useRef<Element | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    capturedRef.current = document.activeElement;
    // The card is its own scroll container and this button ends it, pinned to
    // the foot, so a plain focus() could scroll a long entry to the end. Take
    // the focus without the scroll; the effect below owns the position.
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // The card's Escape is its own. Closing it can re-render before the
      // page's key handler runs on the window, which would then read no card
      // open and clear the word in the well; Chromium and WebKit do.
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const target =
        returnFocusTo ??
        (capturedRef.current instanceof HTMLElement
          ? capturedRef.current
          : null);
      target?.focus();
    };
  }, [onClose, returnFocusTo]);

  // Every entry opens at its own beginning. Keyed on the word and register
  // because the card can be reused rather than remounted: the two registers
  // render at the same slot with no key, so React keeps the node and the scroll
  // position along with it. Keying on the register as well means the reset does
  // not quietly depend on the caller's guarantee that a quiet word is never the
  // source word. Deliberately not folded into the effect above, whose cleanup
  // returns focus to the opener and would then re-capture the close button as
  // the thing to return to.
  useEffect(() => {
    if (dialogRef.current) dialogRef.current.scrollTop = 0;
  }, [props.word, props.register]);

  const className =
    props.register === 'crown'
      ? 'reveal reveal--crown'
      : `reveal reveal--quiet reveal--${props.category}`;

  return (
    <div
      className="reveal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={className}
        role="dialog"
        aria-modal="true"
        aria-labelledby={wordId}
      >
        {/* The cute card opens with the peach, as the iPhone's does. Decorative,
            as the completion card's is: on a costume day a sentence says what
            it is wearing. Letterpress stays text, and a found word's quiet
            card has no peach. */}
        {props.register === 'crown' && props.theme === 'cute' ? (
          <>
            <PeachMark
              className="reveal__peach"
              costume={props.costume ?? null}
            />
            <SaysWhatThePeachWears costume={props.costume} />
          </>
        ) : null}
        {props.register === 'crown' ? (
          <p className="reveal__kicker">{revealKicker(props.theme)}</p>
        ) : null}
        <h2 className="reveal__word" id={wordId}>
          {props.word}
        </h2>
        <div className="reveal__sep" />

        {props.register === 'crown' ? (
          <>
            {props.entry?.definition && (
              <div className="reveal__section">
                <p className="reveal__h">Definition</p>
                <p className="reveal__def">{props.entry.definition}</p>
              </div>
            )}
            {props.entry?.etymology && (
              <div className="reveal__section">
                <p className="reveal__h">Etymology</p>
                <p className="reveal__ety">{props.entry.etymology}</p>
              </div>
            )}
          </>
        ) : (
          <div className="reveal__section">
            {props.status === 'loading' ? (
              <p className="reveal__def reveal__def--loading">Looking it up.</p>
            ) : props.definition !== null ? (
              <p className="reveal__def">{props.definition}</p>
            ) : (
              <p className="reveal__def reveal__def--none">{NO_DEFINITION}</p>
            )}
          </div>
        )}

        {/* The credit sits under what it credits, as the iPhone's does, so
            "Looking it up." and a card with no definition carry none. */}
        {(props.register === 'crown'
          ? Boolean(props.entry?.definition || props.entry?.etymology)
          : props.status === 'ready' && props.definition !== null) && (
          <p className="reveal__attribution">
            {creditFor({
              word: props.word,
              register: props.register,
              // Only a crown carries an entry, and only an entry can carry an
              // etymology. Eleven crowns have none, and a card that is not
              // showing one must not credit one.
              hasEtymology:
                props.register === 'crown' && Boolean(props.entry?.etymology),
            })}
          </p>
        )}
        {/* The way out, pinned to the card's foot as the iPhone pins it
            (CardWayOut): the text scrolls under it, so the button is on screen
            when the card opens, at any length and any text size. The button
            and, on the peach card, Share under it are pinned. The credit stays
            above, scrolling with the text it credits, as it does on the
            iPhone. */}
        {/* The flag, at the foot of the scroll under the credit, never in the
            pinned way out. A found word's card shows it once its definition
            has loaded, so it knows which card it is. */}
        {props.register === 'crown' ? (
          <FlagControl
            word={props.word}
            card="peach"
            grade={null}
            theme={props.theme}
          />
        ) : props.status === 'ready' ? (
          <FlagControl
            word={props.word}
            card={props.definition !== null ? 'definition' : 'no-definition'}
            grade={props.category}
            theme={props.theme}
          />
        ) : null}
        <div className="reveal__way-out">
          <button ref={closeRef} className="reveal__close" onClick={onClose}>
            {props.closeLabel ?? copy(props.theme).revealClose}
          </button>
          {props.register === 'crown' ? props.share : null}
        </div>
      </div>
    </div>
  );
}
