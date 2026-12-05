import { describe, expect, it } from 'vitest';
import type { Canvas, Layout } from '@aubergine/shared';
import { orderAfterStep, tabOrderAfterStep } from './arrange';

const node = (sessionId: string, x: number, y: number) => ({ id: `n-${sessionId}`, sessionId, x, y, width: 100, height: 100, color: 'none' });
const layout = (nodes: ReturnType<typeof node>[], frames: object[] = []): Layout => ({ nodes, frames }) as unknown as Layout;
const tab = (id: string, order: number, pinned = false): Canvas => ({ id, order, pinned, createdAt: '2026-01-01T00:00:00.000Z' }) as unknown as Canvas;
const sorted = (tabs: Canvas[], id: string, order: number | null): string[] =>
  tabs
    .map((t) => (t.id === id && order !== null ? { ...t, order } : t))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order)
    .map((t) => t.id);

describe('a terminal moved one place in the list', () => {
  const three = layout([node('a', 0, 0), node('b', 200, 0), node('c', 400, 0)]);

  it('passes the one beside it, and names every terminal of the canvas', () => {
    expect(orderAfterStep(three, [], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(orderAfterStep(three, [], 'b', 1)).toEqual(['a', 'c', 'b']);
  });

  it('starts from the order arranged by hand', () => {
    expect(orderAfterStep(three, ['c', 'a', 'b'], 'a', -1)).toEqual(['a', 'c', 'b']);
  });

  it('has nowhere to go at either end, and for a terminal that is not there', () => {
    expect(orderAfterStep(three, [], 'a', -1)).toBeNull();
    expect(orderAfterStep(three, [], 'c', 1)).toBeNull();
    expect(orderAfterStep(three, [], 'nope', 1)).toBeNull();
  });

  it('stays under its heading: the last in a frame does not pass into what is outside it', () => {
    const framed = layout([node('a', 10, 10), node('b', 150, 10), node('c', 900, 0)], [{ id: 'f', label: 'F', color: 'none', x: 0, y: 0, width: 400, height: 400 }]);
    expect(orderAfterStep(framed, [], 'b', 1)).toBeNull();
    expect(orderAfterStep(framed, [], 'c', -1)).toBeNull();
    expect(orderAfterStep(framed, [], 'b', -1)).toEqual(['b', 'a', 'c']);
  });
});

describe('a tab moved one place', () => {
  const tabs = [tab('a', 0), tab('b', 1), tab('c', 2)];

  it('passes the tab beside it without changing any other', () => {
    expect(sorted(tabs, 'c', tabOrderAfterStep(tabs, 'c', -1))).toEqual(['a', 'c', 'b']);
    expect(sorted(tabs, 'a', tabOrderAfterStep(tabs, 'a', 1))).toEqual(['b', 'a', 'c']);
    expect(sorted(tabs, 'b', tabOrderAfterStep(tabs, 'b', -1))).toEqual(['b', 'a', 'c']);
    expect(sorted(tabs, 'b', tabOrderAfterStep(tabs, 'b', 1))).toEqual(['a', 'c', 'b']);
  });

  it('has nowhere to go at either end', () => {
    expect(tabOrderAfterStep(tabs, 'a', -1)).toBeNull();
    expect(tabOrderAfterStep(tabs, 'c', 1)).toBeNull();
    expect(tabOrderAfterStep(tabs, 'nope', 1)).toBeNull();
  });

  it('stays among the tabs of its kind, pinned or not', () => {
    const mixed = [tab('p', 5, true), tab('q', 9, true), tab('a', 0), tab('b', 1)];
    expect(tabOrderAfterStep(mixed, 'q', 1)).toBeNull();
    expect(tabOrderAfterStep(mixed, 'a', -1)).toBeNull();
    expect(sorted(mixed, 'q', tabOrderAfterStep(mixed, 'q', -1))).toEqual(['q', 'p', 'a', 'b']);
  });
});
