import type { EpochDate } from '@/data/gameData.ts';
import type { Rung } from '@/engine/types.ts';
import { copy } from '@/ui/themeCopy.ts';
import type { Theme } from '@/ui/useTheme.ts';
import type { Reason } from './wire.ts';

/**
 * A flag on a word: what a player can say about a card, and how it reads.
 *
 * Every string here is from the wording pass in "Flagging Words From The
 * Cards", with Antoine's lines (22 and 23 November). The server takes the
 * reasons as written in `FlagReason`; see `src/flags/wire.ts`.
 */

/** What the server takes: its own list, from the shape check both share. */
export type FlagReason = Reason;

/**
 * Which card a flag is made on. The peach card is the board's own long word;
 * a found word's card has a definition or doesn't.
 */
export type CardKind = 'peach' | 'definition' | 'no-definition';

/** A found word's grade: the set (a basket word in the cute theme) or a rarity rung. */
export type Grade = Rung;

export interface FlagGroup {
  heading: string;
  reasons: FlagReason[];
}

const GRADE_REASONS: readonly FlagReason[] = ['rarer', 'more-common'];

/**
 * The picker's groups, choices first, without the reasons this device has
 * already flagged on the word.
 *
 * "Its grade" is on a found word's card only: the peach has no grade. A
 * basket word can only be rarer and a Mythic word only more common. Once
 * either grade reason is flagged, the whole group goes, so a word gets one
 * grade flag from each device; taking it back brings the group back.
 */
export function groupsFor(
  card: CardKind,
  grade: Grade | null,
  flagged: ReadonlySet<FlagReason>,
): FlagGroup[] {
  const groups: FlagGroup[] = [
    {
      heading: 'Take it out',
      reasons: card === 'peach' ? ['offensive'] : ['not-a-word', 'offensive'],
    },
    { heading: 'Fix its card', reasons: ['definition'] },
  ];
  const gradeFlagged = GRADE_REASONS.some((r) => flagged.has(r));
  if (card !== 'peach' && grade !== null && !gradeFlagged) {
    groups.push({
      heading: 'Its grade',
      reasons:
        grade === 'set'
          ? ['rarer']
          : grade === 'mythic'
            ? ['more-common']
            : ['rarer', 'more-common'],
    });
  }
  return groups
    .map((g) => ({ ...g, reasons: g.reasons.filter((r) => !flagged.has(r)) }))
    .filter((g) => g.reasons.length > 0);
}

/** The rarity rungs by the names the game shows, in both themes. */
const RUNG_NAME: Record<Exclude<Grade, 'set'>, string> = {
  uncommon: 'Uncommon',
  rare: 'Rare',
  mythic: 'Mythic',
};

/** A choice in the picker. The grade's words follow the theme: a basket word, or a set word. */
export function choiceText(
  reason: FlagReason,
  card: CardKind,
  grade: Grade | null,
  theme: Theme,
): string {
  switch (reason) {
    case 'not-a-word':
      return "It's not a real word";
    case 'offensive':
      return "It's offensive";
    case 'should-count':
      return 'It should count';
    case 'definition':
      return card === 'peach'
        ? 'The definition or origin is wrong'
        : card === 'no-definition'
          ? 'It needs a definition'
          : 'The definition is wrong';
    case 'rarer':
      return grade === 'set' || grade === null
        ? `It's rarer than a ${copy(theme).container} word`
        : `It's rarer than ${RUNG_NAME[grade]}`;
    case 'more-common':
      return `It's more common than ${RUNG_NAME[grade === 'set' || grade === null ? 'uncommon' : grade]}`;
  }
}

/** The same reason, in a line about a flag already made. */
export function shortForm(reason: FlagReason): string {
  switch (reason) {
    case 'not-a-word':
      return 'not a real word';
    case 'offensive':
      return 'offensive';
    case 'definition':
      return 'its definition';
    case 'should-count':
      return 'suggested';
    case 'rarer':
      return 'rarer';
    case 'more-common':
      return 'more common';
  }
}

/**
 * The picker's title. The picker has no line about what a flag sends: the
 * privacy page says it (Antoine, 13 December 2026, as in the app).
 */
export function pickerTitle(word: string): string {
  return `Flag “${word}”`;
}

/**
 * The refused word's flag, at the well's trailing edge: its spoken name, the
 * popup's question and buttons, and the line that takes the refusal's place
 * once the word is suggested. "Sent" only once the server has it; anything
 * else is saved here and goes later, so the line says that.
 */
export const SUGGEST_LABEL = 'Suggest this word';
export const SUGGEST_CANCEL = 'Cancel';
export const SUGGEST_SEND = 'Suggest';

export function suggestQuestion(word: string): string {
  return `Suggest “${word}” for the dictionary?`;
}

/** Said only while a flag waits. Sent, the usual case, isn't said on the
 * card, in the well or in Your flags (Antoine, 14 December). */
export const WAITING = 'Waiting to send';

/** The flagged line's first word. */
export const FLAGGED = 'Flagged';

/**
 * The well once a refused word is suggested, named as its refusal was
 * (Antoine, 14 December, as the app's well): "yartiler: suggested.", and
 * "Waiting to send." only while it waits, offline or not: "when you're
 * online" would be false with the server busy or switched off (Antoine, 23
 * November).
 */
export function suggestedLine(word: string, sent: boolean): string {
  return `${word}: suggested.${sent ? '' : ` ${WAITING}.`}`;
}

/** What the live region says: the line, as shown. */
export function suggestedSpoken(word: string, sent: boolean): string {
  return suggestedLine(word, sent);
}

/** One group of the choices reopened from a flagged card's line. */
export interface FlagChoiceGroup {
  heading: string;
  choices: { reason: FlagReason; flagged: boolean }[];
}

/**
 * The choices a flagged card's line reopens (Antoine, 14 December): a reason
 * this device has flagged stays in its place, ticked and not to be picked
 * again, so the list doesn't seem to have lost one, and the rest are what
 * `groupsFor` offers, so a word still gets one grade flag from each device.
 * The app's `flagChoices`, rule for rule.
 */
export function choicesFor(
  card: CardKind,
  grade: Grade | null,
  flagged: ReadonlySet<FlagReason>,
): FlagChoiceGroup[] {
  const offered = groupsFor(card, grade, flagged);
  return groupsFor(card, grade, new Set())
    .map((group) => {
      const open = new Set(
        offered.find((g) => g.heading === group.heading)?.reasons ?? [],
      );
      return {
        heading: group.heading,
        choices: group.reasons.flatMap((reason) =>
          flagged.has(reason)
            ? [{ reason, flagged: true }]
            : open.has(reason)
              ? [{ reason, flagged: false }]
              : [],
        ),
      };
    })
    .filter((g) => g.choices.length > 0);
}

/**
 * The line in the flag's place once the word is flagged, beside the flag
 * filled in (Antoine, 14 December): what was flagged, and "Waiting to send"
 * only while it waits.
 */
export function flaggedLine(
  reasons: readonly FlagReason[],
  waiting: boolean,
): string {
  return `${FLAGGED}: ${reasons.map(shortForm).join(', ')}${waiting ? `. ${WAITING}.` : ''}`;
}

/** What is said once a flag is made: "Flagged.", and the wait only while it waits. */
export function flaggedSpoken(sent: boolean): string {
  return sent ? `${FLAGGED}.` : `${FLAGGED}. ${WAITING}.`;
}

/**
 * Where the line goes: the choices while reasons are left, Your flags once
 * they're all used or the list is full.
 */
export function flaggedHint(reasonsLeft: boolean): string {
  return reasonsLeft ? "Opens the flag's choices" : 'Opens Your flags';
}

/** A reason already flagged, ticked in the reopened choices, as it's heard. */
export function choiceFlagged(choice: string): string {
  return `${choice}, flagged`;
}

/** A row's second line in Your flags, under its word: the reason. */
export function reasonLine(reason: FlagReason): string {
  const short = shortForm(reason);
  return short.charAt(0).toUpperCase() + short.slice(1);
}

/**
 * A row as it's heard, which describes its Take back: "zorp, its
 * definition", and ", waiting to send" while it waits.
 */
export function rowSpoken(
  word: string,
  reason: FlagReason,
  waiting: boolean,
): string {
  return `${word}, ${shortForm(reason)}${waiting ? `, ${WAITING.toLowerCase()}` : ''}`;
}

/**
 * The date of a daily board, as the server reads it back: the day whose
 * `dayIndex` is `index`, from the calendar's Y/M/D components, never from
 * milliseconds, so a clock change can't move it.
 */
export function dayOfIndex(index: number, epoch: EpochDate): string {
  const d = new Date(Date.UTC(epoch.year, epoch.month - 1, epoch.day + index));
  return d.toISOString().slice(0, 10);
}
