import type { Difference } from '@aubergine/shared';

/**
 * Reading what a terminal changed as a whole: every file of one place in one column, moving from one change to the
 * next, and the text as it is copied. Pure: the panel only draws what these say.
 */

/** How many files of one place are read into one column. The rest are read one at a time from the list. */
export const REVIEW_FILES_MAX = 40;

/**
 * The files that are read when a whole place is asked for, and how many there are beyond them. `limit` is how many
 * the reader asked for so far: `REVIEW_FILES_MAX` at first, and as many again each time they ask for the next ones.
 */
export function reviewed<File>(files: readonly File[], limit: number = REVIEW_FILES_MAX): { files: File[]; more: number } {
  const most = Math.max(REVIEW_FILES_MAX, limit);
  return { files: files.slice(0, most), more: Math.max(0, files.length - most) };
}

/**
 * Which of the files asked for are still to be read, where some were read already: `read` is what was read, in
 * order. Where it is the beginning of `wanted`, only the rest; otherwise everything, since something else was asked.
 */
export function stillToRead(wanted: readonly string[], read: readonly string[]): { kept: number; rest: string[] } {
  const same = read.length <= wanted.length && read.every((file, index) => file === wanted[index]);
  return same ? { kept: read.length, rest: wanted.slice(read.length) } : { kept: 0, rest: [...wanted] };
}

/**
 * Where to scroll for the next change (`by` 1) or the one before (`by` -1): `stops` are where the changes begin, from
 * the top of what scrolls, and `at` is how far it is scrolled now. Null where there is none that way: nothing wraps.
 */
export function nextStop(stops: readonly number[], at: number, by: 1 | -1): number | null {
  const sorted = [...stops].sort((a, b) => a - b);
  const found = by === 1 ? sorted.find((stop) => stop > at + 1) : sorted.findLast((stop) => stop < at - 1);
  return found ?? null;
}

/** What is copied: the differences that were drawn, one after another, as they were drawn. A file that is not drawn is left out. */
export function patchText(differences: readonly Difference[]): string {
  return differences
    .filter((difference) => difference.notDrawn === null && difference.text !== '')
    .map((difference) => `${difference.text}\n`)
    .join('');
}
