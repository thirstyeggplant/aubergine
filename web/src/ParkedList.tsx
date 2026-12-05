import { shortCommand, shortFolder } from '@aubergine/shared';
import { useEffect, useRef } from 'react';
import { runCommand } from './commands';
import { hint } from './shortcuts';
import { recapTitle } from './Recap';
import { useApp, useWatching } from './store';
import { parkedAt } from './terminal-rows';

/** Sessions taken off this canvas whose shells are still running, and the ones whose canvas is gone. */
export function ParkedList() {
  const sessions = useApp((s) => s.app?.sessions);
  const askToClose = useApp((s) => s.askToClose);
  // Bringing one back and ending one change something: a watcher reads the list.
  const watching = useWatching();
  const open = useApp((s) => s.panel === 'parked');
  const setOpen = (next: boolean): void => {
    if (next !== (useApp.getState().panel === 'parked')) useApp.getState().togglePanel('parked');
  };
  const root = useRef<HTMLDivElement>(null);

  const canvases = useApp((s) => s.app?.canvases);
  const canvasId = useApp((s) => s.canvasId);
  // A terminal parked from another canvas is listed there, not here.
  const parked = sessions && canvases ? parkedAt({ sessions, canvases }, canvasId) : [];
  /** Where a parked session came from, if that canvas still exists. */
  const fromCanvas = (id: string | undefined): string | null => {
    const canvas = canvases?.find((c) => c.id === id);
    return canvas ? `from ${canvas.name}` : null;
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  if (parked.length === 0) return null;

  // Showing a parked session restores it onto the canvas being looked at.
  const restore = (sessionId: string): void => {
    useApp.getState().goToTerminal(sessionId);
    if (parked.length === 1) setOpen(false);
  };

  return (
    <div className="parked" ref={root}>
      <button type="button" className="quiet" aria-expanded={open} title={hint('parked.open', 'Terminals put away from the canvas. Their shells keep running; one can be brought back.')} onClick={() => runCommand('parked.open')} data-testid="toolbar-parked">
        Parked {parked.length}
      </button>
      {open && (
        <div className="parked-panel" role="dialog" data-part="dialog" aria-label="Parked terminals">
          {parked.map((session) => (
            <div
              className="parked-row"
              key={session.id}
              data-testid="parked-row"
              // What it was about, when the pointer arrives.
              onMouseEnter={(event) => {
                event.currentTarget.title = recapTitle(session.id);
              }}
            >
              <div className="parked-info">
                <div>{session.name}</div>
                <div className="parked-detail">
                  {[fromCanvas(session.parkedFrom?.canvasId), session.command ? shortCommand(session.command) : null, shortFolder(session.cwd)].filter(Boolean).join(' · ') || 'running'}
                </div>
              </div>
              {!watching && (
                <button type="button" onClick={() => restore(session.id)}>
                  Restore
                </button>
              )}
              {!watching && (
              <button type="button" className="quiet" title="End: ends its shell and what runs in it, which frees its memory. Asks first." onClick={() => askToClose(session.id)}>
                End
              </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
