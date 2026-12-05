import { useEffect, useRef, useState } from 'react';
import { countsOfPlace, shortFolder, showControl, type Difference, type WorkDetail, type WorkFile, type WorkPlaceDetail } from '@aubergine/shared';
import { api } from '../api';
import { DifferenceText } from '../environment/EnvironmentPanel';
import { REVIEW_FILES_MAX, nextStop, patchText, reviewed, stillToRead } from './review';
import { LinkChip } from '../links/LinkChip';
import { useApp } from '../store';

/**
 * What one terminal changed: every checkout and branch it was seen to work in, with the pull request of each, the
 * files that differ there and the difference of each as text. Read when it opens, when the owner asks, and when
 * the server has read the counts again by itself.
 *
 * A place's files can be read one at a time or all in one column (at most `REVIEW_FILES_MAX`, each asked for as one
 * file is), with a step to the next change and the one before, and the text copied as it is drawn.
 *
 * What a file says is drawn as text, line by line, in text nodes: nothing in it is markup, and nothing in it is a
 * link. A branch's name and a file's name come from the repository and are drawn through `showControl`.
 */

const linesOf = (file: WorkFile): string => (file.added === null || file.removed === null ? '' : [file.added > 0 ? `+${file.added}` : '', file.removed > 0 ? `−${file.removed}` : ''].filter(Boolean).join(' '));

/** `open`: the file that is read, `null` where every file is, `undefined` where none of this place is. */
function Place({ detail, open, onOpen }: { detail: WorkPlaceDetail; open: string | null | undefined; onOpen: (file: string | null) => void }) {
  const { place } = detail;
  const request = place.pullRequest;
  return (
    <section className="changes-place" data-testid="changes-place" data-branch={place.branch ?? ''} data-current={detail.current ? 'true' : 'false'}>
      <h3 className="changes-branch">
        <span className="changes-branch-name" data-testid="changes-branch">
          {place.branch === null ? 'No branch' : showControl(place.branch)}
        </span>
        {request && <LinkChip url={request.url} kind="pull-request" label={`PR ${request.number}`} about={showControl(request.title)} state={request.state} testid="changes-pull-request" />}
      </h3>
      <p className="sheet-note" data-testid="changes-counts">
        {place.counts ? countsOfPlace(place.counts) : 'Not read yet'}
        {' · '}
        <span title={showControl(place.folder)}>{showControl(shortFolder(place.folder))}</span>
        {' · '}
        since commit {place.startCommit.slice(0, 12)}
        {detail.current ? '' : ' · not checked out now: only what the branch holds'}
      </p>
      {place.gone && (
        <p className="sheet-note" role="status" data-testid="changes-gone">
          {place.gone} These are the last counts that were read.
        </p>
      )}
      {detail.files.length > 1 && (
        <button type="button" className="quiet changes-all" aria-pressed={open === null} onClick={() => onOpen(null)} data-testid="changes-all">
          Read all {detail.files.length} files
        </button>
      )}
      <ul>
        {detail.files.map((entry) => (
          <li key={entry.path}>
            <button type="button" className={`copy-file is-${entry.state}${open === entry.path ? ' is-open' : ''}`} aria-pressed={open === entry.path} onClick={() => onOpen(entry.path)} title={`${entry.state}${entry.committed ? '' : ', not committed'}`} data-testid="changes-file" data-state={entry.state}>
              <span className="copy-file-mark">{entry.state === 'added' ? '+' : entry.state === 'removed' ? '−' : '~'}</span>
              <span className="copy-file-name">{showControl(entry.path)}</span>
              {linesOf(entry) !== '' && <span className="copy-file-loose">{linesOf(entry)}</span>}
              {!entry.committed && <span className="copy-file-loose">not committed</span>}
            </button>
          </li>
        ))}
      </ul>
      {detail.filesCut && <p className="sheet-note">There are more files than are listed.</p>}
    </section>
  );
}

export function ChangesPanel() {
  const id = useApp((s) => s.viewingChanges);
  const session = useApp((s) => (id ? (s.app?.sessions.find((x) => x.id === id) ?? null) : null));
  const [detail, setDetail] = useState<WorkDetail | null>(null);
  const [open, setOpen] = useState<{ place: string; file: string | null } | null>(null);
  const [differences, setDifferences] = useState<Difference[] | null>(null);
  const [reading, setReading] = useState(false);
  const [limit, setLimit] = useState(REVIEW_FILES_MAX);
  const [notCopied, setNotCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState(0);

  // Read when it opens, when the owner asks, and when the server has read the counts again by itself.
  const stamp = `${id ?? ''} ${(session?.work ?? []).map((place) => `${place.id}:${place.counts?.at ?? ''}`).join(',')} ${asked}`;
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setError(null);
    void api.sessionChanges(id).then(
      (found) => !cancelled && setDetail(found as WorkDetail),
      (e: unknown) => !cancelled && setError((e as Error).message),
    );
    return () => {
      cancelled = true;
    };
  }, [stamp]); // eslint-disable-line react-hooks/exhaustive-deps -- `stamp` holds what it depends on
  useEffect(() => {
    setDetail(null);
    setOpen(null);
    setDifferences(null);
  }, [id]);
  // One file, or every file of the place one after another: each is asked for as one file is, and drawn as it comes.
  const openPlace = open ? (detail?.places.find((one) => one.place.id === open.place) ?? null) : null;
  const wanted = !open || !openPlace ? [] : open.file === null ? reviewed(openPlace.files, limit).files.map((entry) => entry.path) : [open.file];
  const more = open?.file === null && openPlace ? reviewed(openPlace.files, limit).more : 0;
  // What was read stays while the same place, as it was read then, is only asked for further: the next files are added.
  const readOf = `${id ?? ''} ${open?.place ?? ''} ${open?.file ?? ''} ${stamp}`;
  const wantedStamp = `${readOf} ${wanted.join('\n')}`;
  const kept = useRef<{ of: string; read: Difference[] }>({ of: '', read: [] });
  useEffect(() => {
    const before = kept.current.of === readOf ? kept.current.read : [];
    const { kept: have, rest } = stillToRead(wanted, before.map((one) => one.file));
    const read: Difference[] = before.slice(0, have);
    kept.current = { of: readOf, read };
    setDifferences(read.length > 0 ? [...read] : null);
    setNotCopied(false);
    if (!id || !open || rest.length === 0) return;
    let cancelled = false;
    setReading(true);
    void (async () => {
      for (const file of rest) {
        const found = await api.sessionChangesDifference(id, open.place, file).then(
          (answer) => answer as Difference,
          (e: unknown): Difference => ({ file, state: 'changed', text: '', cut: false, notDrawn: (e as Error).message }),
        );
        if (cancelled) return;
        read.push(found);
        setDifferences([...read]);
      }
      setReading(false);
    })();
    return () => {
      cancelled = true;
      setReading(false);
    };
  }, [wantedStamp]); // eslint-disable-line react-hooks/exhaustive-deps -- `wantedStamp` holds what it depends on

  // From one change to the next: the difference scrolls in its own box, and nothing else moves.
  const review = useRef<HTMLDivElement>(null);
  const stops = (): number[] => {
    const box = review.current;
    if (!box) return [];
    const top = box.getBoundingClientRect().top;
    return [...box.querySelectorAll('.is-place')].map((mark) => mark.getBoundingClientRect().top - top + box.scrollTop);
  };
  const step = (by: 1 | -1): void => {
    const box = review.current;
    const to = box ? nextStop(stops(), box.scrollTop, by) : null;
    if (box && to !== null) box.scrollTop = to;
  };
  const copy = (): void => {
    setNotCopied(false);
    const text = patchText(differences ?? []);
    void (navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard'))).then(
      () => useApp.getState().say('Copied the difference'),
      () => setNotCopied(true),
    );
  };

  // The panel takes the keyboard when it opens, so that Escape closes it from wherever it was opened.
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (id) panel.current?.focus();
  }, [id]);

  if (!id) return null;
  const close = (): void => useApp.getState().viewChanges(null);
  const places = detail?.places ?? [];
  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="dialog sheet copy-panel changes-panel" role="dialog" data-part="dialog" aria-label="What this terminal changed" data-testid="changes-panel" tabIndex={-1} ref={panel}>
        <header className="sheet-head">
          <h2>{session ? `What “${session.name}” changed` : 'Gone'}</h2>
          <span>
            <button type="button" className="quiet" onClick={() => setAsked(asked + 1)} data-testid="changes-refresh">
              Read again
            </button>
            <button type="button" className="quiet" onClick={close} data-testid="changes-close">
              Close
            </button>
          </span>
        </header>
        {!session ? (
          <p className="sheet-note">This terminal is no longer here.</p>
        ) : (
          <>
            <p className="sheet-note" data-testid="changes-words">
              Every branch this terminal was seen to work in, against where it started there. This is told from the files, not from who wrote them: another terminal in the same folder is told the same.
            </p>
            {error && <p className="dialog-error">{error}</p>}
            {detail === null && !error && <p className="sheet-note">Reading…</p>}
            {detail !== null && places.length === 0 && (
              <p className="sheet-note" data-testid="changes-none">
                Nothing is kept track of here: this terminal’s folder is not in a Git repository.
              </p>
            )}
            {places.length > 0 && (
              <div className="copy-changes">
                <div className="copy-files changes-places">
                  {places.map((one) => (
                    <Place key={one.place.id} detail={one} open={open?.place === one.place.id ? open.file : undefined} onOpen={(file) => {
                        setLimit(REVIEW_FILES_MAX);
                        setOpen({ place: one.place.id, file });
                      }} />
                  ))}
                </div>
                <div className="copy-difference">
                  {open === null ? (
                    <p className="sheet-note">Choose a file to read its difference, or read all the files of a branch in one column.</p>
                  ) : (
                    <>
                      <div className="changes-tools" data-testid="changes-tools">
                        <button type="button" className="quiet" onClick={() => step(-1)} disabled={!differences} data-testid="changes-previous">
                          Previous change
                        </button>
                        <button type="button" className="quiet" onClick={() => step(1)} disabled={!differences} data-testid="changes-next">
                          Next change
                        </button>
                        <button type="button" className="quiet" onClick={copy} disabled={reading || patchText(differences ?? []) === ''} data-testid="changes-copy">
                          Copy
                        </button>
                      </div>
                      {notCopied && (
                        <p className="dialog-error" role="status" data-testid="changes-not-copied">
                          This browser did not let the page copy. Select the text and copy it yourself.
                        </p>
                      )}
                      <div className="changes-review" ref={review} data-testid="changes-review" data-files={differences?.length ?? 0} data-reading={reading ? 'true' : 'false'}>
                        {(differences ?? []).map((one) => (
                          <section key={one.file} data-testid="changes-reviewed" data-file={one.file}>
                            {open.file === null && <h4 className="changes-file-head">{showControl(one.file)}</h4>}
                            <DifferenceText difference={one} />
                          </section>
                        ))}
                        {reading && <p className="sheet-note">Reading…</p>}
                      </div>
                      {more > 0 && !reading && (
                        <p className="sheet-note" data-testid="changes-more">
                          {more} more {more === 1 ? 'file is' : 'files are'} not in this column.{' '}
                          <button type="button" className="ui-button is-quiet" onClick={() => setLimit(limit + REVIEW_FILES_MAX)} data-testid="changes-read-more">
                            Read the next {Math.min(more, REVIEW_FILES_MAX)}
                          </button>
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
