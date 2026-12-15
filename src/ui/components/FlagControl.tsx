import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useFlagList, useFlagsUI } from '@/flags/context.ts';
import { MAX_WAITING } from '@/flags/flags.ts';
import {
  choiceFlagged,
  choicesFor,
  choiceText,
  flaggedHint,
  flaggedLine,
  flaggedSpoken,
  groupsFor,
  pickerTitle,
  type CardKind,
  type FlagReason,
  type Grade,
} from '@/flags/model.ts';
import type { Theme } from '../useTheme.ts';

/**
 * The flag at the foot of a card's scrolling content, under the credit and
 * never in the pinned way out: the glyph and "Flag this word", in the faint
 * ink, with more room above it than the credit has (Antoine, 14 December, as
 * the app's #181). It opens the choices in place, in the card.
 *
 * **Once the word is flagged, one line takes its place,** the flag filled in
 * beside what was flagged: "Flagged: not a real word", and "Waiting to send"
 * only while it waits. While reasons are left it reopens the choices, the
 * reasons flagged ticked in place, with a way to Your flags under Cancel;
 * once they're all used, or the list is full, it opens Your flags, where a
 * flag is taken back. The focus lands on it after flagging.
 *
 * With 50 flags waiting, a line says so where the choices would open.
 */
export function FlagControl({
  word,
  card,
  grade,
  theme,
}: {
  word: string;
  card: CardKind;
  /** A found word's grade. The peach card has none. */
  grade: Grade | null;
  theme: Theme;
}) {
  const ui = useFlagsUI();
  const list = useFlagList(ui?.flags ?? null);
  const [asking, setAsking] = useState(false);
  // Keyed by a count, so "Flagged." twice is a new node each time, and heard.
  const [spoken, setSpoken] = useState<{ text: string; n: number } | null>(
    null,
  );
  const [focusBack, setFocusBack] = useState(false);
  const flagRef = useRef<HTMLButtonElement>(null);
  const lineRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const hintId = useId();

  // After the choices close, the focus goes to the line once the word is
  // flagged, and back to the flag before.
  useEffect(() => {
    if (!focusBack) return;
    setFocusBack(false);
    (lineRef.current ?? flagRef.current)?.focus({ preventScroll: true });
  }, [focusBack]);

  if (!ui || !ui.board) return null;
  const { flags, board } = ui;

  const mine = list.filter((f) => f.word === word);
  const flagged = new Set(mine.map((f) => f.reason));
  const groups = groupsFor(card, grade, flagged);
  const waiting = mine.some((f) => f.state === 'waiting');
  // Something left to flag, and room to keep it.
  const open = groups.length > 0 && !flags.full();

  const pick = async (reason: FlagReason) => {
    setAsking(false);
    await flags.flag({ word, reason, board });
    const made = flags
      .list()
      .find((f) => f.word === word && f.reason === reason);
    setSpoken((s) => ({
      text: flaggedSpoken(made?.state === 'sent'),
      n: (s?.n ?? 0) + 1,
    }));
    setFocusBack(true);
  };

  return (
    <div className="flag">
      {mine.length > 0 && !asking && (
        <>
          <button
            ref={lineRef}
            type="button"
            className="flag__line"
            aria-describedby={hintId}
            onClick={(e) => {
              if (open) setAsking(true);
              else ui.openYourFlags(e.currentTarget);
            }}
          >
            <FlagIconFilled />
            <span className="flag__words">
              {flaggedLine(
                mine.map((f) => f.reason),
                waiting,
              )}
            </span>
          </button>
          <span id={hintId} hidden>
            {flaggedHint(open)}
          </span>
        </>
      )}
      {mine.length === 0 && open && !asking && (
        <button
          ref={flagRef}
          type="button"
          className="flag__button"
          onClick={() => setAsking(true)}
        >
          <FlagIcon />
          <span className="flag__words">Flag this word</span>
        </button>
      )}
      {groups.length > 0 && flags.full() && (
        <p className="flag__card-line">
          {`${MAX_WAITING} flags are waiting to send. They'll go once you're online.`}
        </p>
      )}
      {asking && (
        <div className="flag__ask" role="group" aria-labelledby={titleId}>
          <p className="flag__title" id={titleId}>
            {pickerTitle(word)}
          </p>
          {choicesFor(card, grade, flagged).map((g) => (
            <div className="flag__group" key={g.heading}>
              <p className="flag__heading">{g.heading}</p>
              {g.choices.map(({ reason, flagged: done }) => {
                const text = choiceText(reason, card, grade, theme);
                // A reason already flagged: ticked, in the faint ink, and
                // text rather than a button, so it can't be picked twice.
                return done ? (
                  <p key={reason} className="flag__reason--flagged">
                    <span aria-hidden="true">✓ {text}</span>
                    <span className="visually-hidden">
                      {choiceFlagged(text)}
                    </span>
                  </p>
                ) : (
                  <button
                    type="button"
                    key={reason}
                    className="flag__reason"
                    onClick={() => void pick(reason)}
                  >
                    {text}
                  </button>
                );
              })}
            </div>
          ))}
          <button
            type="button"
            className="flag__cancel"
            onClick={() => {
              setAsking(false);
              setFocusBack(true);
            }}
          >
            Cancel
          </button>
          {mine.length > 0 && (
            <button
              type="button"
              className="flag__link"
              onClick={() => {
                // The link goes with the choices, so the list is opened from
                // the line, and hands the focus back to it.
                flushSync(() => setAsking(false));
                if (lineRef.current) ui.openYourFlags(lineRef.current);
              }}
            >
              Your flags
            </button>
          )}
        </div>
      )}
      {/* A live region of its own, there from the card's opening so its first
          words are heard. Not role="status": the game's own region keeps that
          role, the one place a find is announced. */}
      <div className="visually-hidden flag__spoken" aria-live="polite">
        {spoken && <span key={spoken.n}>{spoken.text}</span>}
      </div>
    </div>
  );
}

/** A pennant on a pole, drawn in the text's colour. */
export function FlagIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M3.5 1.5v13M3.5 2.5h8.2l-1.9 3 1.9 3H3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** The same flag with its pennant filled, beside a flagged card's line. */
function FlagIconFilled() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M3.5 2.5h8.2l-1.9 3 1.9 3H3.5z" fill="currentColor" />
      <path
        d="M3.5 1.5v13M3.5 2.5h8.2l-1.9 3 1.9 3H3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
