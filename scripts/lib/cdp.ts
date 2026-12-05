import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Just enough of the Chrome DevTools Protocol to drive one headless tab: send a
 * command, evaluate an expression, listen for events.
 *
 * Every launch gets a fresh, throwaway profile, so nothing a previous run left
 * in storage can reach this one. The debugging port is chosen by Chrome and
 * read back from the profile, so two runs never collide on a fixed one.
 */
const DEFAULT_CHROME =
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export interface CdpEvent {
  method: string;
  params: Record<string, unknown>;
}

export interface Chrome {
  /** The browser process, so a caller can tell when it has gone. */
  readonly pid: number | undefined;
  send<T = unknown>(method: string, params?: object): Promise<T>;
  /** Evaluate in the page, await a returned promise, and return its value. */
  evaluate<T>(expression: string): Promise<T>;
  on(listener: (event: CdpEvent) => void): () => void;
  /**
   * Ask Chrome to quit, wait for it to go, and remove the throwaway profile.
   * Await it: a script that ends first leaves Chrome running.
   */
  close(): Promise<void>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * As much of Chrome's process as shutting it down uses, so a test can hand in
 * a fake.
 */
export interface ChromeProcess {
  readonly exitCode: number | null;
  readonly signalCode: NodeJS.Signals | null;
  once(event: 'exit', listener: () => void): unknown;
  off(event: 'exit', listener: () => void): unknown;
  kill(): unknown;
}

/** As much of a debugging connection (a WebSocket) as shutting down uses. */
export interface Connection {
  send(data: string): void;
  close(): void;
}

/** Whether the process has exited, waiting up to `ms` for it to. */
function exitWithin(proc: ChromeProcess, ms: number): Promise<boolean> {
  if (proc.exitCode !== null || proc.signalCode !== null) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      proc.off('exit', onExit);
      resolve(false);
    }, ms);
    proc.once('exit', onExit);
  });
}

/** How long Chrome gets to quit when asked, before it is killed. */
const QUIT_WAIT_MS = 5000;

/**
 * Ask Chrome to quit, and wait for it to go. Kill it, with a warning, only if
 * it hasn't gone 5 s later, or if the browser can't be reached to ask.
 *
 * Ask, don't kill. At launch Chrome copies its own app into a per-user temp
 * folder (com.google.Chrome.code_sign_clone), and only its own shutdown
 * deletes the copy: a killed Chrome leaves it until a restart.
 *
 * The request goes over a new connection to the browser itself, not the page
 * connection, so it still arrives when a failed run broke that one.
 */
export async function quitChrome({
  proc,
  page,
  openBrowser,
}: {
  proc: ChromeProcess;
  page: Connection;
  openBrowser: () => Promise<Connection>;
}): Promise<void> {
  if (proc.exitCode === null && proc.signalCode === null) {
    const exited = exitWithin(proc, QUIT_WAIT_MS);
    let asked = false;
    try {
      // Don't wait for the reply, which can lose the race with the socket
      // closing; wait for the process instead.
      (await openBrowser()).send(
        JSON.stringify({ id: 0, method: 'Browser.close' }),
      );
      asked = true;
    } catch {
      // Nothing to ask: kill it now.
    }
    if (!asked || !(await exited)) {
      console.warn(
        `Chrome ${asked ? `did not quit within ${QUIT_WAIT_MS / 1000} s of Browser.close` : 'could not be reached to ask it to quit'}, so it was killed. ` +
          'Its copy in com.google.Chrome.code_sign_clone stays until a restart.',
      );
      proc.kill();
      await exitWithin(proc, QUIT_WAIT_MS);
    }
  }
  page.close();
}

/** Opens a WebSocket, once it is open. */
async function openSocket(url: string): Promise<WebSocket> {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  return socket;
}

/** A connection to the browser itself, rather than to one of its pages. */
async function browserSocket(port: number): Promise<WebSocket> {
  const version = (await (
    await fetch(`http://127.0.0.1:${port}/json/version`)
  ).json()) as { webSocketDebuggerUrl: string };
  return openSocket(version.webSocketDebuggerUrl);
}

async function waitForPort(profile: string): Promise<number> {
  for (let i = 0; i < 200; i++) {
    try {
      const [port] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8')
        .split('\n')
        .map(Number);
      if (port) return port;
    } catch {
      // Not written yet.
    }
    await sleep(50);
  }
  throw new Error('Chrome did not open a debugging port.');
}

export async function launchChrome(
  path = process.env.CHROME_PATH ?? DEFAULT_CHROME,
): Promise<Chrome> {
  const profile = mkdtempSync(join(tmpdir(), 'cdp-profile-'));
  const proc = spawn(
    path,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const port = await waitForPort(profile);
  const targets = (await (
    await fetch(`http://127.0.0.1:${port}/json/list`)
  ).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('Chrome opened no page.');

  const socket = await openSocket(page.webSocketDebuggerUrl);

  let nextId = 0;
  const pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  const listeners = new Set<(event: CdpEvent) => void>();
  socket.onmessage = (message) => {
    const data = JSON.parse(String(message.data)) as {
      id?: number;
      result?: unknown;
      error?: unknown;
    } & CdpEvent;
    const waiting = data.id === undefined ? undefined : pending.get(data.id);
    if (waiting) {
      pending.delete(data.id!);
      if (data.error) waiting.reject(new Error(JSON.stringify(data.error)));
      else waiting.resolve(data.result);
    } else if (data.method) {
      listeners.forEach((l) => l(data));
    }
  };

  const send = <T>(method: string, params: object = {}) =>
    new Promise<T>((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });

  return {
    pid: proc.pid,
    send,
    async evaluate<T>(expression: string) {
      const result = await send<{
        result: { value: T };
        exceptionDetails?: unknown;
      }>('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails)
        throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    },
    on(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async close() {
      await quitChrome({
        proc,
        page: socket,
        openBrowser: () => browserSocket(port),
      });
      // Chrome's helpers can still be writing to the profile as its main
      // process exits, so the first try can meet a folder not yet empty.
      rmSync(profile, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      });
    },
  };
}
