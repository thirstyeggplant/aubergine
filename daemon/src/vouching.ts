import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import { fromBase64Url, lesserRole, readStatement, statementProblem, type DeviceRole, type TrustedDirectory } from '@aubergine/shared';

/**
 * Checking a directory's word: a signed statement that a person may be let into this server.
 *
 * The directories this server believes are the ones its owner wrote into `access.directories` by hand, read once
 * when the server starts. A statement is taken once, only for this server and from the page it names, only within
 * its two minutes, and only where its signature is right under a key of the directory it says it is from. Which
 * statements were used is memory, as pairing codes are: never in the state, an event or a log. A statement made
 * before this server started is refused, so that what was used before a restart cannot be used again after it.
 *
 * Every failure is one answer after the same work: a caller is never told why.
 */

/** The DER of an Ed25519 public key, before its 32 bytes. */
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
/** More tries than this in a minute, by anyone, and the next is refused before anything is compared. */
export const VOUCH_TRIES_PER_MINUTE = 20;

export type VouchTry = { result: 'right'; person: string; role: DeviceRole; directory: string } | { result: 'wrong' } | { result: 'limited'; retryAfterSeconds: number };

export class Vouching {
  private readonly keys: { directory: TrustedDirectory; keys: KeyObject[] }[];
  /** The statements taken, by directory and name, until each would have run out anyway. */
  private readonly used = new Map<string, number>();
  private tries: number[] = [];
  private readonly startedAt: number;

  constructor(
    directories: readonly TrustedDirectory[],
    private readonly now: () => number = Date.now,
  ) {
    this.startedAt = now();
    this.keys = directories.map((directory) => ({
      directory,
      keys: directory.keys.flatMap((key) => {
        const raw = fromBase64Url(key);
        if (raw === null || raw.length !== 32) return [];
        try {
          return [createPublicKey({ key: Buffer.concat([SPKI_PREFIX, Buffer.from(raw)]), format: 'der', type: 'spki' })];
        } catch {
          return [];
        }
      }),
    }));
  }

  /** Whether any directory is believed at all. */
  get any(): boolean {
    return this.keys.length > 0;
  }

  /**
   * Tries a statement handed in under `server` (the origin the request came in under) from `page` (the origin that
   * sent it). Right only once for a statement.
   */
  try(text: unknown, at: { server: string; page: string }): VouchTry {
    const now = this.now();
    this.tries = this.tries.filter((time) => now - time < 60_000);
    if (this.tries.length >= VOUCH_TRIES_PER_MINUTE) return { result: 'limited', retryAfterSeconds: Math.max(1, Math.ceil((60_000 - (now - (this.tries[0] ?? now))) / 1000)) };
    this.tries.push(now);
    for (const [id, until] of this.used) if (until <= now) this.used.delete(id);

    const read = readStatement(text);
    if (read === null) return { result: 'wrong' };
    const believed = this.keys.find((entry) => entry.directory.address === read.payload.directory);
    // Every key of the directory is tried, whichever was right, and a directory that is not believed has none.
    let signed = false;
    for (const key of believed?.keys ?? []) {
      try {
        if (verify(null, Buffer.from(read.signed, 'ascii'), key, Buffer.from(read.signature))) signed = true;
      } catch {
        // A key that cannot check anything checks nothing.
      }
    }
    if (!believed || !signed) return { result: 'wrong' };
    if (statementProblem(read.payload, { ...at, now }) !== null) return { result: 'wrong' };
    // Made before this server started: what was used then is not remembered, so it is not taken.
    if (read.payload.from * 1000 < this.startedAt - 1000) return { result: 'wrong' };
    const name = `${believed.directory.address} ${read.payload.id}`;
    if (this.used.has(name)) return { result: 'wrong' };
    this.used.set(name, read.payload.until * 1000);
    return { result: 'right', person: read.payload.person, role: lesserRole(believed.directory.role, read.payload.role), directory: believed.directory.name };
  }
}
