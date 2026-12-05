import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AGENT_ABSENT_WORDS, AGENT_SILENT_WORDS, AGENT_START_GRACE_MS, agentNotBegun, forYou, saysAgentNotBegun, type ChangeEvent } from '@aubergine/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RuntimeSession, SessionRuntime } from './runtime/runtime';
import { Sessions } from './sessions';
import { StateHub } from './state-hub';
import { JsonStore } from './store/json-store';

/**
 * An agent that was started in a new terminal and never reports: the owner is told once, as a terminal that waits.
 * No tmux and no agent is started: the runtime is a stand-in that says which program is in front.
 */

let dir: string;
let hub: StateHub;
let sessions: Sessions;
let live: RuntimeSession[] = [];
let front: string | null = 'the-agent';
let grace = 0;
let events: ChangeEvent[] = [];

const runtime = {
  check: async () => ({ status: 'ok', version: '3.4' }),
  list: async () => live.map((s) => ({ ...s, command: front })),
  has: async () => true,
  kill: async (id: string) => void (live = live.filter((s) => s.id !== id)),
  foreground: async () => front,
  typeLine: async () => {},
  create: async (options: { id: string; cwd?: string }) => {
    const made = { id: options.id, cwd: options.cwd ?? null, command: null, activityAt: null };
    live.push(made);
    return made;
  },
} as unknown as SessionRuntime;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'aubergine-not-begun-'));
  live = [];
  front = 'the-agent';
  grace = 0;
  events = [];
  const store = new JsonStore(dir);
  hub = new StateHub(await store.load(), store);
  hub.subscribe((event) => events.push(event));
  sessions = new Sessions(hub, runtime, { agentLaunchLine: async () => 'the-agent', agentStartGraceMs: () => grace });
});

afterEach(async () => {
  await sessions.refresh();
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const attentions = () => events.filter((event) => event.type === 'session.attention');

describe('what is said of an agent that has not reported', () => {
  it('is nothing within the time it is given, and nothing while what is in front is not known', () => {
    expect(agentNotBegun(0, AGENT_START_GRACE_MS - 1, 'claude')).toBeNull();
    expect(agentNotBegun(0, AGENT_START_GRACE_MS, null)).toBeNull();
  });

  it('is that it may be asking something while a program is in front, and that it is not running at a shell', () => {
    expect(agentNotBegun(0, AGENT_START_GRACE_MS, 'claude')).toBe(AGENT_SILENT_WORDS);
    expect(agentNotBegun(0, AGENT_START_GRACE_MS, 'node')).toBe(AGENT_SILENT_WORDS);
    expect(agentNotBegun(0, AGENT_START_GRACE_MS, 'zsh')).toBe(AGENT_ABSENT_WORDS);
    expect(agentNotBegun(0, AGENT_START_GRACE_MS, '-bash')).toBe(AGENT_ABSENT_WORDS);
    expect(saysAgentNotBegun(AGENT_SILENT_WORDS)).toBe(true);
    expect(saysAgentNotBegun('Which file?')).toBe(false);
    expect(saysAgentNotBegun(null)).toBe(false);
  });
});

describe('a terminal whose agent was started', () => {
  it('waits for the owner once its agent has not reported in time, and is on the owner\'s list', async () => {
    const { session } = await sessions.create({ agent: 'claude-code' });
    await sessions.refresh();
    const now = sessions.get(session.id);
    expect(now.attention.state).toBe('waiting');
    expect(now.attention.message).toBe(AGENT_SILENT_WORDS);
    const list = forYou(hub.state, Date.now(), []);
    expect(list.items.filter((item) => item.sessionId === session.id).map((item) => [item.kind, item.what, item.waits])).toEqual([['question', AGENT_SILENT_WORDS, true]]);
    expect(list.waiting).toBe(1);
  });

  it('is said once: not again on a later look, and not again after the owner has seen it', async () => {
    const { session } = await sessions.create({ agent: 'claude-code' });
    await sessions.refresh();
    await sessions.refresh();
    expect(attentions()).toHaveLength(1);
    sessions.setAttention(session.id, 'none');
    await sessions.refresh();
    expect(sessions.get(session.id).attention.state).toBe('none');
  });

  it('is not said within the time an agent is given', async () => {
    grace = 60_000;
    const { session } = await sessions.create({ agent: 'claude-code' });
    await sessions.refresh();
    expect(sessions.get(session.id).attention.state).toBe('none');
    expect(attentions()).toHaveLength(0);
  });

  it('says that the agent is not running where a shell is in front again', async () => {
    const { session } = await sessions.create({ agent: 'claude-code' });
    front = 'zsh';
    await sessions.refresh();
    expect(sessions.get(session.id).attention.message).toBe(AGENT_ABSENT_WORDS);
  });

  it('is taken back when the agent reports after all', async () => {
    const { session } = await sessions.create({ agent: 'claude-code' });
    await sessions.refresh();
    expect(sessions.get(session.id).attention.state).toBe('waiting');
    await sessions.reportAgent(session.id, { kind: 'claude-code', conversationId: null });
    expect(sessions.get(session.id).attention.state).toBe('none');
  });

  it('is never said of an agent that reported in time', async () => {
    grace = 60_000;
    const { session } = await sessions.create({ agent: 'claude-code' });
    await sessions.reportAgent(session.id, { kind: 'claude-code', conversationId: null });
    grace = 0;
    await sessions.refresh();
    expect(sessions.get(session.id).attention.state).toBe('none');
  });

  it('does not say it over a question the terminal already asks, nor take such a question back', async () => {
    const { session } = await sessions.create({ agent: 'claude-code' });
    sessions.setAttention(session.id, 'waiting', 'Which file?');
    await sessions.refresh();
    expect(sessions.get(session.id).attention.message).toBe('Which file?');
    await sessions.reportAgent(session.id, { kind: 'claude-code', conversationId: null });
    expect(sessions.get(session.id).attention.message).toBe('Which file?');
  });

  it('says nothing of a plain shell', async () => {
    const { session } = await sessions.create({});
    await sessions.refresh();
    expect(sessions.get(session.id).attention.state).toBe('none');
  });
});
