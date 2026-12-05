import { create } from 'zustand';
import { DOCUMENT_SEARCH_MAX, documentRowMatches, type DocumentListed } from '@aubergine/shared';
import { api, forgetOnSwitch } from './api';

/**
 * The documents handed in from terminals, as the server shown lists them for the project looked at. They are not in
 * the page's state: the list is read when it is shown, and again when a terminal's log says one more was handed in.
 * A document's text is read when it is opened, and kept nowhere.
 *
 * A search matches titles and terminal names at once, from the list the page has; what the documents say is searched
 * by the server, asked a moment after the last key, and an answer to a search that is no longer the one typed is
 * dropped. Nothing of a search is kept: not what was typed, not what was found.
 */

/** How long after the last key the server is asked. */
export const SEARCH_WAIT_MS = 250;

/** What a search of the server came to: nothing yet, what it found, or that it could not be asked. */
export type Found = { rows: DocumentListed[] } | 'failed' | null;

/** Whether the server left some documents unread: it reads a bounded amount, and lists what it did not read. */
export const cutShort = (found: Found): boolean => found !== null && found !== 'failed' && found.rows.some((row) => row.notRead === true);

/**
 * The rows to draw: all of them without a search; with one, what the server found for it, and until that is here
 * (or where it could not be asked) the rows whose title or terminal name matches.
 */
export function shownDocuments(items: readonly DocumentListed[], query: string, found: Found): readonly DocumentListed[] {
  if (query.trim() === '') return items;
  if (found !== null && found !== 'failed') return found.rows;
  return items.filter((row) => documentRowMatches(row, query));
}

interface Documents {
  items: DocumentListed[];
  /** False until a list was read; `failed` when the last reading could not be done. */
  status: 'unread' | 'read' | 'failed';
  /** What is searched for, as it was typed. */
  query: string;
  /** What the server found for `query`. */
  found: Found;
  refresh: () => Promise<void>;
  /** Searches for a text: the rows the page has at once, what the documents say a moment later. */
  search: (query: string) => void;
}

let asked = 0;
let searched = 0;
let waiting: ReturnType<typeof setTimeout> | null = null;

/** Asks the server for the search that is typed now. */
function askServer(): void {
  const mine = ++searched;
  const q = useDocuments.getState().query.trim().slice(0, DOCUMENT_SEARCH_MAX);
  if (q === '') return;
  api.searchDocuments(q).then(
    (page) => {
      // An answer to a search that is not the one typed any more is dropped.
      if (mine === searched) useDocuments.setState({ found: { rows: page.items } });
    },
    () => {
      if (mine === searched) useDocuments.setState({ found: 'failed' });
    },
  );
}

export const useDocuments = create<Documents>((set, get) => ({
  items: [],
  status: 'unread',
  query: '',
  found: null,
  refresh: async () => {
    const mine = ++asked;
    // What was found is of the list as it was: with a search typed, the server is asked again.
    if (get().query.trim() !== '') askServer();
    try {
      const page = await api.listDocuments();
      // An answer that was overtaken by a later question is dropped.
      if (mine === asked) set({ items: page.items, status: 'read' });
    } catch {
      if (mine === asked) set({ status: 'failed' });
    }
  },
  search: (query) => {
    if (waiting !== null) clearTimeout(waiting);
    waiting = null;
    // Whatever is on its way is for another search.
    searched += 1;
    set({ query, found: null });
    if (query.trim() !== '') waiting = setTimeout(askServer, SEARCH_WAIT_MS);
  },
}));

// Read from the server shown: another server's are not these.
forgetOnSwitch(() => {
  asked += 1;
  searched += 1;
  if (waiting !== null) clearTimeout(waiting);
  waiting = null;
  useDocuments.setState({ items: [], status: 'unread', query: '', found: null });
});

/** When a document was handed in, in a few words: the time today, else the date. */
export function documentWhen(at: string, now: Date): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return '';
  const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  if (sameDay) return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}

/** How long a document is, in words. */
export function lengthWords(chars: number): string {
  if (chars < 1000) return `${chars} ${chars === 1 ? 'character' : 'characters'}`;
  return `${(chars / 1000).toFixed(chars < 10_000 ? 1 : 0)}k characters`;
}
