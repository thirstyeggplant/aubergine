import { describe, expect, it } from 'vitest';
import { hasNumbers, lineNumbers, median, spanWords, numbersText, numbersWords } from './line-numbers';
import { Task } from './tasks';
import { Run, type ArchivedRun } from './workflows';

const ID = (n: number): string => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
/** A time on 2026-05-08 (the day the numbers are asked), or so many days before it. */
const at = (hour: number, minute = 0, daysAgo = 0): string => new Date(Date.UTC(2026, 4, 8 - daysAgo, hour, minute)).toISOString();
const NOW = Date.parse(at(18));
const DAY_START = Date.parse(at(0));

const task = (n: number, state: 'done' | 'failed', created: string, ended: string): Task => Task.parse({ id: ID(n), projectId: ID(900), title: `Task ${n}`, addedBy: { kind: 'person' }, order: n, state, createdAt: created, updatedAt: ended, endedAt: ended });
const decision = (type: 'approved' | 'sent-back', elementId: string, when: string) => ({ type, elementId, toElementId: type === 'sent-back' ? 'build' : null, comment: '', by: { kind: 'person' as const }, at: when });
const run = (n: number, history: ReturnType<typeof decision>[], look: { startedAt: string; finishedAt: string } | null): Pick<ArchivedRun, 'run' | 'elements'> => ({
  run: Run.parse({
    id: ID(500 + n),
    workflowId: ID(700),
    workflowVersion: 1,
    inputs: {},
    status: 'finished',
    elements: [
      { elementId: 'build', state: 'done' },
      { elementId: 'look', state: look ? 'done' : 'pending', ...(look ?? {}) },
    ],
    history,
    startedBy: { kind: 'person' },
    createdAt: at(8),
    updatedAt: at(9),
  }),
  elements: [
    { id: 'build', name: 'Build', produces: 'note' },
    { id: 'look', name: 'Your look', produces: 'note' },
  ],
});

describe('how work went through, in numbers', () => {
  it('counts what was done today and in the week, and says how long a task took in the middle', () => {
    const tasks = [
      task(1, 'done', at(9), at(9, 30)), // 30 minutes, today
      task(2, 'done', at(10), at(11, 30)), // 90 minutes, today
      task(3, 'done', at(8, 0, 2), at(9, 0, 2)), // 60 minutes, two days ago
      task(4, 'failed', at(8, 0, 1), at(8, 5, 1)),
      task(5, 'done', at(8, 0, 9), at(9, 0, 9)), // before the week
      task(1, 'done', at(9), at(9, 30)), // given twice: once
    ];
    const numbers = lineNumbers({ tasks, runs: [], now: NOW, dayStart: DAY_START });
    expect(numbers).toMatchObject({ doneToday: 2, doneThisWeek: 3, failedThisWeek: 1, taskMinutes: 60, waitedForPersonMinutes: null, decisions: 0, sentBack: 0, steps: [] });
    expect(numbersWords(numbers)).toEqual(['2 tasks done today', '3 in the last 7 days', '1 failed', 'a task takes 1 h from added to done']);
  });

  it('says how long runs waited for a person and where they were sent back, by the step\'s name', () => {
    const runs = [
      // Sent back once, then approved after 20 minutes at the step.
      run(1, [decision('sent-back', 'look', at(9)), decision('approved', 'look', at(10, 20))], { startedAt: at(10), finishedAt: at(10, 20) }),
      // Approved after 40 minutes.
      run(2, [decision('approved', 'look', at(12, 40))], { startedAt: at(12), finishedAt: at(12, 40) }),
      // Sent back and not decided again: it counts as a decision, and no waiting is known.
      run(3, [decision('sent-back', 'look', at(13))], null),
    ];
    const numbers = lineNumbers({ tasks: [], runs: [...runs, runs[0]!], now: NOW, dayStart: DAY_START });
    expect(numbers).toMatchObject({ waitedForPersonMinutes: 30, decisions: 4, sentBack: 2, steps: [{ name: 'Your look', decisions: 4, sentBack: 2 }] });
    expect(numbersText(numbers)).toBe('0 tasks done today · 0 in the last 7 days · a run waits 30 min for you · sent back 2 of 4 times you decided\n  sent back at “Your look”: 2 of 4');
  });

  it('says nothing of nothing', () => {
    const none = lineNumbers({ tasks: [], runs: [], now: NOW, dayStart: DAY_START });
    expect(hasNumbers(none)).toBe(false);
    expect(numbersText(none)).toBe('Nothing was done, failed or decided in what is on record yet.');
  });

  it('says a time as a person would', () => {
    expect([0.4, 1, 42.4, 60, 190, 47 * 60, 49 * 60, 5 * 24 * 60].map(spanWords)).toEqual(['under a minute', '1 min', '42 min', '1 h', '3 h 10 min', '47 h', '2 days', '5 days']);
    expect([median([]), median([5]), median([1, 9]), median([9, 1, 5])]).toEqual([null, 5, 5, 5]);
  });
});
