import type { GameStorage } from '@/persistence/storage.ts';

/**
 * Peach rush's streak (Antoine, 28 November 2026): the days in a row with a
 * run kept, counted back from today, or from yesterday while today has no
 * run yet, by the basket streak's midnight rule. A day with a run left
 * waiting counts once it's kept as that day's, at the next load. The app
 * holds its rule to the same fixture.
 */
export function runStreak(days: readonly number[], today: number): number {
  const kept = new Set(days);
  let day = kept.has(today) ? today : today - 1;
  let count = 0;
  while (kept.has(day)) {
    count += 1;
    day -= 1;
  }
  return count;
}

/**
 * The streak from the runs the save keeps, never from a counter of its own,
 * so it can't drift from them, and it goes when they do.
 */
export function keptRunStreak(storage: GameStorage, today: number): number {
  return runStreak(Object.keys(storage.allRuns()).map(Number), today);
}
