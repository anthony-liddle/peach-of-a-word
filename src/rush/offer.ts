/**
 * Where today's Peach rush stands, for the way into it: one run a day, until
 * the basket's first find, as the app has it.
 *
 * - **Played:** today's run is kept, so the way in opens its result again,
 *   never a second run.
 * - **Waiting:** a run is started and not ended, so it's reachable whatever
 *   the basket holds.
 * - **Offered:** none played or waiting, the basket has no find yet, it isn't
 *   the browser's first day (Antoine, 25 November: a new player meets the game
 *   first), the browser can save, since one run a day needs a save to hold
 *   the day's one, and Settings' Offer Peach rush is on. Off, a played or
 *   waiting run stays reachable; only the offer goes.
 * - **None:** otherwise, and there's no way in.
 */
export type RushStanding = 'played' | 'waiting' | 'offered';

export function rushStanding({
  played,
  waiting,
  basketFound,
  openedBefore,
  canSave,
  offerOn,
}: {
  played: boolean;
  waiting: boolean;
  basketFound: number;
  openedBefore: boolean;
  canSave: boolean;
  /** Settings' Offer Peach rush. */
  offerOn: boolean;
  /** Whether Play has shown today's letters. #220's rule doesn't ask yet. */
  lettersShown?: boolean;
}): RushStanding | null {
  if (played) return 'played';
  if (waiting) return 'waiting';
  if (basketFound > 0 || !openedBefore || !canSave || !offerOn) return null;
  return 'offered';
}
