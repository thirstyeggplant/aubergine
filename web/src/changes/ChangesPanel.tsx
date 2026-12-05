import { useEffect, useRef, useState } from 'react';
import { countsOfPlace, shortFolder, showControl, type Difference, type WorkDetail, type WorkFile, type WorkPlaceDetail } from '@aubergine/shared';
import { api } from '../api';
import { DifferenceText } from '../environment/EnvironmentPanel';
import { LinkChip } from '../links/LinkChip';
import { useApp } from '../store';

/**
 * What one terminal changed: every checkout and branch it was seen to work in, with the pull request of each, the
 * files that differ there and the difference of each as text. Read when it opens, when the owner asks, and when
 * the server has read the counts again by itself.
 *
 * What a file says is drawn as text, line by line, in text nodes: nothing in it is markup, and nothing in it is a
 * link. A branch's name and a file's name come from the repository and are drawn through `showControl`.
 */

const linesOf = (file: WorkFile): string => (file.added === null || file.removed === null ? '' : [file.added > 0 ? `+${file.added}` : '', file.removed > 0 ? `−${file.removed}` : ''].filter(Boolean).join(' '));

function Place({ detail, open, onOpen }: { detail: WorkPlaceDetail; open: string | null; onOpen: (file: string) => void }) {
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
  const [open, setOpen] = useState<{ place: string; file: string } | null>(null);
  const [difference, setDifference] = useState<Difference | null>(null);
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
    setDifference(null);
  }, [id]);
  useEffect(() => {
    setDifference(null);
    if (!id || !open) return;
    let cancelled = false;
    void api.sessionChangesDifference(id, open.place, open.file).then(
      (found) => !cancelled && setDifference(found as Difference),
      (e: unknown) => !cancelled && setDifference({ file: open.file, state: 'changed', text: '', cut: false, notDrawn: (e as Error).message }),
    );
    return () => {
      cancelled = true;
    };
  }, [id, open, detail]);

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
                    <Place key={one.place.id} detail={one} open={open?.place === one.place.id ? open.file : null} onOpen={(file) => setOpen({ place: one.place.id, file })} />
                  ))}
                </div>
                <div className="copy-difference">{open === null ? <p className="sheet-note">Choose a file to read its difference.</p> : difference ? <DifferenceText difference={difference} /> : <p className="sheet-note">Reading…</p>}</div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
