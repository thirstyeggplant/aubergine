import { describe, expect, it } from 'vitest';
import { CHIME_NOTES, NOTE_SECONDS, chime, playChime, soundWantedFrom } from './sound';

describe('the sound of a terminal that waits', () => {
  it('is off unless this browser remembers that it was switched on', () => {
    expect(soundWantedFrom(null)).toBe(false);
    expect(soundWantedFrom('off')).toBe(false);
    expect(soundWantedFrom('something else')).toBe(false);
    expect(soundWantedFrom('on')).toBe(true);
  });

  it('is short: two notes at most, well under a second', () => {
    for (const notes of Object.values(CHIME_NOTES)) {
      expect(notes.length).toBeGreaterThan(0);
      expect(notes.length * NOTE_SECONDS).toBeLessThan(0.5);
    }
  });

  it('plays nothing where it was not switched on, and fails quietly where there is no sound', () => {
    expect(chime('waiting')).toBe(false);
    expect(playChime('finished')).toBe(false);
  });
});
