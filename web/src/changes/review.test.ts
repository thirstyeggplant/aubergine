import { describe, expect, it } from 'vitest';
import type { Difference } from '@aubergine/shared';
import { REVIEW_FILES_MAX, nextStop, patchText, reviewed } from './review';

const difference = (file: string, text: string, notDrawn: string | null = null): Difference => ({ file, state: 'changed', text, cut: false, notDrawn });

describe('reading a whole place', () => {
  it('reads at most a set number of files and says how many are left', () => {
    const files = Array.from({ length: REVIEW_FILES_MAX + 3 }, (_, n) => `file-${n}`);
    expect(reviewed(files).files).toHaveLength(REVIEW_FILES_MAX);
    expect(reviewed(files).more).toBe(3);
    expect(reviewed(['a', 'b'])).toEqual({ files: ['a', 'b'], more: 0 });
  });

  it('goes to the next change and the one before, and nowhere past the ends', () => {
    const stops = [0, 120, 400];
    expect(nextStop(stops, 0, 1)).toBe(120);
    expect(nextStop(stops, 130, 1)).toBe(400);
    expect(nextStop(stops, 400, 1)).toBeNull();
    expect(nextStop(stops, 400, -1)).toBe(120);
    expect(nextStop(stops, 60, -1)).toBe(0);
    expect(nextStop(stops, 0, -1)).toBeNull();
    expect(nextStop([], 10, 1)).toBeNull();
    // Whatever order they were found in.
    expect(nextStop([400, 0, 120], 0, 1)).toBe(120);
  });

  it('copies what was drawn, file after file, and leaves out what was not', () => {
    const text = patchText([difference('a.txt', 'diff --git a/a.txt b/a.txt\n+one'), difference('picture.png', '', 'This file is not text.'), difference('b.txt', 'diff --git a/b.txt b/b.txt\n-two')]);
    expect(text).toBe('diff --git a/a.txt b/a.txt\n+one\ndiff --git a/b.txt b/b.txt\n-two\n');
    expect(patchText([])).toBe('');
  });
});
