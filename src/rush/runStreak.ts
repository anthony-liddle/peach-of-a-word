import type { GameStorage } from '@/persistence/storage.ts';

/** Peach rush's streak. #220 counts none yet: the next commit counts it. */
export function runStreak(_days: readonly number[], _today: number): number {
  return 0;
}

/** The streak from the runs the save keeps. #220 counts none yet. */
export function keptRunStreak(_storage: GameStorage, _today: number): number {
  return 0;
}
