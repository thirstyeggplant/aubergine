import { describe, expect, it } from 'vitest';
import { DOCUMENT_EXCERPT_MAX, documentExcerpt, documentNote, documentNotes, documentRowMatches, type DocumentListed } from '@aubergine/shared';
import { cutShort, documentWhen, lengthWords, shownDocuments } from './documents';

describe('what a row says of a document', () => {
  it('says its length in words', () => {
    expect(lengthWords(1)).toBe('1 character');
    expect(lengthWords(102)).toBe('102 characters');
    expect(lengthWords(1500)).toBe('1.5k characters');
    expect(lengthWords(200_000)).toBe('200k characters');
  });

  it('says the time today and the date otherwise, and nothing for what is not a time', () => {
    const now = new Date(2026, 2, 2, 15, 0, 0);
    expect(documentWhen(new Date(2026, 2, 2, 9, 5, 0).toISOString(), now)).toMatch(/9:05|09:05/);
    expect(documentWhen(new Date(2026, 1, 20, 9, 5, 0).toISOString(), now)).toMatch(/20/);
    expect(documentWhen(new Date(2025, 1, 20, 9, 5, 0).toISOString(), now)).toMatch(/2025/);
    expect(documentWhen('not a time', now)).toBe('');
  });
});

describe('when the list of documents is read again', () => {
  it('counts the entries that say a document was handed in, and no other', () => {
    const entry = (kind: string, text: string): { kind: string; text: string } => ({ kind, text });
    expect(documentNotes([])).toBe(0);
    expect(
      documentNotes([
        { noteLog: [entry('event', documentNote('Findings')), entry('note', documentNote('Typed by hand, not an event')), entry('event', 'Something else happened')] },
        { noteLog: [entry('event', documentNote('A plan'))] },
      ]),
    ).toBe(2);
  });
});

describe('searching the documents', () => {
  const row = (title: string, sessionName: string, excerpt?: string): DocumentListed => ({ id: `0190c2a4-0000-7000-8000-${String(title.length).padStart(12, '0')}`, title, sessionName, sessionId: '0190c2a4-0000-7000-8000-000000000001', projectId: '0190c2a4-0000-7000-8000-000000000002', by: 'agent', at: '2026-03-02T09:00:00.000Z', chars: 10, ...(excerpt === undefined ? {} : { excerpt }) });
  const rows = [row('Findings', 'profiler'), row('A plan', 'planner'), row('Notes', 'reviewer')];

  it('a row matches by its title and its terminal, whatever the capitals', () => {
    expect(rows.filter((r) => documentRowMatches(r, 'PLAN')).map((r) => r.title)).toEqual(['A plan']);
    expect(rows.filter((r) => documentRowMatches(r, ' profil ')).map((r) => r.title)).toEqual(['Findings']);
    expect(rows.filter((r) => documentRowMatches(r, '.*'))).toEqual([]);
    expect(rows.filter((r) => documentRowMatches(r, ''))).toHaveLength(3);
  });

  it('shows every row without a search, the rows that match at once, and what the server found once it has answered', () => {
    expect(shownDocuments(rows, '  ', null)).toBe(rows);
    expect(shownDocuments(rows, 'plan', null).map((r) => r.title)).toEqual(['A plan']);
    // The server also found a document by what it says.
    const found = [row('A plan', 'planner'), row('Notes', 'reviewer', '…the plan was kept…')];
    expect(shownDocuments(rows, 'plan', { rows: found })).toBe(found);
    expect(cutShort({ rows: found })).toBe(false);
    // A document the server did not read is listed, and that is said.
    expect(cutShort({ rows: [...found, { ...row('Old', 'archivist'), notRead: true }] })).toBe(true);
    expect(cutShort(null) || cutShort('failed')).toBe(false);
    // Where it could not be asked, the rows that match stay.
    expect(shownDocuments(rows, 'plan', 'failed').map((r) => r.title)).toEqual(['A plan']);
  });

  it('an excerpt is one line around the first match, with nothing in it that is not plain text', () => {
    expect(documentExcerpt('The parser is called twice.', 'PARSER')).toBe('The parser is called twice.');
    expect(documentExcerpt('The parser is called twice.', 'lexer')).toBeNull();
    expect(documentExcerpt('anything', '  ')).toBeNull();
    const long = documentExcerpt(`${'before '.repeat(100)}\n# The\u0000 needle\u202e\r\n\tis here\n${'after '.repeat(100)}`, 'needle') ?? '';
    expect(long).toContain('# The needle is here after');
    expect(long.startsWith('…') && long.endsWith('…')).toBe(true);
    expect(long.length).toBeLessThanOrEqual(DOCUMENT_EXCERPT_MAX);
    expect(long).not.toMatch(/[\p{Cc}\u202a-\u202e]/u);
    // A letter whose lower case is longer does not move the place.
    expect(documentExcerpt(`${'İ'.repeat(30)} needle`, 'needle')).toContain('needle');
  });
});
