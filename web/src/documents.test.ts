import { describe, expect, it } from 'vitest';
import { documentNote, documentNotes } from '@aubergine/shared';
import { documentWhen, lengthWords } from './documents';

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
