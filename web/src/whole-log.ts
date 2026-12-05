import type { NoteEntry } from '@aubergine/shared';

/**
 * The logs of several terminals as one: every entry with the terminal it is of, the newest first.
 * Pure: the same terminals give the same lines. It reads what the page already has and keeps nothing.
 */

export interface LogLine {
  sessionId: string;
  sessionName: string;
  entry: NoteEntry;
}

/** How many lines are drawn at most: the newest. */
export const WHOLE_LOG_MAX = 200;

export type LogChoice = 'all' | 'decisions';

export interface WholeLog {
  /** The newest first, at most `max`. */
  lines: LogLine[];
  /** How many older ones were left out. */
  older: number;
}

export function wholeLog(sessions: readonly { id: string; name: string; noteLog: readonly NoteEntry[] }[], choice: LogChoice, max: number = WHOLE_LOG_MAX): WholeLog {
  const lines: LogLine[] = [];
  for (const session of sessions) {
    for (const entry of session.noteLog) {
      if (choice === 'decisions' && entry.kind !== 'decision') continue;
      lines.push({ sessionId: session.id, sessionName: session.name, entry });
    }
  }
  // Times are ISO, so they sort as text; two of one moment by their IDs, which are in the order they were made.
  lines.sort((a, b) => (a.entry.at < b.entry.at ? 1 : a.entry.at > b.entry.at ? -1 : a.entry.id < b.entry.id ? 1 : a.entry.id > b.entry.id ? -1 : 0));
  return { lines: lines.slice(0, max), older: Math.max(0, lines.length - max) };
}
