import { describe, expect, it } from 'vitest';
import { applyEvent } from './events';
import { createInitialState, newCanvas, sortedCanvases } from './entities';
import { canvasesOf } from './projects';
import { PatchSessionRequest, UpdateCanvasRequest, UpdateSessionRequest } from './protocol';
import { RANKED_MAX, placeOf, rankChange, rankedOf } from './priority';

const list = (...ranks: (number | null)[]) => ranks.map((rank, index) => ({ id: 'abcdefgh'[index] as string, rank }));
/** The list after a change, as the IDs in order. */
const after = (sessions: { id: string; rank: number | null }[], id: string, rank: number | null): string => {
  const result = rankChange(sessions, id, rank);
  if ('problem' in result) return result.problem;
  const changed = new Map(result.changes.map((change) => [change.sessionId, change.rank]));
  return rankedOf(sessions.map((s) => ({ ...s, rank: changed.has(s.id) ? (changed.get(s.id) as number | null) : s.rank })))
    .map((s) => `${s.id}${s.rank}`)
    .join(' ');
};

describe('the priority list', () => {
  it('is the terminals with a place, first first, and says each one’s place', () => {
    const sessions = list(2, null, 1, 3);
    expect(rankedOf(sessions).map((s) => s.id)).toEqual(['c', 'a', 'd']);
    expect(placeOf(sessions, 'a')).toBe(2);
    expect(placeOf(sessions, 'b')).toBeNull();
    // Two with one place stand in the order of their IDs, and a gap is not counted.
    expect(rankedOf(list(5, 5, 9)).map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(placeOf(list(5, 5, 9), 'c')).toBe(3);
  });

  it('puts a terminal at a place and moves the ones from there on down', () => {
    expect(after(list(1, 2, 3, null), 'd', 1)).toBe('d1 a2 b3 c4');
    expect(after(list(1, 2, 3, null), 'd', 2)).toBe('a1 d2 b3 c4');
    // Only what moves is changed.
    expect(rankChange(list(1, 2, 3, null), 'd', 3)).toEqual({ changes: [{ sessionId: 'd', rank: 3 }, { sessionId: 'c', rank: 4 }] });
    expect(rankChange(list(1, 2, 3), 'b', 2)).toEqual({ changes: [] });
  });

  it('moves one that is on it, up and down', () => {
    expect(after(list(1, 2, 3), 'c', 1)).toBe('c1 a2 b3');
    expect(after(list(1, 2, 3), 'a', 2)).toBe('b1 a2 c3');
    expect(after(list(1, 2, 3), 'a', 3)).toBe('b1 c2 a3');
  });

  it('takes a place beyond the end for the end', () => {
    expect(after(list(1, 2, null), 'c', 50)).toBe('a1 b2 c3');
    expect(after(list(null), 'a', 7)).toBe('a1');
  });

  it('closes the gap when one is taken off, and one that is not on it is left', () => {
    expect(after(list(1, 2, 3), 'a', null)).toBe('b1 c2');
    expect(rankChange(list(1, null), 'b', null)).toEqual({ changes: [] });
  });

  it('mends places that have gaps or are the same on the next change', () => {
    expect(after(list(4, 4, 9, null), 'd', 1)).toBe('d1 a2 b3 c4');
  });

  it('refuses one more than it holds, and changes nothing for a terminal that is not there', () => {
    const full = [...Array.from({ length: RANKED_MAX }, (_, index) => ({ id: `s${index}`, rank: index + 1 })), { id: 'new', rank: null }];
    expect(rankChange(full, 'new', 1)).toEqual({ problem: expect.stringContaining(`${RANKED_MAX} terminals at most`) });
    // One that is on a full list still moves.
    expect('changes' in rankChange(full, 's5', 1)).toBe(true);
    expect(rankChange(list(1), 'nope', 1)).toEqual({ changes: [] });
  });

  it('is a body of its own on both routes that change a session, and so is pinning', () => {
    for (const Body of [UpdateSessionRequest, PatchSessionRequest]) {
      expect(Body.parse({ rank: 2 })).toEqual({ rank: 2 });
      expect(Body.parse({ rank: null })).toEqual({ rank: null });
      expect(Body.parse({ pinned: true })).toEqual({ pinned: true });
      for (const rank of [0, -1, 1.5, RANKED_MAX + 1, '1']) expect(Body.safeParse({ rank }).success, String(rank)).toBe(false);
      expect(Body.safeParse({ pinned: 'yes' }).success).toBe(false);
      expect(Body.safeParse({}).success).toBe(false);
    }
  });
});

describe('pinned canvases', () => {
  it('stand before the others in tab order, each kind in its own order, and go back when unpinned', () => {
    const state = createInitialState(new Date('2026-01-01T00:00:00.000Z'));
    const project = state.projects[0]!.id;
    const [b, c, d] = [newCanvas(project, 'B', 1), newCanvas(project, 'C', 2), newCanvas(project, 'D', 3)];
    let current = [b, c, d].reduce((s, canvas) => applyEvent(s, { type: 'canvas.created', canvas }), state);
    const names = (): string[] => sortedCanvases(current).map((canvas) => canvas.name);
    expect(names()).toEqual(['Main', 'B', 'C', 'D']);
    expect(sortedCanvases(current).every((canvas) => canvas.pinned === false)).toBe(true);
    current = applyEvent(current, { type: 'canvas.updated', canvasId: d.id, changes: { pinned: true } });
    current = applyEvent(current, { type: 'canvas.updated', canvasId: b.id, changes: { pinned: true } });
    expect(names()).toEqual(['B', 'D', 'Main', 'C']);
    expect(canvasesOf(current, project).map((canvas) => canvas.name)).toEqual(['B', 'D', 'Main', 'C']);
    current = applyEvent(current, { type: 'canvas.updated', canvasId: b.id, changes: { pinned: false } });
    expect(names()).toEqual(['D', 'Main', 'B', 'C']);
    expect(UpdateCanvasRequest.parse({ pinned: true })).toEqual({ pinned: true });
    expect(UpdateCanvasRequest.safeParse({ pinned: 1 }).success).toBe(false);
  });
});
