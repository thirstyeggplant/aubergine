import type { Task } from './tasks';
import type { ArchivedRun } from './workflows';

/**
 * How work went through, in a few numbers: how many tasks were done, how long one took, how long runs waited for a
 * person, and how often a person sent one back. One pure function of tasks that are over and of runs, so the page
 * and the command say the same. Counts and times only: nothing a task or a run said is in it.
 *
 * It says only what it was given. Whoever asks gives the tasks and runs it has read (the newest of the archive, a
 * page of each), and `window` says how far back those reach in days, so that "this week" is never said of less.
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const NUMBERS_DAYS = 7;

export interface StepSentBack {
  /** The step a person was asked to decide, by its name as it was. */
  name: string;
  /** How often a person decided there. */
  decisions: number;
  /** How many of those sent the run back. */
  sentBack: number;
}

export interface LineNumbers {
  /** Tasks done since the start of the day `dayStart` names. */
  doneToday: number;
  /** Tasks done in the last `NUMBERS_DAYS` days, today included. */
  doneThisWeek: number;
  failedThisWeek: number;
  /** The median, in minutes, from when a task was added to when it was done, over those of the week. Null with none. */
  taskMinutes: number | null;
  /** The median, in minutes, a run stood at a step until a person approved it, over the runs given. Null with none. */
  waitedForPersonMinutes: number | null;
  decisions: number;
  sentBack: number;
  /** The steps where a person sent a run back, the most first. */
  steps: StepSentBack[];
}

/** The middle of some numbers; the mean of the two in the middle where there are as many on each side. Null of none. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

const time = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const at = Date.parse(iso);
  return Number.isNaN(at) ? null : at;
};

/**
 * The numbers. `tasks`: tasks that are over (a task given twice, by its ID, counts once). `runs`: runs, live or over.
 * `now` and `dayStart` (when today began, where the owner is) are given, so nothing here reads a clock or a zone.
 */
export function lineNumbers(input: { tasks: readonly Task[]; runs: readonly Pick<ArchivedRun, 'run' | 'elements'>[]; now: number; dayStart: number }): LineNumbers {
  const { now, dayStart } = input;
  const weekStart = dayStart - (NUMBERS_DAYS - 1) * DAY;
  const seen = new Set<string>();
  const tasks = input.tasks.filter((task) => (seen.has(task.id) ? false : (seen.add(task.id), true)));
  const endedIn = (task: Task, from: number): boolean => {
    const at = time(task.endedAt);
    return at !== null && at >= from && at <= now;
  };
  const done = tasks.filter((task) => task.state === 'done');
  const week = done.filter((task) => endedIn(task, weekStart));
  const took = week.flatMap((task) => {
    const from = time(task.createdAt);
    const to = time(task.endedAt);
    return from !== null && to !== null && to >= from ? [(to - from) / MINUTE] : [];
  });

  const waited: number[] = [];
  const steps = new Map<string, StepSentBack>();
  let decisions = 0;
  let sentBack = 0;
  const runsSeen = new Set<string>();
  for (const { run, elements } of input.runs) {
    if (runsSeen.has(run.id)) continue;
    runsSeen.add(run.id);
    for (const decision of run.history) {
      decisions += 1;
      const name = elements.find((element) => element.id === decision.elementId)?.name ?? decision.elementId;
      const step = steps.get(name) ?? { name, decisions: 0, sentBack: 0 };
      step.decisions += 1;
      if (decision.type === 'sent-back') {
        sentBack += 1;
        step.sentBack += 1;
      }
      steps.set(name, step);
    }
    // How long it stood at a step a person approved: from when the step began (the last time) to the approval.
    const approved = new Set(run.history.filter((decision) => decision.type === 'approved').map((decision) => decision.elementId));
    for (const element of run.elements) {
      if (!approved.has(element.elementId) || element.state !== 'done') continue;
      const from = time(element.startedAt);
      const to = time(element.finishedAt);
      if (from !== null && to !== null && to >= from) waited.push((to - from) / MINUTE);
    }
  }

  return {
    doneToday: done.filter((task) => endedIn(task, dayStart)).length,
    doneThisWeek: week.length,
    failedThisWeek: tasks.filter((task) => task.state === 'failed' && endedIn(task, weekStart)).length,
    taskMinutes: median(took),
    waitedForPersonMinutes: median(waited),
    decisions,
    sentBack,
    steps: [...steps.values()].filter((step) => step.sentBack > 0).sort((a, b) => b.sentBack - a.sentBack || a.name.localeCompare(b.name)),
  };
}

/** Minutes as a person says them: `under a minute`, `42 min`, `3 h 10 min`, `2 days`. */
export function spanWords(minutes: number): string {
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  if (minutes < 48 * 60) {
    const hours = Math.floor(minutes / 60);
    const rest = Math.round(minutes - hours * 60);
    return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
  }
  return `${Math.round(minutes / (24 * 60))} days`;
}

/** Whether there is anything to say: with nothing done, failed or decided, the numbers are left out. */
export const hasNumbers = (numbers: LineNumbers): boolean => numbers.doneThisWeek + numbers.failedThisWeek + numbers.decisions > 0;

/** The numbers as short pieces, in the order they are said. A piece that has nothing to say is left out. */
export function numbersWords(numbers: LineNumbers): string[] {
  const tasks = (count: number): string => (count === 1 ? '1 task' : `${count} tasks`);
  return [
    `${tasks(numbers.doneToday)} done today`,
    `${numbers.doneThisWeek} in the last ${NUMBERS_DAYS} days`,
    ...(numbers.failedThisWeek > 0 ? [`${numbers.failedThisWeek} failed`] : []),
    ...(numbers.taskMinutes !== null ? [`a task takes ${spanWords(numbers.taskMinutes)} from added to done`] : []),
    ...(numbers.waitedForPersonMinutes !== null ? [`a run waits ${spanWords(numbers.waitedForPersonMinutes)} for you`] : []),
    ...(numbers.decisions > 0 ? [`sent back ${numbers.sentBack} of ${numbers.decisions} times you decided`] : []),
  ];
}

/** The numbers for a terminal: the pieces, then the steps where runs were sent back. */
export function numbersText(numbers: LineNumbers): string {
  if (!hasNumbers(numbers)) return 'Nothing was done, failed or decided in what is on record yet.';
  return [numbersWords(numbers).join(' · '), ...numbers.steps.map((step) => `  sent back at “${step.name}”: ${step.sentBack} of ${step.decisions}`)].join('\n');
}
