import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  computeTier,
  createEndlessSource,
  endlessMayShow,
  endlessWords,
  createPuzzle,
  dailyRackOrder,
  dailySourceWord,
  dayIndex,
  guardedRackOrder,
  normalizeGuess,
  STORAGE_EPOCH,
  STREAK_TIER_INDEX,
  validateGuess,
  type GuessResult,
  type Puzzle,
  type TierStanding,
} from '@/engine/index.ts';
import { sourceFoundAnnouncement, sourceFoundMessage } from './themeCopy.ts';
import { findLine, type WellLine } from './wellLine.ts';
import { suggestedLine, suggestedSpoken } from '@/flags/model.ts';
import type { Theme } from './useTheme.ts';
import type { GameData } from '@/data/gameData.ts';
import type { SourceEntry } from '@/data/types.ts';
import type { AudioEngine } from '@/audio/AudioEngine.ts';
import { GameStorage, STORAGE_KEY } from '@/persistence/storage.ts';

export type Mode = 'daily' | 'endless';

export interface Tile {
  readonly id: number;
  readonly letter: string;
}

/**
 * What a feedback line says. Most lines are fixed text, settled the moment they
 * are produced. The source-word find is the one skinned line: state records the
 * find, never its wording, so the view supplies the active theme's framing and a
 * theme switch re-skins it live. The same split the rank label already uses.
 */
export type MessageBody =
  | { readonly kind: 'plain'; readonly text: string }
  // "rand: not in the word list.", holding the word the game refused, which
  // the line names and the flag at the well's edge suggests. The other
  // refusals have no word to suggest.
  | { readonly kind: 'refused'; readonly word: string }
  | { readonly kind: 'source-found'; readonly word: string }
  // Any other find: `tel, 5 points`, led by its rarity's mark when it has one.
  // The same form in both themes and in the app, so it is settled at find
  // time like a plain line; only the mark's drawing follows the theme.
  | { readonly kind: 'find'; readonly word: string; readonly line: WellLine };

export interface Message {
  readonly body: MessageBody;
  readonly tone: 'info' | 'success' | 'error';
}

/**
 * The spoken twin of a message body. The source-word find carries the word (the
 * live region names it, the visible line leaves that to the reveal card) and the
 * tail: the rank or completion cue that follows the framing and is never skinned.
 */
export type AnnouncementBody =
  | { readonly kind: 'plain'; readonly text: string }
  | {
      readonly kind: 'source-found';
      readonly word: string;
      readonly tail: string;
    };

export interface Announcement {
  readonly body: AnnouncementBody;
  /** Bumped each time so screen readers re-announce identical text. */
  readonly seq: number;
}

/**
 * The last Mythic find made on this board, by play. A restored board has none,
 * so a Mythic already in the list when the board opens never glints. `seq`
 * counts them, so two Mythic finds of the same word cannot look alike. What the
 * view does with it, and when it does nothing, is `Game`'s.
 */
export interface Glint {
  readonly word: string;
  readonly seq: number;
}

/** What the message line reads under the active theme. */
export function messageText(message: Message, theme: Theme): string {
  const { body } = message;
  if (body.kind === 'plain') return body.text;
  if (body.kind === 'refused') return refusalLine(body.word);
  if (body.kind === 'find') return body.line.shown;
  return sourceFoundMessage(theme);
}

/** What the live region announces under the active theme. */
export function announcementText(
  announcement: Announcement,
  theme: Theme,
): string {
  const { body } = announcement;
  return body.kind === 'plain'
    ? body.text
    : sourceFoundAnnouncement(theme, body.word) + body.tail;
}

/**
 * The text the live region holds. An announcement is a point in time, not a
 * label: it is resolved in the theme that was on screen when it fired and then
 * held still. A screen reader speaks a polite region whenever its text changes,
 * so re-resolving on a theme switch would speak a stale find over again, with
 * no new find behind it. The visible message is a label and does re-skin live.
 *
 * Keyed by the announcement itself, which the reducer already counts. The count
 * is per mode (each slice starts its own at zero), so the key names the mode
 * too, or a fresh Endless would read as the daily's last event.
 *
 * The key comes back with the text, for the live region to key the line's
 * node on. A region says its line when it changes, and the same text set
 * again changes nothing, so a second "Not in the word list." or "Already
 * found." went unsaid (W1, the accessibility report's 26 November update). A
 * new node for each announcement is a change every time.
 */
export interface AnnouncedText {
  /** The line, as it was when it happened. */
  text: string;
  /** The announcement it says, for keying the line's node. */
  key: string;
}

export function useAnnouncedText(
  announcement: Announcement,
  /**
   * What the sequence is counted within. The daily passes its mode, because
   * each mode starts its own count at zero and a fresh Endless would otherwise
   * read as the daily's last event. Any caller with a single slice can pass a
   * constant. Typed as a string rather than a `Mode` so a board that is neither
   * mode still namespaces its own count.
   */
  scope: string,
  theme: Theme,
): AnnouncedText {
  const [spoken, setSpoken] = useState<AnnouncedText>({ key: '', text: '' });
  const key = `${scope}:${announcement.seq}`;
  // Settling this during render (React's own adjust-state-on-change pattern)
  // keeps the region and the visible message in one paint, so the two never
  // disagree about which find is the current one.
  if (spoken.key !== key) {
    setSpoken({ key, text: announcementText(announcement, theme) });
  }
  return spoken;
}

/**
 * One mode's game. Daily and Endless each hold their own slice, so switching
 * modes is a view change and never disturbs the other.
 */
export interface Slice {
  puzzle: Puzzle;
  sourceEntry: SourceEntry | undefined;
  /** Calendar day for the daily; null for endless. */
  dayIndex: number | null;
  tiles: Tile[];
  rackOrder: number[];
  composing: number[];
  found: string[];
  foundSet: Set<string>;
  tier: TierStanding;
  totalScore: number;
  sourceRevealed: boolean;
  revealOpen: boolean;
  /** The one-time Edition Complete card is showing. Transient, never persisted. */
  editionOpen: boolean;
  message: Message | null;
  announcement: Announcement;
  glint: Glint | null;
  /**
   * The board was ended (decided 10 December 2026): its missing basket words
   * show, and it takes no more finds, by any way in.
   */
  ended: boolean;
}

export interface SlicePayload {
  puzzle: Puzzle;
  sourceEntry: SourceEntry | undefined;
  dayIndex: number | null;
  restoreFound: string[];
  /** Ended before, as the save has it. */
  ended?: boolean;
}

interface Game {
  mode: Mode;
  daily: Slice;
  /** Null until Endless is first entered, then persists until New Puzzle. */
  endless: Slice | null;
  /**
   * A saved Endless puzzle couldn't be rebuilt, and the next one dealt in its
   * place says so. Cleared by any puzzle dealt.
   */
  endlessLost: boolean;
}

/** The flattened view the UI reads: the active slice plus the current mode. */
export type GameView = Slice & { mode: Mode };

export type Action =
  | { type: 'SET_MODE'; mode: Mode }
  | { type: 'SET_ENDLESS'; slice: Slice }
  | { type: 'ADD_TILE'; id: number }
  | { type: 'ADD_LETTER'; letter: string }
  | { type: 'REMOVE_LAST' }
  | { type: 'CLEAR' }
  | { type: 'SHUFFLE' }
  | { type: 'SUBMIT_RESULT'; result: GuessResult }
  | { type: 'SUGGESTED'; word: string; sent: boolean }
  | { type: 'OPEN_REVEAL' }
  | { type: 'CLOSE_REVEAL' }
  | { type: 'CLOSE_EDITION' }
  | { type: 'PREVIEW'; kind: string }
  /** Ends the board on show: it takes no more finds, and its missing words show. */
  | { type: 'END_BOARD' }
  /** Today's basket as saved, with finds another tab made, and its end. */
  | { type: 'SYNC_DAILY'; saved: readonly string[]; ended: boolean };

function shuffled<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * A random rack order that will not lead with the crown.
 *
 * The Shuffle button must stay unpredictable, so it cannot walk the daily's
 * seed stream: it redraws from `Math.random` and rejects, where the daily takes
 * the next seeded permutation. Different recovery, same predicate, which is the
 * half that has to agree. The rejection is silent by design; a "reshuffled you"
 * tell would confirm the answer the rack just leaked.
 */
function guardedShuffle(slice: Slice, ids: readonly number[]): number[] {
  const letters = slice.puzzle.letters;
  return guardedRackOrder(letters, slice.puzzle.sourceWord, () =>
    shuffled(ids),
  );
}

function tilesFor(puzzle: Puzzle): Tile[] {
  return [...puzzle.letters].map((letter, id) => ({ id, letter }));
}

export function buildSlice(payload: SlicePayload): Slice {
  const tiles = tilesFor(payload.puzzle);
  const found = payload.restoreFound.filter((w) =>
    payload.puzzle.validationWords.has(w),
  );
  const tier = computeTier(new Set(found), payload.puzzle);
  return {
    puzzle: payload.puzzle,
    sourceEntry: payload.sourceEntry,
    dayIndex: payload.dayIndex,
    tiles,
    // The daily rack is seeded from the source word, so every player on a
    // given day opens the same rack; Endless is a private stream and stays
    // random. Both go through the same giving-away guard.
    rackOrder:
      payload.dayIndex !== null
        ? dailyRackOrder(payload.puzzle.letters, payload.puzzle.sourceWord)
        : guardedRackOrder(
            payload.puzzle.letters,
            payload.puzzle.sourceWord,
            () => shuffled(tiles.map((t) => t.id)),
          ),
    composing: [],
    found,
    foundSet: new Set(found),
    tier,
    // The score is the points ladder's numerator: every find by length plus its
    // rarity bonus, set and off-page alike. Single-sourced from the tier so the
    // bar, the label, and this readout can never disagree.
    totalScore: tier.score,
    sourceRevealed: found.includes(payload.puzzle.sourceWord),
    revealOpen: false,
    // Rehydrated games never reopen the card; it fires only on the live moment.
    editionOpen: false,
    message: null,
    announcement: { body: { kind: 'plain', text: '' }, seq: 0 },
    glint: null,
    ended: payload.ended ?? false,
  };
}

/** What an ended board refuses: anything that makes, moves or finds a word. */
const ENDED_REFUSES: ReadonlySet<Action['type']> = new Set([
  'ADD_TILE',
  'ADD_LETTER',
  'REMOVE_LAST',
  'CLEAR',
  'SHUFFLE',
  'SUBMIT_RESULT',
  'SUGGESTED',
  'PREVIEW',
]);

function letterOf(slice: Slice, id: number): string {
  return slice.tiles[id]?.letter ?? '';
}

function bump(prev: Announcement, body: AnnouncementBody): Announcement {
  return { body, seq: prev.seq + 1 };
}

/**
 * Said once, on the puzzle dealt in place of a saved Endless puzzle that
 * couldn't be rebuilt, so a new one is never passed off as the old.
 */
export const LOST_ENDLESS_LINE =
  "Your last Endless puzzle couldn't be brought back, so here's a new one.";

function withLostEndlessLine(slice: Slice): Slice {
  const body = { kind: 'plain', text: LOST_ENDLESS_LINE } as const;
  return {
    ...slice,
    message: { body, tone: 'info' },
    announcement: bump(slice.announcement, body),
  };
}

/**
 * A refusal names the word it refused, shown and said the same, as the app's
 * well does (Antoine, 14 December: "naming the word helps without the flag").
 */
function refusalLine(word: string): string {
  return `${word}: not in the word list.`;
}

function messageForRejection(
  result: Exclude<GuessResult, { kind: 'valid' }>,
  word: string,
): string {
  switch (result.kind) {
    case 'too-short':
      return 'Three letters or more.';
    case 'not-a-word':
      return refusalLine(word);
    case 'already-found':
      return 'Already found.';
  }
}

/** Gameplay actions, applied to whichever slice is active. */
export function reduceSlice(slice: Slice, action: Action): Slice {
  if (slice.ended && ENDED_REFUSES.has(action.type)) return slice;
  switch (action.type) {
    case 'END_BOARD':
      return slice.ended
        ? slice
        : { ...slice, ended: true, composing: [], message: null };

    // Starting a word ends the last one's message.
    //
    // The message and the composed word now share one slot: it renders inside
    // the stick, where it replaces the placeholder. See `ComposingStick`.
    // Merely hiding it while letters are on the stick would look equivalent and
    // is not, because deleting back to an empty stick would bring a stale
    // rejection back, an answer to a question nobody had asked.
    //
    // `announcement` is deliberately untouched. Its `seq` drives the live
    // region, and clearing a message is not an event worth speaking; bumping it
    // here would re-announce on every tile that landed. The app makes the same
    // split for the same reason (`GameModel.addTile` leaves `feedbackSeq`).
    case 'ADD_TILE':
      if (slice.composing.includes(action.id)) return slice;
      return {
        ...slice,
        composing: [...slice.composing, action.id],
        message: null,
      };

    case 'ADD_LETTER': {
      const id = slice.rackOrder.find(
        (tileId) =>
          letterOf(slice, tileId) === action.letter &&
          !slice.composing.includes(tileId),
      );
      if (id === undefined) return slice;
      // The same clearing ADD_TILE does, for the same reason. See there.
      return { ...slice, composing: [...slice.composing, id], message: null };
    }

    case 'REMOVE_LAST':
      return { ...slice, composing: slice.composing.slice(0, -1) };

    case 'CLEAR':
      return { ...slice, composing: [] };

    case 'SHUFFLE':
      return { ...slice, rackOrder: guardedShuffle(slice, slice.rackOrder) };

    case 'SUBMIT_RESULT': {
      const { result } = action;
      if (result.kind !== 'valid') {
        const word = slice.composing.map((id) => letterOf(slice, id)).join('');
        const text = messageForRejection(result, word);
        const body: MessageBody =
          result.kind === 'not-a-word'
            ? { kind: 'refused', word }
            : { kind: 'plain', text };
        return {
          ...slice,
          composing: [],
          message: { body, tone: 'error' },
          announcement: bump(slice.announcement, { kind: 'plain', text }),
        };
      }

      const found = [...slice.found, result.word];
      const foundSet = new Set(found);
      const tier = computeTier(foundSet, slice.puzzle);
      const justRevealed = result.isSourceWord && !slice.sourceRevealed;
      // Edition Complete stays a set-completion event (every set word found),
      // decoupled from the points ladder. Non-terminal: play continues. Stage 2
      // retargets this to the true-completion crown.
      const justComplete =
        slice.tier.setFound < slice.tier.setTotal &&
        tier.setFound >= tier.setTotal;

      const line = findLine(result.word, result.score, result.rung);
      // Rank name is theme-skinned in the view; the spoken cue stays generic.
      // The crown name is theme-skinned in the view; the spoken cue stays
      // generic, like the tier-up cue. Completion is the word-count peak.
      const tail = justComplete
        ? ' Completed. Every common word found.'
        : tier.index > slice.tier.index
          ? ' New rank.'
          : '';
      // The screen reader hears the rung on every off-page find ("Rare find:
      // ..."), where the eye sees its mark. One `WellLine` for both.
      const announceBody: AnnouncementBody = result.isSourceWord
        ? { kind: 'source-found', word: result.word, tail }
        : { kind: 'plain', text: line.spoken + tail };

      const messageBody: MessageBody = result.isSourceWord
        ? { kind: 'source-found', word: result.word }
        : { kind: 'find', word: result.word, line };

      return {
        ...slice,
        composing: [],
        found,
        foundSet,
        tier,
        totalScore: tier.score,
        sourceRevealed: slice.sourceRevealed || result.isSourceWord,
        revealOpen: justRevealed ? true : slice.revealOpen,
        editionOpen: justComplete ? true : slice.editionOpen,
        message: { body: messageBody, tone: 'success' },
        announcement: bump(slice.announcement, announceBody),
        glint:
          result.rung === 'mythic'
            ? { word: result.word, seq: (slice.glint?.seq ?? 0) + 1 }
            : slice.glint,
      };
    }

    // The refused word, suggested: its confirmation takes the refusal's
    // place. Only while that refusal is still the line on show, since the
    // send answers later. Once a letter has landed the line is gone, and a
    // confirmation set then would come back when the stick is emptied,
    // answering nothing. See `ADD_TILE`.
    case 'SUGGESTED': {
      const body = slice.message?.body;
      if (
        slice.composing.length > 0 ||
        body?.kind !== 'refused' ||
        body.word !== action.word
      ) {
        return slice;
      }
      const text = suggestedLine(action.word, action.sent);
      return {
        ...slice,
        message: { body: { kind: 'plain', text }, tone: 'success' },
        announcement: bump(slice.announcement, {
          kind: 'plain',
          text: suggestedSpoken(action.word, action.sent),
        }),
      };
    }

    case 'OPEN_REVEAL':
      return { ...slice, revealOpen: true };

    case 'CLOSE_REVEAL':
      return { ...slice, revealOpen: false };

    case 'CLOSE_EDITION':
      return { ...slice, editionOpen: false };

    // Dev only: jump straight to a big moment. Gated at the dispatch site so it
    // is unreachable in a production build.
    case 'PREVIEW': {
      const source = slice.puzzle.sourceWord;
      const all = [...slice.puzzle.commonWords];
      const nonSource = all.filter((w) => w !== source);
      let words = all;
      let revealOpen = false;
      let editionOpen = false;
      if (action.kind === 'source-reveal') {
        words = [source];
        revealOpen = true;
      } else if (action.kind === 'tier-up') {
        // A high rung, not complete: source plus all but one other word.
        words = [
          source,
          ...nonSource.slice(0, Math.max(0, nonSource.length - 1)),
        ];
      } else if (action.kind === 'edition-complete') {
        editionOpen = true;
      } else {
        return slice;
      }
      const foundSet = new Set(words);
      const tier = computeTier(foundSet, slice.puzzle);
      return {
        ...slice,
        found: words,
        foundSet,
        tier,
        totalScore: tier.score,
        sourceRevealed: words.includes(source),
        revealOpen,
        editionOpen,
      };
    }

    default:
      return slice;
  }
}

/**
 * Another tab's finds, into the daily. Only what the finds decide moves: the
 * list, the points, the rank and whether the peach of a word is out. The rack,
 * the letters being typed, the line in the well and any open card stay as
 * they are, and nothing is said or celebrated, since the find was made and
 * heard in the other tab.
 *
 * The list takes the save's order, which a reload would show, then anything
 * this tab holds that the save doesn't. A word is only ever added, and a save
 * that adds nothing returns the same game, so the two tabs settle rather than
 * answer each other's saves.
 */
function syncDaily(game: Game, saved: readonly string[], ended: boolean): Game {
  // Ended in another tab: this one ends too, with its list as it stands.
  if (ended && !game.daily.ended)
    game = { ...game, daily: reduceSlice(game.daily, { type: 'END_BOARD' }) };
  const d = game.daily;
  const known = saved.filter((w) => d.puzzle.validationWords.has(w));
  if (known.every((w) => d.foundSet.has(w))) return game;
  const found = [...new Set([...known, ...d.found])];
  const foundSet = new Set(found);
  const tier = computeTier(foundSet, d.puzzle);
  return {
    ...game,
    daily: {
      ...d,
      found,
      foundSet,
      tier,
      totalScore: tier.score,
      sourceRevealed: d.sourceRevealed || foundSet.has(d.puzzle.sourceWord),
    },
  };
}

function reduce(game: Game, action: Action): Game {
  switch (action.type) {
    // The toggle is a view change only: it never regenerates either puzzle.
    case 'SET_MODE':
      return game.mode === action.mode ? game : { ...game, mode: action.mode };

    // First entry into Endless, and New Puzzle, both replace only this slice.
    case 'SET_ENDLESS':
      return { ...game, endless: action.slice, endlessLost: false };

    // The daily's, whichever board is on show.
    case 'SYNC_DAILY':
      return syncDaily(game, action.saved, action.ended);

    default: {
      if (game.mode === 'endless') {
        if (!game.endless) return game;
        const next = reduceSlice(game.endless, action);
        return next === game.endless ? game : { ...game, endless: next };
      }
      const next = reduceSlice(game.daily, action);
      return next === game.daily ? game : { ...game, daily: next };
    }
  }
}

/**
 * The play surface, and only it: the letters on the stick, the rack, and the
 * six actions a hand can take. Narrower than `GameApi` on purpose.
 *
 * `ComposingStick`, `TypeCase`, `Controls` and `useGlobalKeys` are typed against
 * this rather than the whole API, so they can be driven by anything that plays a
 * rack. `GameApi` satisfies it structurally, so the daily passes itself
 * unchanged and nothing about its behaviour moves.
 */
export interface PlayApi {
  state: {
    tiles: readonly Tile[];
    rackOrder: readonly number[];
    composing: readonly number[];
    message: Message | null;
    /** The reveal owns the keyboard while it is up. */
    revealOpen: boolean;
  };
  composedWord: string;
  addTile: (id: number) => void;
  addLetter: (letter: string) => void;
  removeLast: () => void;
  clear: () => void;
  shuffle: () => void;
  submit: () => void;
}

export interface GameApi {
  state: GameView;
  composedWord: string;
  addTile: (id: number) => void;
  addLetter: (letter: string) => void;
  removeLast: () => void;
  clear: () => void;
  shuffle: () => void;
  submit: () => void;
  setMode: (mode: Mode) => void;
  newEndless: () => void;
  openReveal: () => void;
  closeReveal: () => void;
  closeEdition: () => void;
  /**
   * The refused word on show was suggested, and went (`sent`) or is saved to
   * go later. Its confirmation replaces the refusal, if that is still the line.
   */
  suggested: (word: string, sent: boolean) => void;
  toggleMute: () => void;
  muted: boolean;
  streak: number;
  /**
   * Increments once on the submit that completes the set, the same beat the
   * Edition cue plays. A monotonic pulse, not the editionOpen flag: editionOpen
   * lives per slice and toggles on a mode switch, which would re-fire a burst.
   */
  editionPulse: number;
  /** Today's board, whichever board is on show: Peach rush plays its puzzle. */
  daily: Slice;
  /**
   * A run's words, into today's basket: merged into the save first, after
   * what it holds, so no find is lost to a stale tab, then onto the board.
   * Like another tab's finds, they move the list, the points and the rank,
   * and nothing is said or celebrated; the run said its own finds.
   */
  carry: (words: readonly string[]) => void;
  /**
   * End the board on show (decided 10 December 2026), once the save agrees:
   * today's daily for every tab, or the Endless puzzle in play. Returns
   * whether it ended. The save refuses a board with no find.
   */
  endBoard: () => boolean;
}

export function useGame(
  data: GameData,
  audio: AudioEngine,
  storage: GameStorage = new GameStorage(),
): GameApi {
  // The day the page opened on, which the daily stays on until a reload, and
  // which Endless counts the days that have passed from.
  const [openedOn] = useState(() => new Date());
  const makeDailyPayload = useCallback((): SlicePayload => {
    const today = openedOn;
    // Two epochs on purpose. The crown is selected from the calendar's movable
    // epoch (re-anchored by a regeneration), but the storage and streak key is
    // days since the fixed STORAGE_EPOCH, so re-anchoring the calendar never
    // shifts day keys and a streak survives a regeneration with no migration.
    const { epoch, words } = data.dailyCalendar;
    const idx = dayIndex(today, STORAGE_EPOCH);
    const word = dailySourceWord(words, today, epoch);
    return {
      puzzle: createPuzzle(
        word,
        data.dictionary,
        data.commonPool,
        data.beyond70Pool,
        data.beyond95Pool,
      ),
      sourceEntry: data.sourceEntry(word),
      dayIndex: idx,
      restoreFound: storage.loadDayProgress(idx, word),
      ended: storage.dayEnded(idx, word),
    };
  }, [data, storage, openedOn]);

  const endlessPayload = useCallback(
    (word: string, restoreFound: string[], ended = false): SlicePayload => ({
      puzzle: createPuzzle(
        word,
        data.dictionary,
        data.commonPool,
        data.beyond70Pool,
        data.beyond95Pool,
      ),
      sourceEntry: data.sourceEntry(word),
      dayIndex: null,
      restoreFound,
      ended,
    }),
    [data],
  );

  const [game, dispatch] = useReducer(reduce, undefined, (): Game => {
    const daily = buildSlice(makeDailyPayload());
    // A saved puzzle is rebuilt from its word alone, even one that has left
    // the calendar or has no card entry: the card shows the word without one.
    const stored = storage.loadEndless();
    const saved = stored && stored !== 'lost' ? stored : null;
    // A saved puzzle on today's word or a day still to come would show that
    // day's letters early, so a new one is dealt, said as a lost one is.
    const { epoch, words } = data.dailyCalendar;
    const early =
      saved !== null &&
      !endlessMayShow(saved.sourceWord, words, openedOn, epoch);
    const endless =
      saved && !early
        ? buildSlice(
            endlessPayload(saved.sourceWord, saved.found, saved.ended === true),
          )
        : null;
    // The board the player was on, the same day: Endless reopens if it was
    // the board in play today. A new day opens on the daily.
    const reopen = storage.endlessOpenOn() === daily.dayIndex;
    return {
      mode: reopen ? 'endless' : 'daily',
      daily,
      endless,
      endlessLost: stored === 'lost' || early,
    };
  });

  const active =
    game.mode === 'endless' && game.endless ? game.endless : game.daily;

  /**
   * The endless cycle. Held in a ref rather than a memo because the cursor is
   * the whole guarantee: React may discard a memo, and a discarded cycle would
   * quietly start repeating. Both the pool and the daily word are fixed for
   * the life of a session, so in practice the cursor is built once; the guard is
   * there so a future regeneration of either cannot leave a stale exclusion.
   *
   * The cycle is per session by design, not persisted. See the comment on
   * createEndlessSource: a stored position would need the drawn set stored with
   * it to survive the calendar growing, and the repeats that actually bite
   * happen inside a single sitting.
   */
  const endlessCursor = useRef<{
    words: readonly string[];
    dailyWord: string;
    next: () => string;
  } | null>(null);

  const dailyWord = game.daily.puzzle.sourceWord;
  const endlessWord = game.endless?.puzzle.sourceWord;

  // The boards whose day has passed, counted from the day the page opened
  // on, so a page left open past midnight never deals the new day's.
  const endlessPool = useMemo(
    () =>
      endlessWords(
        data.dailyCalendar.words,
        openedOn,
        data.dailyCalendar.epoch,
      ),
    [data, openedOn],
  );

  const freshEndlessSlice = useCallback((): Slice => {
    const words = endlessPool;
    const held = endlessCursor.current;
    // Endless draws from the calendar's days that have passed, so a sub-floor
    // word never headlines endless, and no day's letters show before its day.
    // Today's daily word is excluded so the two modes never serve the same
    // rack on the same day, and the word already on screen seeds the boundary
    // so a rehydrated game is not handed straight back by the first New
    // Puzzle.
    const cursor =
      held && held.words === words && held.dailyWord === dailyWord
        ? held
        : {
            words,
            dailyWord,
            next: createEndlessSource(words, {
              exclude: dailyWord,
              previous: endlessWord,
            }),
          };
    endlessCursor.current = cursor;
    return buildSlice(endlessPayload(cursor.next(), []));
  }, [endlessPool, endlessPayload, dailyWord, endlessWord]);

  const view = useMemo<GameView>(
    () => ({ mode: game.mode, ...active }),
    [game.mode, active],
  );

  const composedWord = useMemo(
    () => active.composing.map((id) => active.tiles[id]?.letter ?? '').join(''),
    [active.composing, active.tiles],
  );

  // Persist daily progress only when durable state changes. The composing word
  // is transient, so keying on found (plus the puzzle identity) keeps tile taps,
  // backspace, clear, and shuffle off the synchronous disk-write path.
  // The save keeps another tab's finds, and hands back the list it saved, so
  // a find this tab hadn't heard about shows here too.
  const dailyDayIndex = game.daily.dayIndex;
  const dailyFound = game.daily.found;
  const dailyWords = game.daily.puzzle.validationWords;
  useEffect(() => {
    if (dailyDayIndex === null) return;
    const saved = storage.saveDayProgress(
      dailyDayIndex,
      dailyWord,
      dailyFound,
      (w) => dailyWords.has(w),
    );
    dispatch({
      type: 'SYNC_DAILY',
      saved,
      ended: storage.dayEnded(dailyDayIndex, dailyWord),
    });
  }, [dailyFound, dailyDayIndex, dailyWord, dailyWords, storage]);

  // Another tab saved: read today's basket again, so this tab's points, list
  // and Share are current, and a word found there is already found here. A
  // page back from the browser's back-forward cache missed the saves made
  // while it was away, so it reads again as well.
  useEffect(() => {
    if (dailyDayIndex === null) return;
    const reread = () =>
      dispatch({
        type: 'SYNC_DAILY',
        saved: storage.loadDayProgress(dailyDayIndex, dailyWord),
        ended: storage.dayEnded(dailyDayIndex, dailyWord),
      });
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === null) reread();
    };
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) reread();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onShow);
    };
  }, [dailyDayIndex, dailyWord, storage]);

  // Same for endless: persist identity plus progress, never the composing word.
  const endlessFound = game.endless?.found;
  useEffect(() => {
    if (endlessWord !== undefined && endlessFound !== undefined) {
      storage.saveEndless(endlessWord, endlessFound);
    }
  }, [endlessFound, endlessWord, storage]);

  // The board in play, so a reload the same day reopens it: Endless with the
  // day it was played on, kept current by each find and New Puzzle, or the
  // daily. Today's day, not the daily's, which stays the day the page opened.
  useEffect(() => {
    storage.saveEndlessOpen(
      game.mode === 'endless' ? dayIndex(new Date(), STORAGE_EPOCH) : null,
    );
  }, [game.mode, endlessWord, endlessFound, storage]);

  // Record the streak once the daily reaches the streak tier.
  const streakRecorded = useRef(false);
  useEffect(() => {
    const d = game.daily;
    if (
      d.dayIndex !== null &&
      d.tier.index >= STREAK_TIER_INDEX &&
      !streakRecorded.current
    ) {
      streakRecorded.current = true;
      storage.recordDailyCleared(d.dayIndex);
    }
  }, [game.daily, storage]);

  // Dev only: force-fire a big moment via ?preview=edition-complete |
  // source-reveal | tier-up. The guard is compiled out of production builds, so
  // the trigger is unreachable in the shipped UI.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const kind = new URLSearchParams(window.location.search).get('preview');
    if (kind) dispatch({ type: 'PREVIEW', kind });
    // So the preview shows the whole beat, including the cute confetti, which
    // rides the completion pulse rather than the editionOpen flag.
    if (kind === 'edition-complete') setEditionPulse((p) => p + 1);
  }, []);

  const carry = useCallback(
    (words: readonly string[]) => {
      if (dailyDayIndex === null) return;
      const saved = storage.saveDayProgress(
        dailyDayIndex,
        dailyWord,
        [...dailyFound, ...words],
        (w) => dailyWords.has(w),
      );
      dispatch({
        type: 'SYNC_DAILY',
        saved,
        ended: storage.dayEnded(dailyDayIndex, dailyWord),
      });
    },
    [dailyDayIndex, dailyWord, dailyFound, dailyWords, storage],
  );

  // The save decides first, so a board ends here only as it ends for a
  // reload and every other tab.
  const onEndless = game.mode === 'endless' && game.endless !== null;
  const endBoard = useCallback((): boolean => {
    const ended = onEndless
      ? endlessWord !== undefined && storage.endEndless(endlessWord)
      : dailyDayIndex !== null && storage.endDay(dailyDayIndex, dailyWord);
    if (ended) dispatch({ type: 'END_BOARD' });
    return ended;
  }, [onEndless, endlessWord, dailyDayIndex, dailyWord, storage]);

  const activeEnded = active.ended;
  const submit = useCallback(() => {
    if (activeEnded) return;
    const word = normalizeGuess(composedWord);
    const result = validateGuess(word, active.puzzle, active.foundSet);
    dispatch({ type: 'SUBMIT_RESULT', result });
    if (result.kind !== 'valid') {
      audio.playInvalid();
      return;
    }
    // Did this find complete the set? Count-based, like the bar: the last set
    // word triggers the grander Edition cue, which takes over from the found cue.
    const wasComplete = active.tier.setFound >= active.tier.setTotal;
    const nowComplete =
      active.tier.setFound + (result.rung === 'set' ? 1 : 0) >=
      active.tier.setTotal;
    if (!wasComplete && nowComplete) {
      audio.playEdition();
      // One coordinated beat: the burst rides the same completion as the cue.
      setEditionPulse((p) => p + 1);
    } else if (result.isSourceWord) audio.playSource();
    else audio.playFound(result.word.length, result.rung);
  }, [
    activeEnded,
    composedWord,
    active.puzzle,
    active.tier,
    active.foundSet,
    audio,
  ]);

  /**
   * A first Endless puzzle, saying so when it stands in for a saved one that
   * couldn't be rebuilt.
   */
  const dealEndless = useCallback(() => {
    const fresh = freshEndlessSlice();
    dispatch({
      type: 'SET_ENDLESS',
      slice: game.endlessLost ? withLostEndlessLine(fresh) : fresh,
    });
  }, [freshEndlessSlice, game.endlessLost]);

  const setMode = useCallback(
    (mode: Mode) => {
      // Generate Endless on first entry only; never regenerate on a switch.
      if (mode === 'endless' && game.endless === null) dealEndless();
      dispatch({ type: 'SET_MODE', mode });
    },
    [game.endless, dealEndless],
  );

  // A reload into Endless with no puzzle to rebuild deals one, before the
  // first paint, so the daily never shows in between.
  useLayoutEffect(() => {
    if (game.mode === 'endless' && game.endless === null) dealEndless();
  }, [game.mode, game.endless, dealEndless]);

  const newEndless = useCallback(() => {
    dispatch({ type: 'SET_ENDLESS', slice: freshEndlessSlice() });
  }, [freshEndlessSlice]);

  const [editionPulse, setEditionPulse] = useState(0);

  const [muted, setMuted] = useState(audio.muted);
  const toggleMute = useCallback(() => {
    const next = !audio.muted;
    audio.setMuted(next);
    setMuted(next);
  }, [audio]);

  const addTile = useCallback(
    (id: number) => {
      dispatch({ type: 'ADD_TILE', id });
      audio.tick();
    },
    [audio],
  );

  const addLetter = useCallback(
    (letter: string) => {
      dispatch({ type: 'ADD_LETTER', letter });
      audio.tick();
    },
    [audio],
  );

  return {
    state: view,
    composedWord,
    addTile,
    addLetter,
    removeLast: useCallback(() => dispatch({ type: 'REMOVE_LAST' }), []),
    clear: useCallback(() => dispatch({ type: 'CLEAR' }), []),
    // Every press makes its sound, even one the guard redraws, so a redraw
    // sounds like any other shuffle and gives nothing away
    shuffle: useCallback(() => {
      dispatch({ type: 'SHUFFLE' });
      audio.playShuffle();
    }, [audio]),
    submit,
    setMode,
    newEndless,
    openReveal: useCallback(() => dispatch({ type: 'OPEN_REVEAL' }), []),
    closeReveal: useCallback(() => dispatch({ type: 'CLOSE_REVEAL' }), []),
    closeEdition: useCallback(() => dispatch({ type: 'CLOSE_EDITION' }), []),
    suggested: useCallback(
      (word: string, sent: boolean) =>
        dispatch({ type: 'SUGGESTED', word, sent }),
      [],
    ),
    toggleMute,
    muted,
    streak: storage.currentStreak(game.daily.dayIndex ?? 0),
    editionPulse,
    daily: game.daily,
    carry,
    endBoard,
  };
}
