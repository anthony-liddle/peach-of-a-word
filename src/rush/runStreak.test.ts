import { describe, expect, it } from 'vitest';
import { dayIndex, STORAGE_EPOCH } from '@/engine/index.ts';
import {
  createListDictionary,
  createListWordSource,
} from '@/data/listSource.ts';
import type { GameData } from '@/data/gameData.ts';
import {
  GameStorage,
  type KeyValueStore,
  type RunRecord,
} from '@/persistence/storage.ts';
import { keptRunStreak, runStreak } from './runStreak.ts';
import { settleOldRun } from './settle.ts';
import fixture from './runStreak.fixture.json';

/*
 * Peach rush's streak: the days in a row with a run kept (Antoine, 28
 * November 2026), counted from the runs the save already keeps, never from a
 * counter of its own, and apart from the basket's streak. The app holds its
 * rule to the same rows (scripts/run-streak-parity.mjs). A made-up board,
 * SERENADE.
 */
describe('runStreak', () => {
  it.each(fixture.cases)('$name', ({ days, today, streak }) => {
    expect(runStreak(days, today)).toBe(streak);
  });

  it('reads the fixture, not an empty list', () => {
    expect(fixture.cases.length).toBeGreaterThan(5);
  });
});

const WORDS = ['serenade', 'sea', 'near', 'dean'];
const data: GameData = {
  dictionary: createListDictionary(WORDS),
  commonPool: createListWordSource(WORDS),
  beyond70Pool: createListWordSource([]),
  beyond95Pool: createListWordSource([]),
  dailyCalendar: { epoch: { year: 2026, month: 1, day: 1 }, words: WORDS },
  sourceEntry: () => undefined,
};
const now = new Date(2026, 10, 16, 9);
const TODAY = dayIndex(now, STORAGE_EPOCH);

function store(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

const run: RunRecord = {
  sourceWord: 'serenade',
  words: ['sea'],
  points: 1,
  peach: false,
  best: { word: 'sea', points: 1 },
  endedEarly: false,
  leftMs: 0,
  clockMs: 90_000,
  peachCardOwed: false,
};

describe('keptRunStreak, from the runs the save keeps', () => {
  it('counts a run each day up, and a day with no run breaks it', () => {
    const storage = new GameStorage(store());
    for (const back of [0, 1, 2]) storage.saveRun(TODAY - back, run);
    expect(keptRunStreak(storage, TODAY)).toBe(3);
    expect(keptRunStreak(storage, TODAY + 2)).toBe(0);
  });

  it("shows yesterday's count while today has no run yet", () => {
    const storage = new GameStorage(store());
    for (const back of [1, 2]) storage.saveRun(TODAY - back, run);
    expect(keptRunStreak(storage, TODAY)).toBe(2);
  });

  it('counts a run left waiting overnight for its own day, once settled', () => {
    const storage = new GameStorage(store());
    storage.saveRun(TODAY - 2, run);
    storage.saveRunInFlight({
      dayIndex: TODAY - 1,
      sourceWord: 'serenade',
      words: ['sea'],
      leftMs: 40_000,
      clockMs: 90_000,
      phase: 'paused',
      tab: 'a',
    });
    expect(keptRunStreak(storage, TODAY)).toBe(0);
    settleOldRun(data, storage, now);
    expect(keptRunStreak(storage, TODAY)).toBe(2);
  });

  it("doesn't count a day with only the basket played", () => {
    const storage = new GameStorage(store());
    storage.saveRun(TODAY - 2, run);
    storage.saveDayProgress(TODAY - 1, 'serenade', ['sea', 'near']);
    storage.recordDailyCleared(TODAY - 1);
    expect(keptRunStreak(storage, TODAY)).toBe(0);
  });

  it('is cleared with everything, as an empty save', () => {
    const save = store();
    new GameStorage(save).saveRun(TODAY, run);
    expect(keptRunStreak(new GameStorage(save), TODAY)).toBe(1);
    expect(keptRunStreak(new GameStorage(store()), TODAY)).toBe(0);
  });
});
