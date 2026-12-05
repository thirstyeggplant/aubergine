import { LOOKERS_MAX, type Looker } from '@aubergine/shared';

/** Who a tab is, as it is said to the owner's pages: asked each time, so that a device named again is said so. */
export type LookerIs = () => Pick<Looker, 'device' | 'person' | 'watching'>;

interface Looking {
  is: LookerIs;
  /** Null for a tab that is counted and told nothing: a watcher's. */
  tell: ((lookers: Looker[]) => void) | null;
  canvasId: string | null;
}

/**
 * Which signed-in tabs show which canvas, so that the owner's pages can say who else is looking. Memory only: not
 * state, not a change event, not a log, and nothing of it is kept when a tab goes. A tab is here once it has said
 * which canvas it shows. It is told to the owner's tabs alone; a watcher's tab is counted and told nothing, since a
 * watcher's view holds no device. This says which tabs are open on a canvas: not that anyone is in front of one.
 */
export class Lookers {
  private readonly all = new Set<Looking>();

  add(is: LookerIs, tell: Looking['tell']): Looking {
    const looking: Looking = { is, tell, canvasId: null };
    this.all.add(looking);
    return looking;
  }

  /** A tab says which canvas it shows. Said again for the same canvas, nobody is told. */
  looking(looking: Looking, canvasId: string): void {
    if (!this.all.has(looking) || looking.canvasId === canvasId) return;
    looking.canvasId = canvasId;
    this.say();
  }

  remove(looking: Looking): void {
    if (!this.all.delete(looking) || looking.canvasId === null) return;
    this.say();
  }

  /** Tells every tab that is told and shows a canvas; a tab that shows none (a terminal by itself) is told nothing. */
  private say(): void {
    const here = [...this.all].filter((one) => one.canvasId !== null).slice(0, LOOKERS_MAX);
    for (const one of this.all) {
      if (one.tell === null || one.canvasId === null) continue;
      one.tell(here.map((other) => ({ ...other.is(), canvasId: other.canvasId as string, you: other === one })));
    }
  }
}
