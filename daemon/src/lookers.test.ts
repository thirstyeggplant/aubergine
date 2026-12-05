import { LOOKERS_MAX, type Looker } from '@aubergine/shared';
import { describe, expect, it } from 'vitest';
import { Lookers } from './lookers';

/** Who shows which canvas: memory, told only to tabs that are told, and only on a change. */

const is = (device: string | null, watching = false) => () => ({ device, person: null, watching });

describe('who is looking', () => {
  it('tells a tab of the others once it shows a canvas, and again when one comes, moves or goes', () => {
    const lookers = new Lookers();
    const first: Looker[][] = [];
    const second: Looker[][] = [];
    const a = lookers.add(is(null), (list) => first.push(list));
    const b = lookers.add(is('Laptop'), (list) => second.push(list));
    expect(first).toEqual([]);
    lookers.looking(a, 'one');
    expect(first).toEqual([[{ canvasId: 'one', device: null, person: null, watching: false, you: true }]]);
    // A tab that shows no canvas is told nothing.
    expect(second).toEqual([]);
    lookers.looking(b, 'two');
    expect(first.at(-1)).toEqual([
      { canvasId: 'one', device: null, person: null, watching: false, you: true },
      { canvasId: 'two', device: 'Laptop', person: null, watching: false, you: false },
    ]);
    expect(second.at(-1)?.map((one) => one.you)).toEqual([false, true]);
    // The same canvas said again changes nothing, and nobody is told.
    lookers.looking(b, 'two');
    expect(first).toHaveLength(2);
    lookers.looking(b, 'one');
    expect(first.at(-1)?.map((one) => one.canvasId)).toEqual(['one', 'one']);
    lookers.remove(b);
    expect(first.at(-1)).toHaveLength(1);
    expect(second).toHaveLength(2);
    // Gone already, or never anywhere: nobody is told.
    lookers.remove(b);
    lookers.remove(lookers.add(is('Phone'), null));
    lookers.looking(b, 'one');
    expect(first).toHaveLength(4);
  });

  it('counts a tab that is told nothing, and says at most so many', () => {
    const lookers = new Lookers();
    const told: Looker[][] = [];
    lookers.looking(lookers.add(is(null), (list) => told.push(list)), 'one');
    for (let i = 0; i < LOOKERS_MAX + 5; i += 1) lookers.looking(lookers.add(is(`Board ${i}`, true), null), 'one');
    expect(told.at(-1)).toHaveLength(LOOKERS_MAX);
    expect(told.at(-1)?.[1]).toEqual({ canvasId: 'one', device: 'Board 0', person: null, watching: true, you: false });
  });
});
