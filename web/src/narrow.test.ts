import { describe, expect, it } from 'vitest';
import { NARROW_PAGE, NARROW_PAGE_QUERY, narrowPage } from './narrow';
import stylesText from './styles.css?raw';
import uiText from './ui/ui.css?raw';

describe("a phone's width", () => {
  it('is one number, and the stylesheets say the same in one block', () => {
    expect(NARROW_PAGE_QUERY).toBe(`(width < ${NARROW_PAGE}px)`);
    const queries = (text: string): string[] => [...text.matchAll(/@media \(width < (\d+)px\)/g)].map((m) => m[1] ?? '');
    // Everything about this width is in one block of the pieces' stylesheet, under the number the page's code asks about.
    expect(queries(uiText)).toEqual([String(NARROW_PAGE)]);
    expect(queries(stylesText)).toEqual([]);
  });

  it('is not said where the window cannot be asked', () => {
    expect(narrowPage()).toBe(false);
  });
});
