import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AGENT_NOT_BEGUN, type ChangeEvent } from '@aubergine/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RuntimeSession, SessionRuntime } from './runtime/runtime';
import { Sessions } from './sessions';
import { StateHub } from './state-hub';
import { JsonStore } from './store/json-store';

/**
 * An agent that was started and never made its first report: its terminal says that it waits, once, in fixed
 * words. The runtime is a stand-in that says which program is in front; nothing a terminal shows is read.
 */

let dir: string;
let hub: StateHub;
let sessions: Sessions;
let live: RuntimeSession[] = [];
let front = 'zsh';
let screensRead = 0;
let events: ChangeEvent[] = [];

const runtime = {
  check: async () => ({ status: 'ok', version: '3.4' }),
  list: async () => live,
  has: async () => true,
  kill: async (id: string) => void (live = live.filter((s) => s.id !== id)),
  foreground: async () => front,
  typeLine: async () => {},
  create: async (options: { id: string; cwd?: string }) => {
    const made = { id: options.id, cwd: options.cwd ?? null, command: null, activityAt: null };
    live.push(made);
    return made;
  },
  screen: async () => {
    screensRead += 1;
    return { text: '', columns: 80, rows: 24, cursor: { x: 0, y: 0 }, line: 0 };
  },
  lines: async () => {
    screensRead += 1;
    return { lines: [], more: false, lost: false };
  },
  snapshot: async () => {
    screensRead += 1;
    return '';
  },
} as unknown as SessionRuntime;

async function start(within: number): Promise<void> {
  const store = new JsonStore(dir);
  hub = new StateHub(await store.load(), store);
  sessions = new Sessions(hub, runtime, { agentLaunchLine: async () => 'the-agent', agentBeginsWithinMs: within });
  await sessions.reconcile();
  hub.subscribe((event) => void events.push(event));
}
const attentions = (): ChangeEvent[] => events.filter((event) => event.type === 'session.attention');

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'aubergine-not-begun-'));
  live = [];
  front = 'zsh';
  screensRead = 0;
  events = [];
});
afterEach(async () => {
  await sessions.refresh();
  await rm(dir, { recursive: true, force: true });
});

describe('an agent that was started and has not begun', () => {
  it('says that its terminal waits, once, in fixed words, and reads nothing the terminal shows', async () => {
    await start(0);
    const { session } = await sessions.create({ agent: 'claude-code', cwd: dir });
    // The shell is still in front: the agent is not started yet, and nothing is said.
    await sessions.refresh();
    expect(sessions.get(session.id).attention.state).toBe('none');
    // The agent is in front and has made no report.
    front = 'the-agent';
    await sessions.refresh();
    expect(sessions.get(session.id).attention).toMatchObject({ state: 'waiting', message: AGENT_NOT_BEGUN });
    await sessions.refresh();
    expect(attentions()).toHaveLength(1);
    // The owner looked at it: it is not said a second time for the same start.
    sessions.seen(session.id);
    await sessions.refresh();
    expect(sessions.get(session.id).attention.state).toBe('none');
    expect(screensRead).toBe(0);
  });

  it('takes it back when the agent makes its first report', async () => {
    await start(0);
    const { session } = await sessions.create({ agent: 'claude-code', cwd: dir });
    front = 'the-agent';
    await sessions.refresh();
    expect(sessions.get(session.id).attention.state).toBe('waiting');
    await sessions.reportAgent(session.id, { kind: 'claude-code', conversationId: null });
    expect(sessions.get(session.id).attention.state).toBe('none');
    await sessions.refresh();
    expect(sessions.get(session.id).attention.state).toBe('none');
  });

  it('takes it back when the agent is no longer in front, and leaves alone what the agent itself said', async () => {
    await start(0);
    const { session } = await sessions.create({ agent: 'claude-code', cwd: dir });
    front = 'the-agent';
    await sessions.refresh();
    front = 'zsh';
    await sessions.refresh();
    expect(sessions.get(session.id).attention.state).toBe('none');
    // Something else waits by then: not ours to take back.
    const other = (await sessions.create({ agent: 'claude-code', cwd: dir })).session;
    front = 'the-agent';
    await sessions.refresh();
    sessions.setAttention(other.id, 'waiting', 'Which branch?');
    front = 'zsh';
    await sessions.refresh();
    expect(sessions.get(other.id).attention).toMatchObject({ state: 'waiting', message: 'Which branch?' });
  });

  it('says nothing within the time an agent is given to begin, nor of a plain shell or an agent that reported', async () => {
    await start(60_000);
    const agent = (await sessions.create({ agent: 'claude-code', cwd: dir })).session;
    const shell = (await sessions.create({ cwd: dir })).session;
    front = 'the-agent';
    await sessions.refresh();
    await sessions.refresh();
    expect(sessions.get(agent.id).attention.state).toBe('none');
    expect(sessions.get(shell.id).attention.state).toBe('none');
    expect(attentions()).toHaveLength(0);
  });
});
