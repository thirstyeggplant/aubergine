import { useEffect, useState } from 'react';
import { DOCUMENT_SEARCH_MAX, documentNotes, showControl, type DocumentDetail } from '@aubergine/shared';
import { api, isSuperseded } from '../../api';
import { cutShort, documentWhen, lengthWords, shownDocuments, useDocuments } from '../../documents';
import { Markdown } from '../../markdown/Markdown';
import { Segmented } from '../../ui';
import { currentProjectId, useApp, useWatching } from '../../store';
import { WatchingNote } from '../../Watching';
import { registerSection } from '../registry';

/** Reads the list when the section or a document is shown, and again when a terminal's log says one more was handed in. Never on a timer. */
function useFreshDocuments(): boolean {
  const project = useApp(currentProjectId);
  const handedIn = useApp((s) => documentNotes(s.app?.sessions ?? []));
  const server = useApp((s) => s.server);
  // The documents are the owner's to read: nothing is asked for a watcher.
  const watching = useWatching();
  useEffect(() => {
    if (!watching) void useDocuments.getState().refresh();
  }, [project, handedIn, server, watching]);
  return watching;
}

/**
 * Every document handed in from a terminal of the project, the newest first: what it is called, where it came from and
 * when. The field over them searches: titles and terminal names at once, what the documents say a moment later, when
 * the server has answered; a row found by what it says shows the line around the match.
 */
function DocumentsSection() {
  const watching = useFreshDocuments();
  const all = useDocuments((s) => s.items);
  const status = useDocuments((s) => s.status);
  const query = useDocuments((s) => s.query);
  const found = useDocuments((s) => s.found);
  const searching = query.trim() !== '';
  const items = shownDocuments(all, query, found);
  const open = useApp((s) => (s.drawer?.section === 'documents' ? s.drawer.id : null));
  const now = new Date();
  if (watching)
    return (
      <div className="runs-section" data-testid="documents-section">
        <WatchingNote what="reading and removing the documents handed in" testid="documents-watching" />
      </div>
    );
  return (
    <div className="runs-section" data-testid="documents-section">
      {(all.length > 0 || searching) && (
        <div className="documents-search">
          <input
            className="list-search"
            type="search"
            value={query}
            maxLength={DOCUMENT_SEARCH_MAX}
            placeholder="Search documents"
            aria-label="Search documents: their titles, their terminals and what they say"
            onChange={(event) => useDocuments.getState().search(event.target.value)}
            onKeyDown={(event) => {
              // Escape empties the search first; with nothing typed it is the panel's.
              if (event.key !== 'Escape' || query === '') return;
              event.stopPropagation();
              useDocuments.getState().search('');
            }}
            data-testid="documents-search"
          />
          {searching && found === 'failed' && (
            <p className="documents-search-says" data-testid="documents-search-failed">
              What the documents say could not be searched. These match by title or terminal.
            </p>
          )}
          {searching && cutShort(found) && (
            <p className="documents-search-says" data-testid="documents-search-cut">
              Not every document was read through: a search reads a bounded amount, the newest first. The ones it did not read are listed too, and say so.
            </p>
          )}
        </div>
      )}
      {items.length === 0 ? (
        <p className="list-empty" data-testid="documents-empty">
          {searching
            ? found === null
              ? 'No title or terminal matches. Looking through what the documents say…'
              : 'No document matches.'
            : status === 'failed'
              ? 'The documents could not be read.'
              : 'Reports, plans and findings that agents hand in will be listed here. An agent hands one in from its terminal with: aubergine doc add report.md'}
        </p>
      ) : (
        <ul className="runs-list">
          {items.map((document) => (
            <li key={document.id}>
              <button
                type="button"
                className="runs-row"
                aria-current={open === document.id ? 'true' : undefined}
                title={document.title}
                onClick={() => useApp.getState().openDrawer({ section: 'documents', kind: 'document', id: document.id })}
                data-testid="documents-row"
                data-document={document.id}
              >
                <span className="list-state" aria-hidden="true">
                  ▤
                </span>
                <span className="runs-name">{document.title}</span>
                {document.notRead === true ? (
                  <span className="runs-where" data-testid="documents-not-read">
                    {document.sessionName}
                    {' · '}
                    Not read through
                  </span>
                ) : document.excerpt !== undefined ? (
                  <span className="runs-where" title={`${document.sessionName} · ${documentWhen(document.at, now)}`} data-testid="documents-excerpt">
                    {showControl(document.excerpt)}
                  </span>
                ) : (
                  <span className="runs-where">
                    {document.sessionName}
                    {' · '}
                    {documentWhen(document.at, now)}
                    {' · '}
                    {lengthWords(document.chars)}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * One document, read: where it came from, then what it says. **Read** draws its Markdown (`Markdown`: elements made
 * by the page, HTML in it as text, an address as a chip, nothing fetched); **As written** is its text exactly, in
 * which nothing is drawn or made a link. Which of the two is this drawer's own, and remembered nowhere.
 */
function DocumentDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const [view, setView] = useState<'read' | 'written'>('read');
  const [document, setDocument] = useState<DocumentDetail | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const there = useApp((s) => (document ? (s.whole?.sessions ?? s.app?.sessions ?? []).some((session) => session.id === document.sessionId) : false));
  useEffect(() => {
    let cancelled = false;
    setDocument(null);
    setProblem(null);
    api.getDocument(id).then(
      (read) => {
        if (!cancelled) setDocument(read);
      },
      (error: unknown) => {
        if (!cancelled && !isSuperseded(error)) setProblem('This document could not be read. It may have been removed.');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id]);
  if (problem) return <p className="list-empty">{problem}</p>;
  if (!document) return <p className="list-empty">Reading…</p>;
  const text = view === 'written' ? showControl(document.text) : '';
  const remove = (): void => {
    if (!window.confirm(`Remove “${document.title}”?\n\nIt is removed for good and cannot be brought back.`)) return;
    setBusy(true);
    api.removeDocument(document.id).then(
      () => {
        void useDocuments.getState().refresh();
        useApp.getState().say('Removed the document.');
        onClose();
      },
      (error: unknown) => {
        setBusy(false);
        if (!isSuperseded(error)) setProblem('The document could not be removed.');
      },
    );
  };
  return (
    <div className="document-read" data-testid="document-read">
      <p className="document-facts" data-testid="document-facts">
        Handed in {document.by === 'user' ? 'by you' : 'by its agent'} from {document.sessionName}
        {there ? '' : ' (that terminal is gone)'}, {new Date(document.at).toLocaleString()}. {lengthWords(document.chars)}.
      </p>
      <div className="document-actions">
        {there && (
          <button type="button" onClick={() => useApp.getState().openDrawer({ section: 'terminals', kind: 'notes', id: document.sessionId })} data-testid="document-terminal">
            Open its terminal’s details
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(document.text).then(
              () => useApp.getState().say('Copied the document’s text.'),
              () => {},
            );
          }}
          data-testid="document-copy"
        >
          Copy text
        </button>
        <button type="button" className="danger-text quiet" disabled={busy} aria-busy={busy} onClick={remove} data-testid="document-remove">
          Remove…
        </button>
      </div>
      <Segmented
        label="How the document is shown"
        value={view}
        onChange={setView}
        options={[
          { value: 'read', label: 'Read', testid: 'document-view-read' },
          { value: 'written', label: 'As written', testid: 'document-view-written' },
        ]}
        className="document-view"
      />
      {view === 'read' ? (
        <Markdown text={document.text} testid="document-markdown" />
      ) : (
        <pre className="document-text" data-testid="document-text">
          {text}
        </pre>
      )}
    </div>
  );
}

registerSection({
  id: 'documents',
  title: 'Documents',
  says: 'Reports and plans the agents handed in, from every terminal.',
  order: 33,
  icon: '▤',
  useCount: () => useDocuments((s) => s.items.length) || null,
  Component: DocumentsSection,
  drawers: {
    document: {
      useTitle: (id) => useDocuments((s) => s.items.find((document) => document.id === id)?.title ?? 'Document'),
      Component: DocumentDrawer,
      returnTo: (id) => document.querySelector<HTMLElement>(`[data-testid="documents-row"][data-document="${id}"]`),
    },
  },
});
