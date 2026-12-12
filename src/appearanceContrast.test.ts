import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

/**
 * Every pair of colours a player reads in the cute theme, in light and in
 * dark (Cocoa), held to WCAG 2.2: text at 4.5:1 or more, a control's colour
 * against what it sits on at 3:1 or more. The pairs are the dark mode
 * discovery pass's (vault, `reports/2026-11-11 Dark Mode.md`), by token, read
 * from the stylesheet's two cute blocks.
 */
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

const HEADS = {
  light: "\\[data-theme='cute'\\]",
  dark: "\\[data-theme='cute'\\]\\[data-appearance='dark'\\]",
} as const;
type Appearance = keyof typeof HEADS;

/** A cute block's declarations: the first block headed exactly so. */
function tokens(appearance: Appearance): Map<string, string> {
  const b = css.match(
    new RegExp(`\\n${HEADS[appearance]}\\s*\\{([\\s\\S]*?)\\n\\}`),
  )?.[1];
  if (!b) throw new Error(`No cute ${appearance} block in index.css`);
  const out = new Map<string, string>();
  for (const m of b.matchAll(/(--[\w-]+):\s*([^;]+);/g))
    out.set(m[1]!, m[2]!.trim());
  return out;
}

/** A token's hex in an appearance, following var() to another token. */
function hex(appearance: Appearance, name: string): string {
  const own = tokens(appearance);
  const light = tokens('light');
  let value =
    own.get(name) ?? (appearance === 'dark' ? undefined : light.get(name));
  if (value === undefined)
    throw new Error(`No ${name} in the cute ${appearance} block`);
  for (let i = 0; i < 4 && value.startsWith('var('); i++) {
    const ref = value.slice(4, -1).trim();
    value = own.get(ref) ?? light.get(ref) ?? '';
  }
  if (!/^#[0-9a-f]{6}$/i.test(value))
    throw new Error(`${name} isn't a hex in ${appearance}: ${value}`);
  return value.toLowerCase();
}

/** A letterpress token's hex, following var() inside its own block. */
function letterpress(name: string): string {
  const b = css.match(
    /\n:root,\s*\[data-theme='letterpress'\]\s*\{([\s\S]*?)\n\}/,
  )?.[1];
  if (!b) throw new Error('No letterpress block in index.css');
  const own = new Map(
    [...b.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [
      m[1]!,
      m[2]!.trim(),
    ]),
  );
  let value = own.get(name) ?? '';
  for (let i = 0; i < 4 && value.startsWith('var('); i++)
    value = own.get(value.slice(4, -1).trim()) ?? '';
  if (!/^#[0-9a-f]{6}$/i.test(value))
    throw new Error(`${name} isn't a hex in letterpress: ${value}`);
  return value.toLowerCase();
}

function luminance(h: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
}

/** `top` at `opacity` over `under`, per channel on the encoded values. */
function over(top: string, opacity: number, under: string): string {
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  return (
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.round(opacity * ch(top, i) + (1 - opacity) * ch(under, i)),
      )
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

type Pair = [fg: string, bg: string, what: string, opacity?: number];

const TEXT: Pair[] = [
  ['--ink', '--paper', 'text on the page'],
  ['--ink', '--page-foot', "text on the page's foot"],
  ['--ink', '--paper-deep', 'text on tiles and the well'],
  ['--ink-soft', '--paper', 'soft text on the page'],
  ['--ink-soft', '--page-foot', "soft text on the page's foot"],
  ['--ink-soft', '--paper-deep', 'soft text on a surface'],
  ['--ink-faint', '--paper', 'faint text on the page'],
  ['--ink-faint', '--page-foot', "faint text on the page's foot"],
  ['--ink-faint', '--paper-deep', "the well's placeholder, disabled labels"],
  ['--accent', '--paper', 'pink text on the page: the name, links'],
  ['--accent', '--page-foot', "pink text on the page's foot"],
  ['--accent', '--paper-deep', 'pink text on a surface'],
  ['--accent-deep', '--paper', "the masthead's line"],
  ['--accent-deep', '--page-foot', "deep pink on the page's foot"],
  ['--paper', '--button', 'a big pink button: Pick word, Keep playing'],
  ['--paper', '--accent-deep', 'a big pink button, hovered'],
  ['--on-accent', '--button', "Daily or Endless, pressed; a card's close"],
  ['--crown-deep', '--paper', 'the peach of a word, the streak'],
  ['--crown-deep', '--page-foot', "the peach of a word on the page's foot"],
  ['--crown-deep', '--paper-deep', 'the crown button'],
  ['--discovery', '--paper', 'rarity on the page'],
  ['--discovery', '--page-foot', "rarity on the page's foot"],
  ['--discovery', '--paper-deep', 'rarity on a surface'],
  ['--good', '--paper-deep', "the well's message after a find in the basket"],
  [
    '--discovery',
    '--paper-deep',
    "the well's message after a find outside the basket",
  ],
  ['--error-deep', '--paper-deep', "the well's message after a miss"],
  ['--ink', '--paper', 'No definition on hand', 0.85],
];

const CONTROLS: Pair[] = [
  ['--good', '--paper-deep', "the meter's pink fill"],
  ['--discovery', '--paper-deep', "the meter's purple fill"],
  ['--ink', '--paper', "the meter's outline"],
  ['--accent', '--page-foot', 'the focus ring'],
];

function ratio(a: Appearance, [fg, bg, , opacity]: Pair): number {
  const b = hex(a, bg);
  const f = opacity ? over(hex(a, fg), opacity, b) : hex(a, fg);
  return contrast(f, b);
}

describe.each(['light', 'dark'] as const)('the cute theme in %s', (a) => {
  test.each(TEXT)('%s on %s, %s, reads at 4.5:1', (...pair) => {
    expect(ratio(a, pair as Pair)).toBeGreaterThanOrEqual(4.5);
  });
  test.each(CONTROLS)('%s against %s, %s, at 3:1', (...pair) => {
    expect(ratio(a, pair as Pair)).toBeGreaterThanOrEqual(3);
  });
});

describe('the dark block redeclares every colour the light one sets', () => {
  test('no colour token falls back to light in dark', () => {
    const light = tokens('light');
    const dark = tokens('dark');
    const colours = [...light].filter(([, v]) =>
      /#[0-9a-f]{3,6}\b|rgba?\(/i.test(v),
    );
    const missing = colours.map(([k]) => k).filter((k) => !dark.has(k));
    expect(missing).toEqual([]);
  });
  test('the dark block says it is dark, for scrollbars and form controls', () => {
    expect(
      tokens('dark').has('color-scheme') ||
        /\[data-appearance='dark'\]\s*\{[^}]*color-scheme:\s*dark/.test(css),
    ).toBe(true);
  });
  test("the page's gradient runs between its two tokens", () => {
    expect(tokens('light').get('--page-bg')).toMatch(
      /var\(--paper\),\s*var\(--page-foot\)/,
    );
  });
});

describe('the four spots that were hard-coded for light', () => {
  const rule = (sel: string) => {
    const esc = sel.replace(/[.[\]$()+*?^|{}\\]/g, '\\$&');
    return css.match(new RegExp(`${esc}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
  };
  test("a pressed mode's label and a card's close are --on-accent, not white", () => {
    expect(
      rule("[data-theme='cute'] .modes button[aria-pressed='true']"),
    ).toMatch(/color:\s*var\(--on-accent\)/);
    expect(rule("[data-theme='cute'] .edition__close")).toMatch(
      /color:\s*var\(--on-accent\)/,
    );
  });
  test("the cards' scrim and glow are tokens", () => {
    expect(rule('.reveal-backdrop')).toMatch(/background:\s*var\(--scrim\)/);
    expect(rule("[data-theme='cute'] .edition")).toMatch(/var\(--card-glow\)/);
  });
  test('every big pink button fills from --button, one token', () => {
    expect(rule('.btn--primary')).toMatch(/background:\s*var\(--button\)/);
    expect(rule("[data-theme='cute'] .edition__close")).toMatch(
      /background:\s*var\(--button\)/,
    );
    expect(
      rule("[data-theme='cute'] .modes button[aria-pressed='true']"),
    ).toMatch(/background:\s*var\(--button\)/);
  });
});

/**
 * Share on the two cards (`.share--quiet`) is text with no fill, on the cards'
 * --paper, and a fill of --paper-deep under the pointer. Its colours are read
 * from its own rules, so changing them changes what this checks, in every
 * theme and appearance a card is drawn in: letterpress (light only), cute and
 * Cocoa.
 */
describe('Share on a card reads at 4.5:1 in every theme and appearance', () => {
  const rule = (sel: string) => {
    const esc = sel.replace(/[.[\]$()+*?^|{}\\]/g, '\\$&');
    const body = css.match(new RegExp(`\\n${esc}\\s*\\{([^}]*)\\}`))?.[1];
    if (!body) throw new Error(`No rule for ${sel} in index.css`);
    return body;
  };
  const tokenIn = (body: string, property: string) => {
    const m = body.match(
      new RegExp(`(?:^|[;\\s])${property}:\\s*var\\((--[\\w-]+)\\)`),
    );
    if (!m) throw new Error(`No ${property}: var(...) in the rule`);
    return m[1]!;
  };

  const label = () => tokenIn(rule('.share--quiet .share__btn'), 'color');
  const hovered = () =>
    tokenIn(rule('.share--quiet .share__btn:hover'), 'background');
  const looks = [
    ['letterpress', letterpress],
    ['cute', (n: string) => hex('light', n)],
    ['Cocoa', (n: string) => hex('dark', n)],
  ] as const;

  test.each(looks)('on the card, in %s', (_, read) => {
    expect(contrast(read(label()), read('--paper'))).toBeGreaterThanOrEqual(
      4.5,
    );
  });
  test.each(looks)('under the pointer, in %s', (_, read) => {
    expect(contrast(read(label()), read(hovered()))).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  // The letterpress peach card is amber, so its Share is the card's deep
  // amber, not the theme's oxblood: 4.53:1 on the card's paper. Under the
  // pointer it keeps that paper, since the quiet Share's --paper-deep fill
  // would take the amber to 4.02:1, and draws a hairline instead.
  const peach = "[data-theme='letterpress'] .reveal .share--quiet .share__btn";
  test("on the letterpress peach card, in the card's amber", () => {
    const amber = tokenIn(rule(peach), 'color');
    expect(amber).toBe('--crown-deep');
    expect(
      contrast(letterpress(amber), letterpress('--paper')),
    ).toBeGreaterThanOrEqual(4.5);
  });
  test('under the pointer on the letterpress peach card, still on its paper', () => {
    const hover = rule(`${peach}:hover`);
    expect(hover).toMatch(/background:\s*transparent/);
    const line = hover.match(
      /box-shadow:\s*inset 0 0 0 1px var\((--[\w-]+)\)/,
    )?.[1];
    expect(line).toBeDefined();
    // The hairline is a control's edge: 3:1 against the paper.
    expect(
      contrast(letterpress(line!), letterpress('--paper')),
    ).toBeGreaterThanOrEqual(3);
  });
});

/**
 * The well's two lines after a find, in letterpress: its green for a find in
 * the basket, its blue for one outside it, as its list sets them. Read on the
 * well's own ground, which is light in every appearance.
 */
describe("the well's message in letterpress reads at 4.5:1", () => {
  test.each([
    ['--good', 'a find in the basket'],
    ['--discovery', 'a find outside the basket'],
  ])('%s, %s', (ink) => {
    expect(
      contrast(letterpress(ink), letterpress('--well-bg')),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

/**
 * A placed tile: fix 10 of the accessibility report (vault,
 * `reports/2026-11-25 Accessibility Labels.md`; Antoine, 25 November: lift it
 * to 3:1 on iOS, and queue the web to match). The whole tile dimmed to 0.32,
 * letter and all, so a player reading back the letters already used read them
 * at 1.5 to 2:1. The letter is held at 3:1 on its face, and under half a live
 * letter's ratio so the tile still reads as used, in every look, over each end
 * of the page. Its face, its edge and letterpress's foot still dim to 0.32.
 *
 * Modelled from `.sort:disabled`, the only rule that draws a placed tile, as
 * the browser composes it: an `opacity` dims the whole tile, letter and all,
 * and a `color-mix(in srgb, var(--token) N%, transparent)` dims only what it
 * paints.
 */
describe("a placed tile's letter reads at 3:1 on its face", () => {
  const ruleOf = (sel: string) => {
    const esc = sel.replace(/[.[\]$()+*?^|{}\\:]/g, '\\$&');
    return css.match(new RegExp(`\\n${esc}\\s*\\{([^}]*)\\}`))?.[1];
  };
  const placed = () => {
    const body = ruleOf('.sort:disabled');
    if (!body) throw new Error('No .sort:disabled rule in index.css');
    return body;
  };
  /** The product of a rule's `opacity`, 1 if it sets none. */
  const opacity = (body: string | undefined) =>
    Number(body?.match(/(?:^|[;\s])opacity:\s*([0-9.]+)/)?.[1] ?? 1);
  /** A token a property paints, and at what alpha. */
  const paint = (body: string, property: string) => {
    const at = `(?:^|[;\\s])${property}:\\s*`;
    const solid = body.match(new RegExp(`${at}var\\((--[\\w-]+)\\)\\s*;`));
    if (solid) return { token: solid[1]!, alpha: 1 };
    const mixed = body.match(
      new RegExp(
        `${at}color-mix\\(in srgb,\\s*var\\((--[\\w-]+)\\)\\s+([0-9.]+)%,\\s*transparent\\)`,
      ),
    );
    if (mixed) return { token: mixed[1]!, alpha: Number(mixed[2]) / 100 };
    return undefined;
  };

  /**
   * The letter and the face, as drawn over `ground`: inside the tile the
   * letter over its face, then the tile over the page at `whole`.
   */
  function compose(
    letter: string,
    letterAlpha: number,
    face: string,
    faceAlpha: number,
    whole: number,
    ground: string,
  ): { letter: string; face: string } {
    const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
    const hexOf = (vs: number[]) =>
      '#' + vs.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
    const at = [1, 3, 5];
    const inside = letterAlpha + (1 - letterAlpha) * faceAlpha;
    return {
      face: hexOf(
        at.map(
          (i) =>
            whole * faceAlpha * ch(face, i) +
            (1 - whole * faceAlpha) * ch(ground, i),
        ),
      ),
      letter: hexOf(
        at.map(
          (i) =>
            whole *
              (letterAlpha * ch(letter, i) +
                (1 - letterAlpha) * faceAlpha * ch(face, i)) +
            (1 - whole * inside) * ch(ground, i),
        ),
      ),
    };
  }

  const looks = [
    ['letterpress', letterpress, ['--paper']],
    ['cute', (n: string) => hex('light', n), ['--paper', '--page-foot']],
    ['Cocoa', (n: string) => hex('dark', n), ['--paper', '--page-foot']],
  ] as const;
  const cases = looks.flatMap(([look, read, grounds]) =>
    grounds.map((ground) => [look, ground, read] as const),
  );

  function measure(read: (n: string) => string, ground: string) {
    const body = placed();
    const letter = paint(body, 'color');
    const face = paint(body, 'background(?:-color)?');
    if (!letter) throw new Error('A placed letter is not painted from a token');
    if (!face) throw new Error('A placed face is not painted from a token');
    const drawn = compose(
      read(letter.token),
      letter.alpha,
      read(face.token),
      face.alpha,
      opacity(body),
      read(ground),
    );
    return {
      ratio: contrast(drawn.letter, drawn.face),
      said: `${letter.token} at ${letter.alpha} on ${face.token} at ${face.alpha}, the tile at ${opacity(body)}, over ${ground}`,
    };
  }

  test.each(cases)('at 3:1 or more, in %s over %s', (_, ground, read) => {
    const { ratio, said } = measure(read, ground);
    expect(ratio, `${said}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
  });

  test.each(cases)(
    "under half a live letter's, in %s over %s",
    (_, ground, read) => {
      const live = paint(ruleOf('.sort') ?? '', 'color');
      expect(live?.token).toBe('--ink');
      const half = contrast(read(live!.token), read('--tile-face')) / 2;
      const { ratio, said } = measure(read, ground);
      expect(
        ratio,
        `${said}: ${ratio.toFixed(2)}:1, past ${half.toFixed(2)}`,
      ).toBeLessThanOrEqual(half);
    },
  );

  test('its face, its edge and its foot still dim to 0.32', () => {
    const body = placed();
    const whole = opacity(body);
    const face = paint(body, 'background(?:-color)?');
    const edge = paint(body, 'border-color');
    expect(whole * (face?.alpha ?? 1)).toBeCloseTo(0.32, 5);
    expect(whole * (edge?.alpha ?? 1)).toBeCloseTo(0.32, 5);
    expect(whole * opacity(ruleOf('.sort:disabled::after'))).toBeCloseTo(
      0.32,
      5,
    );
  });

  test('.sort:disabled is the only rule that draws a placed tile', () => {
    const selectors = [...css.matchAll(/([^{}]*)\{/g)]
      .flatMap((m) => m[1]!.split(','))
      .map((s) => s.trim())
      .filter((s) => /\.sort\b[^\s]*:disabled/.test(s))
      .filter((s) => !/:not\(:disabled\)/.test(s));
    expect(
      selectors.filter(
        (s) => s !== '.sort:disabled' && s !== '.sort:disabled::after',
      ),
    ).toEqual([]);
  });
});
