import { describe, expect, it } from 'vitest';
import { WORK_PLACES_MAX, applyEvent, countsOfPlace, createInitialState, keptPlaces, linesWords, newId, placeSays, sameWork, workShown, workTotals, workWords, Session, type WorkPlace } from './index';

const at = '2026-01-01T00:00:00.000Z';
const place = (over: Partial<WorkPlace> = {}, counts: Partial<NonNullable<WorkPlace['counts']>> | null = {}): WorkPlace => ({
  id: newId(),
  folder: '/work/project',
  branch: 'main',
  startCommit: 'a'.repeat(40),
  counts: counts === null ? null : { files: 0, added: 0, removed: 0, commits: 0, uncommitted: 0, at, ...counts },
  pullRequest: null,
  gone: null,
  ...over,
});
const request = (number: number): NonNullable<WorkPlace['pullRequest']> => ({ url: `https://github.com/acme/project/pull/${number}`, number, title: 'A change', state: 'open', checks: null });

describe('what a terminal changed, in words', () => {
  it('a place says something when a file differs, it holds a commit, or a pull request is known', () => {
    expect(placeSays(place())).toBe(false);
    expect(placeSays(place({}, null))).toBe(false);
    expect(placeSays(place({}, { files: 1 }))).toBe(true);
    expect(placeSays(place({}, { commits: 1 }))).toBe(true);
    expect(placeSays(place({ pullRequest: request(3) }))).toBe(true);
    expect(workShown([place(), place({}, null)])).toBe(false);
    expect(workShown([place(), place({}, { files: 2 })])).toBe(true);
  });

  it('adds the places up, and counts a pull request once', () => {
    const work = [place({ pullRequest: request(1) }, { files: 2, added: 10, removed: 3, uncommitted: 1 }), place({ branch: 'other', pullRequest: request(2) }, { files: 1, added: 4 }), place({ branch: 'again', pullRequest: request(2) }), place({ branch: 'quiet' })];
    expect(workTotals(work)).toMatchObject({ files: 3, added: 14, removed: 3, uncommitted: 1, places: 3 });
    expect(workTotals(work).pullRequests.map((found) => found.number)).toEqual([1, 2]);
    expect(workWords(work)).toBe('+14 −3 in 3 files on 3 branches · 1 not committed · 2 pull requests');
    expect(workWords([place({ pullRequest: request(7) }, { files: 1, added: 1 })])).toBe('+1 in 1 file · pull request 7 (open)');
    expect(workWords([place()])).toBe('nothing differs');
    expect(workWords([])).toBe('nothing differs');
  });

  it('says the lines and the counts of one place', () => {
    expect(linesWords({ added: 0, removed: 0 })).toBe('');
    expect(linesWords({ added: 5, removed: 0 })).toBe('+5');
    expect(linesWords({ added: 5, removed: 2 })).toBe('+5 −2');
    expect(countsOfPlace({ files: 0, added: 0, removed: 0, commits: 0, uncommitted: 0 })).toBe('nothing differs');
    expect(countsOfPlace({ files: 1, added: 0, removed: 0, commits: 0, uncommitted: 1 })).toBe('1 file, 1 not committed');
    expect(countsOfPlace({ files: 4, added: 12, removed: 3, commits: 2, uncommitted: 0 })).toBe('+12 −3 in 4 files, 2 commits');
    expect(countsOfPlace({ files: 0, added: 0, removed: 0, commits: 1, uncommitted: 0 })).toBe('no file differs, 1 commit');
  });

  it('two readings that differ only in when they were made are the same', () => {
    const one = place({}, { files: 1 });
    expect(sameWork([one], [{ ...one, counts: { ...(one.counts as NonNullable<WorkPlace['counts']>), at: '2026-02-02T00:00:00.000Z' } }])).toBe(true);
    expect(sameWork([one], [{ ...one, counts: { ...(one.counts as NonNullable<WorkPlace['counts']>), files: 2 } }])).toBe(false);
    expect(sameWork([one], [])).toBe(false);
  });

  it('keeps where the terminal is, what has something to say and what was not read yet; and never more than the limit', () => {
    const here = place({ branch: 'here' });
    const quiet = place({ branch: 'quiet' });
    const unread = place({ branch: 'unread' }, null);
    const said = place({ branch: 'said' }, { files: 1 });
    expect(keptPlaces([quiet, here, unread, said], new Set([here.id])).map((one) => one.branch)).toEqual(['here', 'unread', 'said']);
    const many = Array.from({ length: WORK_PLACES_MAX + 3 }, (_, index) => place({ branch: `b${index}` }, { files: 1 }));
    const kept = keptPlaces([here, ...many], new Set([here.id]));
    expect(kept).toHaveLength(WORK_PLACES_MAX);
    expect(kept[0]?.branch).toBe('here');
    expect(kept.at(-1)?.branch).toBe(`b${WORK_PLACES_MAX + 2}`);
  });

  it('is on a session from the first, empty, and replaced as a whole by its change', () => {
    const state = createInitialState(new Date(at));
    const session = Session.parse({ id: newId(), projectId: state.projects[0]?.id, name: 'one', createdAt: at, state: 'open', cwd: null, command: null });
    expect(session.work).toEqual([]);
    const work = [place({}, { files: 2 })];
    const after = applyEvent({ ...state, sessions: [session] }, { type: 'session.work', sessionId: session.id, work });
    expect(after.sessions[0]?.work).toEqual(work);
    expect(applyEvent(after, { type: 'session.work', sessionId: session.id, work: [] }).sessions[0]?.work).toEqual([]);
  });
});
