import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, beforeEach, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { Game, GLINT_MS } from './Game.tsx';
import { CONFETTI_DURATION_MS } from './components/confetti.ts';
import { COPY_CONFIRMATION } from './share/shareDaily.ts';
import {
  TRANSFER_LINK_SHOWN,
  TransferLink,
} from './components/TransferLink.tsx';
import {
  createListDictionary,
  createListWordSource,
} from '@/data/listSource.ts';
import type { GameData } from '@/data/gameData.ts';
import type { SourceEntry } from '@/data/types.ts';
import { NullAudioEngine } from '@/audio/AudioEngine.ts';
import { GameStorage, type KeyValueStore } from '@/persistence/storage.ts';
import { dayIndex } from '@/engine/index.ts';
import { STORAGE_EPOCH } from '@/engine/config.ts';
import { useDefinitions } from './useDefinitions.ts';
import { copy, crownName, sourceFoundMessage, tierName } from './themeCopy.ts';
import { DEFAULT_THEME, type Theme } from './useTheme.ts';
import {
  DESKTOP_WIDTH,
  PHONE_WIDTH,
  setViewportWidth,
} from '@/testing/viewport.ts';

vi.mock('./useDefinitions.ts', () => ({
  useDefinitions: vi.fn(),
}));

const getDefinition = vi.fn(async (w: string) =>
  w === 'sea' ? 'noun. a body of salt water.' : null,
);

beforeEach(() => {
  // Every test starts in the default theme, whatever the one before it left.
  // A test that needs another theme sets it; one that must hold in both reads
  // the theme's own copy (activeTheme), so it can't pass by finding nothing.
  delete document.documentElement.dataset.theme;
  (useDefinitions as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    getDefinition,
  });
  getDefinition.mockClear();
});

const ENABLE = [
  'serenade',
  'sea',
  'near',
  'sane',
  'sneer',
  'eased',
  'dean',
  'erase',
  'denar',
];
// The set (common) words carry no rarity label. The off-page finds exercise all
// three rungs: 'sane' is uncommon (in size 70), 'sneer' is rare (beyond 70, in
// 95), 'denar' is mythic (beyond 95).
const COMMON = ['serenade', 'sea', 'near', 'dean', 'eased', 'erase'];
const BEYOND_70 = ['sneer', 'denar']; // beyond size 70
const BEYOND_95 = ['denar']; // beyond size 95

const ENTRY: SourceEntry = {
  word: 'serenade',
  definition: 'noun. a love song sung to a sweetheart.',
  etymology: 'Borrowed from French serenade, from Italian serenata.',
};

function fakeData(): GameData {
  return {
    dictionary: createListDictionary(ENABLE),
    commonPool: createListWordSource(COMMON),
    beyond70Pool: createListWordSource(BEYOND_70),
    beyond95Pool: createListWordSource(BEYOND_95),
    // Single-word calendar: the daily is always serenade.
    dailyCalendar: {
      epoch: { year: 2026, month: 1, day: 1 },
      words: ['serenade'],
    },
    sourceEntry: (w) => (w === 'serenade' ? ENTRY : undefined),
  };
}

function fakeStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

function countingStore(): { store: KeyValueStore; writes: () => number } {
  const map = new Map<string, string>();
  let writes = 0;
  return {
    store: {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        writes += 1;
        map.set(k, v);
      },
    },
    writes: () => writes,
  };
}

function type(word: string) {
  for (const ch of word) fireEvent.keyDown(window, { key: ch });
}

/**
 * Scopes a word lookup to the per-length grid. The summary's best-word line
 * renders the same chip the grid does, so a lone find legitimately appears twice
 * inside the glossary region; without this, "did the word reach the list" would
 * fail on the duplicate rather than on the behaviour it means to check.
 */
const GRID = { selector: '.found__group .found__wordtext' } as const;

/**
 * The theme the board is actually rendering in. Read from the document rather
 * than assumed, because tests in this file set it both ways and the app writes
 * it on mount: a helper that guessed the default would look for the wrong
 * wording after any test that switched.
 */
function activeTheme(): Theme {
  return document.documentElement.dataset.theme === 'letterpress'
    ? 'letterpress'
    : DEFAULT_THEME;
}

/**
 * The reveal's way back. Its wording is theme copy (the case in letterpress,
 * the basket in cute), so it is resolved rather than spelled out here.
 */
function closeReveal() {
  return screen.getByRole('button', { name: copy(activeTheme()).revealClose });
}

/**
 * A computer's Share: no share sheet, so each press copies. Returns every text
 * copied so far, in order.
 */
function clipboard() {
  const writeText = vi.fn((_text: string) => Promise.resolve());
  Object.defineProperty(navigator, 'share', {
    value: undefined,
    configurable: true,
  });
  Object.assign(navigator, { clipboard: { writeText } });
  return { copied: () => writeText.mock.calls.map(([text]) => text) };
}

/** The game; `flagging` shows the flag, which ships hidden (`FLAGGING_SHOWN`). */
function renderGame(store = fakeStore(), { flagging = false } = {}) {
  return render(
    <Game
      data={fakeData()}
      audio={new NullAudioEngine()}
      storage={new GameStorage(store)}
      flagging={flagging}
    />,
  );
}

/**
 * The theme, chosen as a player now does: Settings, its radio, then Escape,
 * which closes the popover so the board has the keyboard back.
 */
function chooseTheme(name: 'Cute' | 'Letterpress') {
  const settings = screen.getByRole('button', { name: 'Settings' });
  if (settings.getAttribute('aria-expanded') !== 'true')
    fireEvent.click(settings);
  fireEvent.click(screen.getByRole('radio', { name }));
  fireEvent.keyDown(document, { key: 'Escape' });
}

describe('Game', () => {
  beforeEach(() => {
    // jsdom has no Web Audio; NullAudioEngine sidesteps it entirely.
  });

  it('renders the rack of eight type sorts', () => {
    renderGame();
    const tiles = screen.getAllByRole('button', { name: /^Letter / });
    expect(tiles).toHaveLength(8);
  });

  it('credits the real validation boundary in the footer', () => {
    renderGame();
    const footer = document.querySelector('.colophon') as HTMLElement;
    // Validation is ENABLE union SCOWL 95 plus the patch layer, not ENABLE
    // alone. Asserted as three named parts rather than one phrase, so the
    // sentence can be reworded without the claim going unchecked.
    expect(footer.textContent).toMatch(/ENABLE/);
    expect(footer.textContent).toMatch(/SCOWL/);
    expect(footer.textContent).toMatch(/patch list/i);
    expect(footer.textContent).toMatch(/Wiktionary, CC BY-SA 4\.0/i);
  });

  // The colophon is the only licence statement most players will ever read,
  // so it has to survive being read literally.
  it('does not call SCOWL public domain, which it is not', () => {
    renderGame();
    const footer = document.querySelector('.colophon') as HTMLElement;
    const text = footer.textContent ?? '';
    // The old sentence was "ENABLE and SCOWL, public domain", where one
    // appositive covered both lists. It is true of ENABLE and false of
    // SCOWL, which ships under Kevin Atkinson's permissive notice.
    expect(text).not.toMatch(/ENABLE and SCOWL,\s*public domain/i);
    expect(text).toMatch(/SCOWL[^.]*Atkinson/i);
    // ENABLE keeps the licence it actually has.
    expect(text).toMatch(/ENABLE,\s*in the public domain/i);
  });

  it('says the Wiktionary text was adapted, and that some is ours', () => {
    renderGame();
    const footer = document.querySelector('.colophon') as HTMLElement;
    const text = footer.textContent ?? '';
    // Not one shipped Wiktionary row is verbatim: every one carries a
    // part-of-speech prefix the entry did not write, one sense is kept out
    // of however many were offered, and em dashes are rewritten to commas.
    // "from Wiktionary" would understate that, so the colophon says adapted.
    expect(text).toMatch(/adapted from Wiktionary/i);
    // And it does not claim all of them, because 38 are the project's own.
    expect(text).toMatch(/most definitions/i);
    expect(text).toMatch(/written for this game/i);
  });

  it('names the game in the masthead, emphasizing Peach', () => {
    renderGame();
    const title = screen.getByRole('heading', { name: 'Peach of a Word' });
    expect(title).toBeInTheDocument();
    // The mark carries the emphasis, set in italic accent by the stylesheet.
    const emphasis = title.querySelector('em');
    expect(emphasis?.textContent).toBe('Peach');
  });

  it('frames the loop in the masthead kicker: finding words in words', () => {
    renderGame();
    const kicker = document.querySelector('.masthead__kicker') as HTMLElement;
    // The source word contains every found word, so each find is a word in a
    // word; the kicker names the whole loop, not just its peak.
    expect(kicker.textContent).toBe('A game about finding words in words');
    // The old line undersold the loop as the single long-word find.
    expect(kicker.textContent).not.toMatch(/finding the long word/i);
  });

  it('carries the quiet dedication in the footer', () => {
    renderGame();
    const footer = document.querySelector('.colophon') as HTMLElement;
    expect(footer.textContent).toMatch(/for Bea/);
  });

  it('offers the privacy policy from the footer', () => {
    renderGame();
    const footer = document.querySelector('.colophon') as HTMLElement;
    const link = footer.querySelector('a[href="/privacy"]');
    // Asserted on the href rather than on the text: the wording of a small
    // print link is allowed to change, and where it goes is not. The App Store
    // record names this exact path, so a rename here breaks a submitted URL.
    expect(link).not.toBeNull();
    expect(link?.textContent).toMatch(/privacy/i);
  });

  // Beside How the words work and Privacy (Antoine, 13 December 2026). The
  // App Store's App Accessibility section links to the same address.
  it('offers the accessibility page from the footer', () => {
    renderGame();
    const footer = document.querySelector('.colophon') as HTMLElement;
    const link = footer.querySelector('a[href="/accessibility"]');
    expect(link).not.toBeNull();
    expect(link?.textContent).toBe('Accessibility');
  });

  // Turned on 16 November 2026 (Antoine), with the App Store link ready to
  // share. It was built and kept off until then, by TRANSFER_LINK_SHOWN.
  it('offers the transfer page from the footer', () => {
    expect(TRANSFER_LINK_SHOWN).toBe(true);
    renderGame();
    const footer = document.querySelector('.colophon') as HTMLElement;
    const link = footer.querySelector('a[href="/transfer"]');
    expect(link).not.toBeNull();
    expect(link?.textContent).toBe('Transfer your streak to the iPhone app');
  });

  it('has the link built, for when it is turned on', () => {
    // The one way a player on a Home Screen icon reaches the page: that
    // window has no address bar, and its save is its own.
    render(<TransferLink />);
    const link = screen.getByRole('link', {
      name: 'Transfer your streak to the iPhone app',
    });
    expect(link).toHaveAttribute('href', '/transfer');
  });

  it('keeps the dedication present in the cute theme too', () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    const footer = document.querySelector('.colophon') as HTMLElement;
    expect(footer.textContent).toMatch(/for Bea/);
  });

  it('accepts a typed word and prints it to the glossary', () => {
    renderGame();
    type('sea');
    fireEvent.keyDown(window, { key: 'Enter' });

    const glossary = screen.getByRole('region', { name: /words found/i });
    expect(within(glossary).getByText('sea', GRID)).toBeInTheDocument();
  });

  it('rejects a non-word with direction, not an apology', () => {
    renderGame();
    // 'rns' is formable but not in ENABLE.
    type('rns');
    fireEvent.keyDown(window, { key: 'Enter' });
    // The message shows in both the visible line and the live region, and
    // names the word it refused.
    expect(screen.getAllByText('rns: not in the word list.')).toHaveLength(2);
  });

  function findWord(text: string): HTMLElement {
    const glossary = screen.getByRole('region', { name: /words found/i });
    return within(glossary)
      .getByText(text, GRID)
      .closest('button') as HTMLElement;
  }

  it('renders an uncommon find with its mark and inline points', () => {
    renderGame();
    type('sane'); // off-page, in size 70: uncommon
    fireEvent.keyDown(window, { key: 'Enter' });

    const li = findWord('sane');
    expect(li).toHaveClass('found__word--uncommon');
    expect(li.querySelector('.mark--uncommon')).toBeTruthy();
    expect(li.textContent).toMatch(/\+\d/); // points are the reward, shown inline
    expect(screen.getByText(/1 uncommon/i)).toBeInTheDocument();
  });

  it('renders a rare find with its mark and inline points', () => {
    renderGame();
    type('sneer'); // off-page, beyond 70 but in 95: rare
    fireEvent.keyDown(window, { key: 'Enter' });

    const li = findWord('sneer');
    expect(li).toHaveClass('found__word--rare');
    expect(li.querySelector('.mark--rare')).toBeTruthy();
    expect(li.textContent).toMatch(/\+\d/);
    expect(screen.getByText(/1 rare/i)).toBeInTheDocument();
  });

  it('renders a mythic find with its mark and inline points', () => {
    renderGame();
    type('denar'); // off-page, beyond 95: mythic
    fireEvent.keyDown(window, { key: 'Enter' });

    const li = findWord('denar');
    expect(li).toHaveClass('found__word--mythic');
    expect(li.querySelector('.mark--mythic')).toBeTruthy();
    expect(li.textContent).toMatch(/\+\d/);
    expect(screen.getByText(/1 mythic/i)).toBeInTheDocument();
  });

  it('tallies each rarity rung without ever showing a denominator', () => {
    renderGame();
    ['sane', 'sneer', 'denar'].forEach((w) => {
      type(w);
      fireEvent.keyDown(window, { key: 'Enter' });
    });

    expect(screen.getByText(/1 uncommon/i)).toBeInTheDocument();
    expect(screen.getByText(/1 rare/i)).toBeInTheDocument();
    expect(screen.getByText(/1 mythic/i)).toBeInTheDocument();
    // The set keeps "X of Y"; the rarity ladder never does.
    expect(screen.queryByText(/uncommon.*of/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/rare.*of/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/mythic.*of/i)).not.toBeInTheDocument();
  });

  it('announces an off-page find with its rung for screen readers', () => {
    renderGame();
    type('sneer'); // rare
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(screen.getByRole('status').textContent).toMatch(/rare find: sneer/i);
  });

  it('drives the bar by points, decoupled from the set counter', () => {
    renderGame();
    // Two set words: sea (3 letters, 1) and near (4 letters, 3) = 4 points.
    type('sea');
    fireEvent.keyDown(window, { key: 'Enter' });
    type('near');
    fireEvent.keyDown(window, { key: 'Enter' });

    // The completion count is the single honest "X of Y" in the totals, but the
    // bar is points, no longer tied to it.
    expect(screen.getByText(/2 of 6 words/i)).toBeInTheDocument();
    // Points, not the 2 of 6.
    const meter = screen.getByRole('region', { name: 'Progress' });
    expect(within(meter).getByText('4 points')).toBeInTheDocument();
  });

  // The meter is REPARENTED across the two-column breakpoint, not merely moved:
  // no stylesheet can lift a node out of the glossary summary and into the play
  // column, so a JS media query picks the site and renders exactly one node.
  //
  // These two tests are why it cannot be the other pattern. A twin hidden with
  // `display: none` is fully present to getByRole, because jsdom loads no
  // stylesheet and evaluates no media query, so "exactly one" would be
  // unassertable and a
  // second bar could creep back unseen. Both widths are checked because with
  // matchMedia stubbed to a phone by default, desktop is otherwise never
  // rendered by the suite at all.
  it('at two-column widths keeps the one bar in the glossary', () => {
    setViewportWidth(DESKTOP_WIDTH);
    renderGame();
    type('sea');
    fireEvent.keyDown(window, { key: 'Enter' });

    // One meter on the screen, not two.
    const meters = screen.getAllByRole('region', { name: 'Progress' });
    expect(meters).toHaveLength(1);

    // The surviving meter sits in the glossary, where the totals live.
    const glossary = screen.getByRole('region', { name: /words found/i });
    expect(within(glossary).getByRole('region', { name: 'Progress' })).toBe(
      meters[0],
    );

    // The play column has none: desktop is unchanged by the narrow-width move.
    const play = document.querySelector('.play') as HTMLElement;
    expect(play.querySelector('.tier')).toBeNull();
  });

  it('at narrow widths moves the one bar above the compose well', () => {
    setViewportWidth(PHONE_WIDTH);
    renderGame();
    type('sea');
    fireEvent.keyDown(window, { key: 'Enter' });

    // Still exactly one, on the other side of the breakpoint.
    const meters = screen.getAllByRole('region', { name: 'Progress' });
    expect(meters).toHaveLength(1);

    // In the play column, and ABOVE the well rather than below the controls:
    // the app's placement, which is the whole point of the move.
    const play = document.querySelector('.play') as HTMLElement;
    const meter = play.querySelector('.tier') as HTMLElement;
    const stick = play.querySelector('.stick') as HTMLElement;
    expect(meter).not.toBeNull();
    expect(meter).toBe(meters[0]);
    expect(
      meter.compareDocumentPosition(stick) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // And the glossary no longer carries one, so the move is a move.
    const glossary = screen.getByRole('region', { name: /words found/i });
    expect(
      within(glossary).queryByRole('region', { name: 'Progress' }),
    ).toBeNull();
  });

  // The defect this forecloses: `.summary` appears with the first find, so a
  // meter gated on it would arrive mid-play and shove the well and the rack
  // down on the first word of the day. Above the well it is furniture, present
  // from the start, reading zeros.
  it('shows the narrow-width meter on an empty board rather than on first find', () => {
    setViewportWidth(PHONE_WIDTH);
    renderGame();

    const play = document.querySelector('.play') as HTMLElement;
    const meter = within(play).getByRole('region', { name: 'Progress' });
    expect(within(meter).getByText('0 points')).toBeInTheDocument();
    expect(within(meter).getByText('0%')).toBeInTheDocument();

    // The glossary summary really is still absent: the meter is not riding in
    // on something that was there all along.
    expect(screen.queryByText(/words found$/i)).toBeNull();
  });

  it('lets an off-page find feed both the score and the bar', () => {
    renderGame();
    // denar is mythic (off-page): 5 letters (5) plus the mythic bonus (4) = 9.
    type('denar');
    fireEvent.keyDown(window, { key: 'Enter' });

    // The bar lives in the glossary now, appearing with the first find. The old
    // set-fraction bar ignored off-page finds; the points bar climbs.
    const meter = screen.getByRole('region', { name: /progress/i });
    expect(within(meter).getByText('9 points')).toBeInTheDocument();
  });

  it('updates the tier as common words are found', () => {
    renderGame();
    // The bar appears with the first find, at the opening rank.
    const opening = tierName(activeTheme(), 0);
    type('sea'); // 1 point of the reachable 32: still the opening rank.
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(screen.getByText(opening)).toBeInTheDocument();
    type('serenade'); // 15 of the common total in one word
    fireEvent.keyDown(window, { key: 'Enter' });
    // Tier should have climbed off the opening rank.
    expect(screen.queryByText(opening)).not.toBeInTheDocument();
  });

  it('reveals the source word with definition and etymology', () => {
    renderGame();
    type('serenade');
    fireEvent.keyDown(window, { key: 'Enter' });

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('serenade')).toBeInTheDocument();
    expect(within(dialog).getByText(/a love song/i)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Borrowed from French/i),
    ).toBeInTheDocument();
  });

  it('announces found words for screen readers', () => {
    renderGame();
    type('sea');
    fireEvent.keyDown(window, { key: 'Enter' });
    const status = screen.getByRole('status');
    expect(status.textContent).toMatch(/sea/i);
  });

  it('does not write to storage while composing, only on a valid submit', () => {
    const counting = countingStore();
    render(
      <Game
        data={fakeData()}
        audio={new NullAudioEngine()}
        storage={new GameStorage(counting.store)}
      />,
    );
    const afterMount = counting.writes();

    // Compose, delete, clear, and shuffle: none of these change found words.
    fireEvent.keyDown(window, { key: 's' });
    fireEvent.keyDown(window, { key: 'e' });
    fireEvent.keyDown(window, { key: 'a' });
    fireEvent.keyDown(window, { key: 'Backspace' });
    fireEvent.keyDown(window, { key: 'Escape' }); // clear
    fireEvent.click(screen.getByRole('button', { name: 'Shuffle' }));
    expect(counting.writes()).toBe(afterMount);

    // A valid submitted word is durable progress and must be written.
    type('sea');
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(counting.writes()).toBeGreaterThan(afterMount);
  });

  it('persists progress across a remount', () => {
    const store = fakeStore();
    const first = renderGame(store);
    type('sea');
    fireEvent.keyDown(window, { key: 'Enter' });
    first.unmount();

    // A fresh mount with the same store restores the found word.
    renderGame(store);
    const glossary = screen.getByRole('region', { name: /words found/i });
    expect(within(glossary).getByText('sea', GRID)).toBeInTheDocument();
  });

  it('toggles sound from Settings', () => {
    renderGame();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const sound = screen.getByRole('checkbox', { name: 'Sound' });
    expect(sound).toBeChecked();
    fireEvent.click(sound);
    expect(screen.getByRole('checkbox', { name: 'Sound' })).not.toBeChecked();
  });

  it('switches and persists the theme, and names the right fonts', () => {
    // From letterpress, since choosing the theme already chosen changes
    // nothing, as a radio button doesn't.
    document.documentElement.dataset.theme = 'letterpress';
    renderGame();
    chooseTheme('Cute');
    expect(document.documentElement.dataset.theme).toBe('cute');
    expect(localStorage.getItem('e8-theme')).toBe('cute');
    // Each theme names its own typefaces, in one verb since November 2026.
    const colophon = () =>
      (document.querySelector('.colophon') as HTMLElement).textContent ?? '';
    expect(colophon()).toContain(copy('cute').typeCredit);
    expect(colophon()).toMatch(/Fredoka and Nunito/);
    expect(colophon()).not.toMatch(/Fraunces/);

    chooseTheme('Letterpress');
    expect(document.documentElement.dataset.theme).toBe('letterpress');
    expect(colophon()).toContain(copy('letterpress').typeCredit);
  });

  it('labels the theme Letterpress, and stores it under the unchanged value', () => {
    // Display label only. "Classic" implied it was the original game's look;
    // the original was blue, glossy and plastic, and this one is invented here.
    // The stored value was already letterpress, so nothing migrates.
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    chooseTheme('Letterpress');

    expect(screen.queryByRole('radio', { name: 'Classic' })).toBeNull();
    expect(document.documentElement.dataset.theme).toBe('letterpress');
    expect(localStorage.getItem('e8-theme')).toBe('letterpress');
  });

  it('shows the current theme in Settings, and switches it both ways', () => {
    document.documentElement.dataset.theme = 'letterpress';
    renderGame();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('radio', { name: 'Letterpress' })).toBeChecked();

    fireEvent.click(screen.getByRole('radio', { name: 'Cute' }));
    expect(document.documentElement.dataset.theme).toBe('cute');
    expect(screen.getByRole('radio', { name: 'Cute' })).toBeChecked();

    fireEvent.click(screen.getByRole('radio', { name: 'Letterpress' }));
    expect(document.documentElement.dataset.theme).toBe('letterpress');
  });

  it('lists the source word in the glossary legend', () => {
    renderGame();
    const glossary = screen.getByRole('region', { name: /words found/i });
    expect(
      within(glossary).getByText('the peach of a word'),
    ).toBeInTheDocument();
  });

  it('shows no storage warning when persistence works', () => {
    renderGame();
    expect(screen.queryByText(/not saving progress/i)).not.toBeInTheDocument();
  });

  it('warns quietly when this browser will not save progress', () => {
    render(
      <Game
        data={fakeData()}
        audio={new NullAudioEngine()}
        storage={new GameStorage(fakeStore(), false)}
      />,
    );
    expect(screen.getByText(/not saving progress/i)).toBeInTheDocument();
  });
});

describe('Game mode state retention', () => {
  const glossary = () => screen.getByRole('region', { name: /words found/i });
  const toDaily = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Daily' }));
  const toEndless = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Endless' }));
  const findWord = (w: string) => {
    type(w);
    fireEvent.keyDown(window, { key: 'Enter' });
  };

  it('retains the endless game and progress across a mode switch', () => {
    renderGame();
    toEndless();
    findWord('sea'); // found in endless

    toDaily();
    expect(within(glossary()).queryByText('sea')).not.toBeInTheDocument();

    toEndless();
    expect(within(glossary()).getByText('sea', GRID)).toBeInTheDocument();
  });

  it('keeps daily and endless progress separate', () => {
    renderGame();
    findWord('near'); // found in daily (default mode)
    toEndless();
    expect(within(glossary()).queryByText('near')).not.toBeInTheDocument();

    findWord('sea'); // found in endless
    toDaily();
    expect(within(glossary()).getByText('near', GRID)).toBeInTheDocument();
    expect(within(glossary()).queryByText('sea')).not.toBeInTheDocument();
  });

  it('only New Puzzle changes the endless game', () => {
    renderGame();
    toEndless();
    findWord('sea');
    expect(within(glossary()).getByText('sea', GRID)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /new puzzle/i }));
    expect(within(glossary()).queryByText('sea')).not.toBeInTheDocument();
  });

  it('offers the Share affordance in endless mode, not only daily', () => {
    renderGame();
    toEndless();
    findWord('sea'); // a find in endless, so the summary and its Share appear
    expect(
      within(glossary()).getByRole('button', { name: /share/i }),
    ).toBeInTheDocument();
  });

  it('preserves the endless game across a reload (remount)', () => {
    const store = fakeStore();
    const first = renderGame(store);
    toEndless();
    findWord('sea');
    first.unmount();

    // Fresh mount, same store: endless rehydrates with its progress.
    renderGame(store);
    toEndless();
    expect(within(glossary()).getByText('sea', GRID)).toBeInTheDocument();
  });
});

describe('Game edition complete', () => {
  const enter = () => fireEvent.keyDown(window, { key: 'Enter' });
  const findWord = (w: string) => {
    type(w);
    enter();
  };
  // By the crown's own name in the theme on the page: a name from the other
  // theme would never match, and every "no card" check would pass blind.
  const editionCard = () =>
    screen.queryByRole('region', { name: crownName(activeTheme()) });
  // Every common word on this rack: finding all of them is 100% of the set.
  const SET = ['sea', 'near', 'dean', 'eased', 'erase'];

  function completeTheSet() {
    findWord('serenade'); // the source word; dismiss its amber reveal first
    fireEvent.click(closeReveal());
    SET.slice(0, -1).forEach(findWord);
    findWord(SET[SET.length - 1]!); // the last set word completes the edition
  }

  it('does not celebrate before the set is finished', () => {
    renderGame();
    findWord('serenade');
    fireEvent.click(closeReveal());
    findWord('sea');
    expect(editionCard()).not.toBeInTheDocument();
  });

  it('fires the celebration once and does not end the game', () => {
    renderGame();
    completeTheSet();

    // The Edition celebration still fires on set completion (Stage 2 retargets
    // it). The progress bar is its own points climb and stays present.
    expect(editionCard()).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: /progress/i }),
    ).toBeInTheDocument();

    // Play continues: a bonus word can still be set.
    findWord('sane');
    const glossary = screen.getByRole('region', { name: /words found/i });
    expect(within(glossary).getByText('sane', GRID)).toBeInTheDocument();

    // Dismiss, and it does not return (fires once).
    fireEvent.click(screen.getByRole('button', { name: /keep playing/i }));
    expect(editionCard()).not.toBeInTheDocument();
    findWord('sneer'); // another non-set find
    expect(editionCard()).not.toBeInTheDocument();
    // The points bar persists and keeps climbing; the celebration fired once.
    expect(
      screen.getByRole('region', { name: /progress/i }),
    ).toBeInTheDocument();
  });

  it('announces the completion for screen readers', () => {
    renderGame();
    completeTheSet();
    expect(screen.getByRole('status').textContent).toMatch(
      /completed\. every common word found/i,
    );
  });

  it('completes by word count, not points: top rank but missing common words does not fire it', () => {
    renderGame();
    findWord('serenade'); // source, also a common word; dismiss its reveal
    fireEvent.click(closeReveal());
    // Heavy off-page points push well past par (the top named rank) ...
    ['denar', 'sneer', 'sane'].forEach(findWord);
    const meter = screen.getByRole('region', { name: 'Progress' });
    expect(within(meter).getByText('100%')).toBeInTheDocument();
    // ... but only one of the six common words is found, so no completion.
    expect(editionCard()).not.toBeInTheDocument();
    // The honest completion count lives in the totals now, distinct from the bar.
    const totals = screen.getByRole('region', { name: /words found/i });
    expect(within(totals).getByText(/1 of 6 words/i)).toBeInTheDocument();
  });

  it('keeps the source word and completion as independent crowns', () => {
    renderGame();
    // Finding the source word fires its reveal, never completion.
    findWord('serenade');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(editionCard()).not.toBeInTheDocument();
    fireEvent.click(closeReveal());
    // Completing fires the crown but does not re-open the source reveal.
    SET.slice(0, -1).forEach(findWord);
    findWord(SET[SET.length - 1]!);
    expect(editionCard()).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // The quiet completed state holds the themed crown on the meter.
    const meter = screen.getByRole('region', { name: /progress/i });
    expect(
      within(meter).getByText(crownName(activeTheme())),
    ).toBeInTheDocument();
  });

  it('keeps Share available and working after the celebration is dismissed', async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });

    renderGame();
    completeTheSet();

    // Dismiss the in-the-moment celebration card.
    fireEvent.click(screen.getByRole('button', { name: /keep playing/i }));
    expect(editionCard()).not.toBeInTheDocument();

    // The persistent Share is still in the glossary, the durable path home.
    const glossary = screen.getByRole('region', { name: /words found/i });
    const share = within(glossary).getByRole('button', { name: /share/i });
    expect(share).toBeInTheDocument();

    // It still works: it copies the same spoiler-free daily block that ships,
    // carrying counts and points, never the source word or any found word.
    fireEvent.click(share);
    await screen.findByText(/copied\./i);
    expect(writeText).toHaveBeenCalledTimes(1);
    const text = writeText.mock.calls[0]![0] as string;
    // Leads with the name and the earned completion crown, theme-skinned; the
    // retired "Set X/Y" gate is gone, and points support rather than lead.
    expect(text).toMatch(/^🍑 Peach of a Word · /);
    expect(text).toMatch(/The Complete Works|Peachy Keen Supreme/);
    expect(text).not.toMatch(/Set \d+\/\d+/);
    expect(text).toMatch(/pts/);
    expect(text).not.toMatch(/serenade/i);
    expect(text).not.toMatch(/eased/i);
  });

  it('puts focus back on the letter tiles when Keep playing is pressed, and moves nothing', () => {
    // scrollIntoView is stubbed globally for jsdom; spy to assert it is not
    // called. Keep playing used to land on the found list's Share, which was
    // the stand-in for Share on the card, and scrolled the page to it.
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');

    renderGame();
    completeTheSet();
    fireEvent.click(screen.getByRole('button', { name: /keep playing/i }));

    // Where typing goes, as the button says: a letter typed on a chip hands
    // focus back to the same tiles (useGlobalKeys).
    expect(document.activeElement).toBe(
      screen.getByRole('group', { name: 'Letter tiles' }),
    );
    expect(scrollIntoView).not.toHaveBeenCalled();

    scrollIntoView.mockRestore();
  });

  it("offers Share on the crown card, under Keep playing, copying what the list's Share copies", async () => {
    const { copied } = clipboard();
    renderGame();
    completeTheSet();

    const card = editionCard()!;
    const share = within(card).getByRole('button', { name: 'Share' });
    const keepPlaying = within(card).getByRole('button', {
      name: /keep playing/i,
    });
    expect(
      keepPlaying.compareDocumentPosition(share) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.click(share);
    // Confirmed inside the card, in the card's own live region, where the
    // player is looking, rather than in the list's behind it.
    const confirm = await within(card).findByText(COPY_CONFIRMATION);
    expect(confirm).toHaveAttribute('aria-live', 'polite');

    // The card stays up while the list's Share is pressed: it doesn't block.
    const glossary = screen.getByRole('region', { name: /words found/i });
    fireEvent.click(within(glossary).getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(copied()).toHaveLength(2));
    expect(copied()[0]).toBe(copied()[1]);
  });

  // Moved, like the meter, by a JS media query, so exactly one card in each
  // layout. Where it lands on the screen is measured in a real browser, in
  // completionCard.browser.test.ts.
  it("at two-column widths opens the one card in the glossary's column", () => {
    setViewportWidth(DESKTOP_WIDTH);
    renderGame();
    completeTheSet();
    const cards = document.querySelectorAll('.edition');
    expect(cards).toHaveLength(1);
    expect(cards[0]!.parentElement).toBe(document.querySelector('.board'));
  });

  it('at narrow widths keeps the one card off the board, over the page', () => {
    setViewportWidth(PHONE_WIDTH);
    renderGame();
    completeTheSet();
    const cards = document.querySelectorAll('.edition');
    expect(cards).toHaveLength(1);
    expect(cards[0]!.parentElement).toBe(document.querySelector('.app'));
  });
});

// The peach card is the one place the answer is on screen, so its Share is
// held to the daily rule hardest: the text it copies never carries the word.
describe('Game Share on the peach card', () => {
  const glossary = () => screen.getByRole('region', { name: /words found/i });
  const findWord = (w: string) => {
    type(w);
    fireEvent.keyDown(window, { key: 'Enter' });
  };

  it("offers Share in the card's way out, under its button, copying what the list's Share copies", async () => {
    const { copied } = clipboard();
    renderGame();
    findWord('serenade');

    const card = screen.getByRole('dialog', { name: 'serenade' });
    const share = within(card).getByRole('button', { name: 'Share' });
    // In the pinned bar, after the way out, so the text still scrolls under
    // both and the card still opens on its way out.
    expect(share.closest('.reveal__way-out')).not.toBeNull();
    expect(
      closeReveal().compareDocumentPosition(share) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(document.activeElement).toBe(closeReveal());

    fireEvent.click(share);
    const confirm = await within(card).findByText(COPY_CONFIRMATION);
    expect(confirm).toHaveAttribute('aria-live', 'polite');

    fireEvent.click(closeReveal());
    fireEvent.click(within(glossary()).getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(copied()).toHaveLength(2));
    expect(copied()[0]).toBe(copied()[1]);
  });

  it.each(['Cute', 'Letterpress'] as const)(
    'never names the peach of a word in the daily share from its own card, in %s',
    async (theme) => {
      const { copied } = clipboard();
      renderGame();
      chooseTheme(theme);
      findWord('serenade');

      const card = screen.getByRole('dialog', { name: 'serenade' });
      fireEvent.click(within(card).getByRole('button', { name: 'Share' }));
      await waitFor(() => expect(copied()).toHaveLength(1));
      expect(copied()[0]).toMatch(/^🍑 Peach of a Word · /);
      expect(copied()[0]).not.toMatch(/serenade/i);
    },
  );

  it("names the found word from the card in Endless, as the list's Share does", async () => {
    const { copied } = clipboard();
    renderGame();
    fireEvent.click(screen.getByRole('button', { name: 'Endless' }));
    findWord('serenade');

    const card = screen.getByRole('dialog', { name: 'serenade' });
    fireEvent.click(within(card).getByRole('button', { name: 'Share' }));
    fireEvent.click(closeReveal());
    fireEvent.click(within(glossary()).getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(copied()).toHaveLength(2));
    expect(copied()[0]).toMatch(/serenade/i);
    expect(copied()[0]).toBe(copied()[1]);
  });

  it("gives a found word's card no Share", async () => {
    renderGame();
    findWord('sea');
    fireEvent.click(
      document.querySelector<HTMLButtonElement>('.stick button')!,
    );
    const card = await screen.findByRole('dialog', { name: 'sea' });
    expect(within(card).queryByRole('button', { name: 'Share' })).toBeNull();
  });
});

// Every find but the source word reads `word, N points` in the well, in both
// themes and in the app, led by its rarity's mark when it has one: the found
// list's own mark, in the theme's drawing. A screen reader hears the rarity in
// words instead, since a mark read aloud says nothing.
describe("Game the well's line", () => {
  const stick = () => document.querySelector('.stick') as HTMLElement;
  const find = (word: string) => {
    type(word);
    fireEvent.keyDown(window, { key: 'Enter' });
  };

  it.each([
    ['sane', 'uncommon', 'sane, 4 points'],
    ['sneer', 'rare', 'sneer, 7 points'],
    ['denar', 'mythic', 'denar, 9 points'],
  ] as const)('leads %s, a %s find, with its mark', (word, rung, shown) => {
    renderGame();
    find(word);
    const marks = stick().querySelectorAll('.mark');
    expect(marks).toHaveLength(1);
    expect(marks[0]).toHaveClass(`mark--${rung}`);
    expect(stick().querySelector('.message')!.textContent).toBe(shown);
    // The mark first, then the words: nothing stands between them.
    const line = marks[0]!.parentElement!;
    expect(line.firstElementChild).toBe(marks[0]);
    expect(line.textContent).toBe(shown);
  });

  it.each(['letterpress', 'cute'] as const)(
    'gives a word in the basket no mark, and one form, in %s',
    (theme) => {
      document.documentElement.dataset.theme = theme;
      renderGame();
      find('sea');
      expect(stick().querySelector('.mark')).toBeNull();
      expect(stick().querySelector('.message')!.textContent).toBe(
        'sea, 1 point',
      );
    },
  );

  it('draws each theme its own mark for the same find', () => {
    document.documentElement.dataset.theme = 'letterpress';
    renderGame();
    find('denar');
    expect(stick().querySelector('.mark--mythic')).toBeTruthy();
    chooseTheme('Cute');
    // The same element; the stylesheet draws a pressmark in letterpress and
    // the gem in cute.
    expect(stick().querySelector('.mark--mythic')).toBeTruthy();
    expect(stick().querySelector('.message')!.textContent).toBe(
      'denar, 9 points',
    );
  });

  it.each([
    ['sane', 'Uncommon find: sane, 4 points.'],
    ['sneer', 'Rare find: sneer, 7 points.'],
    ['denar', 'Mythic find: denar, 9 points.'],
    ['sea', 'sea, 1 point.'],
  ] as const)('announces %s with its rarity in words', (word, spoken) => {
    renderGame();
    find(word);
    const status = screen.getByRole('status').textContent ?? '';
    // A rank or completion cue may follow; the find itself leads.
    expect(status.startsWith(spoken)).toBe(true);
    // The line on screen is hidden from the reader, mark and all, so the
    // find is heard once, in words.
    expect(
      stick().querySelector('.message')!.closest('[aria-hidden="true"]'),
    ).toBeTruthy();
  });
});

/**
 * After a find, a tap on its line in the well opens that word's card, the one
 * its chip in the found list opens, through the same path.
 */
describe("Game the well's line opens its card", () => {
  const stick = () => document.querySelector('.stick') as HTMLElement;
  // The line itself, as a button. A refusal ("rns: not in the word list.")
  // also has the refused word's flag in the well, which opens no card.
  const lineButton = () =>
    document.querySelector<HTMLButtonElement>('.stick .stick__open');
  const find = (word: string) => {
    type(word);
    fireEvent.keyDown(window, { key: 'Enter' });
  };
  const tapLine = () => {
    const button = lineButton();
    expect(button, 'the line is not a button').not.toBeNull();
    fireEvent.click(button!);
  };

  it("tapping a Rare find's line opens that word's card", async () => {
    renderGame();
    find('sneer');
    tapLine();
    const card = await screen.findByRole('dialog', { name: 'sneer' });
    expect(card).toHaveClass('reveal--quiet', 'reveal--rare');
    expect(getDefinition).toHaveBeenCalledWith('sneer');
  });

  it("tapping a basket word's line opens its card too", async () => {
    renderGame();
    find('sea');
    tapLine();
    expect(await screen.findByRole('dialog', { name: 'sea' })).toHaveClass(
      'reveal--quiet',
    );
    expect(
      await screen.findByText('noun. a body of salt water.'),
    ).toBeInTheDocument();
  });

  it("tapping the source word's line reopens its reveal", () => {
    renderGame();
    find('serenade');
    // The reveal opens by itself on the find; this is the way back to it.
    fireEvent.click(closeReveal());
    expect(screen.queryByRole('dialog')).toBeNull();

    tapLine();
    const card = screen.getByRole('dialog', { name: 'serenade' });
    expect(card.querySelector('.reveal__kicker')).not.toBeNull();
    expect(within(card).getByText(ENTRY.etymology!)).toBeInTheDocument();
  });

  it('opens nothing from the placeholder, a rejection, or a word being composed', () => {
    renderGame();
    fireEvent.click(stick());
    expect(lineButton()).toBeNull();

    find('sen'); // not a word
    fireEvent.click(stick());
    expect(lineButton()).toBeNull();

    find('sea');
    expect(lineButton()).not.toBeNull();
    type('n');
    fireEvent.click(stick());
    expect(lineButton()).toBeNull();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stick().querySelectorAll('.stick__slot')).toHaveLength(1);
  });

  it('closing the card returns to the board with the line still showing', async () => {
    renderGame();
    find('sea');
    tapLine();
    await screen.findByRole('dialog', { name: 'sea' });
    fireEvent.click(closeReveal());

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stick().querySelector('.message')!.textContent).toBe('sea, 1 point');
    expect(lineButton()).not.toBeNull();
    // The tap placed no letter and took none away.
    expect(stick().querySelectorAll('.stick__slot')).toHaveLength(0);
  });
});

/**
 * The line was kept out of the tree on purpose, since the live region already
 * says each find as it lands. While it shows a find it is now a real button,
 * named by what the live region says and hinted as a chip is; at other times
 * it stays out, and the find is still heard once.
 */
describe("Game the well's line, to a screen reader", () => {
  const stick = () => document.querySelector('.stick') as HTMLElement;
  const find = (word: string) => {
    type(word);
    fireEvent.keyDown(window, { key: 'Enter' });
  };

  it.each([
    ['sneer', 'Rare find: sneer, 7 points'],
    ['denar', 'Mythic find: denar, 9 points'],
    ['sea', 'sea, 1 point'],
  ] as const)(
    'is a button named by its spoken form while it shows %s',
    (word, name) => {
      renderGame();
      find(word);
      const line = within(stick()).getByRole('button');
      expect(line).toHaveAccessibleName(name);
      expect(line).toHaveAccessibleDescription('Shows the definition');
    },
  );

  it("names the source word's line by what it shows", () => {
    renderGame();
    find('serenade');
    fireEvent.click(closeReveal());
    expect(within(stick()).getByRole('button')).toHaveAccessibleName(
      sourceFoundMessage(activeTheme()),
    );
  });

  it('stays out of the tree on the placeholder, a rejection and a word being composed', () => {
    // With the flag shown, so its one button in the well is held too.
    renderGame(fakeStore(), { flagging: true });
    expect(within(stick()).queryByRole('button')).toBeNull();
    find('se'); // too short
    expect(within(stick()).queryByRole('button')).toBeNull();
    find('sen'); // not a word: its only button is the flag that suggests it
    expect(
      within(stick())
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Suggest this word']);
    expect(
      stick().querySelector('.message')!.closest('[aria-hidden="true"]'),
    ).toBeTruthy();
    find('sea');
    type('n');
    expect(within(stick()).queryByRole('button')).toBeNull();
  });

  it('says the find once, in the live region, and leaves focus where it was', () => {
    renderGame();
    const before = document.activeElement;
    find('sneer');
    const line = within(stick()).getByRole('button');
    const status = screen.getByRole('status');
    expect(status.textContent).toMatch(/^Rare find: sneer, 7 points\./);
    // Said once: the button is no live region and not inside one, and its
    // own text is hidden, so only its name speaks for it.
    expect(status.contains(line)).toBe(false);
    expect(line.closest('[aria-live]')).toBeNull();
    expect(
      line.querySelector('.message')!.closest('[aria-hidden]'),
    ).toBeTruthy();
    expect(document.activeElement).toBe(before);
    expect(document.activeElement).not.toBe(line);
  });

  it('returns focus to the line when its card closes, by its way out or by Escape', async () => {
    renderGame();
    find('sneer');
    const line = within(stick()).getByRole('button');

    fireEvent.click(line);
    await screen.findByRole('dialog', { name: 'sneer' });
    fireEvent.click(closeReveal());
    expect(document.activeElement).toBe(line);

    fireEvent.click(line);
    await screen.findByRole('dialog', { name: 'sneer' });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(line);
  });

  it("returns focus to the source word's line when its reveal closes", () => {
    renderGame();
    find('serenade');
    fireEvent.click(closeReveal());
    const line = within(stick()).getByRole('button');
    fireEvent.click(line);
    expect(
      screen.getByRole('dialog', { name: 'serenade' }),
    ).toBeInTheDocument();
    fireEvent.click(closeReveal());
    expect(document.activeElement).toBe(line);
  });

  it('keeps Enter on the line for the line, so it opens rather than submits', () => {
    renderGame();
    find('sneer');
    const line = within(stick()).getByRole('button');
    const enter = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    line.dispatchEvent(enter);
    // The page's own Enter, which submits a word, stands aside for it, so
    // the button's own activation goes ahead: a browser clicks a button on
    // Enter unless the keydown is cancelled. The browser test presses the key.
    expect(enter.defaultPrevented).toBe(false);
    expect(stick().querySelector('.message')!.textContent).toBe(
      'sneer, 7 points',
    );
  });
});

describe('Game Enter and letters on a chip or the line', () => {
  const find = (word: string) => {
    type(word);
    fireEvent.keyDown(window, { key: 'Enter' });
  };
  const chip = (word: string) =>
    screen.getByText(word, GRID).closest('button') as HTMLElement;
  const line = () =>
    within(document.querySelector('.stick') as HTMLElement).getByRole('button');
  const tiles = () => screen.getByRole('group', { name: 'Letter tiles' });
  const composed = () =>
    [...document.querySelectorAll('.stick__slot')].map((s) => s.textContent);
  /** Presses a key on `target`; true when the page cancelled it. */
  const cancels = (target: HTMLElement, key: string) =>
    !fireEvent.keyDown(target, { key });

  it('keeps Enter on a chip for the chip, so it opens rather than submits', () => {
    renderGame();
    find('sea');
    type('ne');
    const sea = chip('sea');
    sea.focus();
    expect(cancels(sea, 'Enter')).toBe(false);
    expect(composed()).toEqual(['n', 'e']);
  });

  it.each([
    ['a chip', () => chip('sea')],
    ['the line', line],
  ])(
    'hands focus to the letter tiles when a letter is typed on %s',
    (_, on) => {
      renderGame();
      find('sea');
      const target = on();
      target.focus();
      cancels(target, 'n');
      expect(document.activeElement).toBe(tiles());
      expect(composed()).toEqual(['n']);
    },
  );

  it("leaves the keyboard to a word's card while it is open", () => {
    renderGame();
    find('sea');
    type('ne');
    fireEvent.click(chip('sea'));
    const wayOut = closeReveal();
    expect(document.activeElement).toBe(wayOut);
    expect(cancels(wayOut, 'Enter')).toBe(false);
    cancels(wayOut, 'r');
    cancels(wayOut, 'Escape');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(composed()).toEqual(['n', 'e']);
  });

  it('leaves Enter to the page on any other button, which sets the word', () => {
    renderGame();
    find('sea');
    type('near');
    const shuffle = screen.getByRole('button', { name: /shuffle/i });
    shuffle.focus();
    expect(cancels(shuffle, 'Enter')).toBe(true);
    expect(screen.getByText('near', GRID)).toBeInTheDocument();
  });
});

// Finding the source word is the game's biggest beat, so its celebration is
// theme-skinned like the rank and crown names: classic keeps the plain line,
// cute makes the game's own joke on its own name. State holds the fact of the
// find; the skin is applied in the view, so a theme switch re-skins it live.
describe('Game source-word celebration', () => {
  const message = () => document.querySelector('.message') as HTMLElement;
  const findSource = () => {
    type('serenade');
    fireEvent.keyDown(window, { key: 'Enter' });
  };
  const dismissReveal = () => fireEvent.click(closeReveal());

  afterEach(() => {
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
  });

  it('celebrates the peach in cute', () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findSource();
    expect(message().textContent).toBe('You found the Peach of a Word!');
  });

  it('keeps the classic wording exactly as it is', () => {
    document.documentElement.dataset.theme = 'letterpress';
    renderGame();
    findSource();
    expect(message().textContent).toBe('You found the peach of a word.');
  });

  it('re-skins on a live theme switch, like the rank label', () => {
    document.documentElement.dataset.theme = 'letterpress';
    renderGame();
    findSource();
    dismissReveal();
    expect(message().textContent).toBe('You found the peach of a word.');

    chooseTheme('Cute');
    expect(message().textContent).toBe('You found the Peach of a Word!');

    chooseTheme('Letterpress');
    expect(message().textContent).toBe('You found the peach of a word.');
  });

  it('re-skins the whole board live, with nothing frozen from before the switch', () => {
    document.documentElement.dataset.theme = 'letterpress';
    renderGame();
    const board = () => document.body.textContent ?? '';

    for (const s of [
      copy('letterpress').mastheadSubline,
      copy('letterpress').submitWord,
      copy('letterpress').glossaryTitle,
      copy('letterpress').emptyGlossary,
      copy('letterpress').typeCredit,
    ]) {
      expect(board()).toContain(s);
    }

    chooseTheme('Cute');
    for (const s of [
      copy('cute').mastheadSubline,
      copy('cute').submitWord,
      copy('cute').glossaryTitle,
      copy('cute').emptyGlossary,
      copy('cute').typeCredit,
    ]) {
      expect(board()).toContain(s);
    }
    // And none of the letterpress wording survives the switch.
    expect(board()).not.toContain(copy('letterpress').mastheadSubline);
    expect(board()).not.toContain(copy('letterpress').emptyGlossary);
    expect(board()).not.toContain(copy('letterpress').typeCredit);
  });

  it('announces the find in the framing that was on screen when it landed', () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findSource();
    expect(screen.getByRole('status').textContent).toMatch(
      /you found the peach of a word: serenade\./i,
    );
  });

  it('announces the classic framing when the find lands in classic', () => {
    document.documentElement.dataset.theme = 'letterpress';
    renderGame();
    findSource();
    expect(screen.getByRole('status').textContent).toMatch(
      /You found the peach of a word: serenade\./,
    );
  });

  it('does not speak the find a second time when only the theme changes', () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findSource();
    const spoken = screen.getByRole('status').textContent;
    dismissReveal();

    chooseTheme('Letterpress');
    // A live region speaks whenever its text changes, so holding the text still
    // is what "no second announcement" looks like from the outside. The find is
    // a point in time; re-skinning the page is not a new one.
    expect(screen.getByRole('status').textContent).toBe(spoken);
    // The visible line is a label, not an event, so it re-skins in that same
    // beat. The two live regions of this change move independently on purpose.
    expect(message().textContent).toBe('You found the peach of a word.');
  });

  it('speaks the next real find, so the region is held still and not stuck', () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findSource();
    dismissReveal();
    chooseTheme('Letterpress');

    type('sea');
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(screen.getByRole('status').textContent).toMatch(/sea/i);
    expect(screen.getByRole('status').textContent).not.toMatch(/serenade/i);
  });

  it('heads the reveal card with the kicker of the theme on screen', () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findSource();
    const card = screen.getByRole('dialog');
    expect(
      within(card).getByText('The peach every word grew from'),
    ).toBeInTheDocument();
    expect(
      within(card).queryByText('The word the type was cut for'),
    ).toBeNull();
  });

  it('does not carry the daily announcement over into Endless', () => {
    // Each mode counts its own announcements from zero, so the event key has to
    // name the mode as well. Keyed on the count alone, the fresh Endless slice
    // would look like the same event and keep speaking the daily's last find.
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findSource();
    dismissReveal();

    fireEvent.click(screen.getByRole('button', { name: 'Endless' }));
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('keeps the rank cue after the themed celebration, in both themes', () => {
    // The source word is a set word worth the most points on the rack, so the
    // find usually lifts a rank. Only the framing is skinned; the cue that
    // follows it is not, and classic's announcement is unchanged by any of this.
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findSource();
    expect(screen.getByRole('status').textContent).toMatch(/ new rank\.$/i);
  });
});

describe('Game edition confetti', () => {
  const SET = ['sea', 'near', 'dean', 'eased', 'erase'];
  const enter = () => fireEvent.keyDown(window, { key: 'Enter' });
  const findWord = (w: string) => {
    type(w);
    enter();
  };
  const confetti = () => document.querySelector('canvas.confetti');
  function completeTheSet() {
    findWord('serenade');
    fireEvent.click(closeReveal());
    SET.forEach(findWord);
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.removeAttribute('data-theme');
    delete (window as { matchMedia?: unknown }).matchMedia;
    localStorage.clear();
  });

  it('bursts confetti once when the set is completed in cute', () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    completeTheSet();
    expect(document.querySelectorAll('canvas.confetti')).toHaveLength(1);
  });

  it('bursts no confetti in classic, but still shows the card', () => {
    document.documentElement.dataset.theme = 'letterpress';
    renderGame();
    completeTheSet();
    expect(confetti()).toBeNull();
    expect(
      screen.getByRole('region', { name: /the complete works/i }),
    ).toBeInTheDocument();
  });

  it('bursts no confetti under reduced motion, but still shows the card', () => {
    // Answers only the query it means. It used to return true to everything,
    // which was harmless when nothing else asked; the board's two-column
    // branch asks now, so a blanket true would quietly change the layout under
    // a test about confetti.
    (window as { matchMedia?: unknown }).matchMedia = vi.fn(
      (query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    );
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    completeTheSet();
    expect(confetti()).toBeNull();
    expect(
      screen.getByRole('region', { name: /peachy keen supreme/i }),
    ).toBeInTheDocument();
  });

  it('the overlay never intercepts taps and is gone after the burst', () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    completeTheSet();

    const canvas = confetti() as HTMLCanvasElement;
    expect(canvas).not.toBeNull();
    expect(canvas.style.pointerEvents).toBe('none');

    act(() => {
      vi.advanceTimersByTime(CONFETTI_DURATION_MS);
    });
    expect(confetti()).toBeNull(); // fully torn down, no leftover node
  });

  it('does not re-fire on a mode switch', () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    completeTheSet();
    act(() => {
      vi.advanceTimersByTime(CONFETTI_DURATION_MS);
    });
    expect(confetti()).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Endless' }));
    fireEvent.click(screen.getByRole('button', { name: 'Daily' }));
    expect(confetti()).toBeNull();
  });

  it('does not re-fire when an already-complete puzzle is reloaded', () => {
    const store = fakeStore();
    document.documentElement.dataset.theme = 'cute';
    const first = renderGame(store);
    completeTheSet();
    act(() => {
      vi.advanceTimersByTime(CONFETTI_DURATION_MS);
    });
    first.unmount();

    // A fresh mount with the completed set restored fires no burst.
    renderGame(store);
    expect(confetti()).toBeNull();
  });
});

// The controls row, redesigned into two clusters: a quiet utility pair (Shuffle,
// Clear) set apart from the prominent primary pair (Delete, then Submit). These
// tests pin the structure, the accessible names, the wiring, and the rule that
// the two themes share one layout (skin differs, structure does not).
describe('Controls layout', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
  });

  const controls = () => document.querySelector('.controls') as HTMLElement;
  const stickText = () =>
    document.querySelector('.stick')?.textContent?.trim() ?? '';
  // The submit label is theme copy, so these layout tests resolve it rather
  // than hardcoding it. The literal per-theme wording is pinned in
  // themeCopy.test.ts, which is where a copy change should show up.
  const submitLabel = () => copy(activeTheme()).submitWord;
  const controlNames = () =>
    within(controls())
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '');

  /**
   * These two used to assert the opposite grouping, and the change is Bea's.
   * The controls were clustered by how often each action is used, utility pair
   * then primary pair with Delete before Submit; they are now clustered by what
   * each action does, so the two undo actions sit together. See the `Controls`
   * component for the reasoning and for the fact that both arrangements came
   * from her.
   */
  it('orders the controls Shuffle, Submit, Clear, Delete', () => {
    renderGame();
    const names = controlNames();
    expect(names).toEqual([
      'Shuffle',
      submitLabel(),
      'Clear',
      'Delete last letter',
    ]);
    // Delete sits to the right of Clear, being the more used of the two.
    expect(names.indexOf('Clear')).toBeLessThan(
      names.indexOf('Delete last letter'),
    );
  });

  /**
   * The DOM order is also the visual order now, which it was not before: the
   * old arrangement lifted the primary pair above the utility one with
   * `order: -1`, so a keyboard tabbed Shuffle, Clear, Delete, Submit through a
   * screen reading Delete, Submit, Shuffle, Clear. Asserting the DOM order
   * above is therefore asserting what someone sees, which it previously was
   * not.
   */
  it('groups the controls into an action cluster and an undo cluster', () => {
    renderGame();
    const groups = controls().querySelectorAll<HTMLElement>('.controls__group');
    expect(groups).toHaveLength(2);

    const action = groups[0]!;
    const undo = groups[1]!;
    expect(
      within(action).getByRole('button', { name: 'Shuffle' }),
    ).toBeInTheDocument();
    expect(
      within(action).getByRole('button', { name: submitLabel() }),
    ).toBeInTheDocument();
    expect(
      within(undo).getByRole('button', { name: 'Clear' }),
    ).toBeInTheDocument();
    expect(
      within(undo).getByRole('button', { name: 'Delete last letter' }),
    ).toBeInTheDocument();
  });

  it('no longer needs a CSS order hack to place the rows', () => {
    // The regrouping removed the reason for `order: -1`. If it comes back, the
    // DOM order above stops describing what anyone sees, and the assertion
    // stops being about the screen.
    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).not.toMatch(/controls__group--primary\s*\{[^}]*order:/);
  });

  it('gives every control its accessible name', () => {
    renderGame();
    expect(screen.getByRole('button', { name: 'Shuffle' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Delete last letter' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: submitLabel() }),
    ).toBeInTheDocument();
  });

  it('Delete removes the last composed letter', () => {
    renderGame();
    type('sea');
    expect(stickText()).toBe('sea');
    fireEvent.click(screen.getByRole('button', { name: 'Delete last letter' }));
    expect(stickText()).toBe('se');
  });

  it('Clear empties the composing word', () => {
    renderGame();
    type('sea');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(stickText()).toBe(copy(activeTheme()).inputPlaceholder);
  });

  it('Submit sets the composed word into the glossary', () => {
    renderGame();
    type('sea');
    fireEvent.click(screen.getByRole('button', { name: submitLabel() }));
    const glossary = screen.getByRole('region', { name: /words found/i });
    expect(within(glossary).getByText('sea', GRID)).toBeInTheDocument();
  });

  it('Shuffle rearranges the rack', () => {
    renderGame();
    const before = screen
      .getAllByRole('button', { name: /^Letter / })
      .map((b) => b.textContent);
    // Shuffle is randomised; retry a few times so the rare no-op shuffle does
    // not flake the test.
    let after = before;
    for (let i = 0; i < 20 && after.join('') === before.join(''); i++) {
      fireEvent.click(screen.getByRole('button', { name: 'Shuffle' }));
      after = screen
        .getAllByRole('button', { name: /^Letter / })
        .map((b) => b.textContent);
    }
    expect(after.join('')).not.toBe(before.join(''));
    expect([...after].sort()).toEqual([...before].sort());
  });

  it('keeps keyboard parity: Backspace deletes and Enter submits', () => {
    renderGame();
    type('sea');
    fireEvent.keyDown(window, { key: 'Backspace' });
    expect(stickText()).toBe('se');

    fireEvent.keyDown(window, { key: 'a' });
    fireEvent.keyDown(window, { key: 'Enter' });
    const glossary = screen.getByRole('region', { name: /words found/i });
    expect(within(glossary).getByText('sea', GRID)).toBeInTheDocument();
  });

  it('renders one shared structure for both themes (skin differs, not layout)', () => {
    // The submit label is vocabulary and differs by design, so it is normalised
    // out. Everything else, every tag, class and attribute, must still match
    // exactly: the themes are one layout wearing two skins, not two layouts.
    const skeleton = (html: string, theme: Theme) =>
      html.replaceAll(copy(theme).submitWord, '{submit}');

    document.documentElement.dataset.theme = 'letterpress';
    renderGame();
    const letterpress = skeleton(controls().innerHTML, 'letterpress');

    chooseTheme('Cute');
    const cute = skeleton(controls().innerHTML, 'cute');

    expect(cute).toBe(letterpress);
    // Guard against the normalisation hiding a real difference by matching
    // nothing: both sides must actually carry the placeholder.
    expect(cute).toContain('{submit}');
  });
});

describe('Game word tap routing', () => {
  function submitWord(word: string) {
    for (const ch of word) fireEvent.keyDown(window, { key: ch });
    fireEvent.keyDown(window, { key: 'Enter' });
  }

  function findWordButton(word: string) {
    return screen.getByText(word, GRID).closest('button') as HTMLElement;
  }

  afterEach(() => {
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
  });

  it('LINCHPIN: tapping the source word fires no sound, no confetti, and never calls the bundle lookup', () => {
    const audio = new NullAudioEngine();
    const sourceSpy = vi.spyOn(audio, 'playSource');
    const foundSpy = vi.spyOn(audio, 'playFound');
    render(
      <Game
        data={fakeData()}
        audio={audio}
        storage={new GameStorage(fakeStore())}
      />,
    );
    submitWord('serenade');
    sourceSpy.mockClear();
    foundSpy.mockClear();
    fireEvent.click(findWordButton('serenade'));
    expect(
      screen.getByText('Borrowed from French serenade, from Italian serenata.'),
    ).toBeInTheDocument();
    expect(sourceSpy).not.toHaveBeenCalled();
    expect(foundSpy).not.toHaveBeenCalled();
    expect(getDefinition).not.toHaveBeenCalled();
    expect(document.querySelector('.confetti')).toBeNull();
  });

  it('tapping an ordinary found word opens the quiet modal with its gloss', async () => {
    render(
      <Game
        data={fakeData()}
        audio={new NullAudioEngine()}
        storage={new GameStorage(fakeStore())}
      />,
    );
    submitWord('sea');
    fireEvent.click(findWordButton('sea'));
    expect(
      await screen.findByText('noun. a body of salt water.'),
    ).toBeInTheDocument();
    expect(document.querySelector('.reveal--quiet')).not.toBeNull();
  });

  it('tapping a word inside an opened rarity rung list opens the same modal', async () => {
    render(
      <Game
        data={fakeData()}
        audio={new NullAudioEngine()}
        storage={new GameStorage(fakeStore())}
      />,
    );
    submitWord('sane'); // off-page, uncommon

    // The rung tally opens the words found at that rung, and a chip in that
    // list runs the one definition path, not a second one of its own.
    fireEvent.click(screen.getByRole('button', { name: /1 uncommon/i }));
    const panel = screen.getByRole('group', {
      name: /uncommon words you found/i,
    });
    fireEvent.click(
      within(panel).getByRole('button', {
        name: /^sane,/i,
      }),
    );

    expect(
      await screen.findByText(
        'No definition on hand for this one. It still counts.',
      ),
    ).toBeInTheDocument();
    expect(document.querySelector('.reveal--quiet')).not.toBeNull();
  });

  it('a word with no definition shows the exact no-definition copy', async () => {
    render(
      <Game
        data={fakeData()}
        audio={new NullAudioEngine()}
        storage={new GameStorage(fakeStore())}
      />,
    );
    submitWord('near');
    fireEvent.click(findWordButton('near'));
    expect(
      await screen.findByText(
        'No definition on hand for this one. It still counts.',
      ),
    ).toBeInTheDocument();
  });

  it('the quiet modal uses the category accent, not amber', async () => {
    render(
      <Game
        data={fakeData()}
        audio={new NullAudioEngine()}
        storage={new GameStorage(fakeStore())}
      />,
    );
    submitWord('sneer');
    fireEvent.click(findWordButton('sneer'));
    await screen.findByRole('dialog');
    expect(
      document.querySelector('.reveal--quiet.reveal--rare'),
    ).not.toBeNull();
    // Crown-only, so assert the element: the wording is theme-dependent now.
    expect(document.querySelector('.reveal__kicker')).toBeNull();
  });
});

/**
 * The message moved into the compose well to match the app, which makes it a
 * behaviour change rather than a relocation: the well is one slot, so showing
 * the composed word means the message has to go somewhere, and "go" means
 * cleared in the model rather than hidden in the view.
 */
describe('Game message in the tray', () => {
  const stick = () => document.querySelector('.stick') as HTMLElement;
  const reject = () => {
    // 'rns' is formable but not in ENABLE.
    type('rns');
    fireEvent.keyDown(window, { key: 'Enter' });
  };

  it('shows the message inside the well, not in a row of its own', () => {
    renderGame();
    reject();
    expect(stick().querySelector('.message')?.textContent).toBe(
      'rns: not in the word list.',
    );
    // The old standalone row below the controls is gone: the well is the only
    // place a message renders now.
    const play = document.querySelector('.play') as HTMLElement;
    expect(play.querySelectorAll('.message')).toHaveLength(1);
  });

  it('lets the composed word win the slot the moment a letter lands', () => {
    renderGame();
    reject();
    fireEvent.keyDown(window, { key: 's' });

    expect(stick().querySelector('.message')).toBeNull();
    expect(stick().querySelector('.stick__slot')?.textContent).toBe('s');
  });

  // THE defect this design forecloses, and the reason the model clears rather
  // than the view hiding. Hiding looks identical right up to this moment: with
  // the value still set, deleting back to an empty well would republish a
  // rejection the player has already moved on from.
  it('does not bring a stale rejection back on delete-to-empty', () => {
    renderGame();
    reject();
    fireEvent.keyDown(window, { key: 's' });
    fireEvent.keyDown(window, { key: 'Backspace' });

    expect(stick().querySelector('.message')).toBeNull();
    expect(stick().querySelector('.stick__empty')).not.toBeNull();
  });

  // Clearing a message is not an event worth speaking. The live region is keyed
  // by the announcement's seq, which ADD_TILE deliberately does not bump, so a
  // tile landing neither empties the region nor re-fires it.
  it('does not disturb the live region when a tile clears the message', () => {
    renderGame();
    reject();
    const region = document.querySelector('[role="status"]') as HTMLElement;
    const before = region.textContent;
    expect(before).toBe('rns: not in the word list.');

    fireEvent.keyDown(window, { key: 's' });
    expect(region.textContent).toBe(before);
  });
});

/**
 * The streak has exactly one home at any given width. Narrow: the flame in the
 * tier meter, as the app has it. Two-column: the toolbar pill, because the
 * meter lives in the glossary there and the glossary only appears with the
 * first find. A returning player on a fresh board would otherwise see no
 * streak at all until they found a word.
 */
describe('Game streak placement', () => {
  /** Six days cleared in a row, as of the day the board is on. */
  function storeWithStreak(days: number): KeyValueStore {
    const store = fakeStore();
    const storage = new GameStorage(store);
    // Walk the real day index the app will read, so the streak is current
    // rather than seeded at some future date the check happens to accept.
    const today = dayIndex(new Date(), STORAGE_EPOCH);
    for (let i = days - 1; i >= 0; i--) storage.recordDailyCleared(today - i);
    return store;
  }

  it('renders the flame in the meter at narrow widths, and no pill', () => {
    setViewportWidth(PHONE_WIDTH);
    renderGame(storeWithStreak(6));

    const meter = screen.getByRole('region', { name: /progress/i });
    const streak = meter.querySelector('.tier__streak') as HTMLElement;
    expect(streak).not.toBeNull();
    expect(streak.textContent).toMatch(/6 days/);
    expect(streak.querySelector('.tier__flame')).not.toBeNull();

    // Exactly one home: the pill is not also on the screen.
    expect(document.querySelector('.chip')).toBeNull();
  });

  it('renders the pill at two-column widths, and no flame in the meter', () => {
    setViewportWidth(DESKTOP_WIDTH);
    renderGame(storeWithStreak(6));

    const chip = document.querySelector('.chip') as HTMLElement;
    expect(chip.textContent).toMatch(/Streak\s*6/);
    // Its explanation lives in a title attribute, which is only ever reachable
    // by a pointer. That is survivable precisely because this is the
    // two-column branch; the narrow flame says it in text instead.
    expect(chip).toHaveAttribute('title', 'Days cleared in a row');

    // The meter appears with the first find here, and carries no streak when
    // it does: two homes at one width is the thing this split rules out.
    type('sea');
    fireEvent.keyDown(window, { key: 'Enter' });
    const meter = screen.getByRole('region', { name: /progress/i });
    expect(meter.querySelector('.tier__streak')).toBeNull();
  });

  // The caption row is aria-hidden per child, not as a row, precisely so the
  // streak can live in it and still be read. The pill it replaces is readable
  // text today, so a flame in a hidden subtree would be a silent regression
  // traded for a visual parity win.
  it('keeps the flame streak readable rather than inside a hidden subtree', () => {
    setViewportWidth(PHONE_WIDTH);
    renderGame(storeWithStreak(6));

    const meter = screen.getByRole('region', { name: /progress/i });
    const streak = meter.querySelector('.tier__streak') as HTMLElement;
    for (
      let node: HTMLElement | null = streak;
      node !== null;
      node = node.parentElement
    ) {
      expect(node.getAttribute('aria-hidden')).not.toBe('true');
    }
    // And it says what it counts, which the flame alone never did.
    expect(streak.textContent).toMatch(/streak/i);
    expect(streak.textContent).toMatch(/cleared in a row/i);
  });

  // The two homes differ at zero, deliberately and asymmetrically. The flame is
  // gated on a streak existing, which is what the app does and what was asked
  // for. The pill still prints "Streak 0", which is what it has always done.
  // Changing it would be a two-column change nobody asked for, and the whole
  // constraint on this work is that the two-column layout does not move.
  it('hides the flame before a streak is earned, and leaves the pill alone', () => {
    setViewportWidth(PHONE_WIDTH);
    const { unmount } = renderGame();
    expect(document.querySelector('.tier__streak')).toBeNull();
    // The meter itself is still there on an empty board: it is the flame that
    // is conditional, not the furniture it sits in.
    expect(document.querySelector('.play .tier')).not.toBeNull();
    unmount();

    setViewportWidth(DESKTOP_WIDTH);
    renderGame();
    expect(
      (document.querySelector('.chip') as HTMLElement).textContent,
    ).toMatch(/Streak\s*0/);
  });
});

describe('Game Mythic glint', () => {
  const enter = () => fireEvent.keyDown(window, { key: 'Enter' });
  const findWord = (w: string) => {
    type(w);
    enter();
  };
  const glints = () => document.querySelectorAll('.mark--mythic .mark__glint');

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.removeAttribute('data-theme');
    delete (window as { matchMedia?: unknown }).matchMedia;
    localStorage.clear();
  });

  it('glints a new Mythic find, in cute, and only that one', () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findWord('denar');
    expect(glints().length).toBeGreaterThan(0);
    // Every glint is on denar's chip or on its line in the well; the rest of
    // the list has none.
    for (const g of glints()) {
      expect(
        (g.closest('.found__word') ?? g.closest('.stick'))?.textContent,
      ).toContain('denar');
    }
  });

  // The well's line leads with the same mark, and it glints with the list's:
  // the same glint, from the same find, at the same time.
  const wellGlint = () => document.querySelector('.stick .mark__glint');

  it("glints the well's mark with the list's", () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findWord('denar');
    expect(wellGlint()?.closest('.mark')).toHaveClass('mark--mythic');
    expect(document.querySelector('.found .mark__glint')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(GLINT_MS);
    });
    expect(wellGlint()).toBeNull();
  });

  it("glints only the well's line for the find just made", () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findWord('denar');
    expect(wellGlint()).toBeTruthy();
    // Still inside denar's glint: a rejection, a basket word and a Rare
    // find, each with its own line, and none of them glints.
    findWord('red'); // not in this board's list
    expect(document.querySelector('.stick')).toHaveAttribute(
      'data-tone',
      'error',
    );
    expect(wellGlint()).toBeNull();
    findWord('sea');
    expect(wellGlint()).toBeNull();
    findWord('sneer');
    expect(document.querySelector('.stick .mark--rare')).toBeTruthy();
    expect(wellGlint()).toBeNull();
  });

  it("does not glint the well's line again when it is redrawn", () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findWord('denar');
    const first = wellGlint();
    expect(first).toBeTruthy();
    // A redraw of the same line keeps the same glint, never a new one, so
    // its sweep is not started again.
    chooseTheme('Letterpress');
    chooseTheme('Cute');
    expect(wellGlint()).toBe(first);
  });

  it("does not glint the well's mark under reduced motion", () => {
    (window as { matchMedia?: unknown }).matchMedia = vi.fn(
      (query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    );
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findWord('denar');
    expect(document.querySelector('.stick .mark--mythic')).toBeTruthy();
    expect(wellGlint()).toBeNull();
  });

  it('is gone after one sweep', () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findWord('denar');
    expect(glints().length).toBeGreaterThan(0);
    act(() => {
      vi.advanceTimersByTime(GLINT_MS);
    });
    expect(glints()).toHaveLength(0);
  });

  it('never glints a find on another rung', () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    ['sea', 'sane', 'sneer'].forEach(findWord);
    expect(document.querySelectorAll('.mark__glint')).toHaveLength(0);
  });

  it('does not glint under reduced motion', () => {
    (window as { matchMedia?: unknown }).matchMedia = vi.fn(
      (query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    );
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findWord('denar');
    expect(glints()).toHaveLength(0);
  });

  it('does not glint in letterpress', () => {
    document.documentElement.dataset.theme = 'letterpress';
    renderGame();
    findWord('denar');
    expect(glints()).toHaveLength(0);
  });

  it('does not glint a Mythic already in the list when the board opens', () => {
    const store = fakeStore();
    document.documentElement.dataset.theme = 'cute';
    const first = renderGame(store);
    findWord('denar');
    first.unmount();
    renderGame(store);
    expect(screen.getAllByText('denar', GRID).length).toBeGreaterThan(0);
    expect(glints()).toHaveLength(0);
  });

  it('does not glint again on a mode switch', () => {
    document.documentElement.dataset.theme = 'cute';
    renderGame();
    findWord('denar');
    act(() => {
      vi.advanceTimersByTime(GLINT_MS);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Endless' }));
    fireEvent.click(screen.getByRole('button', { name: 'Daily' }));
    expect(glints()).toHaveLength(0);
  });
});

/**
 * The basket's lengths: each one shows from the first find, with its count,
 * unless Word counts by length is off in Settings (Antoine and Bea, 21
 * November 2026). Off, a length shows once a word that long is found, and the
 * basket's total stays.
 *
 * Through the setting as it's kept, in local storage under its own key, so
 * these hold what the setting does and not only what the list is handed.
 */
describe('Game word counts by length', () => {
  afterEach(() => localStorage.removeItem('e8-length-counts'));

  function findSea() {
    type('sea');
    fireEvent.keyDown(window, { key: 'Enter' });
  }

  it('shows an unfound length, reading 0 of its count, with the setting on', () => {
    renderGame();
    findSea();
    // sea is three letters; the five-letter basket words, eased and erase,
    // are unfound.
    const head = screen.getByRole('heading', { name: '5 letters' });
    const group = head.closest('section') as HTMLElement;
    expect(within(group).getByText('0 of 2')).toBeInTheDocument();
  });

  it('shows no unfound length with the setting off, and keeps the total', () => {
    localStorage.setItem('e8-length-counts', 'off');
    renderGame();
    findSea();
    expect(
      screen.getByRole('heading', { name: '3 letters' }),
    ).toBeInTheDocument();
    for (const length of [4, 5, 8])
      expect(
        screen.queryByRole('heading', { name: `${length} letters` }),
      ).not.toBeInTheDocument();
    expect(screen.queryByText(/^0 of \d+$/)).not.toBeInTheDocument();
    expect(screen.getByText(/1 of 6 words/i)).toBeInTheDocument();
  });

  it('turns off from Settings, and the list follows at once', () => {
    renderGame();
    findSea();
    expect(
      screen.getByRole('heading', { name: '5 letters' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const counts = screen.getByRole('checkbox', {
      name: 'Word counts by length',
    });
    expect(counts).toBeChecked();
    fireEvent.click(counts);
    expect(counts).not.toBeChecked();
    expect(localStorage.getItem('e8-length-counts')).toBe('off');
    expect(
      screen.queryByRole('heading', { name: '5 letters' }),
    ).not.toBeInTheDocument();
  });
});
