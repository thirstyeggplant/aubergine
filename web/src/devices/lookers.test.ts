import type { Looker } from '@aubergine/shared';
import { describe, expect, it } from 'vitest';
import { lookerName, lookersWords } from './words';

const at = (canvasId: string, over: Partial<Looker> = {}): Looker => ({ canvasId, device: null, person: null, watching: false, you: false, ...over });

describe('who else shows this canvas', () => {
  it('is nothing where nobody else does', () => {
    expect(lookersWords([], 'a')).toBeNull();
    expect(lookersWords([at('a', { you: true }), at('b', { device: 'Laptop' })], 'a')).toBeNull();
    expect(lookersWords([at('a')], null)).toBeNull();
  });

  it('names one, counts more, and says who only looks', () => {
    expect(lookerName(at('a', { device: 'Laptop', person: 'Ada' }))).toBe('Ada');
    expect(lookerName(at('a', { device: 'Laptop' }))).toBe('Laptop');
    expect(lookersWords([at('a', { you: true }), at('a', { device: 'Laptop', person: 'Ada' })], 'a')?.says).toBe('Ada is here');
    const several = lookersWords([at('a'), at('a', { device: 'Board', watching: true }), at('b', { device: 'Phone' })], 'a');
    expect(several?.says).toBe('2 others here');
    expect(several?.title).toContain('A tab at the server’s computer, Board (looks only)');
    expect(several?.title).not.toContain('Phone');
  });
});
