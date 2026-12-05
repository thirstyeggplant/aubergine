import { describe, expect, it } from 'vitest';
import { NOTHING_VISITED, VISITED_MAX, stepVisited, visit } from './visited';

const all = (): boolean => true;
const went = (...ids: string[]) => ids.reduce(visit, NOTHING_VISITED);

describe('the terminals that were gone to', () => {
  it('goes back and forward over them in order', () => {
    const visited = went('a', 'b', 'c');
    const back = stepVisited(visited, -1, all);
    expect(back?.id).toBe('b');
    const further = stepVisited(back!.visited, -1, all);
    expect(further?.id).toBe('a');
    expect(stepVisited(further!.visited, -1, all)).toBeNull();
    expect(stepVisited(further!.visited, 1, all)?.id).toBe('b');
    expect(stepVisited(visited, 1, all)).toBeNull();
  });

  it('does not count the terminal it is at twice, and drops what was ahead once it goes somewhere new', () => {
    expect(went('a', 'a', 'b').ids).toEqual(['a', 'b']);
    const back = stepVisited(went('a', 'b', 'c'), -1, all)!.visited;
    // Arriving where a step led changes nothing.
    expect(visit(back, 'b')).toBe(back);
    const elsewhere = visit(back, 'd');
    expect(elsewhere.ids).toEqual(['a', 'b', 'd']);
    expect(stepVisited(elsewhere, 1, all)).toBeNull();
  });

  it('passes over a terminal that is gone, and over the one it is at', () => {
    const visited = went('a', 'b', 'c');
    expect(stepVisited(visited, -1, (id) => id !== 'b')?.id).toBe('a');
    expect(stepVisited(visited, -1, () => false)).toBeNull();
    expect(stepVisited(went('a', 'b', 'a', 'b'), -1, (id) => id !== 'a')).toBeNull();
  });

  it('remembers a set number', () => {
    const visited = Array.from({ length: VISITED_MAX + 5 }, (_, n) => `t${n}`).reduce(visit, NOTHING_VISITED);
    expect(visited.ids).toHaveLength(VISITED_MAX);
    expect(visited.ids.at(-1)).toBe(`t${VISITED_MAX + 4}`);
    expect(visited.at).toBe(VISITED_MAX - 1);
  });
});
