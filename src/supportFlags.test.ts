import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * What the support page says about flagging, held to what the game can flag.
 *
 * The website's flag stays hidden (Antoine, 24 November), and the iOS app's
 * comes with 1.6 (12 December), so Get in Touch brings back Antoine's line for
 * the flag (22 November, with "should or" from step 3), saying "in the app"
 * (13 December). Since #212 it names Anthony. It doesn't say what a flag
 * carries: the privacy page, which the paragraph above links, says that
 * (Antoine, 13 December).
 */

const html = readFileSync(
  resolve(process.cwd(), 'public/support.html'),
  'utf8',
);
/** The page's words, without its markup or its line breaks. */
const text = html
  .replace(/<[^>]+>/g, ' ')
  .replace(/&rsquo;/g, "'")
  .replace(/\s+/g, ' ')
  .replace(/ ([.,])/g, '$1');

describe("the support page with the app's flag", () => {
  it("sends a word that should or shouldn't count, or a wrong definition, to the app's flag", () => {
    expect(text).toContain(
      "A word that should or shouldn't count, or a definition that's wrong: flag it in the app, and it reaches Anthony. Something broken, or anything else: write to Anthony at anthony@anthonyliddle.dev.",
    );
  });

  // Bea reads this page, and anything Bea can see calls him Anthony
  // (Antoine, 24 November).
  it('calls him Anthony, never Antoine', () => {
    expect(text).not.toMatch(/Antoine/);
  });

  it("names no flag but the app's, since the website's is hidden", () => {
    expect(text).not.toMatch(/flag it in the game/i);
    expect(text.match(/\bflag/gi)).toHaveLength(1);
  });
});
