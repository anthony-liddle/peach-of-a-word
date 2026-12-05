// @vitest-environment node
/**
 * How Chrome is shut down, against a fake Chrome: no browser is launched, and
 * the clock is fake, so the 5 s wait costs nothing. The real thing is
 * cdp.chrome.test.ts, run with pnpm test:chrome.
 */
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Connection, quitChrome } from './cdp.ts';

/** Everything the fakes were asked to do, in order. */
let log: string[];

/** A Chrome process that exits when it quits or is killed. */
class FakeChrome extends EventEmitter {
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  kill() {
    log.push('kill');
    setTimeout(() => this.exit(null, 'SIGTERM'), 10);
    return true;
  }
  exit(code: number | null, signal: NodeJS.Signals | null = null) {
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
  }
}

interface FakeOptions {
  /** How long Chrome takes to quit once it gets Browser.close; null: never. */
  quitsAfter?: number | null;
  /** The page connection drops what it is sent, as a closed WebSocket does. */
  pageBroken?: boolean;
  /** A connection to the browser can't be opened. */
  browserUnreachable?: boolean;
}

function connection(
  name: string,
  chrome: FakeChrome,
  quitsAfter: number | null,
  broken = false,
): Connection {
  return {
    send(data) {
      const { method } = JSON.parse(data) as { method: string };
      log.push(`${name}: ${method}`);
      if (method === 'Browser.close' && !broken && quitsAfter !== null) {
        setTimeout(() => chrome.exit(0), quitsAfter);
      }
    },
    close() {
      log.push(`${name}: close`);
    },
  };
}

/** A fake Chrome, its page connection, and a way to reach the browser. */
function fakeChrome({
  quitsAfter = 50,
  pageBroken = false,
  browserUnreachable = false,
}: FakeOptions = {}) {
  const proc = new FakeChrome();
  return {
    proc,
    page: connection('page', proc, quitsAfter, pageBroken),
    openBrowser: async () => {
      if (browserUnreachable) throw new Error('connect ECONNREFUSED');
      return connection('browser', proc, quitsAfter);
    },
  };
}

/** Starts a promise and says whether it has settled yet. */
function watch(promise: Promise<void>) {
  const state = { settled: false };
  void promise.then(() => (state.settled = true));
  return state;
}

beforeEach(() => {
  log = [];
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => log.push('warn'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('quitChrome', () => {
  it('sends Browser.close before anything else', async () => {
    const quitting = quitChrome(fakeChrome());
    await vi.advanceTimersByTimeAsync(6000);
    await quitting;
    expect(log[0]).toMatch(/: Browser\.close$/);
  });

  it('stops waiting as soon as Chrome exits', async () => {
    const quitting = watch(quitChrome(fakeChrome({ quitsAfter: 50 })));
    await vi.advanceTimersByTimeAsync(49);
    expect(quitting.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(quitting.settled).toBe(true);
    // No 5 s timer left over to hold a finished script open.
    expect(vi.getTimerCount()).toBe(0);
    expect(log).not.toContain('kill');
    expect(log).not.toContain('warn');
  });

  it('kills Chrome, with a warning, only once 5 s pass without it quitting', async () => {
    const quitting = watch(quitChrome(fakeChrome({ quitsAfter: null })));
    await vi.advanceTimersByTimeAsync(4999);
    expect(log).not.toContain('kill');
    expect(log).not.toContain('warn');
    await vi.advanceTimersByTimeAsync(1);
    expect(log).toContain('warn');
    expect(log).toContain('kill');
    await vi.advanceTimersByTimeAsync(10);
    expect(quitting.settled).toBe(true);
  });

  it('asks the browser itself, so a broken page connection does not matter', async () => {
    const quitting = watch(quitChrome(fakeChrome({ pageBroken: true })));
    await vi.advanceTimersByTimeAsync(50);
    expect(quitting.settled).toBe(true);
    expect(log).toContain('browser: Browser.close');
    expect(log).not.toContain('kill');
  });

  it('kills Chrome at once, with a warning, when the browser cannot be reached', async () => {
    const quitting = watch(
      quitChrome(fakeChrome({ browserUnreachable: true })),
    );
    await vi.advanceTimersByTimeAsync(1);
    expect(log).toContain('warn');
    expect(log).toContain('kill');
    await vi.advanceTimersByTimeAsync(10);
    expect(quitting.settled).toBe(true);
  });

  it('leaves a Chrome that has already gone alone', async () => {
    const chrome = fakeChrome();
    chrome.proc.exit(0);
    await quitChrome(chrome);
    expect(log).toEqual(['page: close']);
  });
});
