import { existsSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { DIFFERENCE_MAX_BYTES, WORK_FILES_MAX, type Difference, type WorkFile } from '@aubergine/shared';
import { readInside } from '../repository-files';
import { GitProblem, differenceOf, locate, uncommitted } from './copies';
import { runOwnerGit } from './run';

/**
 * What a terminal changed, in Git's words: what differs in a checkout, or on a branch, from a commit. Everything here
 * goes through `runOwnerGit` and only reads: no hook runs for any of it, nothing prompts, nothing reaches a network,
 * and the index file is not refreshed. Nothing is ever written, switched, committed or fetched.
 *
 * A branch's name comes from Git itself (what a checkout says is checked out) and goes back to Git only inside
 * `refs/heads/…`, after it was checked to be nothing an option could be. Everything after that is said in hashes.
 */

const HASH = /^[0-9a-f]{40,64}$/;
/** What a branch's name may be to be handed back to Git: nothing that begins like an option, no space, no control character, none of what a revision is written with. */
const BRANCH = /^(?!-)(?!.*\.\.)(?!.*@\{)[^\s\p{Cc}~^:?*[\\]{1,250}$/u;
export const plainBranch = (branch: string): boolean => BRANCH.test(branch);

const NO_PROGRAMS = ['--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all'];
/** Files Git does not track are read for their lines only up to these bounds. */
const UNTRACKED_COUNTED = 60;
const UNTRACKED_MAX_BYTES = 400_000;

export interface Checkout {
  /** The top of the checkout. */
  root: string;
  /** The repository's own folder, which every working tree of it shares: two checkouts with the same one are of one repository. */
  common: string;
  /** The commit that is checked out. */
  commit: string;
  /** The branch that is checked out; null when none is. */
  branch: string | null;
}

/** The checkout a folder is in; null for a folder that is in none, or where Git cannot be asked. Reads only. */
export async function checkoutOf(folder: string): Promise<Checkout | null> {
  if (!path.isAbsolute(folder) || folder.includes('\0')) return null;
  const located = await locate(folder).catch(() => null);
  if (!located || !located.ok) return null;
  const common = await runOwnerGit(located.at.root, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const said = common.out.replace(/\n$/, '');
  if (common.code !== 0 || !path.isAbsolute(said)) return null;
  const branch = located.at.branch !== null && plainBranch(located.at.branch) ? located.at.branch : null;
  return { root: located.at.root, common: said, commit: located.at.commit, branch };
}

/** The commit a branch points at now; null where the repository has no such branch. */
export async function tipOf(root: string, branch: string): Promise<string | null> {
  if (!plainBranch(branch)) return null;
  const tip = await runOwnerGit(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', `refs/heads/${branch}^{commit}`]);
  const commit = tip.out.trim();
  return tip.code === 0 && HASH.test(commit) ? commit : null;
}

async function mergeBase(root: string, a: string, b: string): Promise<string | null> {
  const base = await runOwnerGit(root, ['merge-base', a, b]);
  const commit = base.out.trim();
  return base.code === 0 && HASH.test(commit) ? commit : null;
}

/**
 * Where a branch that a terminal moved to began, as far as can be told: where it left the commit the terminal
 * started from in that repository, or where it left the remote's main branch, whichever is later; the commit that is
 * checked out where neither can be told. `head` and `known` are hashes.
 */
export async function startOfLater(root: string, head: string, known: string | null): Promise<string> {
  if (!HASH.test(head)) throw new GitProblem('That is not a commit.');
  const found: string[] = [];
  if (known !== null && HASH.test(known)) {
    const base = await mergeBase(root, head, known);
    if (base) found.push(base);
  }
  const main = await runOwnerGit(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', 'refs/remotes/origin/HEAD^{commit}']);
  if (main.code === 0 && HASH.test(main.out.trim())) {
    const base = await mergeBase(root, head, main.out.trim());
    if (base) found.push(base);
  }
  let start = found[0] ?? head;
  for (const other of found.slice(1)) {
    const later = await runOwnerGit(root, ['merge-base', '--is-ancestor', start, other]);
    if (later.code === 0) start = other;
  }
  return start;
}

export interface WorkRead {
  files: WorkFile[];
  filesCut: boolean;
  /** Over every file, also those beyond the ones listed. */
  count: number;
  added: number;
  removed: number;
  commits: number;
  uncommitted: number;
}

/**
 * What differs from `start`: in the checkout at `root` as it is now, work in no commit included (`tip` null), or in
 * the commit `tip`, which a branch points at that is not checked out there. Names, states and counts of lines.
 */
export async function workIn(root: string, start: string, tip: string | null): Promise<WorkRead> {
  if (!HASH.test(start) || (tip !== null && !HASH.test(tip))) throw new GitProblem('That is not a commit.');
  const against = tip === null ? [start] : [start, tip];
  const names = await runOwnerGit(root, ['diff', '--name-status', '-z', ...NO_PROGRAMS, ...against, '--']);
  if (names.code !== 0) throw new GitProblem('Git could not compare this with where it started.');
  const lines = await runOwnerGit(root, ['diff', '--numstat', '-z', ...NO_PROGRAMS, ...against, '--']);
  const counted = new Map<string, { added: number | null; removed: number | null }>();
  if (lines.code === 0) {
    for (const entry of lines.out.split('\0')) {
      const [added, removed, ...rest] = entry.split('\t');
      if (added === undefined || removed === undefined || rest.length === 0) continue;
      counted.set(rest.join('\t'), { added: /^\d+$/.test(added) ? Number(added) : null, removed: /^\d+$/.test(removed) ? Number(removed) : null });
    }
  }
  const pending = tip === null ? await uncommitted(root) : null;
  const files: WorkFile[] = [];
  const parts = names.out.split('\0');
  for (let index = 0; index + 1 < parts.length; index += 2) {
    const letter = (parts[index] as string)[0];
    const file = parts[index + 1] as string;
    const count = counted.get(file);
    files.push({ path: file, state: letter === 'A' ? 'added' : letter === 'D' ? 'removed' : 'changed', committed: !(pending?.paths.has(file) ?? false), added: count?.added ?? null, removed: count?.removed ?? null });
  }
  if (tip === null) {
    // Files Git does not track yet are new files all the same. Ignored ones are left out.
    const known = new Set(files.map((file) => file.path));
    const untracked = await runOwnerGit(root, ['ls-files', '--others', '--exclude-standard', '-z']);
    let read = 0;
    for (const file of untracked.out.split('\0')) {
      if (file === '' || known.has(file)) continue;
      let added: number | null = null;
      if (read < UNTRACKED_COUNTED) {
        read += 1;
        const found = await readInside(root, file, UNTRACKED_MAX_BYTES);
        if (found.ok && !found.bytes.includes(0)) {
          const text = found.bytes.toString('utf8');
          added = text === '' ? 0 : text.replace(/\n$/, '').split('\n').length;
        }
      }
      files.push({ path: file, state: 'added', committed: false, added, removed: added === null ? null : 0 });
    }
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  const commits = await runOwnerGit(root, ['rev-list', '--count', `${start}..${tip ?? 'HEAD'}`]);
  return {
    files: files.slice(0, WORK_FILES_MAX),
    filesCut: files.length > WORK_FILES_MAX,
    count: files.length,
    added: files.reduce((sum, file) => sum + (file.added ?? 0), 0),
    removed: files.reduce((sum, file) => sum + (file.removed ?? 0), 0),
    commits: commits.code === 0 ? Number(commits.out.trim()) || 0 : 0,
    uncommitted: files.filter((file) => !file.committed).length,
  };
}

/** The difference of one file, as bounded text. `file` is one of the files `workIn` listed for the same `start` and `tip`. */
export async function workDifference(root: string, start: string, tip: string | null, file: WorkFile): Promise<Difference> {
  if (!HASH.test(start) || (tip !== null && !HASH.test(tip))) throw new GitProblem('That is not a commit.');
  if (tip === null) return differenceOf(root, start, file);
  const none = (notDrawn: string): Difference => ({ file: file.path, state: file.state, text: '', cut: false, notDrawn });
  const diff = await runOwnerGit(root, ['diff', '--no-color', ...NO_PROGRAMS, '--unified=3', start, tip, '--', file.path], { maxOut: DIFFERENCE_MAX_BYTES, timeoutSeconds: 20 });
  if (diff.timedOut) return none('Comparing this file took too long.');
  if (diff.code !== 0 && !diff.cut) throw new GitProblem('Git could not compare this file.');
  if (/^Binary files .* differ$/m.test(diff.out) && !/^@@ /m.test(diff.out)) return none('This file is not text.');
  return { file: file.path, state: file.state, text: diff.out.replace(/\n$/, ''), cut: diff.cut, notDrawn: null };
}

/** Whether a folder is there and is a folder. */
export async function folderThere(folder: string): Promise<boolean> {
  if (!existsSync(folder)) return false;
  return lstat(folder).then(
    (stat) => stat.isDirectory(),
    () => false,
  );
}
