import { useSyncExternalStore } from 'react';

/**
 * A short sound when a terminal starts waiting for the owner or its agent finishes. A choice of this browser, made
 * in Settings and off where nothing is remembered. The sound is made here, from two sine tones: no file is loaded.
 * A browser plays sound only for a page its person has pressed something in; where it will not, nothing is heard
 * and nothing is said.
 */
const KEY = 'aubergine.sound';
const listeners = new Set<() => void>();

/** What this browser remembers, read as wanted or not: off where nothing, or nothing readable, is remembered. */
export function soundWantedFrom(remembered: string | null): boolean {
  return remembered === 'on';
}

function load(): boolean {
  try {
    return soundWantedFrom(localStorage.getItem(KEY));
  } catch {
    return false;
  }
}

let wanted = load();

export function soundWanted(): boolean {
  return wanted;
}

export type Chime = 'waiting' | 'finished';

/** The notes of each sound, in Hz, one after another: two rising for "waiting for you", one for "finished". */
export const CHIME_NOTES: Record<Chime, readonly number[]> = { waiting: [660, 880], finished: [523] };
/** How long a note lasts, in seconds. */
export const NOTE_SECONDS = 0.16;

type AudioContextMaker = new () => AudioContext;
let context: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    const Maker = (window as unknown as { AudioContext?: AudioContextMaker; webkitAudioContext?: AudioContextMaker }).AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextMaker }).webkitAudioContext;
    if (!Maker) return null;
    context ??= new Maker();
    return context;
  } catch {
    return null;
  }
}

/** Plays one of the two sounds now, whatever is remembered. Whether it could be started. */
export function playChime(chime: Chime): boolean {
  const output = audio();
  if (!output) return false;
  try {
    void output.resume();
    CHIME_NOTES[chime].forEach((frequency, index) => {
      const from = output.currentTime + index * NOTE_SECONDS;
      const tone = output.createOscillator();
      const level = output.createGain();
      tone.type = 'sine';
      tone.frequency.value = frequency;
      // Quiet, and faded in and out so that a note does not click.
      level.gain.setValueAtTime(0, from);
      level.gain.linearRampToValueAtTime(0.12, from + 0.02);
      level.gain.linearRampToValueAtTime(0, from + NOTE_SECONDS);
      tone.connect(level).connect(output.destination);
      tone.start(from);
      tone.stop(from + NOTE_SECONDS);
    });
    return true;
  } catch {
    return false;
  }
}

/** Plays a sound where the owner switched sounds on in this browser. */
export function chime(kind: Chime): boolean {
  return wanted && playChime(kind);
}

/** Switches the sounds on or off. Called from the tick in Settings, so the first sound is heard at that click. */
export function wantSound(next: boolean): void {
  if (wanted === next) return;
  wanted = next;
  try {
    localStorage.setItem(KEY, next ? 'on' : 'off');
  } catch {
    // Not being able to remember this is harmless.
  }
  if (next) playChime('waiting');
  for (const listener of listeners) listener();
}

export function useSoundWanted(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, soundWanted);
}
