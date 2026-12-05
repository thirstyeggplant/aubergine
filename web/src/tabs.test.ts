import { describe, expect, it } from 'vitest';
import { newCanvas, type Canvas } from '@aubergine/shared';
import { orderAfter, orderBefore } from './TabBar';

const canvas = (name: string, order: number): Canvas => ({ ...newCanvas('p', name, order), id: name });

describe('orderBefore', () => {
  const tabs = [canvas('a', 0), canvas('b', 1), canvas('c', 2)];
  const sorted = (moved: string, order: number): string[] =>
    tabs
      .map((t) => (t.id === moved ? { ...t, order } : t))
      .sort((x, y) => x.order - y.order)
      .map((t) => t.id);

  it('puts a tab between the target and the tab in front of it, changing only that tab', () => {
    expect(sorted('c', orderBefore(tabs, 'b'))).toEqual(['a', 'c', 'b']);
    expect(sorted('a', orderBefore(tabs, 'c'))).toEqual(['b', 'a', 'c']);
  });

  it('puts a tab in front of the first', () => {
    expect(sorted('c', orderBefore(tabs, 'a'))).toEqual(['c', 'a', 'b']);
  });

  it('puts it last when the target is unknown', () => {
    expect(sorted('a', orderBefore(tabs, 'nope'))).toEqual(['b', 'c', 'a']);
  });

  it('counts the tab in front only where it is of the same kind: pinned tabs stand first whatever their order', () => {
    // In tab order: p (pinned, order 5), then a (0) and b (1).
    const mixed = [{ ...canvas('p', 5), pinned: true }, canvas('a', 0), canvas('b', 1)];
    // Dropped before the first tab that is not pinned, a tab goes in front of it, not halfway to the pinned one.
    expect(orderBefore(mixed, 'a')).toBeLessThan(0);
  });
});

describe('orderAfter', () => {
  const tabs = [canvas('a', 0), canvas('b', 1), canvas('c', 2)];
  const sorted = (moved: string, order: number): string[] =>
    tabs
      .map((t) => (t.id === moved ? { ...t, order } : t))
      .sort((x, y) => x.order - y.order)
      .map((t) => t.id);

  it('puts a tab between the target and the tab behind it', () => {
    expect(sorted('a', orderAfter(tabs, 'b'))).toEqual(['b', 'a', 'c']);
    expect(sorted('c', orderAfter(tabs, 'a'))).toEqual(['a', 'c', 'b']);
  });

  it('puts a tab behind the last', () => {
    expect(sorted('a', orderAfter(tabs, 'c'))).toEqual(['b', 'c', 'a']);
  });
});
