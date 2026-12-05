import { sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { STATEMENT_SIGNED_PREFIX, readStatement, readVouchOffer, readVouched, statementProblem, toBase64Url, trustedDirectories, vouchAsk, type StatementPayload, type TrustedDirectory } from '@aubergine/shared';
import { directoryKey, signStatement } from './test-support';
import { VOUCH_TRIES_PER_MINUTE, Vouching } from './vouching';

/**
 * A directory's word, checked: the format of a statement, the setting that says which directories are believed,
 * and the checker. Every key here is made by the test; every host is made up.
 */

const DIRECTORY = 'https://directory.example.test';
const SERVER = 'https://aubergine.example.test';
const PAGE = 'https://page.example.test';
const START = Date.parse('2026-06-01T09:00:00.000Z');

let counter = 0;
const payloadAt = (now: number, over: Partial<StatementPayload> = {}): StatementPayload => ({
  aubergineStatement: 1,
  directory: DIRECTORY,
  server: SERVER,
  page: PAGE,
  person: 'Ada Example',
  role: 'watcher',
  id: `statement${String((counter += 1)).padStart(10, '0')}`,
  from: Math.floor(now / 1000),
  until: Math.floor(now / 1000) + 120,
  ...over,
});

describe('a statement', () => {
  const key = directoryKey();

  it('is read whole or not at all', () => {
    const text = signStatement(key.privateKey, payloadAt(START));
    const read = readStatement(text);
    expect(read?.payload).toMatchObject({ directory: DIRECTORY, server: SERVER, page: PAGE, person: 'Ada Example', role: 'watcher' });
    expect(read?.signed.startsWith(STATEMENT_SIGNED_PREFIX)).toBe(true);
    expect(read?.signature).toHaveLength(64);
    const [, body, sig] = text.split('.') as [string, string, string];
    for (const wrong of [undefined, null, 7, '', 'v1', `v2.${body}.${sig}`, `v1.${body}`, `v1.${body}.${sig}.x`, `v1.${body}.${sig.slice(1)}`, `v1.!!.${sig}`, `v1.${toBase64Url(new TextEncoder().encode('not json'))}.${sig}`, 'x'.repeat(5000)]) {
      expect(readStatement(wrong), String(wrong).slice(0, 30)).toBeNull();
    }
  });

  it('needs every field as it must be', () => {
    const now = START;
    const wrong: Record<string, unknown>[] = [
      { aubergineStatement: 2 },
      { directory: 'https://directory.example.test/path' },
      { server: 'http://aubergine.example.test' },
      { server: 'https://user@aubergine.example.test' },
      { page: 'not an origin' },
      { person: 'two\nlines' },
      { person: '' },
      { role: 'admin' },
      { id: 'short' },
      { id: 'HAS-CAPITALS-AND-SIGNS' },
      { from: 1.5 },
      { until: Math.floor(now / 1000) },
      { until: Math.floor(now / 1000) + 121 },
    ];
    for (const over of wrong) expect(readStatement(signStatement(key.privateKey, { ...payloadAt(now), ...over })), JSON.stringify(over)).toBeNull();
    const { person: _person, ...without } = payloadAt(now);
    expect(readStatement(signStatement(key.privateKey, without))).toBeNull();
  });

  it('is for one server, from one page, for its two minutes', () => {
    const payload = payloadAt(START);
    const at = { server: SERVER, page: PAGE, now: START };
    expect(statementProblem(payload, at)).toBeNull();
    expect(statementProblem(payload, { ...at, server: 'https://another.example.test' })).toBe('another-server');
    expect(statementProblem(payload, { ...at, page: 'https://another.example.test' })).toBe('another-page');
    expect(statementProblem(payload, { ...at, now: START + 119_000 })).toBeNull();
    expect(statementProblem(payload, { ...at, now: START + 120_000 })).toBe('over');
    // A directory's clock may be a little ahead of the server's, and no more.
    expect(statementProblem(payloadAt(START + 30_000), at)).toBeNull();
    expect(statementProblem(payloadAt(START + 31_000), at)).toBe('not-yet');
  });
});

describe('the directories a server believes', () => {
  const key = directoryKey().publicKey;
  const other = directoryKey().publicKey;

  it('are read entry by entry: a wrong one is said and skipped, a watcher unless written otherwise', () => {
    const { entries, problems } = trustedDirectories([
      { name: 'Example Co', address: `${DIRECTORY}/`, keys: [key] },
      { name: 'Second', address: 'https://second.example.test', keys: [key, other, key], role: 'owner' },
      { name: 'No keys', address: 'https://none.example.test', keys: [] },
      { name: 'Bad key', address: 'https://bad.example.test', keys: ['short'] },
      { name: 'Not an origin', address: 'https://bad.example.test/file.json', keys: [key] },
      'text',
    ]);
    expect(entries).toEqual([
      { name: 'Example Co', address: DIRECTORY, keys: [key], role: 'watcher' },
      { name: 'Second', address: 'https://second.example.test', keys: [key, other], role: 'owner' },
    ]);
    expect(problems).toHaveLength(4);
    expect(problems.join('\n')).toMatch(/only the first 5/);
    // A key is never repeated in what is said.
    expect(problems.join('\n')).not.toContain(key);
  });

  it('believes neither of two entries for one directory', () => {
    const { entries, problems } = trustedDirectories([
      { name: 'One', address: DIRECTORY, keys: [key] },
      { name: 'Two', address: DIRECTORY, keys: [other], role: 'owner' },
    ]);
    expect(entries).toEqual([]);
    expect(problems).toEqual([`access.directories: two entries are for ${DIRECTORY}; neither is used.`]);
  });
});

describe('what the page asks a directory', () => {
  it('reads where statements are given only at the directory’s own origin', () => {
    const file = (vouches: unknown): string => JSON.stringify({ aubergineDirectory: 1, name: 'Example', servers: [], vouches });
    const at = `${DIRECTORY}/directory.json`;
    expect(readVouchOffer(file(`${DIRECTORY}/vouch`), at)).toBe(`${DIRECTORY}/vouch`);
    for (const wrong of ['https://elsewhere.example.test/vouch', `${DIRECTORY}/vouch?x=1`, `${DIRECTORY}/vouch#x`, 'http://directory.example.test/vouch', 7, null]) expect(readVouchOffer(file(wrong), at), String(wrong)).toBeNull();
    expect(readVouchOffer('not json', at)).toBeNull();
    expect(readVouchOffer(JSON.stringify({ aubergineDirectory: 1, name: 'Example', servers: [] }), at)).toBeNull();
  });

  it('asks about one server from one page, and reads back only what is a statement', () => {
    expect(vouchAsk(SERVER, PAGE)).toEqual({ aubergineDirectory: 1, server: SERVER, page: PAGE });
    expect(vouchAsk(`${SERVER}/path`, PAGE)).toBeNull();
    expect(vouchAsk(SERVER, 'nowhere')).toBeNull();
    const statement = signStatement(directoryKey().privateKey, payloadAt(START));
    expect(readVouched(JSON.stringify({ aubergineDirectory: 1, statement }))).toBe(statement);
    for (const wrong of [JSON.stringify({ aubergineDirectory: 2, statement }), JSON.stringify({ aubergineDirectory: 1, statement: 'v1.x.y' }), JSON.stringify({ statement }), 'text', undefined]) expect(readVouched(wrong)).toBeNull();
  });
});

describe('checking a directory’s word', () => {
  const key = directoryKey();
  const next = directoryKey();
  const stranger = directoryKey();
  const believed = (role: TrustedDirectory['role'] = 'watcher', keys = [key.publicKey]): TrustedDirectory[] => [{ name: 'Example Co', address: DIRECTORY, keys, role }];
  const at = { server: SERVER, page: PAGE };

  it('takes a statement once, and says who and what', () => {
    let now = START;
    const vouching = new Vouching(believed(), () => now);
    const statement = signStatement(key.privateKey, payloadAt(now));
    expect(vouching.try(statement, at)).toEqual({ result: 'right', person: 'Ada Example', role: 'watcher', directory: 'Example Co' });
    expect(vouching.try(statement, at)).toEqual({ result: 'wrong' });
    now += 60_000;
    expect(vouching.try(statement, at)).toEqual({ result: 'wrong' });
  });

  it('gives no more than the server’s entry allows, and no more than the directory asked', () => {
    const asked = (role: 'owner' | 'watcher', allowed: 'owner' | 'watcher') => {
      const result = new Vouching(believed(allowed), () => START).try(signStatement(key.privateKey, payloadAt(START, { role })), at);
      return result.result === 'right' ? result.role : result.result;
    };
    expect(asked('owner', 'watcher')).toBe('watcher');
    expect(asked('watcher', 'owner')).toBe('watcher');
    expect(asked('watcher', 'watcher')).toBe('watcher');
    expect(asked('owner', 'owner')).toBe('owner');
  });

  it('refuses every statement that is not exactly right, each with the one answer', () => {
    const vouching = new Vouching(believed(), () => START);
    const good = payloadAt(START);
    const text = signStatement(key.privateKey, good);
    const [, body, sig] = text.split('.') as [string, string, string];
    const tampered = toBase64Url(new TextEncoder().encode(JSON.stringify({ ...good, role: 'owner' })));
    const refused: [string, unknown, { server: string; page: string }][] = [
      ['signed by a stranger', signStatement(stranger.privateKey, payloadAt(START)), at],
      ['from a directory that is not believed', signStatement(key.privateKey, payloadAt(START, { directory: 'https://another.example.test' })), at],
      ['changed after it was signed', `v1.${tampered}.${sig}`, at],
      ['a signature of other text', `v1.${body}.${toBase64Url(new Uint8Array(sign(null, Buffer.from(body, 'ascii'), key.privateKey)))}`, at],
      ['for another server', signStatement(key.privateKey, payloadAt(START)), { ...at, server: 'https://another.example.test' }],
      ['from another page', signStatement(key.privateKey, payloadAt(START)), { ...at, page: 'https://another.example.test' }],
      ['over', signStatement(key.privateKey, payloadAt(START - 121_000)), at],
      ['not yet', signStatement(key.privateKey, payloadAt(START + 60_000)), at],
      ['not a statement', 'v1.a.b', at],
      ['nothing', undefined, at],
    ];
    for (const [why, statement, where] of refused) expect(vouching.try(statement, where), why).toEqual({ result: 'wrong' });
    // And the good one is still good: a refusal spends nothing.
    expect(vouching.try(text, at).result).toBe('right');
  });

  it('takes a second key, so that one can be changed for another', () => {
    const vouching = new Vouching(believed('watcher', [key.publicKey, next.publicKey]), () => START);
    expect(vouching.try(signStatement(next.privateKey, payloadAt(START)), at).result).toBe('right');
    expect(vouching.try(signStatement(key.privateKey, payloadAt(START)), at).result).toBe('right');
    expect(new Vouching(believed('watcher', [next.publicKey]), () => START).try(signStatement(key.privateKey, payloadAt(START)), at).result).toBe('wrong');
  });

  it('refuses what was made before the server started, since what was used then is not remembered', () => {
    const statement = signStatement(key.privateKey, payloadAt(START));
    const first = new Vouching(believed(), () => START + 5_000);
    expect(first.try(statement, at).result).toBe('wrong');
    expect(new Vouching(believed(), () => START).try(statement, at).result).toBe('right');
  });

  it('believes nobody where nothing is written, and stops counting tries after a minute', () => {
    let now = START;
    const none = new Vouching([], () => now);
    expect(none.any).toBe(false);
    expect(none.try(signStatement(key.privateKey, payloadAt(now)), at)).toEqual({ result: 'wrong' });
    const vouching = new Vouching(believed(), () => now);
    for (let i = 0; i < VOUCH_TRIES_PER_MINUTE; i += 1) expect(vouching.try('nothing', at).result).toBe('wrong');
    expect(vouching.try(signStatement(key.privateKey, payloadAt(now)), at)).toMatchObject({ result: 'limited' });
    now += 61_000;
    expect(vouching.try(signStatement(key.privateKey, payloadAt(now)), at).result).toBe('right');
  });

  it('takes the statement another writer of the contract made, and no other spelling of it', () => {
    // Signed with the first test key of RFC 8032, which is public and protects nothing.
    const statement =
      'v1.eyJhdWJlcmdpbmVTdGF0ZW1lbnQiOjEsImRpcmVjdG9yeSI6Imh0dHBzOi8vZGlyZWN0b3J5LmV4YW1wbGUudGVzdCIsInNlcnZlciI6Imh0dHBzOi8vcGF5bWVudHMuZXhhbXBsZS50ZXN0IiwicGFnZSI6Imh0dHBzOi8vYXViZXJnaW5lLmV4YW1wbGUudGVzdCIsInBlcnNvbiI6ImFkYUBleGFtcGxlLnRlc3QiLCJyb2xlIjoid2F0Y2hlciIsImlkIjoiMDEyMzQ1Njc4OWFiY2RlZmdoaWprbG1ub3BxcnN0dXYiLCJmcm9tIjoxODAwMDAwMDAwLCJ1bnRpbCI6MTgwMDAwMDEyMH0.awDWQ3FPCHVtDRWmCcmW25q31LfLahmbWqOmHLZfBY_GYxZ0HmLjSe7Z14u3zcGVV7kjzieofOYhVIX0oVRbBw';
    const theirs: TrustedDirectory[] = [{ name: 'Example Co', address: 'https://directory.example.test', keys: ['11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo'], role: 'watcher' }];
    const where = { server: 'https://payments.example.test', page: 'https://aubergine.example.test' };
    const now = 1_800_000_000_000;
    // The last character of a signature has four spare bits: the same bytes spelled another way are refused.
    expect(statement.endsWith('w')).toBe(true);
    expect(new Vouching(theirs, () => now).try(`${statement.slice(0, -1)}x`, where)).toEqual({ result: 'wrong' });
    expect(new Vouching(theirs, () => now).try(statement, where)).toEqual({ result: 'right', person: 'ada@example.test', role: 'watcher', directory: 'Example Co' });
  });
});
