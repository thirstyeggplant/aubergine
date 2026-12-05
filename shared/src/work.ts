import { z } from 'zod';
import { Id } from './ids';
import { FoundPullRequest } from './links';

/**
 * What a terminal changed: the checkouts and branches it was seen to work in, how much differs in each from where
 * it started there, and the pull request of each branch where the owner's own tool told one.
 *
 * A place is a checkout and a branch: the top folder of a repository's checkout (the owner's own, or a further
 * working tree of it) and the branch that was checked out there when the terminal was seen in it. A terminal that
 * moves to another branch, or whose agent runs commands in another working tree of the same repository, has another
 * place; so one terminal can hold several branches, and a pull request for each.
 *
 * What is told is told from the files, not from who wrote them. Two terminals in one folder are told the same, and
 * what somebody else changed there after the start is counted too. The counts say what differs, never who did it.
 *
 * Counts, branch names and pull requests are state. File names and the text of a difference are not: they are read
 * when asked for.
 */

const Timestamp = z.iso.datetime();

/** How many places are kept for one terminal. A place where nothing differs and no pull request is known gives way first. */
export const WORK_PLACES_MAX = 8;
/** How many files of one place are listed. */
export const WORK_FILES_MAX = 500;

/** How much differs in one place from where the terminal started there. Counts only: no names, no content. */
export const WorkCounts = z.object({
  files: z.number().int().min(0).describe('Files that differ: changed, new or gone, committed or not.'),
  added: z.number().int().min(0).describe('Lines added, over those files. A file that is not text counts as a file and adds no lines.'),
  removed: z.number().int().min(0).describe('Lines removed, over those files.'),
  commits: z.number().int().min(0).describe('Commits made since the start.'),
  uncommitted: z.number().int().min(0).describe('Of those files, how many hold work that is in no commit.'),
  at: Timestamp.describe('When this was last read.'),
});
export type WorkCounts = z.infer<typeof WorkCounts>;

/** One checkout and branch a terminal worked in, as the state keeps it. */
export const WorkPlace = z.object({
  id: Id,
  folder: z.string().max(4096).describe('The top folder of the checkout.'),
  branch: z.string().max(250).nullable().describe('The branch that was checked out there. Null where none was: a commit by itself.'),
  startCommit: z
    .string()
    .regex(/^[0-9a-f]{40,64}$/)
    .describe('The commit "what changed" is told against: what was checked out when the terminal was first seen there, or where the branch left the others.'),
  counts: WorkCounts.nullable().default(null).describe('What differs, as last read; null before the first reading.'),
  pullRequest: FoundPullRequest.nullable().default(null).describe("The pull request of the branch, as the owner's own `gh` tool told it. Never fetched by the server itself."),
  gone: z.string().max(400).nullable().default(null).describe('Why it can no longer be read, in a sentence: its folder or its branch is no longer there. The counts are then the last that were read.'),
});
export type WorkPlace = z.infer<typeof WorkPlace>;

export const SessionWork = z.array(WorkPlace).max(WORK_PLACES_MAX);
export type SessionWork = z.infer<typeof SessionWork>;

/* ---------- What goes over the wire ---------- */

/** One file that differs in a place. A name, a word and two numbers: no content. */
export const WorkFile = z.object({
  path: z.string().describe('From the top of the checkout.'),
  state: z.enum(['changed', 'added', 'removed']),
  committed: z.boolean().describe('False when the file holds work that is in no commit.'),
  added: z.number().int().min(0).nullable().describe('Lines added. Null for a file that is not text, or that was not counted.'),
  removed: z.number().int().min(0).nullable().describe('Lines removed. Null for a file that is not text, or that was not counted.'),
});
export type WorkFile = z.infer<typeof WorkFile>;

export const WorkPlaceDetail = z.object({
  place: WorkPlace,
  current: z.boolean().describe('True while that branch is what is checked out in that folder: uncommitted work is then counted too. False: only what the branch holds in commits.'),
  files: z.array(WorkFile).describe(`The files that differ from the start, at most ${WORK_FILES_MAX}.`),
  filesCut: z.boolean().describe('True when there are more files than are listed.'),
});
export type WorkPlaceDetail = z.infer<typeof WorkPlaceDetail>;

/** What a session changed, read afresh: every place with its files by name. */
export const WorkDetail = z.object({ places: z.array(WorkPlaceDetail) });
export type WorkDetail = z.infer<typeof WorkDetail>;

export const WorkDifferenceQuery = z.object({
  place: Id.describe('One of the places the session lists.'),
  file: z.string().min(1).max(4096).describe('One of the files that place lists as different.'),
});
export type WorkDifferenceQuery = z.infer<typeof WorkDifferenceQuery>;

/* ---------- What is said of it ---------- */

export interface WorkTotals {
  files: number;
  added: number;
  removed: number;
  uncommitted: number;
  /** Every pull request known, each once, in the order of the places. */
  pullRequests: FoundPullRequest[];
  /** The places where something differs or a pull request is known. */
  places: number;
}

/** Whether a place has anything to say: something differs there, it holds commits, or a pull request is known. */
export const placeSays = (place: WorkPlace): boolean => place.pullRequest !== null || (place.counts !== null && (place.counts.files > 0 || place.counts.commits > 0));

/** Everything a terminal changed, over its places. Pure. */
export function workTotals(work: readonly WorkPlace[]): WorkTotals {
  const totals: WorkTotals = { files: 0, added: 0, removed: 0, uncommitted: 0, pullRequests: [], places: 0 };
  for (const place of work) {
    if (placeSays(place)) totals.places += 1;
    if (place.counts) {
      totals.files += place.counts.files;
      totals.added += place.counts.added;
      totals.removed += place.counts.removed;
      totals.uncommitted += place.counts.uncommitted;
    }
    if (place.pullRequest && !totals.pullRequests.some((known) => known.url === place.pullRequest?.url)) totals.pullRequests.push(place.pullRequest);
  }
  return totals;
}

/** Whether there is anything to put a badge on a terminal for. */
export const workShown = (work: readonly WorkPlace[]): boolean => work.some(placeSays);

const many = (count: number, one: string, more = `${one}s`): string => `${count} ${count === 1 ? one : more}`;

/** `+12 −3`: the lines of one place or of all. Empty where no line was counted. */
export function linesWords(counts: Pick<WorkCounts, 'added' | 'removed'>): string {
  return [counts.added > 0 ? `+${counts.added}` : '', counts.removed > 0 ? `−${counts.removed}` : ''].filter((part) => part !== '').join(' ');
}

/** `+12 −3 in 4 files, 2 commits, 1 file not committed`, or `nothing differs`. */
export function countsOfPlace(counts: Omit<WorkCounts, 'at'>): string {
  if (counts.files === 0 && counts.commits === 0) return 'nothing differs';
  const lines = linesWords(counts);
  const files = counts.files > 0 ? `${lines === '' ? '' : `${lines} in `}${many(counts.files, 'file')}` : 'no file differs';
  return [files, counts.commits > 0 ? many(counts.commits, 'commit') : '', counts.uncommitted > 0 ? `${counts.uncommitted} not committed` : ''].filter((part) => part !== '').join(', ');
}

/** What the badge says when pointed at: `+12 −3 in 4 files on 2 branches · 2 pull requests`. */
export function workWords(work: readonly WorkPlace[]): string {
  const totals = workTotals(work);
  const lines = linesWords(totals);
  const parts = [
    totals.files > 0 ? `${lines === '' ? '' : `${lines} in `}${many(totals.files, 'file')}${totals.places > 1 ? ` on ${many(totals.places, 'branch', 'branches')}` : ''}` : '',
    totals.uncommitted > 0 ? `${totals.uncommitted} not committed` : '',
    totals.pullRequests.length === 1 ? `pull request ${totals.pullRequests[0]?.number} (${totals.pullRequests[0]?.state})` : totals.pullRequests.length > 1 ? many(totals.pullRequests.length, 'pull request') : '',
  ].filter((part) => part !== '');
  return parts.length > 0 ? parts.join(' · ') : 'nothing differs';
}

/** Two lists of places that say the same, whenever each was read. */
export function sameWork(a: readonly WorkPlace[], b: readonly WorkPlace[]): boolean {
  const plain = (work: readonly WorkPlace[]): string => JSON.stringify(work.map((place) => ({ ...place, counts: place.counts && { ...place.counts, at: '' } })));
  return plain(a) === plain(b);
}

/**
 * Makes room: at most `WORK_PLACES_MAX` places are kept. A place that has nothing to say and is not where the
 * terminal is now goes whenever it is not needed; beyond the limit the oldest of the others goes too. Pure.
 */
export function keptPlaces(work: readonly WorkPlace[], current: ReadonlySet<string>): WorkPlace[] {
  const kept = work.filter((place) => current.has(place.id) || placeSays(place) || place.counts === null);
  while (kept.length > WORK_PLACES_MAX) {
    const index = kept.findIndex((place) => !current.has(place.id));
    kept.splice(index === -1 ? 0 : index, 1);
  }
  return kept;
}
