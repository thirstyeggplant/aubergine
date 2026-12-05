import { create } from 'zustand';
import type { DocumentRow } from '@aubergine/shared';
import { api, forgetOnSwitch } from './api';

/**
 * The documents handed in from terminals, as the server shown lists them for the project looked at. They are not in
 * the page's state: the list is read when it is shown, and again when a terminal's log says one more was handed in.
 * A document's text is read when it is opened, and kept nowhere.
 */

interface Documents {
  items: DocumentRow[];
  /** False until a list was read; `failed` when the last reading could not be done. */
  status: 'unread' | 'read' | 'failed';
  refresh: () => Promise<void>;
}

let asked = 0;

export const useDocuments = create<Documents>((set) => ({
  items: [],
  status: 'unread',
  refresh: async () => {
    const mine = ++asked;
    try {
      const page = await api.listDocuments();
      // An answer that was overtaken by a later question is dropped.
      if (mine === asked) set({ items: page.items, status: 'read' });
    } catch {
      if (mine === asked) set({ status: 'failed' });
    }
  },
}));

// Read from the server shown: another server's are not these.
forgetOnSwitch(() => {
  asked += 1;
  useDocuments.setState({ items: [], status: 'unread' });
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
