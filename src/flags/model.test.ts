import { describe, expect, it } from 'vitest';
import { dayIndex } from '@/engine/daily.ts';
import {
  choiceFlagged,
  choicesFor,
  choiceText,
  dayOfIndex,
  flaggedHint,
  flaggedLine,
  flaggedSpoken,
  groupsFor,
  pickerTitle,
  reasonLine,
  rowSpoken,
  shortForm,
  suggestedLine,
  suggestedSpoken,
  type FlagChoiceGroup,
  type FlagReason,
  type Grade,
} from './model.ts';

const none = new Set<FlagReason>();
const reasons = (gs: ReturnType<typeof groupsFor>) =>
  gs.map((g) => [g.heading, g.reasons]);

describe("the picker's groups", () => {
  it('offers three groups on a found word: take it out, fix its card, its grade', () => {
    expect(reasons(groupsFor('definition', 'uncommon', none))).toEqual([
      ['Take it out', ['not-a-word', 'offensive']],
      ['Fix its card', ['definition']],
      ['Its grade', ['rarer', 'more-common']],
    ]);
  });

  it('lets a basket word be only rarer, and a Mythic word only more common', () => {
    expect(groupsFor('definition', 'set', none)[2]!.reasons).toEqual(['rarer']);
    expect(groupsFor('definition', 'mythic', none)[2]!.reasons).toEqual([
      'more-common',
    ]);
    expect(groupsFor('no-definition', 'rare', none)[2]!.reasons).toEqual([
      'rarer',
      'more-common',
    ]);
  });

  it('gives the peach no grade, and never calls it not a word', () => {
    expect(reasons(groupsFor('peach', null, none))).toEqual([
      ['Take it out', ['offensive']],
      ['Fix its card', ['definition']],
    ]);
  });

  it('takes out a reason already flagged, and a group left empty', () => {
    const flagged = new Set<FlagReason>(['offensive', 'definition']);
    expect(reasons(groupsFor('definition', 'set', flagged))).toEqual([
      ['Take it out', ['not-a-word']],
      ['Its grade', ['rarer']],
    ]);
  });

  it('takes the whole grade group out once either grade reason is flagged', () => {
    for (const grade of ['rarer', 'more-common'] as const) {
      const headings = groupsFor('definition', 'rare', new Set([grade])).map(
        (g) => g.heading,
      );
      expect(headings).toEqual(['Take it out', 'Fix its card']);
    }
    // Taken back, the group comes back.
    expect(groupsFor('definition', 'rare', none)).toHaveLength(3);
  });
});

describe("the picker's words", () => {
  it('names the grade in the theme its words come from', () => {
    expect(choiceText('rarer', 'definition', 'set', 'cute')).toBe(
      "It's rarer than a basket word",
    );
    expect(choiceText('rarer', 'definition', 'set', 'letterpress')).toBe(
      "It's rarer than a set word",
    );
    expect(choiceText('rarer', 'definition', 'uncommon', 'cute')).toBe(
      "It's rarer than Uncommon",
    );
    expect(choiceText('more-common', 'definition', 'rare', 'cute')).toBe(
      "It's more common than Rare",
    );
    expect(choiceText('more-common', 'definition', 'mythic', 'cute')).toBe(
      "It's more common than Mythic",
    );
  });

  it('says each other choice as the wording pass has it', () => {
    expect(choiceText('not-a-word', 'definition', 'set', 'cute')).toBe(
      "It's not a real word",
    );
    expect(choiceText('offensive', 'peach', null, 'cute')).toBe(
      "It's offensive",
    );
    expect(choiceText('definition', 'definition', 'set', 'cute')).toBe(
      'The definition is wrong',
    );
    expect(choiceText('definition', 'no-definition', 'set', 'cute')).toBe(
      'It needs a definition',
    );
    expect(choiceText('definition', 'peach', null, 'cute')).toBe(
      'The definition or origin is wrong',
    );
  });

  it('has a short form for each reason, for a flag already made', () => {
    const forms = (
      [
        'not-a-word',
        'offensive',
        'definition',
        'should-count',
        'rarer',
        'more-common',
      ] as const
    ).map(shortForm);
    expect(forms).toEqual([
      'not a real word',
      'offensive',
      'its definition',
      'suggested',
      'rarer',
      'more common',
    ]);
  });

  it('titles the picker with the word', () => {
    expect(pickerTitle('board')).toBe('Flag “board”');
  });
});

/*
 * The choices a flagged card's line reopens (Antoine, 14 December): a reason
 * this device has flagged stays in its place, ticked and not to be picked
 * again, so the list doesn't seem to have lost one, and the rest are what
 * `groupsFor` offers, so a word still gets one grade flag from each device.
 * The app's `FlagChoicesTests`, case for case.
 */
describe('the choices, reopened', () => {
  const shown = (gs: FlagChoiceGroup[]) =>
    gs.map((g) => g.choices.map((c) => c.reason));
  const ticked = (gs: FlagChoiceGroup[]) =>
    new Set(
      gs
        .flatMap((g) => g.choices.filter((c) => c.flagged))
        .map((c) => c.reason),
    );

  it.each(['set', 'uncommon', 'rare', 'mythic'] as Grade[])(
    "are the picker's groups with nothing flagged: %s",
    (grade) => {
      const choices = choicesFor('definition', grade, none);
      const groups = groupsFor('definition', grade, none);
      expect(choices.map((g) => g.heading)).toEqual(
        groups.map((g) => g.heading),
      );
      expect(shown(choices)).toEqual(groups.map((g) => g.reasons));
      expect(ticked(choices).size).toBe(0);
    },
  );

  it('keeps a flagged reason ticked in its place', () => {
    const choices = choicesFor('definition', 'set', new Set(['not-a-word']));
    expect(choices.map((g) => g.heading)).toEqual([
      'Take it out',
      'Fix its card',
      'Its grade',
    ]);
    expect(shown(choices)).toEqual([
      ['not-a-word', 'offensive'],
      ['definition'],
      ['rarer'],
    ]);
    expect(ticked(choices)).toEqual(new Set(['not-a-word']));
  });

  // The bug in the discovery's prototype: a Rare word flagged rarer was
  // offered "more common" too, two grade flags from one device.
  it.each(['rarer', 'more-common'] as FlagReason[])(
    'offers no other grade once one is flagged: %s',
    (flaggedGrade) => {
      const choices = choicesFor('definition', 'rare', new Set([flaggedGrade]));
      expect(choices.at(-1)?.heading).toBe('Its grade');
      expect(choices.at(-1)?.choices).toEqual([
        { reason: flaggedGrade, flagged: true },
      ]);
    },
  );

  it('ticks every reason once all are used', () => {
    const used = new Set<FlagReason>([
      'not-a-word',
      'offensive',
      'definition',
      'rarer',
    ]);
    const choices = choicesFor('definition', 'set', used);
    expect(shown(choices)).toEqual([
      ['not-a-word', 'offensive'],
      ['definition'],
      ['rarer'],
    ]);
    expect(ticked(choices)).toEqual(used);
    expect(groupsFor('definition', 'set', used)).toEqual([]);
  });

  it('gives the peach no grade, ticked or not', () => {
    const choices = choicesFor('peach', null, new Set(['offensive']));
    expect(shown(choices)).toEqual([['offensive'], ['definition']]);
    expect(ticked(choices)).toEqual(new Set(['offensive']));
  });
});

/*
 * The lines once a word is flagged or suggested (Antoine, 14 December, as the
 * app's #181): what was flagged, and "Waiting to send" only while it waits.
 * Sent, the usual case, isn't said on the card, in the well or in Your flags.
 */
describe('the lines once flagged', () => {
  it("says what was flagged, in the flag's place", () => {
    expect(flaggedLine(['not-a-word'], false)).toBe('Flagged: not a real word');
    expect(flaggedLine(['not-a-word', 'definition'], false)).toBe(
      'Flagged: not a real word, its definition',
    );
    expect(flaggedLine(['offensive'], true)).toBe(
      'Flagged: offensive. Waiting to send.',
    );
  });

  it('says "Flagged." aloud once sent, and the wait only while it waits', () => {
    expect(flaggedSpoken(true)).toBe('Flagged.');
    expect(flaggedSpoken(false)).toBe('Flagged. Waiting to send.');
  });

  it('hints where the line goes', () => {
    expect(flaggedHint(true)).toBe("Opens the flag's choices");
    expect(flaggedHint(false)).toBe('Opens Your flags');
  });

  it('reads a ticked choice as flagged', () => {
    expect(choiceFlagged("It's not a real word")).toBe(
      "It's not a real word, flagged",
    );
  });

  it('names the suggested word in the well, as its refusal did, and says it as shown', () => {
    expect(suggestedLine('yartiler', true)).toBe('yartiler: suggested.');
    expect(suggestedLine('yartiler', false)).toBe(
      'yartiler: suggested. Waiting to send.',
    );
    expect(suggestedSpoken('yartiler', true)).toBe('yartiler: suggested.');
    expect(suggestedSpoken('yartiler', false)).toBe(
      'yartiler: suggested. Waiting to send.',
    );
  });

  it("gives Your flags' rows the reason as a line of its own, and one line to hear", () => {
    expect(reasonLine('not-a-word')).toBe('Not a real word');
    expect(reasonLine('definition')).toBe('Its definition');
    expect(reasonLine('more-common')).toBe('More common');
    expect(rowSpoken('laity', 'definition', false)).toBe(
      'laity, its definition',
    );
    expect(rowSpoken('laity', 'definition', true)).toBe(
      'laity, its definition, waiting to send',
    );
  });
});

describe("a board's day, as the server reads it", () => {
  const epoch = { year: 2026, month: 6, day: 23 };

  it('gives back the date whose index it is, across the year', () => {
    // A thousand days crosses two clock changes each way.
    for (let i = 0; i < 1000; i++) {
      const [y, m, d] = dayOfIndex(i, epoch).split('-').map(Number) as [
        number,
        number,
        number,
      ];
      expect(dayIndex(new Date(y, m - 1, d), epoch)).toBe(i);
    }
  });

  it('writes it as the server takes it, YYYY-MM-DD', () => {
    expect(dayOfIndex(0, epoch)).toBe('2026-06-23');
    expect(dayOfIndex(9, epoch)).toBe('2026-07-02');
  });
});
