import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { Game } from './Game.tsx';
import {
  createListDictionary,
  createListWordSource,
} from '@/data/listSource.ts';
import type { GameData } from '@/data/gameData.ts';
import { NullAudioEngine } from '@/audio/AudioEngine.ts';
import {
  GameStorage,
  STORAGE_KEY,
  type KeyValueStore,
} from '@/persistence/storage.ts';
import { dayIndex, STORAGE_EPOCH } from '@/engine/index.ts';
import { useDefinitions } from './useDefinitions.ts';
import { createFlags, type Flags } from '@/flags/flags.ts';
import { RUSH_OFFER_KEY } from './useRushOffer.ts';

/*
 * Play asks first (Antoine, 27 December 2026): with a Peach rush streak
 * riding on today's run, and the run offered, the start's Play asks before it
 * shows the letters, since they end the run and the streak with it. Never
 * with a run waiting (End's question asks there), a run played, no streak, or
 * no run offered. A made-up board, SERENADE.
 */

let device: Flags;
vi.mock('@/flags/device.ts', () => ({ deviceFlags: () => device }));
vi.mock('./useDefinitions.ts', () => ({ useDefinitions: vi.fn() }));

const WORDS = ['serenade', 'sea', 'near', 'dean', 'ease'];
const data: GameData = {
  dictionary: createListDictionary(WORDS),
  commonPool: createListWordSource(WORDS),
  beyond70Pool: createListWordSource([]),
  beyond95Pool: createListWordSource([]),
  dailyCalendar: {
    epoch: { year: 2026, month: 1, day: 1 },
    words: ['serenade'],
  },
  sourceEntry: () => undefined,
};
const today = () => dayIndex(new Date(), STORAGE_EPOCH);

function store(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

/** A browser that opened the game yesterday, with a run kept on each of these days back. */
function withRuns(...back: number[]): KeyValueStore {
  const s = store();
  const storage = new GameStorage(s);
  storage.saveDayProgress(today() - 1, 'serenade', []);
  for (const n of back)
    storage.saveRun(today() - n, {
      sourceWord: 'serenade',
      words: ['sea', 'near'],
      points: 3,
      peach: false,
      best: { word: 'near', points: 2 },
      endedEarly: false,
      leftMs: 0,
      clockMs: 90_000,
      peachCardOwed: false,
    });
  return s;
}

function renderGame(save: KeyValueStore) {
  return render(
    <Game
      rush
      data={data}
      audio={new NullAudioEngine()}
      storage={new GameStorage(save)}
    />,
  );
}

const start = () => screen.queryByRole('region', { name: 'Today' });
const play = () => within(start()!).getByRole('button', { name: 'Play' });
const startRush = () =>
  within(start()!).getByRole('button', { name: /^Peach rush/ });
const tileLetters = () =>
  [...document.querySelectorAll<HTMLElement>('.case button')]
    .map((b) => b.textContent)
    .join('');
const question = () =>
  screen.queryByRole('alertdialog', { name: "Skip today's Peach rush?" });
const marked = (save: KeyValueStore) =>
  new GameStorage(save).lettersShown(today());
// Antoine's, 27 December 2026: shorter than the first proposal.
const line = (n: number) => `Play ends today's run and your ${n}-day streak.`;

beforeEach(() => {
  const held = new Map<string, string>();
  device = createFlags({
    storage: {
      getItem: (k) => held.get(k) ?? null,
      setItem: (k, v) => void held.set(k, v),
    },
    fetch: (async () => new Response(null, { status: 202 })) as typeof fetch,
    now: () => Date.now(),
    newId: () => '00000000-0000-4000-8000-000000000001',
    version: 'test',
  });
  (useDefinitions as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    getDefinition: async () => null,
  });
});

afterEach(() => {
  localStorage.removeItem(RUSH_OFFER_KEY);
  delete document.documentElement.dataset.theme;
});

describe('with a streak and the run offered, Play asks first', () => {
  it('asks, with the streak in its line, and shows no letter', () => {
    renderGame(withRuns(1, 2));
    fireEvent.click(play());
    const ask = question();
    expect(ask).not.toBeNull();
    expect(ask).toHaveAccessibleDescription(line(2));
    expect(
      within(ask!).getByRole('button', { name: 'Peach rush' }),
    ).toBeInTheDocument();
    expect(
      within(ask!).getByRole('button', { name: 'Play' }),
    ).toBeInTheDocument();
    expect(within(ask!).getAllByRole('button')).toHaveLength(2);
    expect(tileLetters()).toBe('');
  });

  it('has the focus on its Peach rush, the answer that keeps the run', () => {
    renderGame(withRuns(1));
    fireEvent.click(play());
    expect(
      within(question()!).getByRole('button', { name: 'Peach rush' }),
    ).toHaveFocus();
  });

  it('puts the board behind it out of reach, so each name has one button', () => {
    renderGame(withRuns(1));
    fireEvent.click(play());
    expect(start()!.closest('[inert]')).not.toBeNull();
  });

  it("counts the streak the start's Peach rush shows", () => {
    for (const back of [[1], [1, 2, 3, 4, 5]]) {
      const view = renderGame(withRuns(...back));
      const n = back.length;
      expect(startRush()).toHaveAccessibleName(
        `Peach rush, 1 minute 30 seconds on the clock, streak, ${n} ${n === 1 ? 'day' : 'days'}`,
      );
      fireEvent.click(play());
      expect(question()).toHaveAccessibleDescription(line(n));
      view.unmount();
    }
  });

  // At the largest text on a phone the line broke "2-" over "day" (27
  // December 2026). Then, in Firefox, which has no text-wrap: pretty,
  // "streak." sat alone on the last line at both phone widths. So the count,
  // its "-day" and "streak" are one unbreakable piece, in both themes.
  // `.endask__days` doesn't wrap: see indexCss.test.ts.
  it('keeps the count, its "-day" and "streak" together, so no word sits alone', () => {
    for (const theme of ['cute', 'letterpress']) {
      document.documentElement.dataset.theme = theme;
      const view = renderGame(withRuns(1, 2));
      fireEvent.click(play());
      const days = screen
        .getByRole('alertdialog')
        .querySelectorAll('.endask__days');
      expect([...days].map((d) => d.textContent)).toEqual(['2-day streak']);
      view.unmount();
    }
  });
});

describe('the answers', () => {
  it("Peach rush opens the run's ready screen: no letter, and no mark", () => {
    const save = withRuns(1);
    renderGame(save);
    fireEvent.click(play());
    fireEvent.click(
      within(question()!).getByRole('button', { name: 'Peach rush' }),
    );
    expect(question()).toBeNull();
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
    expect(tileLetters()).toBe('');
    expect(marked(save)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Back to the board' }));
    expect(start()).not.toBeNull();
  });

  it('Play shows the letters and saves the mark, and the run is gone for the day', async () => {
    const save = withRuns(1);
    const view = renderGame(save);
    fireEvent.click(play());
    fireEvent.click(within(question()!).getByRole('button', { name: 'Play' }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(question()).toBeNull();
    expect(start()).toBeNull();
    expect(tileLetters()).toHaveLength(8);
    expect(marked(save)).toBe(true);
    view.unmount();

    renderGame(save);
    expect(start()).toBeNull();
    expect(tileLetters()).toHaveLength(8);
  });

  it('Escape closes it and changes nothing: the start stays, the focus on Play', () => {
    const save = withRuns(1);
    renderGame(save);
    fireEvent.click(play());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(question()).toBeNull();
    expect(start()).not.toBeNull();
    expect(play()).toHaveFocus();
    expect(tileLetters()).toBe('');
    expect(marked(save)).toBe(false);
    expect(startRush()).toBeInTheDocument();
  });
});

describe('in letterpress', () => {
  it('asks in its own words, Deadline for Peach rush', () => {
    document.documentElement.dataset.theme = 'letterpress';
    renderGame(withRuns(1, 2));
    fireEvent.click(play());
    const ask = screen.getByRole('alertdialog', {
      name: "Miss today's Deadline?",
    });
    // The run is a run in letterpress too ("One run a day against the
    // clock"), so its line is cute's; the heading names the Deadline.
    expect(ask).toHaveAccessibleDescription(
      "Play ends today's run and your 2-day streak.",
    );
    expect(within(ask).getByRole('button', { name: 'Deadline' })).toHaveFocus();
    expect(
      within(ask).getByRole('button', { name: 'Play' }),
    ).toBeInTheDocument();
  });
});

describe('another tab, while it asks', () => {
  it("another tab's Play shows the letters: the question goes, and the letters show", () => {
    const save = withRuns(1);
    renderGame(save);
    fireEvent.click(play());
    expect(question()).not.toBeNull();
    new GameStorage(save).markLettersShown(today());
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    });
    expect(question()).toBeNull();
    expect(start()).toBeNull();
    expect(tileLetters()).toHaveLength(8);
  });

  it('another tab starts the run: the question goes, and the start says so', () => {
    const save = withRuns(1);
    renderGame(save);
    fireEvent.click(play());
    expect(question()).not.toBeNull();
    new GameStorage(save).saveRunInFlight({
      dayIndex: today(),
      sourceWord: 'serenade',
      words: [],
      leftMs: 90_000,
      clockMs: 90_000,
      phase: 'running',
      tab: 'another',
    });
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    });
    expect(question()).toBeNull();
    expect(start()).toHaveTextContent('In another tab');
    expect(tileLetters()).toBe('');
  });
});

describe('Play asks nothing', () => {
  it('with no streak: the letters', () => {
    const save = withRuns(2);
    renderGame(save);
    fireEvent.click(play());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(tileLetters()).toHaveLength(8);
  });

  it("with a run waiting: End's question, as before, and not this one", () => {
    const save = withRuns(1);
    new GameStorage(save).saveRunInFlight({
      dayIndex: today(),
      sourceWord: 'serenade',
      words: ['sea'],
      leftMs: 48_000,
      clockMs: 90_000,
      phase: 'paused',
      tab: 'another',
    });
    renderGame(save);
    fireEvent.click(play());
    expect(
      screen.getByRole('alertdialog', { name: 'End the run?' }),
    ).toHaveAccessibleDescription('It\u2019s your one today.');
    expect(question()).toBeNull();
  });

  it("with today's run played: no start, so no Play to ask", () => {
    renderGame(withRuns(0, 1));
    expect(start()).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(tileLetters()).toHaveLength(8);
  });

  it('with Offer Peach rush off: no start, the letters on load', () => {
    localStorage.setItem(RUSH_OFFER_KEY, 'off');
    renderGame(withRuns(1));
    expect(start()).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(tileLetters()).toHaveLength(8);
  });

  it('with a word in the basket: no start, the letters on load', () => {
    const save = withRuns(1);
    new GameStorage(save).saveDayProgress(today(), 'serenade', ['sea']);
    renderGame(save);
    expect(start()).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
