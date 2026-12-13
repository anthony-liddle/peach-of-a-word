import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * What the privacy page says about flagging, held to what the game does.
 *
 * FROM THE IOS APP'S 1.6, the app has the flag and the website doesn't
 * (Antoine, 12 December 2026). So the page says what the app's flag sends,
 * that it carries nothing about you, how long it's kept and how to take one
 * back, and says nothing about a flag from the website: no Endless, and no
 * key `e8-flags`, since the game writes nothing under it while the website's
 * flag is off (`flagHidden.flow.test.tsx`). The lines are Antoine's of 22 and
 * 23 November (web #208 to #210), made the app's alone.
 *
 * Until 1.6 the page said nothing about flagging anywhere (24 November).
 * Turning the website's flag back on brings back its own lines.
 */

const html = readFileSync(
  resolve(process.cwd(), 'public/privacy.html'),
  'utf8',
);
/**
 * The page's words, without its markup or its line breaks, and with no space
 * left before a full stop or comma that follows a link or a key.
 */
const text = html
  .replace(/<[^>]+>/g, ' ')
  .replace(/&rsquo;/g, "'")
  .replace(/\s+/g, ' ')
  .replace(/ ([.,])/g, '$1');

describe("the privacy page with the app's flag on and the website's off", () => {
  it("says what the app's flag sends, and that it carries nothing about you", () => {
    expect(html).toMatch(/<h2>The iOS App Sends Only What You Flag<\/h2>/);
    expect(html).toMatch(/<h2>Flagging a Word<\/h2>/);
    expect(text).not.toContain('The iOS App Sends Nothing');
    expect(text).not.toContain('The app never reaches the internet on its own');
    expect(text).toContain(
      "Each word's card in the iOS app has a flag. Use it to say a word isn't real, is offensive, has a wrong or missing definition, or is rarer or more common than the game says. When the game refuses a word, a flag beside the refusal suggests it for the dictionary. A flag sends the word, its board's day, your reason, that it came from the app, which version sent it, and a random ID made for that flag alone. The server adds the day it arrived. The flag itself carries nothing about you. Flags are kept for 60 days and read by hand, and for those 60 days you can take one back from Your flags, in Settings.",
    );
    expect(text).toContain(
      'Upstash, a database service, stores flags for the game. It may process them in the United States or elsewhere, and its terms let it use them to improve its service.',
    );
  });

  it('says nothing about a flag from the website', () => {
    expect(text).not.toMatch(/Endless/);
    expect(text).not.toContain('or the website');
    expect(html).not.toContain('e8-flags');
  });

  it('names the keys a browser keeps without e8-flags, with no copy anywhere else', () => {
    expect(text).toContain(
      "and your progress, theme, text size, appearance, word counts setting and Peach rush settings live in your browser's local storage under the keys eight-letters/v1, e8-theme, e8-text-size, e8-appearance, e8-length-counts, e8-longer-clock and e8-rush-offer. Clearing your browser storage clears them. There is no account and no copy of them anywhere else.",
    );
  });

  it("says the app's other ways out, and what deleting it deletes", () => {
    expect(text).toContain(
      'Nothing you do in the game leaves your phone unless you share it or flag a word.',
    );
    expect(text).toContain(
      'The app reaches the internet for one thing: a word you flag, which it sends to this website, as Flagging a Word says below.',
    );
    expect(text).toContain(
      "Deleting the app deletes them, along with its list of the words you've flagged.",
    );
  });

  it('says Vercel sees the IP address of every request, flags included, and never suggests it acts only for the game', () => {
    expect(text).toContain(
      'Vercel hosts the site. Like any web host, it sees the IP address of every request, flags included, and keeps request logs that it uses for its own purposes under its own privacy notice. Peach of a Word itself never stores your address.',
    );
    expect(html).toMatch(
      /<a\s+href="https:\/\/vercel\.com\/legal\/privacy-notice"\s*>privacy notice<\/a\s*>/,
    );
    // One name for the address across the page.
    expect(text).not.toMatch(/network address/);
    expect(text).not.toMatch(/processes the requests needed to serve pages/);
    expect(text).not.toMatch(/processor|on our behalf/i);
  });

  it('says in its description and its opening that a server keeps only a word you flag', () => {
    expect(html).toContain(
      'content="What Peach of a Word collects: the words you flag, with nothing about you, and aggregate page views on the website."',
    );
    expect(text).toContain(
      'No server anywhere holds anything about you. The one thing a server keeps is a word you flag, with nothing about you. There are two versions,',
    );
  });

  it('says nothing that identifies anyone is collected from children', () => {
    expect(text).toContain(
      'Nothing that identifies anyone is collected, children included. A flag carries a word and its day, so there is nothing held about a child to ask about or to have deleted.',
    );
  });
});
