import { JOIN_ANSWER_MAX_BYTES, JOIN_TIMEOUT_MS, joinAddressProblem, readJoined, type JoinAsk, type Joined } from '@aubergine/shared';

/**
 * Asking a directory to list this server: the one place a request is made to a directory from this computer's
 * side. It is made by the command the owner runs (`aubergine directory join`), once for each time it is run:
 * never by the running server, never on a timer, never again by itself.
 *
 * One `POST` of JSON, no cookie and no credential but the code in its body, no redirect followed, a time limit for
 * the whole request, and no more of the answer read than its bound. Whatever goes wrong with the network is said
 * as that it went wrong: an error's own words are not passed on.
 */

export type JoinResult =
  | { kind: 'joined'; joined: Joined }
  /** The directory did not take the code: wrong, used, or run out. It does not say which. */
  | { kind: 'not-taken' }
  /** A server with this address is listed there already. */
  | { kind: 'listed-already' }
  /** The code is good and is not spent, but the directory will not list this address with it. */
  | { kind: 'not-allowed' }
  | { kind: 'limited'; retryAfterSeconds: number | null }
  /** Nothing was sent: the address is not one a request is made to. */
  | { kind: 'refused' }
  | { kind: 'timed-out' }
  | { kind: 'failed' }
  /** It answered something that is not an answer to this: another status, or a body that cannot be read. */
  | { kind: 'not-understood'; status: number };

export interface DirectoryJoiner {
  join(address: string, ask: JoinAsk): Promise<JoinResult>;
}

/** At most `max` bytes of an answer, as text; null where it is longer or cannot be read. */
async function boundedText(response: Response, max: number): Promise<string | null> {
  const reader = response.body?.getReader();
  if (reader === undefined) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    return null;
  }
}

/** The real one: one `POST` with `fetch`. */
export class FetchDirectoryJoiner implements DirectoryJoiner {
  private readonly timeoutMs: number;
  private readonly fetch: typeof fetch;

  constructor(options: { timeoutMs?: number; fetch?: typeof fetch } = {}) {
    this.timeoutMs = options.timeoutMs ?? JOIN_TIMEOUT_MS;
    this.fetch = options.fetch ?? fetch;
  }

  async join(address: string, ask: JoinAsk): Promise<JoinResult> {
    // Checked where it was taken in, and again here where it is used.
    const where = joinAddressProblem(address);
    if (!where.ok) return { kind: 'refused' };
    const stop = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      stop.abort();
    }, this.timeoutMs);
    try {
      const response = await this.fetch(where.address, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ask),
        // Never followed: a directory cannot send the code, or this command, anywhere else. The 3xx is the answer.
        redirect: 'manual',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: stop.signal,
      });
      if (response.status !== 200) void response.body?.cancel().catch(() => {});
      if (response.status === 401) return { kind: 'not-taken' };
      if (response.status === 403) return { kind: 'not-allowed' };
      if (response.status === 409) return { kind: 'listed-already' };
      if (response.status === 429) {
        const after = Number(response.headers.get('retry-after'));
        return { kind: 'limited', retryAfterSeconds: Number.isInteger(after) && after > 0 && after <= 3600 ? after : null };
      }
      if (response.status !== 200) return { kind: 'not-understood', status: response.status };
      const joined = readJoined(await boundedText(response, JOIN_ANSWER_MAX_BYTES));
      return joined === null ? { kind: 'not-understood', status: 200 } : { kind: 'joined', joined };
    } catch {
      return timedOut ? { kind: 'timed-out' } : { kind: 'failed' };
    } finally {
      clearTimeout(timer);
    }
  }
}
