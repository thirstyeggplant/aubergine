import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DOCUMENTS_MAX, DOCUMENT_EXCERPT_MAX, DOCUMENT_TEXT_MAX, newId, type ChangeEvent, type DocumentDetail, type DocumentListed, type Scope, type Session } from '@aubergine/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryActivityLog } from './activity';
import { sessionToken } from './auth';
import { DOCUMENTS_FOLDER, FolderDocumentStore } from './document-store';
import { Documents } from './documents';
import { FileRunArchive } from './run-archive';
import type { RuntimeSession, SessionRuntime } from './runtime/runtime';
import { buildServer, cookieName } from './server';
import { Sessions } from './sessions';
import { SettingsFile } from './settings';
import { StateHub } from './state-hub';
import { JsonStore } from './store/json-store';
import { FileTaskArchive } from './task-archive';
import { loadOrCreateToken } from './token';

/** Documents handed in from terminals, through the server: who may hand one in, who may read them, and where they are kept. */

let dir: string;
let ownerToken: string;
let app: FastifyInstance;
let hub: StateHub;
let sessions: Sessions;
let port: number;
let origin: string;
let events: ChangeEvent[] = [];
let live: RuntimeSession[] = [];
/** Everything the server asked the runtime to type or press: nothing, in every test here. */
const typed: string[] = [];

const runtime = {
  check: async () => ({ status: 'ok', version: '3.4' }),
  list: async () => live,
  has: async () => true,
  kill: async (id: string) => void (live = live.filter((s) => s.id !== id)),
  foreground: async () => 'zsh',
  typeLine: async (_id: string, line: string) => void typed.push(line),
  create: async (options: { id: string; cwd?: string }) => {
    const made = { id: options.id, cwd: options.cwd ?? null, command: null, activityAt: null };
    live.push(made);
    return made;
  },
  type: async (_id: string, text: string) => void typed.push(text),
  press: async (_id: string, key: string) => void typed.push(key),
  snapshot: async () => '',
} as unknown as SessionRuntime;

interface Answer {
  status: number;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any -- test answers are checked field by field
}
async function send(headers: Record<string, string>, method: string, url: string, body?: unknown): Promise<Answer> {
  const response = await app.inject({ method: method as 'GET', url, headers: { host: `127.0.0.1:${port}`, ...headers }, ...(body === undefined ? {} : { payload: body as object }) });
  let parsed: unknown;
  try {
    parsed = response.body ? JSON.parse(response.body) : null;
  } catch {
    parsed = response.body;
  }
  return { status: response.statusCode, body: parsed };
}
const asOwner = (method: string, url: string, body?: unknown): Promise<Answer> => send({ origin, cookie: `${cookieName(port)}=${ownerToken}`, 'sec-fetch-site': 'same-origin' }, method, url, body);
const call = (secret: string, method: string, url: string, body?: unknown): Promise<Answer> => send({ authorization: `Bearer ${secret}` }, method, url, body);
async function makeToken(name: string, scopes: Scope[]): Promise<string> {
  const made = await asOwner('POST', '/v1/tokens', { name, scopes, reach: { kind: 'all' } });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  expect(made.status).toBe(201);
  return made.body.secret as string;
}
async function make(body: object = {}): Promise<Session> {
  const made = await asOwner('POST', '/api/v1/sessions', { cwd: dir, ...body });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body.session as Session;
}

async function start(): Promise<void> {
  live = [];
  const store = new JsonStore(dir);
  hub = new StateHub(await store.load(), store);
  const settings = new SettingsFile(dir);
  sessions = new Sessions(hub, runtime, { agentLaunchLine: async () => 'the-agent' });
  app = await buildServer({
    hub,
    sessions,
    runtime,
    settings: () => settings.reload(),
    token: ownerToken,
    devOrigin: null,
    webDist: path.join(dir, 'none'),
    runArchive: new FileRunArchive(dir),
    taskArchive: new FileTaskArchive(dir),
    activity: new MemoryActivityLog(),
    documentStore: new FolderDocumentStore(dir),
  });
  events = [];
  hub.subscribe((event) => events.push(event));
  await app.listen({ host: '127.0.0.1', port: 0 });
  port = (app.server.address() as AddressInfo).port;
  origin = `http://127.0.0.1:${port}`;
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'aubergine-documents-'));
  ownerToken = await loadOrCreateToken(dir);
  await writeFile(path.join(dir, 'config.json'), JSON.stringify({ api: { rateLimitPerMinute: 100_000 } }));
  await start();
});
afterEach(async () => {
  expect(typed).toEqual([]);
  await hub.flush();
  await app.close();
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const TEXT = '# What the profiling found\n\nThe parser is called twice for every row.\n';

describe('handing in a document', () => {
  it("a session hands one in from itself; it is kept with its terminal, and the terminal's log says so", async () => {
    const session = await make({ name: 'profiler' });
    const mine = sessionToken(ownerToken, session.id);
    const added = await call(mine, 'POST', `/v1/sessions/${session.id}/documents`, { title: 'What the profiling found', text: TEXT });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    expect(added.body).toMatchObject({ title: 'What the profiling found', sessionId: session.id, sessionName: 'profiler', projectId: session.projectId, by: 'agent', chars: TEXT.length });
    expect(added.body.text).toBeUndefined();

    // Its text is the owner's to read, as it was sent.
    const read = await asOwner('GET', `/v1/documents/${added.body.id}`);
    expect(read.status).toBe(200);
    expect(read.body.text).toBe(TEXT);

    // The one thing in the state and on the stream: an entry of the terminal's log, with the title and nothing of the text.
    expect(sessions.get(session.id).noteLog.map((entry) => [entry.author, entry.kind, entry.text])).toEqual([['agent', 'event', 'Handed in a document: What the profiling found']]);
    expect(JSON.stringify(events)).not.toContain('called twice');
    await hub.flush();
    expect(await readFile(path.join(dir, 'state.json'), 'utf8')).not.toContain('called twice');
  });

  it('the owner hands one in as themselves, and a program with the scope that writes notes as a program', async () => {
    const session = await make();
    expect((await asOwner('POST', `/v1/sessions/${session.id}/documents`, { title: 'Mine', text: 'By hand.' })).body.by).toBe('user');
    const writer = await makeToken('writer', ['notes:write']);
    expect((await call(writer, 'POST', `/v1/sessions/${session.id}/documents`, { title: 'A program’s', text: 'By a program.' })).body.by).toBe('agent');
    const reader = await makeToken('reader', ['read', 'terminal:read', 'sessions:write']);
    expect((await call(reader, 'POST', `/v1/sessions/${session.id}/documents`, { title: 'No', text: 'No.' })).status).toBe(403);
  });

  it('a session hands in from itself only', async () => {
    const one = await make();
    const other = await make();
    const refused = await call(sessionToken(ownerToken, one.id), 'POST', `/v1/sessions/${other.id}/documents`, { title: 'Into a neighbour', text: 'No.' });
    expect(refused.status).toBe(403);
    expect((await asOwner('GET', '/v1/documents')).body.items).toEqual([]);
  });

  it('refuses what is not a document, and keeps nothing of it', async () => {
    const session = await make();
    const mine = sessionToken(ownerToken, session.id);
    for (const body of [{ title: '', text: 'x' }, { title: 'two\nlines', text: 'x' }, { title: 'reversed ‮', text: 'x' }, { title: 'x'.repeat(121), text: 'x' }, { title: 'Empty', text: '' }, { title: 'Long', text: 'x'.repeat(DOCUMENT_TEXT_MAX + 1) }, { text: 'no title' }]) {
      expect((await call(mine, 'POST', `/v1/sessions/${session.id}/documents`, body)).status, JSON.stringify(body).slice(0, 60)).toBe(400);
    }
    expect((await asOwner('GET', '/v1/documents')).body.items).toEqual([]);
    expect(sessions.get(session.id).noteLog).toEqual([]);
    expect((await call(mine, 'POST', `/v1/sessions/${newId()}/documents`, { title: 'Nowhere', text: 'x' })).status).not.toBe(201);
  });

  it('a repeat with the same Idempotency-Key makes nothing more', async () => {
    const session = await make();
    const headers = { authorization: `Bearer ${sessionToken(ownerToken, session.id)}`, 'idempotency-key': 'once' };
    const first = await send(headers, 'POST', `/v1/sessions/${session.id}/documents`, { title: 'Once', text: 'Once.' });
    const second = await send(headers, 'POST', `/v1/sessions/${session.id}/documents`, { title: 'Once', text: 'Once.' });
    expect(second.body.id).toBe(first.body.id);
    expect((await asOwner('GET', '/v1/documents')).body.items).toHaveLength(1);
  });
});

describe('reading and removing documents', () => {
  it('are the owner alone: no session and no token, whatever its scopes', async () => {
    const session = await make();
    const mine = sessionToken(ownerToken, session.id);
    const added = await call(mine, 'POST', `/v1/sessions/${session.id}/documents`, { title: 'Findings', text: TEXT });
    const all = await makeToken('everything', ['read', 'canvases:write', 'sessions:write', 'notes:write', 'workflows:write', 'runs:write', 'terminal:read', 'terminal:input', 'messages:read', 'messages:write', 'tasks:write']);
    for (const secret of [mine, all]) {
      expect((await call(secret, 'GET', '/v1/documents')).status).toBe(403);
      expect((await call(secret, 'GET', `/v1/documents/${added.body.id}`)).status).toBe(403);
      expect((await call(secret, 'DELETE', `/v1/documents/${added.body.id}`)).status).toBe(403);
      // And told the same about one that is not there.
      expect((await call(secret, 'GET', `/v1/documents/${newId()}`)).status).toBe(403);
    }
    expect((await asOwner('GET', `/v1/documents/${added.body.id}`)).status).toBe(200);
  });

  it('lists the newest first without text, by project, and still after the terminal was ended', async () => {
    const session = await make({ name: 'writer' });
    const mine = sessionToken(ownerToken, session.id);
    const first = await call(mine, 'POST', `/v1/sessions/${session.id}/documents`, { title: 'First', text: 'One.' });
    const second = await call(mine, 'POST', `/v1/sessions/${session.id}/documents`, { title: 'Second', text: 'Two.' });
    const list = await asOwner('GET', '/v1/documents');
    expect(list.body.items.map((d: { title: string }) => d.title)).toEqual(['Second', 'First']);
    expect(JSON.stringify(list.body)).not.toContain('Two.');
    expect((await asOwner('GET', `/v1/documents?projectId=${session.projectId}`)).body.items).toHaveLength(2);
    const elsewhere = await asOwner('POST', '/v1/projects', { name: 'Elsewhere' });
    expect(elsewhere.status, JSON.stringify(elsewhere.body)).toBe(201);
    expect((await asOwner('GET', `/v1/documents?projectId=${elsewhere.body.id}`)).body.items).toEqual([]);

    // Ending the terminal for good removes its log, and leaves its documents.
    expect((await asOwner('DELETE', `/v1/sessions/${session.id}`)).status).toBeLessThan(300);
    expect(hub.state.sessions.some((s) => s.id === session.id)).toBe(false);
    const after = await asOwner('GET', '/v1/documents');
    expect(after.body.items.map((d: { id: string; sessionName: string }) => [d.id, d.sessionName])).toEqual([[second.body.id, 'writer'], [first.body.id, 'writer']]);

    expect((await asOwner('DELETE', `/v1/documents/${first.body.id}`)).status).toBe(204);
    expect((await asOwner('GET', `/v1/documents/${first.body.id}`)).status).toBe(404);
    expect((await asOwner('DELETE', `/v1/documents/${first.body.id}`)).status).toBe(404);
    expect((await asOwner('GET', '/v1/documents')).body.items).toHaveLength(1);
  });

  it(`keeps ${DOCUMENTS_MAX} at most, and says why one more is refused`, async () => {
    const session = await make();
    const store = new FolderDocumentStore(dir);
    for (let i = 0; i < DOCUMENTS_MAX; i += 1) {
      await store.add({ id: newId(), title: `Kept ${i}`, sessionId: session.id, sessionName: session.name, projectId: session.projectId, by: 'agent', at: new Date().toISOString(), chars: 1, text: 'x' });
    }
    await hub.flush();
    await app.close();
    await start();
    expect((await asOwner('GET', '/v1/documents?limit=1')).body.nextCursor).not.toBeNull();
    const refused = await call(sessionToken(ownerToken, session.id), 'POST', `/v1/sessions/${session.id}/documents`, { title: 'One more', text: 'x' });
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toContain('until the owner removes some');
    expect(sessions.get(session.id).noteLog).toEqual([]);
  });
});

describe('where documents are kept', () => {
  it('one file each in a folder only the owner can read, named by an ID, and read again at a start', async () => {
    const session = await make({ name: 'writer' });
    const added = await call(sessionToken(ownerToken, session.id), 'POST', `/v1/sessions/${session.id}/documents`, { title: '../../escape', text: TEXT });
    expect(added.status).toBe(201);
    const folder = path.join(dir, DOCUMENTS_FOLDER);
    expect(await readdir(folder)).toEqual([`${added.body.id}.json`]);
    expect((await stat(folder)).mode & 0o777).toBe(0o700);
    expect((await stat(path.join(folder, `${added.body.id}.json`))).mode & 0o777).toBe(0o600);

    await hub.flush();
    await app.close();
    await start();
    const read = await asOwner('GET', `/v1/documents/${added.body.id}`);
    expect(read.body).toMatchObject({ title: '../../escape', text: TEXT, sessionName: 'writer' });
  });

  it('reads only regular files it could have written: no link, no other name, nothing that is not a document', async () => {
    const folder = path.join(dir, DOCUMENTS_FOLDER);
    await mkdir(folder, { recursive: true });
    const good: DocumentDetail = { id: newId(), title: 'Good', sessionId: newId(), sessionName: 'gone', projectId: newId(), by: 'agent', at: new Date().toISOString(), chars: 4, text: 'Good' };
    await writeFile(path.join(folder, `${good.id}.json`), JSON.stringify(good));
    // A file elsewhere, reached by a link with a good name.
    const outside = path.join(dir, 'outside.json');
    const linked = { ...good, id: newId(), title: 'Linked' };
    await writeFile(outside, JSON.stringify(linked));
    await symlink(outside, path.join(folder, `${linked.id}.json`));
    // A good document under a name that is not its ID, a name that is no ID, and a file that is no document.
    await writeFile(path.join(folder, `${newId()}.json`), JSON.stringify({ ...good, id: newId(), title: 'Misnamed' }));
    await writeFile(path.join(folder, 'notes.json'), JSON.stringify({ ...good, title: 'No ID' }));
    await writeFile(path.join(folder, `${newId()}.json`), '{ not json');
    await mkdir(path.join(folder, `${newId()}.json`));

    const problems: string[] = [];
    const kept = await new FolderDocumentStore(dir, (message) => problems.push(message)).all();
    expect(kept.map((document) => document.title)).toEqual(['Good']);
    expect(problems).toHaveLength(4);
  });
});

describe('searching documents', () => {
  const q = (text: string, more = ''): string => `/v1/documents?q=${encodeURIComponent(text)}${more}`;

  it('finds a text in a title, in a terminal name and in what a document says, whatever the capitals, with a line around the first match', async () => {
    const session = await make({ name: 'profiler' });
    const mine = sessionToken(ownerToken, session.id);
    await call(mine, 'POST', `/v1/sessions/${session.id}/documents`, { title: 'Plan for the Parser', text: 'Nothing of note.' });
    await call(mine, 'POST', `/v1/sessions/${session.id}/documents`, { title: 'Findings', text: `${'Before. '.repeat(40)}\nThe tokenizer\u0007 is called\ntwice for every row.\n${'After. '.repeat(40)}` });

    // In a title: the row, and no excerpt, since its text does not hold it.
    const byTitle = await asOwner('GET', q('parser'));
    expect(byTitle.status, JSON.stringify(byTitle.body)).toBe(200);
    expect(byTitle.body.items.map((d: DocumentListed) => [d.title, d.excerpt, d.notRead])).toEqual([['Plan for the Parser', undefined, undefined]]);
    expect(Object.keys(byTitle.body)).toEqual(['items', 'nextCursor']);

    // In the text: one line around it, with breaks and control characters as spaces, cut at both ends, and never the text itself.
    const byText = await asOwner('GET', q('TOKENIZER'));
    expect(byText.body.items).toHaveLength(1);
    const [found] = byText.body.items as (DocumentListed & { text?: string })[];
    expect(found?.title).toBe('Findings');
    expect(found?.text).toBeUndefined();
    expect(found?.excerpt).toContain('The tokenizer is called twice for every row.');
    expect(found?.excerpt).toMatch(/^….*…$/);
    expect(found?.excerpt).not.toMatch(/\p{Cc}/u);
    expect((found?.excerpt ?? '').length).toBeLessThanOrEqual(DOCUMENT_EXCERPT_MAX);

    // In the terminal's name: both of its documents, the newest first.
    expect((await asOwner('GET', q('profil'))).body.items.map((d: DocumentListed) => d.title)).toEqual(['Findings', 'Plan for the Parser']);
    // Nothing matches; and it is a plain comparison, not a pattern.
    expect((await asOwner('GET', q('no such words'))).body.items).toEqual([]);
    expect((await asOwner('GET', q('.*'))).body.items).toEqual([]);
    // The list without a search is as it was: no excerpt, nothing said of a search.
    const plain = await asOwner('GET', '/v1/documents');
    expect(plain.body.items).toHaveLength(2);
    expect(plain.body.items.every((d: DocumentListed) => d.excerpt === undefined)).toBe(true);
    // A search is paged like the list.
    const page = await asOwner('GET', q('profil', '&limit=1'));
    expect(page.body.items.map((d: DocumentListed) => d.title)).toEqual(['Findings']);
    expect((await asOwner('GET', q('profil', `&limit=1&cursor=${encodeURIComponent(page.body.nextCursor as string)}`))).body.items.map((d: DocumentListed) => d.title)).toEqual(['Plan for the Parser']);
  });

  it('refuses a search that is empty, too long or more than a line', async () => {
    for (const text of ['', '   ', 'x'.repeat(101), 'two\nlines']) expect((await asOwner('GET', q(text))).status, JSON.stringify(text).slice(0, 20)).toBe(400);
  });

  it('is the owner alone: no session and no token, whatever its scopes', async () => {
    const session = await make();
    const mine = sessionToken(ownerToken, session.id);
    await call(mine, 'POST', `/v1/sessions/${session.id}/documents`, { title: 'Findings', text: TEXT });
    const all = await makeToken('everything', ['read', 'canvases:write', 'sessions:write', 'notes:write', 'workflows:write', 'runs:write', 'terminal:read', 'terminal:input', 'messages:read', 'messages:write', 'tasks:write']);
    for (const secret of [mine, all]) {
      const refused = await call(secret, 'GET', q('parser'));
      expect(refused.status).toBe(403);
      expect(JSON.stringify(refused.body)).not.toContain('Findings');
    }
  });

  it('reads a bounded amount of text, the newest first, and says of each document it did not read that it did not', async () => {
    const session = await make({ name: 'writer' });
    const documents = new Documents(sessions);
    const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));
    await documents.add(session.id, { title: 'Older, with the needle in its title', text: `A needle. ${'x'.repeat(90)}` }, 'agent');
    await pause();
    await documents.add(session.id, { title: 'Old', text: `A needle. ${'x'.repeat(90)}` }, 'agent');
    await pause();
    await documents.add(session.id, { title: 'New', text: `A needle. ${'x'.repeat(90)}` }, 'agent');

    const whole = documents.search(null, 'needle');
    expect(whole.map((row) => [row.title, row.excerpt !== undefined, row.notRead])).toEqual([
      ['New', true, undefined],
      ['Old', true, undefined],
      ['Older, with the needle in its title', true, undefined],
    ]);
    // Room for the text of one document: the others are not read, and are listed as not read, whatever they are called.
    const cut = documents.search(null, 'needle', 150);
    expect(cut.map((row) => [row.title, row.excerpt !== undefined, row.notRead])).toEqual([
      ['New', true, undefined],
      ['Old', false, true],
      ['Older, with the needle in its title', false, true],
    ]);
    // So with nothing found in what was read, what was not read is still there to be seen.
    expect(documents.search(null, 'no such words', 150).map((row) => [row.title, row.notRead])).toEqual([
      ['Old', true],
      ['Older, with the needle in its title', true],
    ]);
    expect(documents.search(null, 'no such words')).toEqual([]);
    // Nothing of a search is kept: the list is as it was.
    expect(JSON.stringify(documents.list(null))).not.toContain('excerpt');
  });
});
