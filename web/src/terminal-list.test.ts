import { describe, expect, it } from 'vitest';
import type { Frame, LayoutNode } from '@aubergine/shared';
import { listGroups, listOrder, orderAfterDrop, readingOrder, stepInList } from './terminal-list';

const node = (sessionId: string, x: number, y: number, width = 100, height = 60): LayoutNode => ({
  id: `node-${sessionId}`,
  sessionId,
  x,
  y,
  width,
  height,
  color: 'none',
});
const frame = (label: string, x: number, y: number, width: number, height: number): Frame => ({ id: `frame-${label}`, label, x, y, width, height, color: 'none' });

describe('readingOrder', () => {
  it('goes top to bottom, then left to right', () => {
    const items = [node('d', 120, 80), node('b', 120, 0), node('c', 0, 80), node('a', 0, 0)];
    expect(readingOrder(items).map((n) => n.sessionId)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('treats tops that are nearly level as one row', () => {
    // b sits a little higher than a, but they are side by side: a still comes first.
    const items = [node('b', 120, -10), node('a', 0, 0), node('c', 0, 100)];
    expect(readingOrder(items).map((n) => n.sessionId)).toEqual(['a', 'b', 'c']);
  });

  it('starts a new row once something is clearly lower', () => {
    const items = [node('a', 200, 0), node('b', 0, 40)];
    expect(readingOrder(items).map((n) => n.sessionId)).toEqual(['a', 'b']);
  });
});

describe('listGroups', () => {
  const layout = {
    frames: [frame('Backend', 0, 300, 400, 200), frame('Empty', 1000, 0, 200, 200), frame('Web', 0, 0, 400, 200)],
    nodes: [
      node('loose-2', 600, 320),
      node('api', 20, 320),
      node('web', 20, 20),
      node('db', 140, 320),
      node('loose-1', 600, 20),
      // Sticks out of the frame, so it is not in it.
      node('half', 350, 20),
    ],
  };

  it('lists frames as headings in reading order, then what is outside any frame', () => {
    const groups = listGroups(layout);
    expect(groups.map((g) => g.frame?.label ?? null)).toEqual(['Web', 'Backend', null]);
    expect(groups.map((g) => g.nodes.map((n) => n.sessionId))).toEqual([['web'], ['api', 'db'], ['half', 'loose-1', 'loose-2']]);
    expect(listOrder(layout)).toEqual(['web', 'api', 'db', 'half', 'loose-1', 'loose-2']);
  });

  it('gives a terminal inside two frames to the first of them only', () => {
    const overlapping = { frames: [frame('Outer', 0, 0, 500, 500), frame('Inner', 10, 10, 200, 200)], nodes: [node('x', 20, 20)] };
    const groups = listGroups(overlapping);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.frame?.label).toBe('Outer');
  });

  it('is empty for an empty canvas', () => {
    expect(listGroups({ frames: [], nodes: [] })).toEqual([]);
  });

  it('puts the terminals arranged by hand first under each heading, and the others after them in reading order', () => {
    // An ID that is on no canvas says nothing; a frame keeps its own terminals whatever the order names.
    expect(listOrder(layout, ['loose-2', 'db', 'gone', 'half'])).toEqual(['web', 'db', 'api', 'loose-2', 'half', 'loose-1']);
    expect(listGroups(layout, ['loose-2']).map((g) => g.frame?.label ?? null)).toEqual(['Web', 'Backend', null]);
  });
});

describe('orderAfterDrop', () => {
  const order = ['a', 'b', 'c', 'd'];

  it('puts the moved terminal just before or just after the one it was dropped on', () => {
    expect(orderAfterDrop(order, 'd', 'b', false)).toEqual(['a', 'd', 'b', 'c']);
    expect(orderAfterDrop(order, 'a', 'c', true)).toEqual(['b', 'c', 'a', 'd']);
    expect(orderAfterDrop(order, 'a', 'd', true)).toEqual(['b', 'c', 'd', 'a']);
    expect(orderAfterDrop(order, 'd', 'a', false)).toEqual(['d', 'a', 'b', 'c']);
  });

  it('is null where nothing would change or a terminal is not among them', () => {
    expect(orderAfterDrop(order, 'b', 'b', true)).toBeNull();
    expect(orderAfterDrop(order, 'b', 'c', false)).toBeNull();
    expect(orderAfterDrop(order, 'b', 'a', true)).toBeNull();
    expect(orderAfterDrop(order, 'x', 'a', true)).toBeNull();
    expect(orderAfterDrop(order, 'a', 'x', true)).toBeNull();
  });
});

describe('stepInList', () => {
  const order = ['a', 'b', 'c'];
  it('moves forward and back, wrapping at the ends', () => {
    expect(stepInList(order, 'a', 1)).toBe('b');
    expect(stepInList(order, 'c', 1)).toBe('a');
    expect(stepInList(order, 'a', -1)).toBe('c');
    expect(stepInList(order, 'b', -1)).toBe('a');
  });

  it('starts at the first, or from the end going back', () => {
    expect(stepInList(order, null, 1)).toBe('a');
    expect(stepInList(order, null, -1)).toBe('c');
    expect(stepInList(order, 'gone', 1)).toBe('a');
    expect(stepInList([], null, 1)).toBeNull();
    expect(stepInList(['only'], 'only', 1)).toBe('only');
  });
});
