import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { workTotals, workWords, type ChangeEvent, type FoundPullRequest, type Session, type WorkDetail } from '@aubergine/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sessionToken } from './auth';
import { FileRunArchive } from './run-archive';
import type { RuntimeSession, SessionRuntime } from './runtime/runtime';
import { buildServer, cookieName } from './server';
import { Sessions } from './sessions';
import { SettingsFile } from './settings';
import { StateHub } from './state-hub';
import { JsonStore } from './store/json-store';
import { loadOrCreateToken } from './token';

/**
 * What a terminal changed, through the server, with a real Git on repositories the test makes. The terminals are
 * stand-ins: what matters here is the folder each says it is in. The tool that knows pull requests is a stand-in
 * that keeps what it was asked; no network is reached.
 */

let dir: string;
let ownerToken: string;
let app: FastifyInstance;
let hub: StateHub;
let sessions: Sessions;
let port: number;
let origin: string;
let events: ChangeEvent[] = [];
let live: RuntimeSession[] = [];
/** The pull request the stand-in tool knows for each branch, and what it was asked. */
let pullRequests = new Map<string, FoundPullRequest>();
let toolAsked: { folder: string; branch: string | undefined }[] = [];

const runtime = {
  check: async () => ({ status: 'ok', version: '3.4' }),
  list: async () => live,
  has: async () => true,
  kill: async (id: string) => void (live = live.filter((s) => s.id !== id)),
  foreground: async () => 'zsh',
  typeLine: async () => {},
  create: async (options: { id: string; cwd?: string }) => {
    const made = { id: options.id, cwd: options.cwd ?? null, command: null, activityAt: null };
    live.push(made);
    return made;
  },
  type: async () => {},
  press: async () => {},
  screen: async () => ({ text: '', columns: 80, rows: 24, cursor: { x: 0, y: 0 }, line: 0 }),
  lines: async () => ({ lines: [], more: false, lost: false }),
  search: async () => ({ hits: [], truncated: false }),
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
async function make(cwd: string): Promise<Session> {
  const made = await asOwner('POST', '/api/v1/sessions', { cwd });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body.session as Session;
}
async function changes(sessionId: string): Promise<WorkDetail> {
  const read = await asOwner('GET', `/v1/sessions/${sessionId}/changes`);
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  return read.body as WorkDetail;
}

/** Git, for making fixtures and for what an agent would do: with no configuration of anyone's. */
function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH ?? '', HOME: path.join(dir, 'fixture-home'), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 'Someone', GIT_AUTHOR_EMAIL: 'someone@example.invalid', GIT_COMMITTER_NAME: 'Someone', GIT_COMMITTER_EMAIL: 'someone@example.invalid' },
  }).trim();
}
async function put(root: string, file: string, content: string | Buffer): Promise<void> {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), content);
}
/** A repository with one commit on `main` and nothing lying about. */
async function repository(name = 'project'): Promise<string> {
  const root = path.join(await realpath(dir), name);
  await put(root, 'README.md', 'A project.\n');
  await put(root, 'src/retry.js', 'export const tries = 3;\nexport const wait = 100;\n');
  await put(root, 'src/old.js', 'export const old = true;\n');
  await put(root, '.gitignore', 'node_modules/\n');
  git(root, 'init', '--quiet', '--initial-branch=main');
  git(root, 'add', '-A');
  git(root, 'commit', '--quiet', '-m', 'First');
  return root;
}
const request = (number: number, state: FoundPullRequest['state'] = 'open'): FoundPullRequest => ({ url: `https://github.com/acme/project/pull/${number}`, number, title: `Change ${number}`, state, checks: null });

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'aubergine-work-'));
  ownerToken = await loadOrCreateToken(dir);
  await writeFile(path.join(dir, 'config.json'), JSON.stringify({ api: { rateLimitPerMinute: 100_000 } }));
  live = [];
  pullRequests = new Map();
  toolAsked = [];
  const store = new JsonStore(dir);
  hub = new StateHub(await store.load(), store);
  const settings = new SettingsFile(dir);
  sessions = new Sessions(hub, runtime, {});
  app = await buildServer({
    hub,
    sessions,
    runtime,
    settings: () => settings.reload(),
    token: ownerToken,
    devOrigin: null,
    webDist: path.join(dir, 'none'),
    runArchive: new FileRunArchive(dir),
    folderFacts: async () => ({ branch: null, repository: null, repositoryUrl: null }),
    pullRequests: {
      find: async (folder, branch) => {
        toolAsked.push({ folder, branch });
        const on = branch ?? git(folder, 'symbolic-ref', '--short', 'HEAD');
        return pullRequests.get(on) ?? null;
      },
    },
  });
  events = [];
  hub.subscribe((event) => events.push(event));
  await app.listen({ host: '127.0.0.1', port: 0 });
  port = (app.server.address() as AddressInfo).port;
  origin = `http://127.0.0.1:${port}`;
});
afterEach(async () => {
  await hub.flush();
  await app.close();
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

describe('what a terminal changed', () => {
  it('a terminal whose folder is in no repository has no place, and says so by having none', async () => {
    const plain = path.join(dir, 'plain');
    await mkdir(plain);
    const session = await make(plain);
    expect((await changes(session.id)).places).toEqual([]);
    expect(sessions.get(session.id).work).toEqual([]);
  });

  it('counts files and lines against the commit the terminal was first seen at, work in no commit included', async () => {
    const root = await repository();
    const start = git(root, 'rev-parse', 'HEAD');
    const session = await make(root);
    const first = await changes(session.id);
    expect(first.places).toHaveLength(1);
    expect(first.places[0]).toMatchObject({ current: true, files: [], place: { folder: root, branch: 'main', startCommit: start, pullRequest: null, gone: null, counts: { files: 0, added: 0, removed: 0, commits: 0, uncommitted: 0 } } });

    // One file changed and committed, one removed and not committed, one new that Git does not know, one that is not text, one ignored.
    await put(root, 'src/retry.js', 'export const tries = 5;\nexport const wait = 100;\nexport const again = true;\n');
    git(root, 'commit', '--quiet', '-am', 'More tries');
    await rm(path.join(root, 'src/old.js'));
    await put(root, 'src/new.js', 'one\ntwo\nthree\n');
    await put(root, 'picture.bin', Buffer.from([1, 0, 2, 0, 3]));
    await put(root, 'node_modules/dep/index.js', 'module.exports = 1;\n');

    const read = await changes(session.id);
    const [only] = read.places;
    expect(only?.files).toEqual([
      { path: 'picture.bin', state: 'added', committed: false, added: null, removed: null },
      { path: 'src/new.js', state: 'added', committed: false, added: 3, removed: 0 },
      { path: 'src/old.js', state: 'removed', committed: false, added: 0, removed: 1 },
      { path: 'src/retry.js', state: 'changed', committed: true, added: 2, removed: 1 },
    ]);
    expect(only?.place.counts).toMatchObject({ files: 4, added: 5, removed: 2, commits: 1, uncommitted: 3 });
    // The counts are state, and are told as one change; the names of files are in neither.
    const told = events.filter((event) => event.type === 'session.work');
    expect(told.at(-1)).toMatchObject({ sessionId: session.id, work: [{ counts: { files: 4, added: 5, removed: 2 } }] });
    expect(JSON.stringify(told)).not.toContain('retry.js');
    expect(JSON.stringify(hub.state)).not.toContain('retry.js');
    expect(workWords(sessions.get(session.id).work)).toBe('+5 −2 in 4 files · 3 not committed');
    // Reading again says the same and tells nothing.
    const before = told.length;
    await changes(session.id);
    expect(events.filter((event) => event.type === 'session.work')).toHaveLength(before);

    // A difference: only of a file that is listed, as text.
    const place = only?.place.id as string;
    const difference = await asOwner('GET', `/v1/sessions/${session.id}/changes/difference?place=${place}&file=${encodeURIComponent('src/retry.js')}`);
    expect(difference.status).toBe(200);
    expect(difference.body.text).toContain('-export const tries = 3;');
    expect(difference.body.text).toContain('+export const again = true;');
    const fresh = await asOwner('GET', `/v1/sessions/${session.id}/changes/difference?place=${place}&file=${encodeURIComponent('src/new.js')}`);
    expect(fresh.body.text).toContain('+three');
    expect((await asOwner('GET', `/v1/sessions/${session.id}/changes/difference?place=${place}&file=${encodeURIComponent('picture.bin')}`)).body.notDrawn).toBe('This file is not text.');
    for (const file of ['README.md', '../outside', '/etc/hostname', 'node_modules/dep/index.js', '--output=/tmp/x']) expect((await asOwner('GET', `/v1/sessions/${session.id}/changes/difference?place=${place}&file=${encodeURIComponent(file)}`)).status, file).toBe(404);
    expect((await asOwner('GET', `/v1/sessions/${session.id}/changes/difference?place=${session.id}&file=README.md`)).status).toBe(404);
  });

  it('reading changes nothing in the checkout: not a file, not the index, not what is checked out', async () => {
    const root = await repository();
    const session = await make(root);
    await put(root, 'README.md', 'A project.\nChanged, and in no commit.\n');
    await put(root, 'loose.txt', 'loose\n');
    const look = async (): Promise<string> => [git(root, 'status', '--porcelain=v2', '--branch'), git(root, 'rev-parse', 'HEAD'), git(root, 'for-each-ref'), (await readFile(path.join(root, '.git', 'index'))).toString('base64'), await readFile(path.join(root, 'README.md'), 'utf8')].join('\n');
    const before = await look();
    const read = await changes(session.id);
    const place = read.places[0]?.place.id as string;
    await asOwner('GET', `/v1/sessions/${session.id}/changes/difference?place=${place}&file=README.md`);
    await changes(session.id);
    expect(await look()).toBe(before);
    expect(git(root, 'stash', 'list')).toBe('');
    expect(git(root, 'symbolic-ref', '--short', 'HEAD')).toBe('main');
  });

  it('a terminal that moves from branch to branch has a place for each, and a pull request for each', async () => {
    const root = await repository();
    const start = git(root, 'rev-parse', 'HEAD');
    const session = await make(root);
    await changes(session.id);

    // The first branch: made from where the terminal started, one commit, a pull request.
    git(root, 'checkout', '--quiet', '-b', 'fix-retry');
    await put(root, 'src/retry.js', 'export const tries = 9;\nexport const wait = 100;\n');
    git(root, 'commit', '--quiet', '-am', 'Nine tries');
    pullRequests.set('fix-retry', request(11));
    const one = await changes(session.id);
    // `main` holds nothing of the terminal's and is not where it is: it is not kept.
    expect(one.places.map((entry) => [entry.place.branch, entry.current])).toEqual([['fix-retry', true]]);
    expect(one.places[0]?.place).toMatchObject({ startCommit: start, pullRequest: { number: 11 }, counts: { files: 1, added: 1, removed: 1, commits: 1, uncommitted: 0 } });

    // The second: back to main, another branch, another file, another pull request.
    git(root, 'checkout', '--quiet', 'main');
    git(root, 'checkout', '--quiet', '-b', 'add-notes');
    await put(root, 'NOTES.md', 'first\nsecond\n');
    git(root, 'add', '-A');
    git(root, 'commit', '--quiet', '-m', 'Notes');
    pullRequests.set('add-notes', request(12, 'draft'));
    toolAsked = [];
    const two = await changes(session.id);
    expect(two.places.map((entry) => [entry.place.branch, entry.current, entry.files.map((file) => file.path)])).toEqual([
      ['fix-retry', false, ['src/retry.js']],
      ['add-notes', true, ['NOTES.md']],
    ]);
    expect(two.places[1]?.place).toMatchObject({ startCommit: start, pullRequest: { number: 12, state: 'draft' }, counts: { files: 1, added: 2, removed: 0, commits: 1 } });
    // The first place was asked within the minute and is not asked again; the new one is asked by its folder alone.
    expect(toolAsked).toEqual([{ folder: root, branch: undefined }]);
    const work = sessions.get(session.id).work;
    expect(workTotals(work)).toMatchObject({ files: 2, added: 3, removed: 1, places: 2 });
    expect(workTotals(work).pullRequests.map((found) => found.number)).toEqual([11, 12]);
    expect(workWords(work)).toBe('+3 −1 in 2 files on 2 branches · 2 pull requests');

    // The difference of a branch that is not checked out is read from what the branch holds.
    const first = two.places[0]?.place.id as string;
    const difference = await asOwner('GET', `/v1/sessions/${session.id}/changes/difference?place=${first}&file=${encodeURIComponent('src/retry.js')}`);
    expect(difference.body.text).toContain('+export const tries = 9;');
    expect(git(root, 'symbolic-ref', '--short', 'HEAD')).toBe('add-notes');

    // A branch that is deleted keeps its last counts and says why they are not read again.
    git(root, 'branch', '--quiet', '-D', 'fix-retry');
    const three = await changes(session.id);
    expect(three.places[0]?.place).toMatchObject({ branch: 'fix-retry', gone: 'This branch is no longer in the repository.', counts: { files: 1 }, pullRequest: { number: 11 } });
  });

  it("another working tree is a place only when the agent's hook names it and it is of the same repository", async () => {
    const root = await repository();
    const start = git(root, 'rev-parse', 'HEAD');
    const other = await repository('elsewhere');
    await put(other, 'README.md', 'Changed elsewhere.\n');
    const tree = path.join(await realpath(dir), 'tree');
    git(root, 'worktree', 'add', '--quiet', '-b', 'side-work', tree);
    await put(tree, 'side.txt', 'a\nb\n');
    const session = await make(root);
    await changes(session.id);
    const own = sessionToken(ownerToken, session.id);

    // A folder of another repository, a folder in none and something that is no path: none of them is looked into.
    for (const folder of [other, dir, '/', path.join(dir, 'not-there')]) expect((await call(own, 'POST', `/v1/sessions/${session.id}/described/check`, { event: 'tool', folder })).status, folder).toBe(200);
    expect((await call(own, 'POST', `/v1/sessions/${session.id}/described/check`, { event: 'tool', folder: 'relative/path' })).status).toBe(400);
    expect((await changes(session.id)).places.map((entry) => entry.place.folder)).toEqual([root]);

    // The working tree of the same repository is.
    expect((await call(own, 'POST', `/v1/sessions/${session.id}/described/check`, { event: 'tool', folder: tree })).status).toBe(200);
    const read = await changes(session.id);
    expect(read.places.map((entry) => [entry.place.folder, entry.place.branch, entry.current])).toEqual([
      [root, 'main', true],
      [tree, 'side-work', true],
    ]);
    expect(read.places[1]).toMatchObject({ place: { startCommit: start, counts: { files: 1, added: 2, uncommitted: 1 } }, files: [{ path: 'side.txt', state: 'added', committed: false, added: 2, removed: 0 }] });

    // Another terminal's session token reaches neither the places nor a difference of this one.
    const stranger = await make(root);
    const theirs = sessionToken(ownerToken, stranger.id);
    expect((await call(theirs, 'GET', `/v1/sessions/${session.id}/changes`)).status).toBe(403);
    expect((await call(own, 'GET', `/v1/sessions/${session.id}/changes`)).status).toBe(200);
    expect((await call(own, 'GET', `/v1/sessions/${session.id}/changes/difference?place=${read.places[1]?.place.id}&file=side.txt`)).status).toBe(403);
    // And a session's reading never asks the owner's tool for a pull request.
    toolAsked = [];
    await call(own, 'GET', `/v1/sessions/${session.id}/changes`);
    expect(toolAsked).toEqual([]);
  });

  it('a working tree that is removed keeps what was last read of it', async () => {
    const root = await repository();
    const tree = path.join(await realpath(dir), 'tree');
    git(root, 'worktree', 'add', '--quiet', '-b', 'side-work', tree);
    const session = await make(tree);
    await changes(session.id);
    await put(tree, 'side.txt', 'a\n');
    git(tree, 'add', '-A');
    git(tree, 'commit', '--quiet', '-m', 'Side');
    expect((await changes(session.id)).places[0]?.place).toMatchObject({ folder: tree, branch: 'side-work', gone: null, counts: { files: 1, commits: 1 } });
    git(root, 'worktree', 'remove', '--force', tree);
    const read = await changes(session.id);
    expect(read.places[0]).toMatchObject({ current: false, files: [], place: { gone: 'Its folder is no longer there, or is no longer a checkout.', counts: { files: 1, commits: 1 } } });
  });
});
