import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  classifyWord,
  findScore,
  type Puzzle,
  type TierStanding,
} from '@/engine/index.ts';
import { LADDER_RUNGS, RUNG_NAMES, type LadderRung } from '../rarity.ts';
import { COSTUMES, type CostumeId } from '../costumes.ts';
import type { Glint } from '../useGame.ts';
import { copy, MISSED_COPY, NOT_FOUND } from '../themeCopy.ts';
import type { Theme } from '../useTheme.ts';
import { Mark, type MarkCategory } from './Mark.tsx';
import { TierMeter } from './TierMeter.tsx';
import { OPENS_CARD_HINT } from '../cardHint.ts';
import { MissedButton } from './MissedWords.tsx';

interface Props {
  puzzle: Puzzle;
  found: readonly string[];
  /**
   * The standing on the points ladder, the single source the bar also reads, so
   * the totals and the bar can never diverge: the score, the set-versus-off-page
   * split, the completion count, and the named tier all come from here.
   */
  tier: TierStanding;
  theme: Theme;
  /** Called when the player taps a found word to see its definition. */
  onWordTap: (word: string, trigger: HTMLElement) => void;
  /**
   * Whether the tier meter renders here. True at two-column widths, where the
   * glossary has a column of its own and the meter has always sat in it. False
   * at narrow widths, where the meter moves above the compose well to match the
   * app: one meter on the screen, never two, so this is the half of that
   * decision the glossary owns. Defaults to true: the meter's home is here, and
   * the narrow layout is the exception that has to ask.
   */
  showTier?: boolean;
  /**
   * An optional control for the summary footer, the daily share among them.
   * Lives here so it sits with the score it brags about; Endless passes none.
   */
  summaryExtra?: ReactNode;
  /**
   * Whether this rack has a rarity ladder behind it. True everywhere the daily
   * and Endless render, and the default, because a rack drawn from the full
   * dictionary always does.
   *
   * False for a rack whose accepted words are the set and nothing else. Then
   * every rung tally is a zero, the points are all the on-page baseline, and
   * the key names three categories that cannot occur. Suppressing them is not
   * a lesser glossary: it is the same glossary without instruments that would
   * read the same on every word. The length groups, the set count and the
   * source mark are untouched, because those still say something.
   */
  ladder?: boolean;
  /**
   * What the peach is wearing on this board, if anything. The source word's
   * mark, here and in the key, is then drawn wearing it, and the chip's
   * spoken name says so. See costumes.ts.
   */
  costume?: CostumeId | null;
  /**
   * A Mythic find to glint, once: its chips' gems get one sweep of light. Null
   * whenever nothing should glint. `Game` decides, from a live find alone, in
   * cute, and never under reduced motion; this only draws it.
   */
  glint?: Glint | null;
  /**
   * Word counts by length, from Settings: true shows every length in the
   * basket from the first find, each with its "X of Y", so an uncracked length
   * still shows what is missing. False shows a length only once a word that
   * long is found. Defaults to true, the setting's own default. The basket's
   * total shows either way. See useLengthCounts.
   */
  lengthCounts?: boolean;
  /**
   * The board was ended (decided 10 December 2026): its missing basket words
   * show in a section of their own, above the key.
   */
  ended?: boolean;
  /**
   * The button under the key that ends the board, offered after a first find
   * while a basket word is missing. Left out where the board can't end.
   */
  onEnd?: ((trigger: HTMLElement) => void) | undefined;
  /** A missing word's card. */
  onMissedTap?: (word: string, trigger: HTMLElement) => void;
  /**
   * Bumped as the board ends here, so the missing words come into view with
   * the focus on their heading. Not on a reload, which ended nothing.
   */
  endedPulse?: number;
}

type Category = MarkCategory;

interface Word {
  word: string;
  category: Category;
  score: number;
}

interface Group {
  length: number;
  /** Set words of this length (the "of Y"). */
  setTotal: number;
  /** Set words of this length that were found (the "X"). */
  setFound: number;
  /** Set and source finds of this length: the population the count describes. */
  setWords: Word[];
  /** Off-page finds of this length: shown, but never inside the set count. */
  offPageWords: Word[];
}

/**
 * Classify every find once. Everything downstream (the per-length grid, the rung
 * tallies, the rung panels, the inline points) reads this one array, so the
 * readouts cannot disagree with each other: they are views of a single pass, not
 * separate passes that happen to call the same function.
 */
function classifyFound(puzzle: Puzzle, found: readonly string[]): Word[] {
  return found.map((word) => {
    const rung = classifyWord(word, puzzle);
    return {
      word,
      // The source word is a set word that also carries its own mark, so the
      // display category splits it out while the score still reads the rung.
      category: word === puzzle.sourceWord ? 'source' : rung,
      // Score by the single rarity-aware path, so an off-page word's inline +N
      // shows the bonus Bea earned, matching the bar and the total.
      score: findScore(word, rung),
    };
  });
}

function buildGroups(puzzle: Puzzle, words: readonly Word[]): Group[] {
  // Set words per length: the honest "of Y" denominator, the same set the
  // top-level completion count totals, just sliced by length.
  const setTotalByLen = new Map<number, number>();
  for (const w of puzzle.commonWords) {
    setTotalByLen.set(w.length, (setTotalByLen.get(w.length) ?? 0) + 1);
  }

  const foundByLen = new Map<number, Word[]>();
  for (const w of words) {
    const list = foundByLen.get(w.word.length) ?? [];
    list.push(w);
    foundByLen.set(w.word.length, list);
  }

  // Every length with set words, plus any length she has off-page finds in: the
  // Spelling Bee style grid, so an uncracked set length still shows what is
  // missing. Longest first, the eight-letter word at the head of the glossary.
  const lengths = new Set<number>([
    ...setTotalByLen.keys(),
    ...foundByLen.keys(),
  ]);
  return [...lengths]
    .sort((a, b) => b - a)
    .map((length) => {
      const words = (foundByLen.get(length) ?? []).sort((a, b) =>
        a.word.localeCompare(b.word),
      );
      // The source word is a set word too, so it counts toward the set. Off-page
      // finds are split out so the "X of Y" set count never lists them.
      const setWords = words.filter((w) => !isLadder(w.category));
      const offPageWords = words.filter((w) => isLadder(w.category));
      return {
        length,
        setTotal: setTotalByLen.get(length) ?? 0,
        setFound: setWords.length,
        setWords,
        offPageWords,
      };
    });
}

/** True for an off-page ladder word: points shown inline, mark by shape. */
function isLadder(category: Category): category is LadderRung {
  return category !== 'set' && category !== 'source';
}

/**
 * The word's one name in the game, in every theme: the key's last entry, and
 * what a screen reader calls its chip.
 */
const PEACH_OF_A_WORD = 'the peach of a word';

/**
 * The category in words, for a chip's accessible name. The mark carries the
 * category visually and is decorative, so this is the only place a screen reader
 * can learn it. The set reads in the theme's own vocabulary, the same string the
 * legend prints, so what is spoken and what is printed cannot drift apart.
 */
function categoryName(
  category: Category,
  theme: Theme,
  costume: CostumeId | null = null,
): string {
  if (category === 'source') {
    return costume
      ? `${PEACH_OF_A_WORD}, ${COSTUMES[costume].spoken}`
      : PEACH_OF_A_WORD;
  }
  if (category === 'set') return copy(theme).keyOnPage;
  return RUNG_NAMES[category];
}

/**
 * The best-scoring find: the highest score across everything found, the source
 * word included. Ties resolve to the first found, so the line holds steady when
 * an equal-scoring word lands later rather than flickering to the newcomer; the
 * found list is append-ordered, so a strict > keeps the incumbent.
 *
 * Derived from the same classified array the length groups and the rung buckets
 * read, so the best word cannot be one category here and another there.
 */
function bestOf(words: readonly Word[]): Word | null {
  return words.reduce<Word | null>(
    (best, w) => (best === null || w.score > best.score ? w : best),
    null,
  );
}

export function FoundList({
  puzzle,
  found,
  tier,
  theme,
  onWordTap,
  summaryExtra,
  showTier = true,
  ladder = true,
  costume = null,
  glint = null,
  lengthCounts = true,
  ended = false,
  onEnd,
  onMissedTap,
  endedPulse = 0,
}: Props) {
  // The one classification pass. The grid below and the rung panels above are
  // both derived from it, so a word is never Rare in one readout and not the
  // other.
  const words = useMemo(() => classifyFound(puzzle, found), [puzzle, found]);
  // With the counts off, a length shows once she has a word that long, of
  // either kind: an off-page find shows its length too, reading "0 of Y".
  const groups = useMemo(
    () =>
      buildGroups(puzzle, words).filter(
        (g) =>
          lengthCounts || g.setWords.length > 0 || g.offPageWords.length > 0,
      ),
    [puzzle, words, lengthCounts],
  );

  // Her best find, from that same pass rather than a third walk over found.
  const bestWord = useMemo(() => bestOf(words), [words]);

  // Completion is the set, the one place an X of Y belongs. The count comes from
  // the tier, the same source the bar reads, so the two can never diverge.
  const setFound = tier.setFound;
  const setTotal = tier.setTotal;

  /**
   * The off-page finds bucketed by rung, alphabetical within each. The length of
   * a bucket is the summary tally, so the number on the trigger and the list it
   * opens are the same data: the count can never overstate the list.
   */
  const rungWords = useMemo(() => {
    const buckets: Record<LadderRung, Word[]> = {
      uncommon: [],
      rare: [],
      mythic: [],
    };
    for (const w of words) {
      if (isLadder(w.category)) buckets[w.category].push(w);
    }
    for (const r of LADDER_RUNGS) {
      buckets[r].sort((a, b) => a.word.localeCompare(b.word));
    }
    return buckets;
  }, [words]);

  /**
   * Which rung lists are open. Independent by rung: opening Rare never collapses
   * Mythic, so a list she is reading is only ever closed by her own tap.
   */
  const [openRungs, setOpenRungs] = useState<ReadonlySet<LadderRung>>(
    () => new Set(),
  );
  const toggleRung = (rung: LadderRung) =>
    setOpenRungs((open) => {
      const next = new Set(open);
      if (!next.delete(rung)) next.add(rung);
      return next;
    });

  // The basket words not found, once the board has ended: the peach of a
  // word among them, and nothing from outside the basket. Longest first.
  const missed = useMemo(() => {
    if (!ended) return [];
    const have = new Set(found);
    return [...puzzle.commonWords]
      .filter((w) => !have.has(w))
      .sort((a, b) => b.length - a.length || a.localeCompare(b));
  }, [ended, puzzle, found]);
  const missedLengths = [
    ...new Set(
      missed.filter((w) => w !== puzzle.sourceWord).map((w) => w.length),
    ),
  ];
  const offerEnd =
    onEnd !== undefined && !ended && found.length > 0 && setFound < setTotal;

  // As the board ends here: the section into view, as little as it takes and
  // without a smooth scroll, then the focus on its heading.
  const missedHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const heading = missedHeading.current;
    if (endedPulse === 0 || !heading) return;
    const section = heading.closest('section');
    if (section && typeof section.scrollIntoView === 'function')
      section.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    heading.focus({ preventScroll: true });
  }, [endedPulse]);

  // Stable ids so each trigger can point at the panel it controls.
  const idBase = useId();
  const panelId = (rung: LadderRung) => `${idBase}-rung-${rung}`;
  // Every chip opens a card, so one hint serves them all.
  const hintId = `${idBase}-hint`;

  const renderChip = (w: Word) => (
    <li key={w.word} className="found__word-item" role="listitem">
      <button
        type="button"
        className={`found__word found__word--${w.category}`}
        data-opens-card
        aria-label={
          ladder
            ? `${w.word}, ${categoryName(w.category, theme, costume)}, ${w.score} ${w.score === 1 ? 'point' : 'points'}`
            : `${w.word}, ${categoryName(w.category, theme, costume)}`
        }
        aria-describedby={hintId}
        onClick={(e) => {
          e.currentTarget.focus();
          onWordTap(w.word, e.currentTarget);
        }}
      >
        <Mark
          category={w.category}
          costume={costume}
          glint={
            w.category === 'mythic' && glint?.word === w.word ? glint.seq : null
          }
        />
        <span className="found__wordtext">{w.word}</span>
        {/* Every find shows what it is worth, set words included. The score is
            the one already classified above, so the number on a chip is the
            same number the bar and the total counted, never a local sum.
            Withheld where there is no ladder: every word would read the same
            baseline, which is a column of noise rather than information. */}
        {ladder && <span className="found__points">+{w.score}</span>}
        {isLadder(w.category) && (
          /* Hiding rung-note for now */
          <span className="found__rung-note">
            {RUNG_NAMES[w.category].toLowerCase()}
          </span>
        )}
        {/* hiding for now */}
        <span className="found__disclosure" aria-hidden="true">
          +
        </span>
      </button>
    </li>
  );

  /**
   * A missing basket word: the open mark and the word in a dashed outline,
   * and no points, since it earned none. Opens its card as a find does, and
   * says "not found" where a find says its points.
   */
  const renderMissed = (word: string) => {
    const peach = word === puzzle.sourceWord;
    return (
      <li key={word} className="found__word-item" role="listitem">
        <button
          type="button"
          className={
            'found__word found__word--missed' +
            (peach ? ' found__word--missed-source' : '')
          }
          data-opens-card
          aria-label={`${word}, ${peach ? PEACH_OF_A_WORD : copy(theme).keyOnPage}, ${NOT_FOUND}`}
          aria-describedby={hintId}
          onClick={(e) => {
            e.currentTarget.focus();
            onMissedTap?.(word, e.currentTarget);
          }}
        >
          <span
            className={peach ? 'mark mark--missed-source' : 'mark mark--missed'}
            aria-hidden="true"
          />
          <span className="found__wordtext">{word}</span>
        </button>
      </li>
    );
  };

  return (
    <section className="found" aria-label="Words found">
      <span id={hintId} hidden>
        {OPENS_CARD_HINT}
      </span>
      <h2 className="found__title">{copy(theme).glossaryTitle}</h2>

      {/* Nothing to summarise on an empty board; the summary appears with the
          first find, so the start stays an invitation, not a wall of zeros. */}
      {found.length > 0 && (
        <div className="summary">
          <ul className="summary__stats">
            <li className="summary__stat summary__stat--set">
              <span className="mark mark--set" aria-hidden="true" />
              <span className="summary__statline">
                {setFound} of {setTotal} words
              </span>
            </li>
            {ladder &&
              LADDER_RUNGS.map((r) => {
                const count = rungWords[r].length;
                const open = openRungs.has(r);
                return (
                  <li key={r} className={`summary__stat summary__stat--${r}`}>
                    <span className={`mark mark--${r}`} aria-hidden="true" />
                    {/* A rung she has nothing at is a tally, not a control: a
                      plain span, so it neither looks tappable nor appears in
                      the accessibility tree as a button that does nothing. */}
                    {count === 0 ? (
                      <span className="summary__statline">
                        {count} {RUNG_NAMES[r]}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="summary__statline summary__rung"
                        aria-expanded={open}
                        aria-controls={panelId(r)}
                        onClick={() => toggleRung(r)}
                      >
                        {count} {RUNG_NAMES[r]}
                        {/* The state and the action, spoken but not printed: the
                          visible tally stays a tally. */}
                        <span className="visually-hidden">
                          {open
                            ? ', hide the words you found'
                            : ', show the words you found'}
                        </span>
                      </button>
                    )}
                  </li>
                );
              })}
            <li className="summary__stat summary__stat--total">
              <span className="summary__statline">
                {found.length} {found.length === 1 ? 'word' : 'words'} found
              </span>
            </li>
          </ul>

          {/* The trophy case: her finds at a rung, and never how many exist
              there. A denominator would turn open-ended discovery into a grind.

              The count gates the panel as well as the trigger: FoundList is not
              keyed by puzzle, so a rung left open on the last rack would
              otherwise reopen empty on a rack with nothing at it. */}
          {ladder &&
            LADDER_RUNGS.filter(
              (r) => openRungs.has(r) && rungWords[r].length > 0,
            ).map((r) => (
              <div
                key={r}
                id={panelId(r)}
                // A named group, not a landmark region: three panels toggling in
                // and out of a screen reader's landmark list is noise for lists
                // this short, and the name still announces what opened.
                role="group"
                aria-label={`${RUNG_NAMES[r]} words you found`}
                className="summary__rungpanel"
              >
                {/* The same chip and the same definition path as the grid, so a
                  word behaves identically wherever she taps it. */}
                <ul className="found__words">{rungWords[r].map(renderChip)}</ul>
              </div>
            ))}

          {/* The one progress bar, here in the glossary where the totals live.
              It carries the named tier, the bold points total, the two-color
              set-versus-off-page climb, and the explicit Set and Off-page numbers
              beneath it. There is no second bar under the input. */}
          {ladder && showTier && <TierMeter tier={tier} theme={theme} />}

          {/* Her best find, sitting with the tier and the points it belongs
              beside. Deliberately not announced: it changes often during normal
              play, and a stream of announcements for a frequently-changing stat
              is noise. It is a stat to read, not an event to hear, so the two
              existing live regions stay as they are and no third one is added.

              The label carries no metaphor, so it stays shared across themes
              rather than going through themeCopy. */}
          {ladder && bestWord !== null && (
            <div className="summary__best">
              <span className="summary__bestlabel">Best word</span>
              {/* The same chip the word list below renders, so the mark, the
                  colour and the points agree by construction, not by copying. */}
              <ul className="found__words">{renderChip(bestWord)}</ul>
            </div>
          )}

          {summaryExtra}
        </div>
      )}

      {found.length === 0 ? (
        <p className="found__empty">{copy(theme).emptyGlossary}</p>
      ) : (
        groups.map((g) => (
          <section className="found__group" key={g.length}>
            <div className="found__grouphead">
              <h3 className="found__grouplen">{g.length} letters</h3>
              {g.setTotal > 0 && (
                <span className="found__groupcount">
                  {g.setFound} of {g.setTotal}
                </span>
              )}
            </div>
            {/* The count above describes the set list only. Off-page finds of
                the same length follow in their own list, never counted. */}
            {g.setWords.length > 0 && (
              <ul className="found__words found__words--set">
                {g.setWords.map(renderChip)}
              </ul>
            )}
            {/* Only when a row carries both: a quiet aside framing the off-page
                finds as extras, so the count above never reads as describing
                them. Set-only rows stay clean and label-free. */}
            {g.setWords.length > 0 && g.offPageWords.length > 0 && (
              <p className="found__alsofound">also found</p>
            )}
            {g.offPageWords.length > 0 && (
              <ul className="found__words found__words--offpage">
                {g.offPageWords.map(renderChip)}
              </ul>
            )}
          </section>
        ))
      )}

      {missed.length > 0 && (
        <section className="missed" aria-labelledby={`${idBase}-missed`}>
          <h3
            className="missed__heading"
            id={`${idBase}-missed`}
            tabIndex={-1}
            ref={missedHeading}
          >
            {MISSED_COPY[theme].heading}
          </h3>
          {missed.includes(puzzle.sourceWord) && (
            <div className="missed__group">
              <p className="missed__label">{PEACH_OF_A_WORD}</p>
              <ul className="found__words">
                {renderMissed(puzzle.sourceWord)}
              </ul>
            </div>
          )}
          {missedLengths.map((length) => (
            <div className="missed__group" key={length}>
              <p className="missed__label">{length} letters</p>
              <ul className="found__words">
                {missed
                  .filter((w) => w.length === length && w !== puzzle.sourceWord)
                  .map(renderMissed)}
              </ul>
            </div>
          ))}
        </section>
      )}

      {ladder && (
        <div className="legend" aria-hidden="true">
          <span className="legend__caption">Key</span>
          <span>
            <span className="mark mark--set" /> {copy(theme).keyOnPage}
          </span>
          {LADDER_RUNGS.map((r) => (
            <span key={r}>
              <span className={`mark mark--${r}`} /> {RUNG_NAMES[r]}
            </span>
          ))}
          <span>
            <Mark category="source" costume={costume} /> {PEACH_OF_A_WORD}
          </span>
          {missed.length > 0 && (
            <span>
              <span className="mark mark--missed" /> {NOT_FOUND}
            </span>
          )}
        </div>
      )}

      {offerEnd && <MissedButton theme={theme} onClick={onEnd} />}
    </section>
  );
}
