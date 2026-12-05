import { placeOf, rankedOf } from '@aubergine/shared';
import { api, isSuperseded } from './api';
import { useApp } from './store';

/**
 * Pinning, and the priority list. Each of these is the ordinary change of a terminal or a canvas: the server keeps
 * the places of a list without gaps, so one request moves whatever has to move.
 */

const said = (what: string) => (error: unknown) => {
  if (!isSuperseded(error)) useApp.getState().setNotice(`${what}: ${(error as Error).message}`);
};

const sessions = () => useApp.getState().app?.sessions ?? [];
const nameOf = (sessionId: string): string => sessions().find((session) => session.id === sessionId)?.name ?? 'the terminal';

/** Pins a terminal, so that it stands first in the list of terminals, or lets it go back among the others. */
export function setPinned(sessionId: string, pinned: boolean): void {
  void api.updateSession(sessionId, { pinned }).catch(said(`Could not ${pinned ? 'pin' : 'unpin'} "${nameOf(sessionId)}"`));
}

/** Pins a canvas, so that its tab stands before the others, or lets it go back among them. */
export function setCanvasPinned(canvasId: string, pinned: boolean): void {
  void api.updateCanvas(canvasId, { pinned }).catch(said(`Could not ${pinned ? 'pin' : 'unpin'} the canvas`));
}

/** Gives a terminal a place on the priority list (1 is first), or takes it off (null). */
export function setRank(sessionId: string, rank: number | null): void {
  void api.updateSession(sessionId, { rank }).catch(said(`Could not change the place of "${nameOf(sessionId)}" on the priority list`));
}

/** Puts a terminal at the end of the priority list. */
export function addToPriority(sessionId: string): void {
  setRank(sessionId, rankedOf(sessions()).filter((session) => session.id !== sessionId).length + 1);
}

/** A terminal's place on the priority list of the project being looked at, or null. */
export const placeNow = (sessionId: string): number | null => placeOf(sessions(), sessionId);

/** Moves a terminal up (−1) or down (+1) the priority list by one place. Nothing where it is not on it, or is at that end. */
export function moveRank(sessionId: string, by: -1 | 1): void {
  const place = placeNow(sessionId);
  if (place === null) return;
  const next = place + by;
  if (next < 1 || next > rankedOf(sessions()).length) return;
  setRank(sessionId, next);
}
