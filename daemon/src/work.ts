import path from 'node:path';
import { WORK_PLACES_MAX, keptPlaces, newId, sameWork, type ChangeEvent, type Difference, type FoundPullRequest, type Session, type Settings, type WorkDetail, type WorkPlace, type WorkPlaceDetail } from '@aubergine/shared';
import { GitProblem } from './git/copies';
import { checkoutOf, folderThere, plainBranch, startOfLater, tipOf, workDifference, workIn, type Checkout, type WorkRead } from './git/work';
import type { PullRequestFinder } from './found/pull-request';
import { ConflictError, NotFoundError, type Sessions } from './sessions';
import type { StateHub } from './state-hub';

export interface WorkOptions {
  /** Asks for a branch's pull request. Left out: none is ever asked for. */
  finder?: PullRequestFinder | null;
  settings: () => Promise<Settings>;
  /** The least time between two readings of one terminal that nobody asked for. */
  quietMs?: number;
  now?: () => number;
  onError?: (error: unknown) => void;
}

/** Not oftener than this, when it is a change of a session's status that asks and not a person. */
const QUIET_MS = 10_000;
/** The pull request of one place is asked for no more often than this. */
export const WORK_PULL_REQUEST_EVERY_MS = 60_000;
/** How many folders an agent's hooks named are remembered for one terminal until they are looked at. */
const NAMED_MAX = 8;

/**
 * What each terminal changed: the checkouts and branches it was seen to work in, and how much differs in each.
 *
 * A place is found by looking, never by being told what to believe: the folder the terminal is in, and a folder its
 * agent's hook said a command ran in, which is looked at only where it is a checkout of the repository the terminal
 * already works in. What differs is read when someone asks, and when the terminal changes its status or what it
 * waits for (a command ended, an agent went idle): at most once in ten seconds for one terminal, and never on a
 * timer of its own. Counts are state; file names and differences are not.
 *
 * A pull request is asked of the owner's own tool only when the owner reads what a terminal changed, at most once a
 * minute for a place; the one the terminal's own folder is found to have is taken over as it is found.
 *
 * It reads. Nothing here writes into a repository, switches a branch or fetches anything.
 */
export class Work {
  private readonly unsubscribe: () => void;
  private readonly lastRead = new Map<string, number>();
  private readonly waiting = new Map<string, NodeJS.Timeout>();
  private readonly named = new Map<string, Set<string>>();
  private readonly asked = new Map<string, number>();
  private readonly reading = new Map<string, Promise<unknown>>();
  private closed = false;

  constructor(
    private readonly hub: StateHub,
    private readonly sessions: Sessions,
    private readonly options: WorkOptions,
  ) {
    this.unsubscribe = hub.subscribe((event) => this.on(event));
  }

  close(): void {
    this.closed = true;
    this.unsubscribe();
    for (const timer of this.waiting.values()) clearTimeout(timer);
    this.waiting.clear();
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private on(event: ChangeEvent): void {
    if (event.type === 'session.closed') {
      const timer = this.waiting.get(event.sessionId);
      if (timer) clearTimeout(timer);
      this.waiting.delete(event.sessionId);
      this.lastRead.delete(event.sessionId);
      this.named.delete(event.sessionId);
      this.reading.delete(event.sessionId);
      return;
    }
    // A new terminal is looked at at once: where it starts is what everything after is told against.
    if (event.type === 'session.created') this.later(event.session.id);
    if (event.type === 'session.status' || event.type === 'session.attention') this.later(event.sessionId);
    // A pull request found for the terminal's own folder is the pull request of the place it is in.
    if (event.type === 'session.described' && event.change.found?.pullRequest) this.later(event.sessionId);
  }

  /** Reads in a while, unless it was read just now: then when that while is over, once. */
  private later(sessionId: string): void {
    if (this.closed || this.waiting.has(sessionId)) return;
    const quiet = this.options.quietMs ?? QUIET_MS;
    const last = this.lastRead.get(sessionId);
    const wait = last === undefined ? 0 : Math.max(Math.min(500, quiet), last + quiet - Date.now());
    const timer = setTimeout(() => {
      this.waiting.delete(sessionId);
      void this.read(sessionId).catch(this.options.onError ?? (() => {}));
    }, wait);
    timer.unref();
    this.waiting.set(sessionId, timer);
  }

  /**
   * An agent's hook said a command ran in this folder. It is remembered until the next look, and looked at only where
   * it turns out to be a checkout of the repository the terminal already works in.
   */
  seen(sessionId: string, folder: string): void {
    if (!path.isAbsolute(folder) || folder.includes('\0') || folder.length > 4096) return;
    const named = this.named.get(sessionId) ?? new Set<string>();
    if (named.size >= NAMED_MAX && !named.has(folder)) return;
    named.add(path.resolve(folder));
    this.named.set(sessionId, named);
    this.later(sessionId);
  }

  /** One reading at a time for a terminal: the next begins when the one before is over. */
  private read(sessionId: string, how: { pullRequests?: boolean } = {}): Promise<WorkPlaceDetail[]> {
    const before = this.reading.get(sessionId) ?? Promise.resolve();
    const next = before.catch(() => {}).then(() => this.readNow(sessionId, how));
    this.reading.set(sessionId, next);
    void next.catch(() => {}).finally(() => {
      if (this.reading.get(sessionId) === next) this.reading.delete(sessionId);
    });
    return next;
  }

  private async readNow(sessionId: string, how: { pullRequests?: boolean }): Promise<WorkPlaceDetail[]> {
    let session: Session;
    try {
      session = this.sessions.here(sessionId);
    } catch {
      return [];
    }
    this.lastRead.set(sessionId, Date.now());
    const places: WorkPlace[] = session.work.map((place) => ({ ...place }));
    const checkouts = new Map<string, Checkout | null>();
    const checkout = async (folder: string): Promise<Checkout | null> => {
      if (!checkouts.has(folder)) checkouts.set(folder, (await folderThere(folder)) ? await checkoutOf(folder) : null);
      return checkouts.get(folder) ?? null;
    };

    // Where the terminal is now, then where its agent's hooks said commands ran.
    const own = session.cwd && session.state !== 'exited' ? await checkout(session.cwd) : null;
    const named = [...(this.named.get(sessionId) ?? [])];
    this.named.delete(sessionId);
    const repositories = new Set<string>(own ? [own.common] : []);
    for (const place of places) {
      const at = await checkout(place.folder);
      if (at) repositories.add(at.common);
    }
    const seen: Checkout[] = own ? [own] : [];
    for (const folder of named) {
      const at = await checkout(folder);
      if (at && repositories.has(at.common) && !seen.some((known) => known.root === at.root)) seen.push(at);
    }
    for (const at of seen) {
      if (places.some((place) => place.folder === at.root && place.branch === at.branch)) continue;
      places.push({ id: newId(), folder: at.root, branch: at.branch, startCommit: await this.startFor(session, at, places), counts: null, pullRequest: null, gone: null });
    }

    const current = new Set<string>();
    const there = new Set<string>();
    const details: WorkPlaceDetail[] = [];
    const at = new Date(this.now()).toISOString();
    for (const place of places) {
      const now = await checkout(place.folder);
      let read: WorkRead | null = null;
      let gone: string | null = null;
      let isCurrent = false;
      try {
        if (!now) gone = 'Its folder is no longer there, or is no longer a checkout.';
        else if (now.branch === place.branch) {
          isCurrent = true;
          read = await workIn(place.folder, place.startCommit, null);
        } else if (place.branch === null) {
          // A commit by itself has no name to be found by again once the folder is on a branch.
          continue;
        } else {
          const tip = await tipOf(place.folder, place.branch);
          if (tip === null) gone = 'This branch is no longer in the repository.';
          else read = await workIn(place.folder, place.startCommit, tip);
        }
      } catch (error) {
        if (!(error instanceof GitProblem)) throw error;
        gone = 'The commit it started from can no longer be read.';
      }
      if (isCurrent && seen.some((known) => known.root === place.folder)) current.add(place.id);
      const counts = read ? { files: read.count, added: read.added, removed: read.removed, commits: read.commits, uncommitted: read.uncommitted, at } : place.counts;
      let pullRequest = place.pullRequest;
      // What was found for the terminal's own folder is this place's, while it is on this branch.
      if (isCurrent && own && own.root === place.folder && session.found?.pullRequest && session.found.branch === place.branch) pullRequest = session.found.pullRequest;
      const next: WorkPlace = { ...place, counts, pullRequest, gone };
      details.push({ place: next, current: isCurrent, files: read?.files ?? [], filesCut: read?.filesCut ?? false });
      if (now) there.add(place.id);
    }
    // The owner's tool is asked about every place at the same time: a slow answer for one holds up none of the others.
    if (how.pullRequests) {
      await Promise.all(
        details.map(async (detail) => {
          if (!there.has(detail.place.id) || detail.place.branch === null) return;
          const found = await this.pullRequestOf(detail.place, detail.current);
          if (found) detail.place = { ...detail.place, pullRequest: found };
        }),
      );
    }

    // The session may have gone while Git was asked, or the server been closed.
    if (this.closed || !this.sessions.has(sessionId)) return [];
    const kept = keptPlaces(
      details.map((detail) => detail.place),
      current,
    );
    const was = this.sessions.get(sessionId).work;
    if (!sameWork(was, kept)) this.hub.emit({ type: 'session.work', sessionId, work: kept.slice(0, WORK_PLACES_MAX) });
    const ids = new Set(kept.map((place) => place.id));
    return details.filter((detail) => ids.has(detail.place.id));
  }

  /**
   * The commit a new place is told against. In a working copy made for the session: where that started. For the
   * first place of a terminal: what is checked out now. For a later one: where the branch began, as far as can be told.
   */
  private async startFor(session: Session, at: Checkout, places: readonly WorkPlace[]): Promise<string> {
    const environment = this.hub.state.environments.find((e) => e.sessionId === session.id && e.folder === at.root && e.branch === at.branch);
    if (environment?.startCommit) return environment.startCommit;
    if (places.length === 0) return at.commit;
    return startOfLater(at.root, at.commit, places.find((place) => place.folder === at.root)?.startCommit ?? places[0]?.startCommit ?? null).catch(() => at.commit);
  }

  /** Asks the owner's own tool, where there is one and the setting allows it, at most once a minute for a place. */
  private async pullRequestOf(place: WorkPlace, current: boolean): Promise<FoundPullRequest | null> {
    const finder = this.options.finder;
    if (!finder || place.branch === null || !plainBranch(place.branch)) return null;
    const now = this.now();
    if (now - (this.asked.get(place.id) ?? -Infinity) < WORK_PULL_REQUEST_EVERY_MS) return null;
    if (!(await this.options.settings()).describe.pullRequests) return null;
    this.asked.set(place.id, now);
    if (this.asked.size > 2000) for (const id of [...this.asked.keys()].slice(0, 1000)) this.asked.delete(id);
    return finder.find(place.folder, current ? undefined : place.branch).catch(() => null);
  }

  /** What a session changed, read afresh: every place with its files by name. For the owner, each branch's pull request is asked for too. */
  async detail(sessionId: string, how: { pullRequests?: boolean } = {}): Promise<WorkDetail> {
    this.sessions.get(sessionId);
    return { places: await this.read(sessionId, how) };
  }

  /** The difference of one file in one place. The file must be one the place lists as different: no other path is opened. */
  async difference(sessionId: string, placeId: string, file: string): Promise<Difference> {
    const session = this.sessions.here(sessionId);
    const place = session.work.find((one) => one.id === placeId);
    if (!place) throw new NotFoundError('That is not one of the places this terminal worked in.');
    const now = (await folderThere(place.folder)) ? await checkoutOf(place.folder) : null;
    if (!now) throw new ConflictError('Its folder is no longer there, or is no longer a checkout.');
    try {
      let tip: string | null = null;
      if (now.branch !== place.branch) {
        tip = place.branch === null ? null : await tipOf(place.folder, place.branch);
        if (tip === null) throw new ConflictError('This branch is no longer in the repository.');
      }
      const listed = (await workIn(place.folder, place.startCommit, tip)).files.find((entry) => entry.path === file);
      if (!listed) throw new NotFoundError('That is not one of the files that differ there.');
      return await workDifference(place.folder, place.startCommit, tip, listed);
    } catch (error) {
      throw error instanceof GitProblem ? new ConflictError(error.message) : error;
    }
  }
}
