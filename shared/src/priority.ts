import { z } from 'zod';

/*
 * Pinned terminals and the priority list. Both are something a terminal carries, as its tags and its group are:
 * `pinned` keeps it first in the list of terminals, and `rank` is its place on the priority list of its project,
 * the list the owner keeps of what to look at first. There is no list of its own anywhere in the state.
 */

/** At most this many terminals of a project are on its priority list. */
export const RANKED_MAX = 100;

/** A terminal's place on the priority list of its project: 1 is first. */
export const Rank = z
  .number()
  .int()
  .min(1)
  .max(RANKED_MAX)
  .describe('The place of the terminal on the priority list of its project: 1 is first. The places of a list are 1, 2, 3 and so on with none left out.');
export type Rank = z.infer<typeof Rank>;

interface Ranked {
  id: string;
  rank?: number | null;
}

/** The terminals that are on the priority list, first first. Two with one place (after a canvas changed project) stand in the order of their IDs. */
export function rankedOf<T extends Ranked>(sessions: readonly T[]): T[] {
  return sessions.filter((session) => typeof session.rank === 'number').sort((a, b) => (a.rank as number) - (b.rank as number) || a.id.localeCompare(b.id));
}

/** A terminal's place on the list as a person counts it (1 is first), or null where it is not on it. */
export function placeOf(sessions: readonly Ranked[], sessionId: string): number | null {
  const index = rankedOf(sessions).findIndex((session) => session.id === sessionId);
  return index < 0 ? null : index + 1;
}

/** One terminal's place on the list, as it is to be after a change. */
export interface RankChange {
  sessionId: string;
  rank: number | null;
}

/**
 * What a change of a terminal's place comes to. The whole rule of the priority list: the places are 1, 2, 3 and so
 * on with none left out, so putting a terminal at a place moves the ones from there on down by one, and taking one
 * off (null) closes the gap. A place beyond the end is the end. A terminal that is not on a full list is refused.
 * `sessions` are the terminals of the project, the changed one included.
 */
export function rankChange(sessions: readonly { id: string; rank: number | null }[], sessionId: string, rank: number | null): { changes: RankChange[] } | { problem: string } {
  const session = sessions.find((s) => s.id === sessionId);
  if (!session) return { changes: [] };
  const others = rankedOf(sessions).filter((s) => s.id !== sessionId);
  if (rank !== null && session.rank === null && others.length >= RANKED_MAX) return { problem: `The priority list holds ${RANKED_MAX} terminals at most: take one off first.` };
  const order = others.map((s) => s.id);
  if (rank !== null) order.splice(Math.min(Math.max(rank, 1), order.length + 1) - 1, 0, sessionId);
  const now = new Map(sessions.map((s) => [s.id, s.rank]));
  const changes: RankChange[] = [];
  order.forEach((id, index) => {
    if (now.get(id) !== index + 1) changes.push({ sessionId: id, rank: index + 1 });
  });
  if (rank === null && session.rank !== null) changes.push({ sessionId, rank: null });
  return { changes };
}
