import { z } from 'zod';
import { PLAIN_LINE } from './workflows';

/*
 * A terminal's group. A group is only a name a terminal carries, at most one: terminals with the same name (within
 * a project) are one group, on whatever canvas they are. There is no group of its own anywhere in the state.
 */

export const GROUP_NAME_MAX = 40;

/** The name of a terminal's group: one line of plain text, trimmed, without control characters or characters that reverse text direction. */
export const GroupName = z
  .string()
  .trim()
  .min(1)
  .max(GROUP_NAME_MAX)
  .regex(PLAIN_LINE, 'A group’s name is one line of plain text, without control characters')
  .describe('The name of the group the terminal is in. Terminals with the same group name are one group, on whatever canvas they are.');

/** The names of the groups the given terminals are in, each once, in the order a person would sort them. */
export function groupsOf(sessions: readonly { group?: string | null }[]): string[] {
  const names = new Set<string>();
  for (const session of sessions) if (session.group) names.add(session.group);
  return [...names].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

/** The terminals in the group of exactly that name. */
export function membersOf<T extends { group?: string | null }>(sessions: readonly T[], group: string): T[] {
  return sessions.filter((session) => session.group === group);
}

/** The color chosen for a group, or null where none was: it is then worked out from the group's name. */
export function groupColorOf<C extends string>(sessions: readonly { group?: string | null; groupColor?: C | null }[], group: string): C | null {
  for (const session of sessions) if (session.group === group && session.groupColor) return session.groupColor;
  return null;
}

/** One terminal's group and that group's color, as they are to be after a change. */
export interface GroupChange<C extends string = string> {
  sessionId: string;
  group: string | null;
  color: C | null;
}

/**
 * What a change of a terminal's group or of its group's color comes to. The whole rule of a group's color:
 * every terminal of a group carries the same one, so a color that is sent is given to every terminal of the group;
 * a terminal that joins a group without one being sent takes the color that group has; one that leaves has none.
 * A color for a terminal in no group is refused. `sessions` are the terminals of the project, the changed one included.
 */
export function groupChange<C extends string>(
  sessions: readonly { id: string; group: string | null; groupColor: C | null }[],
  sessionId: string,
  change: { group?: string | null | undefined; groupColor?: C | null | undefined },
): { changes: GroupChange<C>[] } | { problem: string } {
  const session = sessions.find((s) => s.id === sessionId);
  if (!session) return { changes: [] };
  const group = change.group !== undefined ? change.group : session.group;
  if (group === null) {
    if (change.groupColor) return { problem: 'This terminal is in no group, so there is no group to give a color: send `group` too.' };
    return { changes: session.group === null && session.groupColor === null ? [] : [{ sessionId, group: null, color: null }] };
  }
  const others = sessions.filter((s) => s.id !== sessionId && s.group === group);
  const color = change.groupColor !== undefined ? change.groupColor : group === session.group ? session.groupColor : groupColorOf(others, group);
  const changes: GroupChange<C>[] = [];
  if (session.group !== group || session.groupColor !== color) changes.push({ sessionId, group, color });
  for (const other of others) if (other.groupColor !== color) changes.push({ sessionId: other.id, group, color });
  return { changes };
}
