import { DOCUMENTS_MAX, DOCUMENT_SEARCH_CHARS_MAX, documentExcerpt, documentNote, documentRowMatches, newId, type AddDocumentRequest, type DocumentDetail, type DocumentListed, type DocumentRow, type ProjectScope } from '@aubergine/shared';
import { MemoryDocumentStore, type DocumentStore } from './document-store';
import { ConflictError, NotFoundError, type Sessions } from './sessions';

/**
 * Documents handed in from terminals: kept through the `DocumentStore`, not in the state, with the terminal each came
 * from, and outliving it. Handing one in adds one entry to that terminal's note log, which says so with the title:
 * that entry is the only thing about a document that is in the state or in an event.
 */
export class Documents {
  /** What is kept, by ID. Read once at the start, and kept in step with the store by this class alone. */
  private readonly kept = new Map<string, DocumentDetail>();

  constructor(
    private readonly sessions: Sessions,
    private readonly store: DocumentStore = new MemoryDocumentStore(),
  ) {}

  async load(): Promise<void> {
    for (const document of await this.store.all()) this.kept.set(document.id, document);
  }

  private static row({ text: _text, ...row }: DocumentDetail): DocumentRow {
    return row;
  }

  /** Keeps a document handed in from a session. `by` is who sent it: the owner in the page, or anything else. */
  async add(sessionId: string, input: AddDocumentRequest, by: DocumentRow['by']): Promise<DocumentRow> {
    const session = this.sessions.get(sessionId);
    if (this.kept.size >= DOCUMENTS_MAX) throw new ConflictError(`${DOCUMENTS_MAX} documents are kept already, and no more are taken until the owner removes some. This is a limit, not something to get round: say so to your owner.`);
    const document: DocumentDetail = { id: newId(), title: input.title, sessionId, sessionName: session.name, projectId: session.projectId, by, at: new Date().toISOString(), chars: input.text.length, text: input.text };
    await this.store.add(document);
    this.kept.set(document.id, document);
    this.sessions.appendNote(sessionId, { author: by, kind: 'event', text: documentNote(document.title) });
    return Documents.row(document);
  }

  /** The documents of a project (null: of every project), the newest first, without their text. */
  list(scope: ProjectScope): DocumentRow[] {
    return [...this.kept.values()]
      .filter((document) => scope === null || document.projectId === scope)
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1))
      .map(Documents.row);
  }

  /**
   * The documents of a project whose title, terminal name or text holds `search`, whatever the capitals, the newest
   * first: a plain comparison of what is kept, made when asked, with no index and nothing remembered of it. A row
   * whose text matched carries one line around the first match. At most `maxChars` characters of text are read, the
   * newest documents first; past that a document is matched by its title and its terminal's name alone, and
   * `cutShort` says that this happened.
   */
  search(scope: ProjectScope, search: string, maxChars: number = DOCUMENT_SEARCH_CHARS_MAX): { rows: DocumentListed[]; cutShort: boolean } {
    const rows: DocumentListed[] = [];
    let read = 0;
    let cutShort = false;
    for (const row of this.list(scope)) {
      let excerpt: string | null = null;
      if (read + row.chars <= maxChars) {
        read += row.chars;
        excerpt = documentExcerpt(this.kept.get(row.id)?.text ?? '', search);
      } else cutShort = true;
      if (excerpt !== null) rows.push({ ...row, excerpt });
      else if (documentRowMatches(row, search)) rows.push(row);
    }
    return { rows, cutShort };
  }

  get(id: string): DocumentDetail {
    const document = this.kept.get(id);
    if (!document) throw new NotFoundError(`No document ${id}`);
    return document;
  }

  async remove(id: string): Promise<void> {
    this.get(id);
    await this.store.remove(id);
    this.kept.delete(id);
  }
}
