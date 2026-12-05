import { z } from 'zod';
import { accessProblem } from './access-addresses';
import { DeviceName, DeviceRole, PersonName } from './devices';
import { DIRECTORY_FORMAT, directoryAddressProblem } from './directory';
import { PlainName } from './workflows';

/**
 * A directory's word: a person let into a server without a code made at that server, because a directory the
 * server's owner named says who they are.
 *
 * The owner writes into the server's settings, by hand, which directory to believe and the public keys it signs
 * with (`access.directories`). A person who signed in to that directory asks it for a statement about one server;
 * the directory signs "this person, this server, this page, now"; the page hands the statement to the server, which
 * checks it and gives the page a device of its own, as a code would have.
 *
 * What this is, said plainly: whoever holds a directory's signing key can let anyone into every server that names
 * it, with the role that server's entry allows. With the role `owner`, that is a shell on the computer. A server
 * names a directory only where its owner means exactly that. Nothing is believed that was not written by hand.
 *
 * `readStatement` is the whole rule of what a statement is, `statementProblem` of whether one is for this server
 * now, and `trustedDirectories` of what the setting may say. Checking the signature is the server's
 * (`daemon/src/vouching.ts`): this module has no Node-only code.
 */

/** A statement is text of at most this many characters. */
export const STATEMENT_MAX = 4096;
/** A statement is good for at most this long, from its `from` to its `until`. */
export const STATEMENT_SECONDS_MAX = 120;
/** How far a directory's clock may be ahead of the server's. */
export const STATEMENT_CLOCK_SLACK_SECONDS = 30;
/** What is signed is this, followed by the payload as it stands in the statement. */
export const STATEMENT_SIGNED_PREFIX = 'aubergine-statement.v1.';
/** The version in the payload's `aubergineStatement`. */
export const STATEMENT_FORMAT = 1;
/** A server believes at most this many directories, and each signs with at most this many keys (so that one can be changed for another). */
export const TRUSTED_DIRECTORIES_MAX = 5;
export const DIRECTORY_KEYS_MAX = 3;

const BASE64URL = /^[A-Za-z0-9_-]+$/;
/** An Ed25519 public key: 32 bytes, as 43 characters of base64url without padding. */
const PUBLIC_KEY = /^[A-Za-z0-9_-]{43}$/;
/** An Ed25519 signature: 64 bytes, as 86 characters of base64url without padding. */
const SIGNATURE = /^[A-Za-z0-9_-]{86}$/;

/** The bytes of base64url text without padding, or null where it is not that. */
export function fromBase64Url(text: string): Uint8Array | null {
  if (!BASE64URL.test(text) || text.length % 4 === 1) return null;
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    // One spelling only: the spare bits of the last character must be zero, or one signature has several texts.
    return toBase64Url(bytes) === text ? bytes : null;
  } catch {
    return null;
  }
}

/** Bytes as base64url without padding. */
export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** An origin as a browser writes it, by the rule a page links a server by. */
const origin = (value: string): string | null => {
  const checked = accessProblem('pages', value);
  return checked.ok && checked.origin === value ? checked.origin : null;
};

/** What a statement says. Every field is needed, and nothing else is read. */
export const StatementPayload = z.object({
  aubergineStatement: z.literal(STATEMENT_FORMAT),
  /** The origin of the directory that says it. */
  directory: z.string().max(300),
  /** The origin of the one server it is for, as the page reaches it. */
  server: z.string().max(300),
  /** The origin of the page that may hand it in. */
  page: z.string().max(300),
  /** Who the directory says the person is. A word for the list of devices and the activity log. */
  person: PersonName,
  /** What the directory asks for them. The server gives no more than its own entry for the directory allows. */
  role: DeviceRole,
  /** The name of this statement: used once. */
  id: z.string().regex(/^[a-z0-9]{16,64}$/),
  /** Unix seconds: not before, and not after. */
  from: z.number().int().nonnegative(),
  until: z.number().int().nonnegative(),
});
export type StatementPayload = z.infer<typeof StatementPayload>;

export interface StatementRead {
  payload: StatementPayload;
  /** The text the signature is over: the prefix and the payload as it stood in the statement. */
  signed: string;
  signature: Uint8Array;
}

/**
 * Reads a statement: `v1.<payload>.<signature>`, both base64url without padding, the payload JSON. Null for anything
 * else, and for one whose origins are not origins or whose times are not a span of at most `STATEMENT_SECONDS_MAX`.
 * It says nothing about whether the signature is right: that is checked by whoever holds the keys. Never throws.
 */
export function readStatement(text: unknown): StatementRead | null {
  if (typeof text !== 'string' || text.length > STATEMENT_MAX) return null;
  const parts = text.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const [, body, sig] = parts as [string, string, string];
  if (!SIGNATURE.test(sig)) return null;
  const signature = fromBase64Url(sig);
  const bytes = fromBase64Url(body);
  if (signature === null || signature.length !== 64 || bytes === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  const payload = StatementPayload.safeParse(parsed);
  if (!payload.success) return null;
  const said = payload.data;
  if (origin(said.directory) === null || origin(said.server) === null || origin(said.page) === null) return null;
  if (said.until <= said.from || said.until - said.from > STATEMENT_SECONDS_MAX) return null;
  return { payload: said, signed: `${STATEMENT_SIGNED_PREFIX}${body}`, signature };
}

/** Why a statement that reads, and whose signature is right, is still not taken. */
export type StatementProblem = 'another-server' | 'another-page' | 'not-yet' | 'over';

/**
 * Whether a statement is for this server, from this page, now. `server` is the origin the request came in under and
 * `page` the origin that sent it, both as the server itself worked them out; `now` in milliseconds.
 */
export function statementProblem(payload: StatementPayload, at: { server: string; page: string; now: number }): StatementProblem | null {
  if (payload.server !== at.server) return 'another-server';
  if (payload.page !== at.page) return 'another-page';
  const seconds = at.now / 1000;
  if (payload.from > seconds + STATEMENT_CLOCK_SLACK_SECONDS) return 'not-yet';
  if (seconds >= payload.until) return 'over';
  return null;
}

/** The lesser of two roles: a watcher where either says so. */
export const lesserRole = (a: DeviceRole, b: DeviceRole): DeviceRole => (a === 'watcher' || b === 'watcher' ? 'watcher' : 'owner');

/* ---------- The setting: which directories a server believes ---------- */

/** One directory a server believes, as the owner wrote it and it was checked. */
export interface TrustedDirectory {
  /** What the owner calls it: said in the list of devices and the activity log. */
  name: string;
  /** Its origin: what a statement's `directory` must be. */
  address: string;
  /** The public keys it may sign with, as written. */
  keys: string[];
  /** The most a person let in on its word may do. A watcher unless the owner wrote otherwise. */
  role: DeviceRole;
}

const TrustedEntry = z.object({
  name: PlainName.max(80).describe('What you call the directory: said in the list of devices and the activity log.'),
  address: z.string().max(300).describe('The directory’s origin, like https://directory.example.net.'),
  keys: z.array(z.string()).min(1).max(DIRECTORY_KEYS_MAX).describe('The public keys it signs with, as the directory gives them: each 43 characters. One to three, so that a key can be changed for another.'),
  role: DeviceRole.optional().describe('The most a person let in on this directory’s word may do: "watcher" (looks, and changes nothing; the default) or "owner" (everything, with a shell on this computer).'),
});

/**
 * The entries of `access.directories` that can be used, and a sentence for every one that cannot. An entry that is
 * wrong is skipped; two entries for one directory are both skipped, since which of them was meant cannot be told.
 */
export function trustedDirectories(values: readonly unknown[]): { entries: TrustedDirectory[]; problems: string[] } {
  const problems: string[] = [];
  const read: TrustedDirectory[] = [];
  for (const [index, value] of values.slice(0, TRUSTED_DIRECTORIES_MAX).entries()) {
    const nth = `access.directories: entry ${index + 1}`;
    const entry = TrustedEntry.safeParse(value);
    if (!entry.success) {
      problems.push(`${nth} is not understood: it needs a "name" of one plain line, an "address" and a list of one to ${DIRECTORY_KEYS_MAX} "keys".`);
      continue;
    }
    const address = origin(entry.data.address.replace(/\/$/, ''));
    if (address === null) {
      problems.push(`${nth} has an address that is not an origin: write it like https://directory.example.net.`);
      continue;
    }
    if (entry.data.keys.some((key) => !PUBLIC_KEY.test(key) || fromBase64Url(key)?.length !== 32)) {
      problems.push(`${nth} has a key that is not one: a key is 43 letters, digits, - and _, as the directory gives it.`);
      continue;
    }
    read.push({ name: entry.data.name, address, keys: [...new Set(entry.data.keys)], role: entry.data.role ?? 'watcher' });
  }
  if (values.length > TRUSTED_DIRECTORIES_MAX) problems.push(`access.directories: only the first ${TRUSTED_DIRECTORIES_MAX} entries are read.`);
  const entries = read.filter((entry) => read.filter((other) => other.address === entry.address).length === 1);
  for (const address of new Set(read.filter((entry) => !entries.includes(entry)).map((entry) => entry.address))) problems.push(`access.directories: two entries are for ${address}; neither is used.`);
  return { entries, problems };
}

/** A trusted directory as it may be shown: its name, its address and the role. Never a key. */
export const TrustedDirectoryShown = z.object({ name: z.string(), address: z.string(), role: DeviceRole });
export type TrustedDirectoryShown = z.infer<typeof TrustedDirectoryShown>;

/* ---------- What the page says to the server ---------- */

/** Handing a statement to the server it is for. The device's name is the page's to choose, as with a code. */
export const VouchRequest = z.object({
  statement: z.string().max(STATEMENT_MAX).describe('The statement, as the directory gave it.'),
  name: DeviceName.describe('What the linked page will be called: "Laptop".'),
});
export type VouchRequest = z.infer<typeof VouchRequest>;

/* ---------- What the page asks the directory ---------- */

/**
 * Where a directory gives statements, read from its file's `vouches`: an address of the directory's own origin, with
 * no user name, query or fragment. Null where the file says none, or says one that is not that.
 */
export function readVouchOffer(text: unknown, directoryAddress: string): string | null {
  if (typeof text !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const offer = z.object({ vouches: z.string().max(500) }).safeParse(parsed);
  if (!offer.success) return null;
  const where = directoryAddressProblem(offer.data.vouches);
  if (!where.ok) return null;
  try {
    return new URL(where.address).origin === new URL(directoryAddress).origin ? where.address : null;
  } catch {
    return null;
  }
}

/** What the page sends the directory to ask for a statement about one server: `null` where either origin is not one. */
export function vouchAsk(server: string, page: string): { aubergineDirectory: number; server: string; page: string } | null {
  return origin(server) === null || origin(page) === null ? null : { aubergineDirectory: DIRECTORY_FORMAT, server, page };
}

/** The statement in a directory's answer, `{ "aubergineDirectory": 1, "statement": "…" }`, or null for anything else. It is read here only as far as being one; the server it is for checks it. */
export function readVouched(text: unknown): string | null {
  if (typeof text !== 'string' || text.length > STATEMENT_MAX + 200) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const answer = z.object({ aubergineDirectory: z.literal(DIRECTORY_FORMAT), statement: z.string().max(STATEMENT_MAX) }).safeParse(parsed);
  return answer.success && readStatement(answer.data.statement) !== null ? answer.data.statement : null;
}

/* ---------- A server that puts itself into a directory ---------- */

/**
 * Joining: the owner of a server is given a code by someone who keeps a directory, runs one command at the server's
 * computer, and the directory then lists that server. The command sends one request and is answered with what the
 * directory calls itself and signs with, which the owner may write under `access.directories` by hand.
 *
 * `joinAddressProblem` is the whole rule of where such a request may go, `joinAsk` of what is sent and `readJoined`
 * of what an answer is. Sending is one module of the daemon (`daemon/src/directory-join.ts`).
 */

/** A join code as a directory gives it: used once, and the directory says for how long. */
export const JoinCode = z.string().regex(/^[A-Za-z0-9_-]{20,128}$/);
/** No more of an answer is read than this. */
export const JOIN_ANSWER_MAX_BYTES = 16 * 1024;
/** The whole request has this long. */
export const JOIN_TIMEOUT_MS = 10_000;

/** Where a server may ask to be listed: by the rule of a directory's own address (https, or http on this computer's own names; nothing after a ? or a #). */
export function joinAddressProblem(value: unknown): { ok: true; address: string } | { ok: false; problem: string } {
  const checked = directoryAddressProblem(value);
  return checked.ok ? checked : { ok: false, problem: 'Write the address the directory gave for joining, like https://directory.example.net/join: https, with no user name and nothing after a ? or a #.' };
}

/** What is sent to be listed. */
export interface JoinAsk {
  aubergineDirectory: number;
  code: string;
  server: { label: string; address: string };
}

/** What a server sends a directory to be listed: null where the code is not one, the label not one plain line of at most 80 characters, or the address not an origin. */
export function joinAsk(code: string, server: { label: string; address: string }): JoinAsk | null {
  const label = PlainName.max(80).safeParse(server.label.trim());
  if (!JoinCode.safeParse(code).success || !label.success || label.data === '' || origin(server.address) === null) return null;
  return { aubergineDirectory: DIRECTORY_FORMAT, code, server: { label: label.data, address: server.address } };
}

/** What a directory answered a server it listed. */
export interface Joined {
  /** The organization the server is now listed under, as the directory calls it. */
  organization: string;
  /** What the owner may write under `access.directories`: a watcher's role, which is the owner's to change by hand. */
  directory: TrustedDirectory;
}

/**
 * A directory's answer to a server it listed, `{ "aubergineDirectory": 1, "organization": "…", "directory": { name,
 * address, keys } }`, or null for anything else. The directory part is held to the rule of the setting it is for.
 */
export function readJoined(text: unknown): Joined | null {
  if (typeof text !== 'string' || text.length > JOIN_ANSWER_MAX_BYTES) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const answer = z.object({ aubergineDirectory: z.literal(DIRECTORY_FORMAT), organization: PlainName.max(80), directory: z.object({ name: z.unknown(), address: z.unknown(), keys: z.unknown() }) }).safeParse(parsed);
  if (!answer.success) return null;
  const { entries, problems } = trustedDirectories([{ name: answer.data.directory.name, address: answer.data.directory.address, keys: answer.data.directory.keys }]);
  const directory = entries[0];
  return directory === undefined || problems.length > 0 ? null : { organization: answer.data.organization, directory };
}

/** The entry as the owner writes it into `access.directories`: one line of JSON. */
export const joinedEntry = (directory: TrustedDirectory): string => JSON.stringify({ name: directory.name, address: directory.address, keys: directory.keys, role: directory.role });
