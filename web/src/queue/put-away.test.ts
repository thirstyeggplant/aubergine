import { describe, expect, it } from 'vitest';
import type { AppState, Task } from '@aubergine/shared';
import { mergedTasks, terminalOnCanvas } from './put-away';

const ID = (n: number): string => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const session = (n: number, pullRequest: string | null) => ({ id: ID(n), name: `terminal ${n}`, found: pullRequest === null ? null : { pullRequest: { state: pullRequest } } });
const state = {
  sessions: [session(1, 'merged'), session(2, 'open'), session(3, null), session(4, 'merged')],
  canvases: [{ layout: { nodes: [{ sessionId: ID(1) }, { sessionId: ID(2) }] } }],
} as unknown as Pick<AppState, 'sessions' | 'canvases'>;
const task = (n: number, sessionId: string | null, taskState: Task['state'] = 'done'): Task => ({ id: ID(100 + n), sessionId, state: taskState, title: `Task ${n}` }) as unknown as Task;

describe('putting a finished task away with its terminal', () => {
  it('finds the terminal only while it is on a canvas', () => {
    expect(terminalOnCanvas(state, task(1, ID(1)))).toEqual({ id: ID(1), name: 'terminal 1' });
    // Parked already, gone, or never taken: there is nothing to park.
    expect(terminalOnCanvas(state, task(2, ID(4)))).toBeNull();
    expect(terminalOnCanvas(state, task(3, ID(99)))).toBeNull();
    expect(terminalOnCanvas(state, task(4, null))).toBeNull();
  });

  it('counts as merged only a done task whose terminal says so', () => {
    const tasks = [task(1, ID(1)), task(2, ID(2)), task(3, ID(3)), task(4, ID(4)), task(5, ID(1), 'failed'), task(6, null)];
    expect(mergedTasks(state, tasks).map((one) => one.title)).toEqual(['Task 1', 'Task 4']);
  });
});
