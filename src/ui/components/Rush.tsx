import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { classifyWord, findScore } from '@/engine/index.ts';
import { APP_DISPLAY_NAME } from '@/displayName.ts';
import type { RunRecord } from '@/persistence/storage.ts';
import type { RushApi } from '@/rush/useRush.ts';
import type { RushStanding } from '@/rush/offer.ts';
import { Flame } from './TierMeter.tsx';
import { clockSpoken, clockText } from '@/rush/clock.ts';
import { ENDED_ELSEWHERE, runTally, TIMES_UP } from '@/rush/record.ts';
import { runShareText } from '@/rush/share.ts';
import { useAnnouncedText, type Slice } from '../useGame.ts';
import { useGlobalKeys } from '../useGlobalKeys.ts';
import { useTheme } from '../useTheme.ts';
import { copy } from '../themeCopy.ts';
import { shareDaily } from '../share/shareDaily.ts';
import { ComposingStick } from './ComposingStick.tsx';
import { TypeCase } from './TypeCase.tsx';
import { Controls } from './Controls.tsx';
import { Mark } from './Mark.tsx';

/**
 * Peach rush's run. It takes the page: the masthead, the toolbar and the
 * footer step aside (`Game`), so the clock, the well, the rack and the
 * controls fit the SE's Safari at the largest text. Its header is one row:
 * the way back before Start and while paused, the name, the clock, and End
 * once it has started. Then the bar, then the tally.
 */
/**
 * Something keeping its room unseen: `.held` hides it and keeps its size, and
 * these keep it from a pointer, a key and a screen reader.
 */
const HELD = { inert: true, 'aria-hidden': true } as const;

export function RunView({
  run,
  keysOff,
  onBack,
  onAskEnd,
}: {
  run: RushApi;
  /** A card or a question is up, so the run's keys stand down. */
  keysOff: boolean;
  /** Back to the board, the run kept: before Start, or paused. */
  onBack: () => void;
  onAskEnd: () => void;
}) {
  const [theme] = useTheme();
  const name = copy(theme).rushName;
  const tilesRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  // Nothing reaches the run before Start or while paused: its keys are on
  // only while the clock runs.
  useGlobalKeys(run, keysOff || run.phase !== 'running', tilesRef);
  const spokenFind = useAnnouncedText(run.slice.announcement, 'run', theme);
  // The view mounts again each time the run is opened, as its result is from
  // the toolbar. Its two live regions say only what changes after that, so a
  // screen reader isn't read the run's last find and its Time's up a second
  // time (found with TalkBack, 26 November). Each region speaks again from
  // its first change.
  const [findAtMount, setFindAtMount] = useState<number | null>(
    run.slice.announcement.seq,
  );
  if (findAtMount !== null && run.slice.announcement.seq !== findAtMount)
    setFindAtMount(null);
  const [timeAtMount, setTimeAtMount] = useState<string | null>(run.timeSpoken);
  if (timeAtMount !== null && run.timeSpoken !== timeAtMount)
    setTimeAtMount(null);
  const findSaid = findAtMount === null ? spokenFind.text : '';
  const timeSaid = timeAtMount === null ? run.timeSpoken : '';
  const { slice, phase, leftMs, clockMs } = run;
  const last = phase === 'running' && leftMs <= 10_000;
  // Ended from another tab, the time here is only what that tab last saved,
  // so the clock and its bar go, as the result says no time.
  const noClock = phase === 'over' && run.record?.endedElsewhere === true;
  const words = [...slice.found].reverse();
  const covered =
    phase === 'ready' || phase === 'paused' || phase === 'elsewhere';

  // Start or Resume has the focus while the letters are hidden, so Enter
  // starts; then the tiles, where typing goes.
  useEffect(() => {
    if (covered) startRef.current?.focus({ preventScroll: true });
    else if (phase === 'running')
      tilesRef.current?.focus({ preventScroll: true });
  }, [covered, phase]);

  return (
    <>
      {/* Behind the result, a card or End's question, the run is out of reach,
        for a screen reader as for a pointer. Its two live regions sit
        outside it, so Time's up and a mark under End's question are said. */}
      <div className="board board--run" inert={keysOff}>
        <div className="play">
          <section className="runhead" aria-label={name}>
            <div className="runhead__row">
              {phase === 'ready' ||
              phase === 'paused' ||
              phase === 'running' ? (
                <button
                  type="button"
                  className={
                    phase === 'running' ? 'runhead__back held' : 'runhead__back'
                  }
                  {...(phase === 'running' && HELD)}
                  aria-label="Back to the board"
                  title="Back to the board"
                  onClick={onBack}
                >
                  <svg
                    className="runhead__chevron"
                    viewBox="0 0 12 20"
                    aria-hidden="true"
                  >
                    <path
                      d="M9.5 2.5 2.5 10l7 7.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              ) : null}
              <p className="runhead__name">{name}</p>
              {noClock ? null : (
                <div
                  role="timer"
                  aria-label={`Time left, ${clockSpoken(leftMs)}`}
                  className={
                    last
                      ? 'runhead__clock runhead__clock--last'
                      : 'runhead__clock'
                  }
                >
                  {clockText(leftMs)}
                </div>
              )}
              {phase === 'running' ||
              phase === 'paused' ||
              phase === 'ready' ? (
                <button
                  type="button"
                  className={
                    phase === 'ready'
                      ? 'btn btn--header runhead__end held'
                      : 'btn btn--header runhead__end'
                  }
                  {...(phase === 'ready' && HELD)}
                  onClick={onAskEnd}
                >
                  End
                </button>
              ) : null}
            </div>
            {noClock ? null : (
              <div className="runhead__track" aria-hidden="true">
                <span
                  className={
                    last ? 'runhead__fill runhead__fill--last' : 'runhead__fill'
                  }
                  style={{ width: `${(leftMs / clockMs) * 100}%` }}
                />
              </div>
            )}
            <p className="runhead__tally">
              <strong>{slice.totalScore}</strong>{' '}
              {slice.totalScore === 1 ? 'point' : 'points'} ·{' '}
              {slice.found.length} {slice.found.length === 1 ? 'word' : 'words'}
            </p>
          </section>
          <ComposingStick game={run} />
          {/* While the letters are hidden the tiles are blank and inert: no
            letter is in the page, for the eye, find-in-page or a screen
            reader. */}
          <div inert={covered}>
            <TypeCase game={run} ref={tilesRef} />
          </div>
          {/* Where the controls go, as the app has it: Start or Resume
              while the tiles are blank, then the controls, in the one place,
              each keeping its room while the other shows, so nothing on the
              page moves when they swap (Antoine, 1 December). Behind the
              result the controls stay, out of reach as the whole run is. */}
          <div className="runcontrols">
            <div
              className={covered ? 'runcontrols__set held' : 'runcontrols__set'}
              {...(covered ? HELD : { inert: phase !== 'running' })}
            >
              <Controls game={run} />
            </div>
            {phase !== 'elsewhere' && (
              <button
                ref={startRef}
                type="button"
                className={
                  covered
                    ? 'btn btn--primary runcontrols__start'
                    : 'btn btn--primary runcontrols__start held'
                }
                {...(!covered && HELD)}
                onClick={phase === 'ready' ? run.start : run.resume}
              >
                {phase === 'ready' ? 'Start' : 'Resume'}
              </button>
            )}
          </div>
        </div>

        <section
          className="found runfound"
          aria-label="Words found in this run"
        >
          <h2 className="found__title">This run</h2>
          {words.length === 0 ? (
            <p className="found__empty">No words yet.</p>
          ) : (
            <ul className="found__words">
              {words.map((w) => (
                <li key={w} className="found__word-item">
                  <RunWord word={w} slice={slice} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Finds, as the basket says them; and the time, at its marks, in a
        region of its own so neither speaks over the other's text. */}
      <div className="visually-hidden" role="status" aria-live="polite">
        {/* Each find its own node, so the same line twice is said twice. */}
        <span key={spokenFind.key}>{findSaid}</span>
      </div>
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {timeSaid}
      </div>
    </>
  );
}

/** A run's word as the found list draws it: a word mid-run, a button after. */
function RunWord({
  word,
  slice,
  onOpen,
}: {
  word: string;
  slice: Pick<Slice, 'puzzle'>;
  onOpen?: (word: string, trigger: HTMLElement) => void;
}) {
  const category =
    word === slice.puzzle.sourceWord
      ? 'source'
      : classifyWord(word, slice.puzzle);
  const score = findScore(word, classifyWord(word, slice.puzzle));
  const inner = (
    <>
      <Mark category={category} costume={null} />
      <span className="found__wordtext">{word}</span>
      <span className="found__points">+{score}</span>
    </>
  );
  return onOpen ? (
    <button
      type="button"
      className={`found__word found__word--${category}`}
      data-opens-card=""
      onClick={(e) => onOpen(word, e.currentTarget)}
    >
      {inner}
    </button>
  ) : (
    <span className={`found__word found__word--${category}`}>{inner}</span>
  );
}

/**
 * The run's result: what it found, each word opening its card, the run's own
 * Share, and the way to the basket. The web has no title, so it has no Done
 * (Antoine, 25 November): On to the basket is its way out, and Escape is too.
 */
export function RunEndCard({
  record,
  slice,
  date,
  streak = 0,
  onBasket,
  onOpenWord,
}: {
  record: RunRecord;
  slice: Pick<Slice, 'puzzle'>;
  date: Date;
  /** Peach rush's streak, this run in it. */
  streak?: number;
  onBasket: () => void;
  onOpenWord: (word: string, trigger: HTMLElement) => void;
}) {
  const [theme] = useTheme();
  const t = copy(theme);
  const headingId = useId();
  const descId = useId();
  const firstRef = useRef<HTMLButtonElement>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  useEffect(() => {
    firstRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onBasket();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onBasket]);

  const heading = record.endedEarly
    ? record.endedElsewhere
      ? ENDED_ELSEWHERE
      : `Ended with ${clockText(record.leftMs)} left`
    : TIMES_UP;
  const words = [...record.words].reverse();

  async function share() {
    const text = runShareText(
      record,
      APP_DISPLAY_NAME,
      t.rushName,
      date,
      clockText(record.clockMs),
    );
    try {
      const out = await shareDaily(text);
      setConfirm(out.method === 'clipboard' ? out.confirmation : null);
    } catch {
      // Dismissed: nothing to say.
    }
  }

  return (
    <div className="reveal-backdrop">
      {/* Described by the tally, so moving focus here says it even when the
          live region's "Time's up" was cut off. */}
      <div
        className="reveal runend"
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        aria-describedby={descId}
      >
        <div className="reveal__scroll">
          <p className="reveal__kicker">{t.rushName}</p>
          <h2 className="runend__title" id={headingId}>
            {heading}
          </h2>
          <div className="reveal__sep" />
          <p className="runend__stats" id={descId}>
            <span className="runend__stat">
              <strong>{record.words.length}</strong>{' '}
              {record.words.length === 1 ? 'word' : 'words'}
            </span>
            <span className="runend__stat">
              <strong>{record.points}</strong>{' '}
              {record.points === 1 ? 'point' : 'points'}
            </span>
          </p>
          {streak > 0 && (
            <p className="runend__streak">
              <Flame className="runend__flame" />
              <span className="visually-hidden">{t.rushName} streak, </span>
              {days(streak)}
            </p>
          )}
          {record.peach ? (
            <div className="runend__peach">
              <p className="runend__line">You found the peach of a word</p>
              <RunWord
                word={record.sourceWord}
                slice={slice}
                onOpen={onOpenWord}
              />
            </div>
          ) : (
            <p className="runend__line">The peach of a word stayed hidden.</p>
          )}
          {record.best && (
            <p className="runend__best">
              Best word: {record.best.word}, {record.best.points}{' '}
              {record.best.points === 1 ? 'point' : 'points'}
            </p>
          )}
          <ul className="found__words runend__words">
            {words
              .filter((w) => w !== record.sourceWord)
              .map((w) => (
                <li key={w} className="found__word-item">
                  <RunWord word={w} slice={slice} onOpen={onOpenWord} />
                </li>
              ))}
          </ul>
        </div>
        <div className="reveal__way-out runend__way-out">
          <button
            ref={firstRef}
            type="button"
            className="reveal__close"
            onClick={onBasket}
          >
            {t.runToBasket}
          </button>
          <div className="share share--quiet">
            <button type="button" className="share__btn" onClick={share}>
              Share
            </button>
            <p className="share__confirm" aria-live="polite" aria-atomic="true">
              {confirm ?? ''}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The card End's question and Play's question share: a heading, a line, and
 * two answers. The second keeps the run, so it has the focus, and a stray key
 * never gives the run up. Escape is `onEscape`. Tab and Shift+Tab go between
 * the answers and never leave the card (Antoine, 27 December 2026): before,
 * Tab went on past it to the toolbar and the footer. As in `MissedAsk`, only
 * a Tab in the card is the card's: the toolbar stays live behind it, and Tab
 * in its Settings is Settings'.
 */
function RunQuestion({
  heading,
  children,
  give,
  keep,
  onGive,
  onKeep,
  onEscape,
}: {
  heading: string;
  children: ReactNode;
  /** The answer that gives the run up: End, or Play. */
  give: string;
  /** The answer that keeps it: Keep playing, or Peach rush. */
  keep: string;
  onGive: () => void;
  onKeep: () => void;
  onEscape: () => void;
}) {
  const headingId = useId();
  const msgId = useId();
  const keepRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  // The browser's own Tab would leave the card, and WebKit's passes buttons
  // by without Option, so the card moves the focus itself, every press.
  const onTab = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab') return;
    const answers = [
      ...(cardRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []),
    ];
    if (answers.length === 0) return;
    e.preventDefault();
    const at = answers.indexOf(document.activeElement as HTMLButtonElement);
    const step = e.shiftKey ? -1 : 1;
    answers[(at + step + answers.length) % answers.length]?.focus({
      preventScroll: true,
    });
  };
  useEffect(() => {
    keepRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onEscape();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onEscape]);
  return (
    <div className="reveal-backdrop endask-backdrop">
      <div
        ref={cardRef}
        className="endask"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={headingId}
        aria-describedby={msgId}
        onKeyDown={onTab}
      >
        <h2 className="endask__title" id={headingId}>
          {heading}
        </h2>
        <p className="endask__msg" id={msgId}>
          {children}
        </p>
        <div className="endask__buttons">
          <button type="button" className="btn btn--utility" onClick={onGive}>
            {give}
          </button>
          <button
            ref={keepRef}
            type="button"
            className="btn btn--primary"
            onClick={onKeep}
          >
            {keep}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * End's question. From the run it pauses the run while it asks, as in the
 * app, and Keep playing goes on with it (see `Game`). Keep playing has the
 * focus and Escape is Keep playing, so a stray key never ends the day's one
 * run.
 */
export function EndAsk({
  elsewhere = false,
  onEnd,
  onKeep,
}: {
  /**
   * Asked from Play in this tab while the run goes in another (Antoine, 28
   * November 2026): the question says so.
   */
  elsewhere?: boolean;
  onEnd: () => void;
  onKeep: () => void;
}) {
  return (
    <RunQuestion
      heading="End the run?"
      give="End"
      keep="Keep playing"
      onGive={onEnd}
      onKeep={onKeep}
      onEscape={onKeep}
    >
      {elsewhere && <>It&rsquo;s going in another tab. </>}
      It&rsquo;s your one today.
    </RunQuestion>
  );
}

/**
 * Play's question (Antoine, 27 December 2026): asked by the start's Play while
 * today's run is offered and a Peach rush streak rides on it, since the
 * letters end the run. Peach rush opens the run, as the start's button does,
 * and has the focus; Play shows the letters, as Play does. Escape closes it
 * with nothing changed.
 */
export function SkipAsk({
  streak,
  onRush,
  onPlay,
  onDismiss,
}: {
  /** Peach rush's streak, as the start's button shows it. */
  streak: number;
  onRush: () => void;
  onPlay: () => void;
  onDismiss: () => void;
}) {
  const [theme] = useTheme();
  const t = copy(theme);
  // "2-day streak" is one piece that never wraps: at the largest text on a
  // phone the line broke "2-" over "day", and in Firefox, which has no
  // text-wrap: pretty, "streak." sat alone on the last line (27 December
  // 2026).
  const line = t.skipLine(streak);
  const days = `${streak}-day streak`;
  const at = line.indexOf(days);
  return (
    <RunQuestion
      heading={t.skipQuestion}
      give="Play"
      keep={t.rushName}
      onGive={onPlay}
      onKeep={onRush}
      onEscape={onDismiss}
    >
      {at < 0 ? (
        line
      ) : (
        <>
          {line.slice(0, at)}
          <span className="endask__days">{days}</span>
          {line.slice(at + days.length)}
        </>
      )}
    </RunQuestion>
  );
}

/**
 * Where today starts while Peach rush is offered: in the board, where the
 * meter goes, with the tiles blank (Antoine, 25 November). Play shows the
 * letters; Peach rush opens the run. With a run waiting, it says the time
 * left, or that another tab has it. In the page, not over it, so it leaves
 * the focus where the page has it.
 */
export function StartChoice({
  phase,
  leftMs,
  clockMs,
  streak = 0,
  onPlay,
  onRush,
}: {
  phase: RushApi['phase'];
  leftMs: number;
  clockMs: number;
  /** Peach rush's streak, to yesterday while today's run is to come. */
  streak?: number;
  onPlay: () => void;
  onRush: () => void;
}) {
  const [theme] = useTheme();
  const t = copy(theme);
  const away = phase === 'elsewhere';
  const waiting = phase === 'paused' || phase === 'running';
  const detail = away
    ? 'In another tab'
    : waiting
      ? `${clockText(leftMs)} left`
      : clockText(clockMs);
  const spoken = away
    ? `${t.rushName}, going in another tab`
    : waiting
      ? `${t.rushName}, paused, ${clockSpoken(leftMs)} left`
      : `${t.rushName}, ${clockSpoken(clockMs)} on the clock`;
  const said = streak > 0 ? `${spoken}, streak, ${days(streak)}` : spoken;
  return (
    <section className="start" aria-label="Today">
      <div className="start__buttons">
        <button
          type="button"
          className="btn btn--primary start__play"
          onClick={onPlay}
        >
          Play
        </button>
        <button
          type="button"
          className="start__rush"
          aria-label={said}
          onClick={onRush}
        >
          <RushGlyph />
          <span className="start__rushname">{t.rushName}</span>
          <span className="start__rushdetail">{detail}</span>
          {streak > 0 && <StreakMark n={streak} />}
        </button>
      </div>
      <p className="start__line">{t.startLine}</p>
    </section>
  );
}

function RushGlyph() {
  return (
    <svg
      className="rush-glyph"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="13.5"
        r="7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M12 13.5V9.5M9.5 3h5M12 3v3"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * The run in the toolbar, on the daily only, while there's a run to reach:
 * waiting (0:48 left), going in another tab, or played (57 points), which
 * opens its result again. Never offered: a run is offered only before Play
 * shows the letters, on the start, which the toolbar's button stands aside
 * for (Antoine, 28 November 2026). Gone on Endless.
 *
 * Going in another tab it shows no time: the time saved there is running
 * down in that tab, and the run isn't paused (Antoine, 26 November).
 */
export function RunChip({
  standing,
  elsewhere,
  record,
  leftMs,
  streak = 0,
  onOpen,
}: {
  standing: Exclude<RushStanding, 'offered'>;
  /** Peach rush's streak, today's run in it once played. */
  streak?: number;
  /** Another tab has the run going. */
  elsewhere: boolean;
  record: RunRecord | null;
  leftMs: number;
  onOpen: () => void;
}) {
  const [theme] = useTheme();
  const name = copy(theme).rushName;
  const played = standing === 'played' ? record : null;
  const away = !played && elsewhere;
  const detail = played
    ? `${played.points} ${played.points === 1 ? 'point' : 'points'}`
    : away
      ? 'In another tab'
      : `${clockText(leftMs)} left`;
  const spoken = played
    ? `${name}, ${runTally(played).replace(' · ', ', ')}`
    : away
      ? `${name}, going in another tab`
      : `${name}, paused, ${clockSpoken(leftMs)} left`;
  const said = streak > 0 ? `${spoken}, streak, ${days(streak)}` : spoken;
  return (
    <button
      type="button"
      className={away ? 'runchip runchip--away' : 'runchip'}
      aria-label={said}
      title={said}
      onClick={onOpen}
    >
      <RushGlyph />
      <span className="runchip__name">{name}</span>
      <span className="runchip__detail">{detail}</span>
      {streak > 0 && <StreakMark n={streak} />}
    </button>
  );
}

function days(n: number): string {
  return `${n} ${n === 1 ? 'day' : 'days'}`;
}

/**
 * Peach rush's streak beside its button's own words: the basket streak's
 * flame and the count (Antoine, 28 November 2026). Hidden from screen
 * readers, which hear it in the button's name.
 */
function StreakMark({ n }: { n: number }) {
  return (
    <span className="rushstreak" aria-hidden="true">
      <Flame className="rushstreak__flame" />
      {n}
    </span>
  );
}
