import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Game } from './Game.tsx';
import {
  createListDictionary,
  createListWordSource,
} from '@/data/listSource.ts';
import type { GameData } from '@/data/gameData.ts';
import { NullAudioEngine } from '@/audio/AudioEngine.ts';
import { GameStorage, type KeyValueStore } from '@/persistence/storage.ts';
import { dayIndex, STORAGE_EPOCH } from '@/engine/index.ts';
import { createFlags, type Flags } from '@/flags/flags.ts';
import { useDefinitions } from './useDefinitions.ts';
import { RUSH_OFFER_KEY } from './useRushOffer.ts';

/*
 * The questions keep the keyboard (Antoine, 27 December 2026, question 4 of
 * Play Asks First): Tab and Shift+Tab go between a question's two answers and
 * never past them, in Play's question and in End's, and the board behind End's
 * question from Play is out of reach, as it is behind Play's. jsdom moves no
 * focus on a key, so this holds the question's own handling: the answer Tab
 * goes to, that the browser's own Tab is prevented, and that a Tab outside
 * the question is left alone. The browsers' Tab is
 * in questionsKeepTheKeyboard.browser.test.ts. A made-up board, SERENADE.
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

/** Today's run, paused and waiting in this tab. */
function withRunWaiting(): KeyValueStore {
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
  return save;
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
});

const start = () => screen.queryByRole('region', { name: 'Today' });
const play = () => within(start()!).getByRole('button', { name: 'Play' });
/** Tab from what has the focus; false when the browser's own Tab was prevented. */
const tab = (shiftKey = false) =>
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: 'Tab',
    shiftKey,
  });

describe("Tab stays inside Play's question", () => {
  it('goes from Peach rush to Play and back, and Shift+Tab the other way', () => {
    renderGame(withRuns(1));
    fireEvent.click(play());
    const ask = screen.getByRole('alertdialog', {
      name: "Skip today's Peach rush?",
    });
    const rush = within(ask).getByRole('button', { name: 'Peach rush' });
    const yes = within(ask).getByRole('button', { name: 'Play' });
    expect(rush).toHaveFocus();
    expect(tab()).toBe(false);
    expect(yes).toHaveFocus();
    expect(tab()).toBe(false);
    expect(rush).toHaveFocus();
    expect(tab(true)).toBe(false);
    expect(yes).toHaveFocus();
    expect(tab(true)).toBe(false);
    expect(rush).toHaveFocus();
  });

  // The toolbar stays live behind the question, so its Settings opens over
  // it; Tab in that panel is the panel's, as with every other question here.
  it('leaves Tab alone in Settings, opened from the toolbar behind it', () => {
    renderGame(withRuns(1));
    fireEvent.click(play());
    const ask = screen.getByRole('alertdialog', {
      name: "Skip today's Peach rush?",
    });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const panel = screen.getByRole('dialog', { name: 'Settings' });
    expect(ask).toBeInTheDocument();
    const first = panel.querySelector<HTMLElement>('input, button')!;
    first.focus();
    expect(tab()).toBe(true);
    expect(first).toHaveFocus();
  });
});

describe("Tab stays inside End's question", () => {
  it('goes from Keep playing to End and back, and Shift+Tab the other way', () => {
    renderGame(withRunWaiting());
    fireEvent.click(play());
    const ask = screen.getByRole('alertdialog', { name: 'End the run?' });
    const keep = within(ask).getByRole('button', { name: 'Keep playing' });
    const end = within(ask).getByRole('button', { name: 'End' });
    expect(keep).toHaveFocus();
    expect(tab()).toBe(false);
    expect(end).toHaveFocus();
    expect(tab()).toBe(false);
    expect(keep).toHaveFocus();
    expect(tab(true)).toBe(false);
    expect(end).toHaveFocus();
  });

  it('puts the board behind it out of reach from Play, as Play\u2019s question does', () => {
    renderGame(withRunWaiting());
    fireEvent.click(play());
    expect(
      screen.getByRole('alertdialog', { name: 'End the run?' }),
    ).toBeInTheDocument();
    expect(start()!.closest('[inert]')).not.toBeNull();
  });
});
