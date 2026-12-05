import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { joinAddressProblem, joinAsk, joinedEntry, readJoined, trustedDirectories, type JoinAsk } from '@aubergine/shared';
import { FetchDirectoryJoiner, type DirectoryJoiner, type JoinResult } from '../directory-join';
import { UsageError } from './commands';
import { parseDirectoryCommand, runDirectoryCommand } from './directory';

/**
 * A server that puts itself into a directory: what is sent, what an answer is, the one module that asks, and the
 * command. No test reaches a network: the real joiner is tried only against a server the test starts on port 0.
 * Every name, address and key is made up (the key is the first test key of RFC 8032, which protects nothing).
 */

const CODE = 'made-up-join-code-0123456789';
const KEY = '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo';
const SERVER = 'https://aubergine.example.test';
const ANSWER = { aubergineDirectory: 1, organization: 'Payments', directory: { name: 'Example Works', address: 'https://directory.example.test', keys: [KEY] } };

describe('what is sent and what an answer is', () => {
  it('sends a code, a plain name and an origin, or nothing', () => {
    expect(joinAsk(CODE, { label: ' Build box ', address: SERVER })).toEqual({ aubergineDirectory: 1, code: CODE, server: { label: 'Build box', address: SERVER } });
    for (const [code, label, address] of [
      ['short', 'Build box', SERVER],
      [`${CODE} `, 'Build box', SERVER],
      [CODE, '', SERVER],
      [CODE, 'two\nlines', SERVER],
      [CODE, 'x'.repeat(81), SERVER],
      [CODE, 'Build box', `${SERVER}/`],
      [CODE, 'Build box', 'http://aubergine.example.test'],
      [CODE, 'Build box', `${SERVER}/c/1`],
    ] as const) {
      expect(joinAsk(code, { label, address }), `${code} ${label} ${address}`).toBeNull();
    }
  });

  it('asks only at an address a directory may have', () => {
    expect(joinAddressProblem('https://directory.example.test/join')).toEqual({ ok: true, address: 'https://directory.example.test/join' });
    expect(joinAddressProblem('http://127.0.0.1:4800/join').ok).toBe(true);
    for (const wrong of ['http://directory.example.test/join', 'https://user@directory.example.test/join', 'https://directory.example.test/join?code=1', 'https://directory.example.test/join#x', 'directory.example.test', '', 7]) {
      expect(joinAddressProblem(wrong).ok, String(wrong)).toBe(false);
    }
  });

  it('reads an answer whole, held to the rule of the setting it is for, or not at all', () => {
    const joined = readJoined(JSON.stringify({ ...ANSWER, more: 'left out' }));
    expect(joined).toEqual({ organization: 'Payments', directory: { name: 'Example Works', address: 'https://directory.example.test', keys: [KEY], role: 'watcher' } });
    // What is printed is an entry the setting takes, and it never says more than a watcher.
    const line = joinedEntry(joined!.directory);
    expect(trustedDirectories([JSON.parse(line)])).toEqual({ entries: [joined!.directory], problems: [] });
    const wrong: unknown[] = [
      undefined,
      7,
      'not json',
      JSON.stringify({ ...ANSWER, aubergineDirectory: 2 }),
      JSON.stringify({ ...ANSWER, organization: 'two\nlines' }),
      JSON.stringify({ ...ANSWER, directory: { ...ANSWER.directory, address: 'https://directory.example.test/directory.json' } }),
      JSON.stringify({ ...ANSWER, directory: { ...ANSWER.directory, keys: ['short'] } }),
      JSON.stringify({ ...ANSWER, directory: { ...ANSWER.directory, keys: [] } }),
      JSON.stringify({ aubergineDirectory: 1, organization: 'Payments' }),
      JSON.stringify(ANSWER) + ' '.repeat(17_000),
    ];
    for (const text of wrong) expect(readJoined(text), String(text).slice(0, 60)).toBeNull();
    // A role the directory asks for is not the directory's to say.
    expect(readJoined(JSON.stringify({ ...ANSWER, directory: { ...ANSWER.directory, role: 'owner' } }))?.directory.role).toBe('watcher');
  });
});

describe('the one module that asks', () => {
  const servers: http.Server[] = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
  });
  /** A stand-in directory on this computer; `seen` keeps every request made to it. */
  async function directory(answer: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void): Promise<{ at: string; seen: { method: string; url: string; headers: http.IncomingHttpHeaders; body: string }[] }> {
    const seen: { method: string; url: string; headers: http.IncomingHttpHeaders; body: string }[] = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString()));
      req.on('end', () => {
        seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
        answer(req, res, body);
      });
    });
    servers.push(server);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    return { at: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
  }
  const ask = joinAsk(CODE, { label: 'Build box', address: SERVER }) as JoinAsk;
  const json = (res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };

  it('sends one POST of JSON with no cookie and no credential, and reads the answer', async () => {
    const there = await directory((_req, res) => json(res, 200, ANSWER));
    const result = await new FetchDirectoryJoiner().join(`${there.at}/join`, ask);
    expect(result).toEqual({ kind: 'joined', joined: readJoined(JSON.stringify(ANSWER)) });
    expect(there.seen).toHaveLength(1);
    const sent = there.seen[0]!;
    expect([sent.method, sent.url, sent.headers['content-type']]).toEqual(['POST', '/join', 'application/json']);
    expect(JSON.parse(sent.body)).toEqual(ask);
    expect(sent.headers.cookie).toBeUndefined();
    expect(sent.headers.authorization).toBeUndefined();
    expect(sent.headers.referer).toBeUndefined();
  });

  it('says each refusal as what it is, and asks once', async () => {
    const tried = async (status: number, body: unknown, headers: Record<string, string> = {}): Promise<JoinResult> => {
      const there = await directory((_req, res) => json(res, status, body, headers));
      const result = await new FetchDirectoryJoiner().join(`${there.at}/join`, ask);
      expect(there.seen).toHaveLength(1);
      return result;
    };
    expect(await tried(401, { aubergineDirectory: 1 })).toEqual({ kind: 'not-taken' });
    expect(await tried(403, { aubergineDirectory: 1 })).toEqual({ kind: 'not-allowed' });
    expect(await tried(409, { aubergineDirectory: 1 })).toEqual({ kind: 'listed-already' });
    expect(await tried(429, {}, { 'retry-after': '30' })).toEqual({ kind: 'limited', retryAfterSeconds: 30 });
    expect(await tried(429, {}, { 'retry-after': 'soon' })).toEqual({ kind: 'limited', retryAfterSeconds: null });
    expect(await tried(500, 'oops')).toEqual({ kind: 'not-understood', status: 500 });
    expect(await tried(200, '<html>')).toEqual({ kind: 'not-understood', status: 200 });
    expect(await tried(200, JSON.stringify(ANSWER) + ' '.repeat(20_000))).toEqual({ kind: 'not-understood', status: 200 });
  });

  it('follows no redirect, waits no longer than it says, and sends nothing to an address that is not one', async () => {
    const elsewhere = await directory((_req, res) => json(res, 200, ANSWER));
    const redirecting = await directory((_req, res) => {
      res.writeHead(307, { location: `${elsewhere.at}/join` });
      res.end();
    });
    expect(await new FetchDirectoryJoiner().join(`${redirecting.at}/join`, ask)).toEqual({ kind: 'not-understood', status: 307 });
    expect(elsewhere.seen).toEqual([]);

    const silent = await directory(() => undefined);
    expect(await new FetchDirectoryJoiner({ timeoutMs: 150 }).join(`${silent.at}/join`, ask)).toEqual({ kind: 'timed-out' });

    let asked = 0;
    const counting = new FetchDirectoryJoiner({ fetch: (async () => ((asked += 1), new Response('{}'))) as typeof fetch });
    for (const wrong of ['http://directory.example.test/join', 'https://directory.example.test/join?x=1', 'file:///etc/passwd', '']) expect(await counting.join(wrong, ask)).toEqual({ kind: 'refused' });
    expect(asked).toBe(0);
    // Whatever the network says is said as that it failed: an error's own words are not passed on.
    const failing = new FetchDirectoryJoiner({ fetch: (async () => Promise.reject(new Error(`could not reach ${CODE}`))) as typeof fetch });
    expect(await failing.join('https://directory.example.test/join', ask)).toEqual({ kind: 'failed' });
  });
});

describe('aubergine directory join', () => {
  it('needs an address and a code, and takes a name and an outside address', () => {
    expect(parseDirectoryCommand(['join', 'https://directory.example.test/join', '--code', CODE])).toEqual({ action: 'join', where: 'https://directory.example.test/join', code: CODE, name: null, address: null });
    expect(parseDirectoryCommand(['join', `--code=${CODE}`, '--name', 'Build box', 'https://directory.example.test/join', `--address=${SERVER}`])).toEqual({ action: 'join', where: 'https://directory.example.test/join', code: CODE, name: 'Build box', address: SERVER });
    for (const words of [[], ['leave'], ['join'], ['join', 'https://directory.example.test/join'], ['join', 'http://directory.example.test/join', '--code', CODE], ['join', 'https://directory.example.test/join', '--code', 'short'], ['join', 'https://directory.example.test/join', '--code'], ['join', 'https://directory.example.test/join', '--code', CODE, '--loud'], ['join', 'https://a.example.test/join', 'https://b.example.test/join', '--code', CODE]]) {
      expect(() => parseDirectoryCommand(words), words.join(' ')).toThrow(UsageError);
    }
  });

  const command = parseDirectoryCommand(['join', 'https://directory.example.test/join', '--code', CODE]);
  function run(over: { addresses?: string[]; result?: JoinResult; command?: ReturnType<typeof parseDirectoryCommand> }): Promise<{ code: number; said: string; asked: { address: string; ask: JoinAsk }[] }> {
    const asked: { address: string; ask: JoinAsk }[] = [];
    const lines: string[] = [];
    const joiner: DirectoryJoiner = {
      join: async (address, ask) => {
        asked.push({ address, ask });
        return over.result ?? { kind: 'joined', joined: readJoined(JSON.stringify(ANSWER))! };
      },
    };
    return runDirectoryCommand(over.command ?? command, { joiner, addresses: async () => over.addresses ?? [SERVER], computerName: () => 'build-box', print: (text) => lines.push(text) }).then((code) => ({ code, said: lines.join('\n'), asked }));
  }

  it('asks once with the server’s one outside address, and prints the entry to write by hand', async () => {
    const done = await run({});
    expect(done.code).toBe(0);
    expect(done.asked).toEqual([{ address: 'https://directory.example.test/join', ask: { aubergineDirectory: 1, code: CODE, server: { label: 'build-box', address: SERVER } } }]);
    expect(done.said).toContain('Listed: “build-box” at https://aubergine.example.test, under “Payments” in the directory at directory.example.test.');
    expect(done.said).toContain('Being listed lets nobody in.');
    expect(done.said).toContain(`  {"name":"Example Works","address":"https://directory.example.test","keys":["${KEY}"],"role":"watcher"}`);
    expect(done.said).toContain('a shell on this computer');
    // The code is said nowhere.
    expect(done.said).not.toContain(CODE);
  });

  it('asks nothing where the server has no outside address, several and none chosen, or one that is not its own', async () => {
    const none = await run({ addresses: [] });
    expect([none.code, none.asked]).toEqual([1, []]);
    expect(none.said).toContain('access.addresses');
    const several = await run({ addresses: [SERVER, 'https://other.example.test'] });
    expect([several.code, several.asked]).toEqual([1, []]);
    expect(several.said).toContain('--address');
    const chosen = await run({ addresses: [SERVER, 'https://other.example.test'], command: { ...command, address: 'https://other.example.test', name: 'Other' } });
    expect(chosen.asked[0]?.ask.server).toEqual({ label: 'Other', address: 'https://other.example.test' });
    const stranger = await run({ command: { ...command, address: 'https://elsewhere.example.test' } });
    expect([stranger.code, stranger.asked]).toEqual([1, []]);
  });

  it('says every way it did not work in a sentence, without the code', async () => {
    const results: JoinResult[] = [{ kind: 'not-taken' }, { kind: 'not-allowed' }, { kind: 'listed-already' }, { kind: 'limited', retryAfterSeconds: 30 }, { kind: 'limited', retryAfterSeconds: null }, { kind: 'refused' }, { kind: 'timed-out' }, { kind: 'failed' }, { kind: 'not-understood', status: 500 }];
    const said = new Set<string>();
    for (const result of results) {
      const done = await run({ result });
      expect(done.code, result.kind).toBe(1);
      expect(done.said.trim().split('\n'), result.kind).toHaveLength(1);
      expect(done.said).not.toContain(CODE);
      expect(done.said).not.toContain('access.directories');
      said.add(done.said);
    }
    expect(said.size).toBe(results.length);
  });
});
