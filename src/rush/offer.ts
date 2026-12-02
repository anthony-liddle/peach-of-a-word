/**
 * Where today's Peach rush stands, for the way into it: one run a day, until
 * today's letters are shown (Antoine, 28 November 2026), as the app has it.
 *
 * - **Played:** today's run is kept, so the way in opens its result again,
 *   never a second run.
 * - **Waiting:** a run is started and not ended, so it's reachable whatever
 *   the basket holds.
 * - **Offered:** none played or waiting; today's letters haven't shown, by
 *   Play or on load; the basket has no find, since a basket can have finds
 *   with no mark, as one brought by the days transfer; it isn't the
 *   browser's first day (Antoine, 25 November: a new player meets the game
 *   first); the browser can save, since one run a day needs a save to hold
 *   the day's one; and Settings' Offer Peach rush is on. Off, a played or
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
  lettersShown,
}: {
  played: boolean;
  waiting: boolean;
  basketFound: number;
  openedBefore: boolean;
  canSave: boolean;
  /** Settings' Offer Peach rush. */
  offerOn: boolean;
  /** Whether today's letters have been shown, by Play or on load. */
  lettersShown: boolean;
}): RushStanding | null {
  if (played) return 'played';
  if (waiting) return 'waiting';
  if (lettersShown || basketFound > 0 || !openedBefore || !canSave || !offerOn)
    return null;
  return 'offered';
}
