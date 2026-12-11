import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { Game } from './Game.tsx';
import {
  createListDictionary,
  createListWordSource,
} from '@/data/listSource.ts';
import type { GameData } from '@/data/gameData.ts';
import { NullAudioEngine } from '@/audio/AudioEngine.ts';
import { GameStorage, type KeyValueStore } from '@/persistence/storage.ts';
import { dayIndex, STORAGE_EPOCH } from '@/engine/index.ts';
import { useDefinitions } from './useDefinitions.ts';
import { createFlags, type Flags } from '@/flags/flags.ts';

/*
 * Seeing what you missed (decided 10 December 2026): after a first find, a
 * button under the word list's key ends the board and shows the basket words
 * not found, the peach of a word among them if it was missed. It asks first.
 * The board takes no more finds after it, and nothing it shows counts.
 *
 * A made-up board, SERENADE: eight basket words, the peach of a word among
 * them, and two words outside the basket, which the reveal never shows.
 */

let device: Flags;
vi.mock('@/flags/device.ts', () => ({ deviceFlags: () => device }));
vi.mock('./useDefinitions.ts', () => ({ useDefinitions: vi.fn() }));

const BASKET = [
  'serenade',
  'sea',
  'near',
  'dean',
  'sane',
  'read',
  'dare',
  'seen',
];
const OUTSIDE = ['ease', 'erase'];
const data: GameData = {
  dictionary: createListDictionary([...BASKET, ...OUTSIDE]),
  commonPool: createListWordSource(BASKET),
  beyond70Pool: createListWordSource([]),
  beyond95Pool: createListWordSource([]),
  dailyCalendar: {
    epoch: { year: 2026, month: 1, day: 1 },
    words: ['serenade'],
  },
  sourceEntry: () => undefined,
};

const today = () => dayIndex(new Date(), STORAGE_EPOCH);
const KEY = 'eight-letters/v1';

function sharedSave(map = new Map<string, string>()): KeyValueStore & {
  map: Map<string, string>;
} {
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

/**
 * The board. A browser's first day by default, so it opens on its letters;
 * `secondDay` saves yesterday first, so Peach rush is offered when `rush` is
 * on.
 */
function renderGame(
  save = sharedSave(),
  { rush = false, secondDay = false } = {},
) {
  if (secondDay)
    new GameStorage(save).saveDayProgress(today() - 1, 'serenade', []);
  const view = render(
    <Game
      data={data}
      audio={new NullAudioEngine()}
      storage={new GameStorage(save)}
      rush={rush}
    />,
  );
  return { save, ...view };
}

function type(word: string) {
  for (const key of word) fireEvent.keyDown(window, { key });
  fireEvent.keyDown(window, { key: 'Enter' });
}

const basket = () => screen.getByRole('region', { name: 'Words found' });
const BUTTON = /^(Shake the tree|Show the rest)$/;
const endButton = () =>
  within(basket()).queryByRole('button', { name: BUTTON });
const points = () =>
  document.querySelector<HTMLElement>('.tier__score')?.textContent;
const rank = () =>
  document.querySelector<HTMLElement>('.tier__label')?.textContent;
const savedFound = (save: KeyValueStore) =>
  new GameStorage(save).loadDayProgress(today(), 'serenade');
const missedChips = () =>
  within(basket()).queryAllByRole('button', { name: /, not found$/ });
const ask = () => screen.getByRole('alertdialog');

/** The button, then the question's own button to go ahead. */
function endTheBoard() {
  fireEvent.click(endButton()!);
  fireEvent.click(within(ask()).getByRole('button', { name: BUTTON }));
}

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
  vi.useRealTimers();
  delete document.documentElement.dataset.theme;
});

describe('the button under the key', () => {
  it("isn't offered before a first find", () => {
    renderGame();
    expect(endButton()).toBeNull();
  });

  it('is offered after a first find, even one outside the basket', () => {
    renderGame();
    type('ease');
    expect(endButton()).not.toBeNull();
  });

  it('sits under the key, after the last length', () => {
    renderGame();
    type('sea');
    const button = endButton()!;
    const key = basket().querySelector('.legend')!;
    const groups = basket().querySelectorAll('.found__group');
    const follows = (a: Node, b: Node) =>
      !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(groups[groups.length - 1]!, key)).toBe(true);
    expect(follows(key, button)).toBe(true);
  });

  it('is not offered once every basket word is found', () => {
    const { save } = renderGame();
    // The peach of a word last: its card takes the keys once it opens.
    for (const word of [...BASKET].reverse()) type(word);
    expect(savedFound(save)).toHaveLength(BASKET.length);
    expect(endButton()).toBeNull();
  });

  it("is not offered on the start, while today's run is offered", () => {
    renderGame(sharedSave(), { rush: true, secondDay: true });
    expect(screen.getByRole('button', { name: /^Play/ })).toBeInTheDocument();
    expect(endButton()).toBeNull();
    expect(missedChips()).toHaveLength(0);
  });
});

describe('the question before the board ends', () => {
  it('asks first, with Cancel focused, and Cancel ends nothing and gives the focus back', () => {
    const { save } = renderGame();
    type('sea');
    const button = endButton()!;
    fireEvent.click(button);
    expect(within(ask()).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    fireEvent.click(within(ask()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(endButton()).toHaveFocus();
    expect(missedChips()).toHaveLength(0);
    type('near');
    expect(savedFound(save)).toEqual(['sea', 'near']);
  });

  it('says what ends first, then what shows, then the rank that stays', () => {
    renderGame();
    type('sea');
    fireEvent.click(endButton()!);
    expect(
      within(ask()).getByRole('heading', { name: 'Shake the tree?' }),
    ).toBeInTheDocument();
    expect(ask()).toHaveAccessibleDescription(
      `This will end today's game, so you can't come back to find more. You'll see every basket word you haven't found. Your rank stays at ${rank()}.`,
    );
    expect(
      within(ask())
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Shake the tree', 'Cancel']);
  });

  it('closes on Escape as Cancel does', () => {
    renderGame();
    type('sea');
    fireEvent.click(endButton()!);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(endButton()).not.toBeNull();
  });

  it("says this day's game on a page left open past midnight", () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const night = new Date();
    night.setHours(23, 30, 0, 0);
    vi.setSystemTime(night);
    renderGame();
    type('sea');
    vi.setSystemTime(new Date(night.getTime() + 60 * 60 * 1000));
    fireEvent.click(endButton()!);
    expect(ask()).toHaveAccessibleDescription(
      /^This will end this day's game, so you can't come back to find more\./,
    );
  });

  it('has its own words in letterpress', () => {
    document.documentElement.dataset.theme = 'letterpress';
    renderGame();
    type('sea');
    fireEvent.click(endButton()!);
    expect(
      within(ask()).getByRole('heading', { name: 'Show the rest?' }),
    ).toBeInTheDocument();
    expect(ask()).toHaveAccessibleDescription(
      `This will end today's game, so you can't come back to set more. You'll see every word in the set you haven't found. Your rank stays at ${rank()}.`,
    );
    fireEvent.click(
      within(ask()).getByRole('button', { name: 'Show the rest' }),
    );
    expect(
      within(basket()).getByRole('heading', { name: 'Left in the case' }),
    ).toHaveFocus();
    // The well's line answers the button's words, in the set's own.
    expect(
      screen.getByText('The rest of the set is shown.'),
    ).toBeInTheDocument();
  });
});

describe('a board that has been ended', () => {
  it('takes no finds from the keyboard, and shows no tiles or controls', () => {
    const { save } = renderGame();
    type('sea');
    endTheBoard();
    type('near');
    fireEvent.keyDown(window, { key: ' ' });
    expect(savedFound(save)).toEqual(['sea']);
    for (const name of ['Pick word', 'Shuffle', 'Clear', 'Delete last letter'])
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryAllByRole('button', { name: /^Letter / })).toHaveLength(
      0,
    );
    expect(endButton()).toBeNull();
  });

  it('shows its letters as text and says so in the well', () => {
    renderGame();
    type('sea');
    endTheBoard();
    const letters = screen.getByRole('group', { name: 'The letters' });
    expect(within(letters).queryAllByRole('button')).toHaveLength(0);
    expect([...(letters.textContent ?? '')].sort().join('').toLowerCase()).toBe(
      [...'serenade'].sort().join(''),
    );
    expect(screen.getByText("The tree's been shaken.")).toBeInTheDocument();
  });

  it('counts nothing it shows: the count, each length, the points and the rank stay', () => {
    const { save } = renderGame();
    type('sea');
    type('near');
    const count = within(basket()).getByText(/of 8 words/).textContent;
    const lengths = [...basket().querySelectorAll('.found__groupcount')].map(
      (n) => n.textContent,
    );
    const before = { points: points(), rank: rank() };
    endTheBoard();
    expect(within(basket()).getByText(/of 8 words/).textContent).toBe(count);
    expect(
      [...basket().querySelectorAll('.found__groupcount')].map(
        (n) => n.textContent,
      ),
    ).toEqual(lengths);
    expect({ points: points(), rank: rank() }).toEqual(before);
    expect(savedFound(save)).toEqual(['sea', 'near']);
  });

  it('shows every basket word not found, and nothing from outside the basket', () => {
    renderGame();
    type('sea');
    type('ease');
    endTheBoard();
    const shown = missedChips().map((b) => b.getAttribute('aria-label'));
    const missed = BASKET.filter((w) => w !== 'sea');
    expect(shown).toHaveLength(missed.length);
    for (const word of missed)
      expect(shown.some((n) => n!.startsWith(`${word},`))).toBe(true);
    for (const word of OUTSIDE)
      expect(shown.some((n) => n!.startsWith(`${word},`))).toBe(false);
  });

  it('shows them in a section of their own, above the key, with the focus on its heading', () => {
    renderGame();
    type('sea');
    endTheBoard();
    const heading = within(basket()).getByRole('heading', {
      name: 'Left on the tree',
    });
    expect(heading).toHaveFocus();
    const section = heading.closest('section')!;
    const key = basket().querySelector('.legend')!;
    expect(
      section.compareDocumentPosition(key) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(section).getAllByRole('button')).toHaveLength(
      BASKET.length - 1,
    );
    // Nowhere else: the found words' groups hold only what was found.
    for (const group of basket().querySelectorAll('.found__group'))
      expect(
        within(group as HTMLElement).queryAllByRole('button', {
          name: /, not found$/,
        }),
      ).toHaveLength(0);
  });

  it("says each missing word's name in full, the peach of a word's too", () => {
    renderGame();
    type('sea');
    endTheBoard();
    expect(
      within(basket()).getByRole('button', {
        name: 'near, in the basket, not found',
      }),
    ).toBeInTheDocument();
    expect(
      within(basket()).getByRole('button', {
        name: 'serenade, the peach of a word, not found',
      }),
    ).toBeInTheDocument();
    // Not the find's path: no line, no card of its own, no toolbar crown.
    expect(screen.queryByText(/You found/)).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('adds not found to the key once missing words show, and not before', () => {
    renderGame();
    type('sea');
    const key = () => basket().querySelector('.legend')!.textContent;
    expect(key()).not.toMatch(/not found/);
    endTheBoard();
    expect(key()).toMatch(/not found/);
  });

  it("opens a missing word's card, and the peach of a word's with no Share and no You found", () => {
    renderGame();
    type('sea');
    endTheBoard();
    fireEvent.click(
      within(basket()).getByRole('button', {
        name: 'serenade, the peach of a word, not found',
      }),
    );
    const card = screen.getByRole('dialog');
    expect(within(card).getAllByText('serenade').length).toBeGreaterThan(0);
    expect(within(card).queryByRole('button', { name: /Share/ })).toBeNull();
    expect(card.textContent).not.toMatch(/You found/);
  });

  it('records no streak and plays no crown', () => {
    const { save } = renderGame();
    type('sea');
    endTheBoard();
    const saved = JSON.parse(save.map.get(KEY)!) as {
      streak: { lastClearedDayIndex: number | null };
    };
    expect(saved.streak.lastClearedDayIndex).toBeNull();
    expect(
      screen.queryByRole('region', { name: 'Peachy Keen Supreme' }),
    ).toBeNull();
  });

  it("shares only what was found: Share's text is the same after the end", async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve());
    Object.defineProperty(navigator, 'share', {
      value: undefined,
      configurable: true,
    });
    Object.assign(navigator, { clipboard: { writeText } });
    renderGame();
    type('sea');
    const share = () =>
      within(basket()).getByRole('button', { name: /share/i });
    fireEvent.click(share());
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    endTheBoard();
    fireEvent.click(share());
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(writeText.mock.calls[1]![0]).toBe(writeText.mock.calls[0]![0]);
  });

  it('stays ended after a reload', () => {
    const save = sharedSave();
    const first = renderGame(save);
    type('sea');
    endTheBoard();
    first.unmount();
    renderGame(save);
    expect(missedChips()).toHaveLength(BASKET.length - 1);
    expect(screen.queryByRole('button', { name: 'Pick word' })).toBeNull();
    type('near');
    expect(savedFound(save)).toEqual(['sea']);
  });

  it('ends here too when another tab ends it, and takes no finds after', () => {
    const save = sharedSave();
    renderGame(save);
    type('sea');
    new GameStorage(save).endDay(today(), 'serenade');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
    });
    expect(missedChips()).toHaveLength(BASKET.length - 1);
    type('near');
    expect(savedFound(save)).toEqual(['sea']);
  });

  it('loads a save from before this change unchanged, and playable', () => {
    const save = sharedSave();
    save.map.set(
      KEY,
      JSON.stringify({
        version: 1,
        days: { [today()]: { sourceWord: 'serenade', found: ['sea'] } },
        streak: { count: 0, lastClearedDayIndex: null },
        endless: null,
      }),
    );
    renderGame(save);
    expect(within(basket()).getByText(/1 of 8 words/)).toBeInTheDocument();
    expect(endButton()).not.toBeNull();
    type('near');
    expect(savedFound(save)).toEqual(['sea', 'near']);
  });
});

describe('Endless', () => {
  const toEndless = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Endless' }));
  const toDaily = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Daily' }));

  it("isn't offered before the puzzle's first find, and asks about this puzzle", () => {
    renderGame();
    type('sea');
    toEndless();
    expect(endButton()).toBeNull();
    type('dean');
    fireEvent.click(endButton()!);
    expect(ask()).toHaveAccessibleDescription(
      /^This will end this puzzle, so you can't come back to find more\./,
    );
  });

  it("ends that puzzle only: New puzzle deals one that plays, and today's board is untouched", () => {
    const { save } = renderGame();
    type('sea');
    toEndless();
    type('dean');
    endTheBoard();
    expect(screen.queryByRole('button', { name: 'Pick word' })).toBeNull();
    // Endless never records into a day.
    expect(savedFound(save)).toEqual(['sea']);
    toDaily();
    expect(endButton()).not.toBeNull();
    expect(missedChips()).toHaveLength(0);
    toEndless();
    fireEvent.click(screen.getByRole('button', { name: 'New puzzle' }));
    expect(
      screen.getByRole('button', { name: 'Pick word' }),
    ).toBeInTheDocument();
    expect(missedChips()).toHaveLength(0);
    expect(endButton()).toBeNull();
  });

  it('keeps an ended Endless puzzle ended after a reload', () => {
    const save = sharedSave();
    const first = renderGame(save);
    type('sea');
    toEndless();
    type('dean');
    endTheBoard();
    first.unmount();
    renderGame(save);
    toEndless();
    expect(missedChips()).toHaveLength(BASKET.length - 1);
    expect(screen.queryByRole('button', { name: 'Pick word' })).toBeNull();
  });
});
