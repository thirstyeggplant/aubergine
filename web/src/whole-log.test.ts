import { describe, expect, it } from 'vitest';
import type { NoteEntry } from '@aubergine/shared';
import { whoWords } from './note-log';
import { wholeLog } from './whole-log';

const entry = (id: string, at: string, kind: NoteEntry['kind'] = 'note', author: NoteEntry['author'] = 'agent'): NoteEntry => ({ id, at, author, kind, text: `entry ${id}` });

const sessions = [
  { id: 's1', name: 'api', noteLog: [entry('a', '2026-03-01T10:00:00.000Z'), entry('c', '2026-03-02T09:00:00.000Z', 'decision')] },
  { id: 's2', name: 'web', noteLog: [entry('b', '2026-03-01T12:00:00.000Z', 'prompt', 'user'), entry('d', '2026-03-02T09:00:00.000Z', 'decision', 'user')] },
  { id: 's3', name: 'quiet', noteLog: [] },
];

describe('the logs of several terminals as one', () => {
  it('has every entry with its terminal, the newest first', () => {
    const { lines, older } = wholeLog(sessions, 'all');
    expect(lines.map((line) => `${line.sessionName}:${line.entry.id}`)).toEqual(['web:d', 'api:c', 'web:b', 'api:a']);
    expect(older).toBe(0);
  });

  it('has the decisions alone when asked', () => {
    expect(wholeLog(sessions, 'decisions').lines.map((line) => line.entry.id)).toEqual(['d', 'c']);
  });

  it('keeps the newest and says how many older ones were left out', () => {
    const { lines, older } = wholeLog(sessions, 'all', 3);
    expect(lines.map((line) => line.entry.id)).toEqual(['d', 'c', 'b']);
    expect(older).toBe(1);
  });

  it('leaves the terminals as they were', () => {
    const before = JSON.stringify(sessions);
    wholeLog(sessions, 'all');
    expect(JSON.stringify(sessions)).toBe(before);
  });
});

describe('who an entry is by', () => {
  it('says a decision is one, and by whom', () => {
    expect(whoWords({ author: 'agent', kind: 'decision' })).toBe('agent decided');
    expect(whoWords({ author: 'user', kind: 'decision' })).toBe('you decided');
    expect(whoWords({ author: 'user', kind: 'prompt' })).toBe('you asked');
    expect(whoWords({ author: 'agent', kind: 'note' })).toBe('agent');
    expect(whoWords({ author: 'user', kind: 'event' })).toBe('you');
  });
});
