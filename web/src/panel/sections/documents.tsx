import { useEffect, useState } from 'react';
import { documentNotes, showControl, type DocumentDetail } from '@aubergine/shared';
import { api, isSuperseded } from '../../api';
import { documentWhen, lengthWords, useDocuments } from '../../documents';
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

/** Every document handed in from a terminal of the project, the newest first: what it is called, where it came from and when. */
function DocumentsSection() {
  const watching = useFreshDocuments();
  const items = useDocuments((s) => s.items);
  const status = useDocuments((s) => s.status);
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
      {items.length === 0 ? (
        <p className="list-empty" data-testid="documents-empty">
          {status === 'failed' ? 'The documents could not be read.' : 'Reports, plans and findings that agents hand in will be listed here. An agent hands one in from its terminal with: aubergine doc add report.md'}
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
                <span className="runs-where">
                  {document.sessionName}
                  {' · '}
                  {documentWhen(document.at, now)}
                  {' · '}
                  {lengthWords(document.chars)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One document, read: where it came from, then its text as text. Nothing in it is drawn as markup or made a link. */
function DocumentDrawer({ id, onClose }: { id: string; onClose: () => void }) {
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
  const text = showControl(document.text);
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
      <pre className="document-text" data-testid="document-text">
        {text}
      </pre>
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
