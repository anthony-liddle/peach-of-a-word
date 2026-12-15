import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { FlagControl } from './FlagControl.tsx';
import { FlagsContext, type FlagsUI } from '@/flags/context.ts';
import { createFlags, MAX_WAITING, type Board } from '@/flags/flags.ts';

/*
 * The flag at the foot of a card. Made-up words; every request goes to a
 * fetch the test holds, so nothing reaches a network.
 */

function harness(
  answers: number[] = [202],
  over: { board?: Board; mode?: 'daily' | 'endless' } = {},
) {
  const store = new Map<string, string>();
  const sent: { method: string; body: Record<string, unknown> }[] = [];
  let n = 0;
  const fetchFn = vi.fn(
    async (_url: string | URL | Request, init?: RequestInit) => {
      sent.push({
        method: init?.method ?? 'GET',
        body: JSON.parse(String(init?.body)),
      });
      return new Response(null, {
        status: answers.length > 1 ? answers.shift()! : answers[0]!,
      });
    },
  );
  const flags = createFlags({
    storage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
    },
    fetch: fetchFn as unknown as typeof fetch,
    now: () => Date.UTC(2026, 6, 1),
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    version: 'test',
  });
  const openYourFlags = vi.fn();
  const ui: FlagsUI = {
    flags,
    board: over.board ?? { day: '2026-07-01' },
    mode: over.mode ?? 'daily',
    openYourFlags,
  };
  return { ui, flags, sent, openYourFlags };
}

function card(
  ui: FlagsUI | null,
  props: Partial<React.ComponentProps<typeof FlagControl>> = {},
) {
  return render(
    <FlagsContext.Provider value={ui}>
      <FlagControl
        word="zorp"
        card="definition"
        grade="uncommon"
        theme="cute"
        {...props}
      />
    </FlagsContext.Provider>,
  );
}

const flagButton = () => screen.getByRole('button', { name: 'Flag this word' });
const picker = () => screen.getByRole('group', { name: 'Flag “zorp”' });
/** The line in the flag's place once the word is flagged. */
const line = () => screen.getByRole('button', { name: /^Flagged: / });
const spoken = () => document.querySelector('.flag__spoken')!;

async function pick(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
}

describe('the flag on a card', () => {
  it('shows nothing where no board is known, as on the dev probe', () => {
    card(null);
    expect(screen.queryByRole('button', { name: 'Flag this word' })).toBeNull();
  });

  it('shows its words beside the glyph, and is named by them', () => {
    card(harness().ui);
    // The words show (Antoine, 14 December), so they name it, as a player
    // who speaks to the page says what they see.
    expect(flagButton()).toHaveTextContent('Flag this word');
    expect(flagButton()).not.toHaveAttribute('aria-label');
    expect(flagButton().querySelector('svg')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
  });

  it('opens the picker: the title, three groups for a found word, then Cancel', () => {
    card(harness().ui);
    fireEvent.click(flagButton());
    const p = picker();
    expect(within(p).getByText('Take it out')).toBeInTheDocument();
    expect(within(p).getByText('Fix its card')).toBeInTheDocument();
    expect(within(p).getByText('Its grade')).toBeInTheDocument();
    expect(
      within(p)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual([
      "It's not a real word",
      "It's offensive",
      'The definition is wrong',
      "It's rarer than Uncommon",
      "It's more common than Uncommon",
      'Cancel',
    ]);
    // The privacy page says what a flag sends, and the picker doesn't
    // repeat it (Antoine, 13 December 2026, as the app's picker).
    expect(p).not.toHaveTextContent(/Sends the|about you/);
    expect(p).not.toHaveAttribute('aria-describedby');
  });

  it('gives the peach card no grade', () => {
    card(harness().ui, { card: 'peach', grade: null });
    fireEvent.click(flagButton());
    expect(within(picker()).queryByText('Its grade')).toBeNull();
  });

  it("makes the flag, and one line takes the flag's place, with the focus, said aloud", async () => {
    const { ui, sent } = harness();
    card(ui);
    fireEvent.click(flagButton());
    await pick("It's rarer than Uncommon");
    expect(sent[0]!.body).toMatchObject({
      flags: [{ word: 'zorp', reason: 'rarer', day: '2026-07-01' }],
    });
    expect(screen.queryByRole('group', { name: /Flag/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Flag this word' })).toBeNull();
    // No "Sent", the usual case (Antoine, 14 December).
    expect(line()).toHaveAccessibleName('Flagged: rarer');
    expect(line()).toHaveTextContent('Flagged: rarer');
    expect(line()).toHaveFocus();
    expect(spoken()).toHaveTextContent(/^Flagged\.$/);
  });

  it('says Waiting to send, on the line and aloud, only while the flag waits', async () => {
    const { ui } = harness([503]);
    card(ui);
    fireEvent.click(flagButton());
    await pick('The definition is wrong');
    expect(line()).toHaveAccessibleName(
      'Flagged: its definition. Waiting to send.',
    );
    expect(spoken()).toHaveTextContent('Flagged. Waiting to send.');
  });

  it('reopens the choices from the line, the reasons flagged ticked in place and no other grade', async () => {
    const { ui } = harness();
    card(ui);
    fireEvent.click(flagButton());
    await pick("It's more common than Uncommon");
    expect(line()).toHaveAccessibleDescription("Opens the flag's choices");
    fireEvent.click(line());
    const p = picker();
    expect(
      within(p)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual([
      "It's not a real word",
      "It's offensive",
      'The definition is wrong',
      'Cancel',
      'Your flags',
    ]);
    // Ticked in its group, and text rather than a button, so it can't be
    // picked twice. A word still gets one grade flag from each device.
    expect(within(p).getByText('Its grade')).toBeInTheDocument();
    const ticked = p.querySelector('.flag__reason--flagged')!;
    expect(ticked.tagName).not.toBe('BUTTON');
    expect(ticked).toHaveTextContent("It's more common than Uncommon, flagged");
    expect(within(p).queryByText("It's rarer than Uncommon")).toBeNull();
  });

  it('adds a second reason from the reopened choices, and the line says both', async () => {
    const { ui } = harness();
    card(ui);
    fireEvent.click(flagButton());
    await pick("It's offensive");
    const first = spoken().firstChild;
    fireEvent.click(line());
    await pick('The definition is wrong');
    expect(line()).toHaveAccessibleName('Flagged: offensive, its definition');
    expect(line()).toHaveFocus();
    // "Flagged." twice is a new node each time, so it's heard twice.
    expect(spoken()).toHaveTextContent(/^Flagged\.$/);
    expect(spoken().firstChild).not.toBe(first);
  });

  it('Cancel on the reopened choices gives the focus back to the line', async () => {
    const { ui } = harness();
    card(ui);
    fireEvent.click(flagButton());
    await pick("It's offensive");
    fireEvent.click(line());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('group', { name: /Flag/ })).toBeNull();
    expect(line()).toHaveFocus();
  });

  it('opens Your flags from under Cancel, coming back to the line', async () => {
    const { ui, openYourFlags } = harness();
    card(ui);
    fireEvent.click(flagButton());
    await pick("It's offensive");
    fireEvent.click(line());
    fireEvent.click(screen.getByRole('button', { name: 'Your flags' }));
    expect(screen.queryByRole('group', { name: /Flag/ })).toBeNull();
    // The link goes with the choices, so the list hands the focus back to
    // the line.
    expect(openYourFlags).toHaveBeenCalledWith(line());
  });

  it('opens Your flags from the line once every reason is used', async () => {
    const { ui, openYourFlags } = harness();
    card(ui, { card: 'peach', grade: null });
    fireEvent.click(flagButton());
    await pick("It's offensive");
    fireEvent.click(line());
    await pick('The definition or origin is wrong');
    expect(line()).toHaveAccessibleDescription('Opens Your flags');
    fireEvent.click(line());
    expect(screen.queryByRole('group', { name: /Flag/ })).toBeNull();
    expect(openYourFlags).toHaveBeenCalledWith(line());
  });

  it('offers no Your flags under Cancel before the word is flagged', () => {
    card(harness().ui);
    fireEvent.click(flagButton());
    expect(
      within(picker()).queryByRole('button', { name: 'Your flags' }),
    ).toBeNull();
  });

  it('Cancel sends nothing and gives the focus back to the flag', () => {
    const { ui, sent } = harness();
    card(ui);
    fireEvent.click(flagButton());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(sent).toEqual([]);
    expect(flagButton()).toHaveFocus();
  });

  it("sends the rack on the web's Endless, and says nothing of what a flag sends", async () => {
    const { ui, sent } = harness([202], {
      board: { rack: 'quazzorp' },
      mode: 'endless',
    });
    card(ui);
    fireEvent.click(flagButton());
    expect(picker()).not.toHaveTextContent(/Sends the|about you/);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: "It's offensive" }));
    });
    expect(sent[0]!.body).toMatchObject({ flags: [{ rack: 'quazzorp' }] });
  });

  it(`gives way to a line when ${MAX_WAITING} flags are waiting`, async () => {
    const { ui, flags } = harness([503]);
    await act(async () => {
      for (let i = 0; i < MAX_WAITING; i++) {
        await flags.flag({
          // Letters only, as the server takes a word.
          word: `w${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`,
          reason: 'definition',
          board: { day: '2026-07-01' },
        });
      }
    });
    card(ui);
    expect(screen.queryByRole('button', { name: 'Flag this word' })).toBeNull();
    expect(
      screen.getByText(
        "50 flags are waiting to send. They'll go once you're online.",
      ),
    ).toBeInTheDocument();
  });

  it(`opens Your flags from the line when ${MAX_WAITING} flags are waiting`, async () => {
    const { ui, flags, openYourFlags } = harness([503]);
    await act(async () => {
      await flags.flag({
        word: 'zorp',
        reason: 'offensive',
        board: { day: '2026-07-01' },
      });
      for (let i = 1; i < MAX_WAITING; i++) {
        await flags.flag({
          word: `w${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`,
          reason: 'definition',
          board: { day: '2026-07-01' },
        });
      }
    });
    card(ui);
    expect(line()).toHaveAccessibleName('Flagged: offensive. Waiting to send.');
    expect(line()).toHaveAccessibleDescription('Opens Your flags');
    fireEvent.click(line());
    expect(openYourFlags).toHaveBeenCalledWith(line());
    expect(
      screen.getByText(
        "50 flags are waiting to send. They'll go once you're online.",
      ),
    ).toBeInTheDocument();
  });
});
