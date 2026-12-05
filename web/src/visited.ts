/**
 * The terminals this page went to, in the order it went to them, so that it can go back and forward as an editor
 * does between the places that were looked at. Memory of this page only: nothing is stored, and nothing is asked
 * of a server. Pure functions; `commands.ts` keeps the one list and tells it where the page is.
 */

export interface Visited {
  /** Session IDs, the oldest first. No ID stands twice in a row. */
  readonly ids: readonly string[];
  /** Which of them the page is at; -1 while there is none. */
  readonly at: number;
}

/** How many are remembered. */
export const VISITED_MAX = 50;

export const NOTHING_VISITED: Visited = { ids: [], at: -1 };

/** The page went to a terminal. Where it already is changes nothing; anything that was ahead is dropped, as in a browser. */
export function visit(visited: Visited, id: string): Visited {
  if (visited.ids[visited.at] === id) return visited;
  const ids = [...visited.ids.slice(0, visited.at + 1), id].slice(-VISITED_MAX);
  return { ids, at: ids.length - 1 };
}

/**
 * One step back (`by` -1) or forward (`by` 1), passing over terminals that are no longer there (`there`) and over
 * the one the page is at. Null where there is nothing that way.
 */
export function stepVisited(visited: Visited, by: 1 | -1, there: (id: string) => boolean): { visited: Visited; id: string } | null {
  const now = visited.ids[visited.at];
  for (let at = visited.at + by; at >= 0 && at < visited.ids.length; at += by) {
    const id = visited.ids[at];
    if (id !== undefined && id !== now && there(id)) return { visited: { ids: visited.ids, at }, id };
  }
  return null;
}
