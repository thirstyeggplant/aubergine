import type { AppState, Task } from '@aubergine/shared';
import { api } from '../api';

/**
 * Putting a finished task away together with the terminal that did it: the terminal is parked (its shell is not
 * ended, and it can be put back on a canvas), and the task goes to the record of what is over. Two calls the owner
 * could make one after the other; nothing here decides anything about a working copy, which stays in the list of
 * working copies until the owner ends it there.
 */

/** The terminal of a task, while it is still on a canvas. */
export function terminalOnCanvas(state: Pick<AppState, 'sessions' | 'canvases'>, task: Pick<Task, 'sessionId'>): { id: string; name: string } | null {
  if (task.sessionId === null) return null;
  const session = state.sessions.find((one) => one.id === task.sessionId);
  if (!session || !state.canvases.some((canvas) => canvas.layout.nodes.some((node) => node.sessionId === session.id))) return null;
  return { id: session.id, name: session.name };
}

/** The done tasks whose terminal says its pull request is merged, as last asked. */
export function mergedTasks(state: Pick<AppState, 'sessions'>, tasks: readonly Task[]): Task[] {
  return tasks.filter((task) => task.state === 'done' && task.sessionId !== null && state.sessions.find((one) => one.id === task.sessionId)?.found?.pullRequest?.state === 'merged');
}

/** Parks the task's terminal where it is on a canvas, then puts the task away. Says what was done. */
export async function putAway(state: Pick<AppState, 'sessions' | 'canvases'>, task: Task): Promise<string> {
  const terminal = terminalOnCanvas(state, task);
  if (terminal) await api.parkSession(terminal.id);
  await api.taskDo(task.id, 'clear');
  return terminal ? `Put away “${task.title}”, and parked “${terminal.name}”. Its shell still runs: it is among the parked terminals.` : `Put away “${task.title}”.`;
}
