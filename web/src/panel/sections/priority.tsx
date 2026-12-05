import { useMemo } from 'react';
import { placeOfSession, rankedOf, RANKED_MAX, type AppState, type Session } from '@aubergine/shared';
import { addToPriority, moveRank, setRank } from '../../priority-actions';
import { useApp, useWatching } from '../../store';
import { rowFacts, rowState } from '../../terminal-rows';
import { MenuButton, MenuItem } from '../../ui';
import { registerSection } from '../registry';

/** Where a terminal is and what it is doing, in words: the second line of its row here. */
function whereWords(app: AppState, session: Session, now: number): string {
  const canvas = placeOfSession(app, session.id)?.canvas ?? null;
  const facts = rowFacts({ session, state: rowState(session), parked: canvas === null }, now);
  return [canvas?.name ?? null, facts.state?.text ?? null, facts.standing?.text ?? null].filter(Boolean).join(' · ');
}

/**
 * The priority list: the terminals the owner put on it, first first, on whichever canvas each is. A row is pressed
 * to go to its terminal; its menu changes its place or takes it off. The order is the terminals' own `rank`, which
 * the server keeps without gaps, so every change here is the ordinary change of one terminal.
 */
function PrioritySection() {
  // A watcher reads the list and goes to a terminal: adding, moving and taking off are left out.
  const watching = useWatching();
  const app = useApp((s) => s.app);
  const ranked = useMemo(() => (app ? rankedOf(app.sessions) : []), [app]);
  const others = useMemo(() => (app ? app.sessions.filter((session) => session.rank === null && session.state !== 'exited').sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })) : []), [app]);
  if (!app) return null;
  const now = Date.now();
  const full = ranked.length >= RANKED_MAX;
  return (
    <div className="runs-section" data-testid="priority-section">
      {/* The way to add one comes first, so that it keeps its place however long the list is; its menu scrolls. */}
      {!watching && (
      <div className="runs-foot priority-add">
        {full ? (
          <p className="ui-meta">The list holds {RANKED_MAX} terminals at most: take one off to add another.</p>
        ) : others.length > 0 ? (
          <MenuButton label="Add a terminal" kind="quiet" testid="priority-add" menuTestid="priority-add-menu" title="Put a terminal at the end of the priority list" againstWindow>
            {others.map((session) => (
              <MenuItem key={session.id} hint={placeOfSession(app, session.id)?.canvas.name ?? 'Parked'} onClick={() => addToPriority(session.id)} data-testid="priority-add-item" data-session={session.id}>
                {session.name}
              </MenuItem>
            ))}
          </MenuButton>
        ) : (
          ranked.length === 0 && <p className="ui-meta">Start a terminal first: there is none to put on the list.</p>
        )}
      </div>
      )}
      {ranked.length === 0 ? (
        <p className="list-empty">The terminals you put here stand in the order you give them: what to look at first, first.</p>
      ) : (
        <ol className="priority-list" data-testid="priority-list">
          {ranked.map((session, index) => (
            <li key={session.id} className="priority-item" data-testid="priority-item" data-session={session.id}>
              <button type="button" className="runs-row" title={`Go to ${session.name}`} onClick={() => useApp.getState().goToTerminal(session.id)} data-testid="priority-row">
                <span className="priority-place" aria-label={`Place ${index + 1}`}>
                  {index + 1}
                </span>
                <span className="runs-name">{session.name}</span>
                <span className="runs-where">{whereWords(app, session, now)}</span>
              </button>
              {!watching && (
              <MenuButton more label={`Place of ${session.name} on the priority list`} testid="priority-more" menuTestid="priority-menu" againstWindow>
                <MenuItem disabled={index === 0} onClick={() => moveRank(session.id, -1)} data-testid="priority-up">
                  Move up
                </MenuItem>
                <MenuItem disabled={index === ranked.length - 1} onClick={() => moveRank(session.id, 1)} data-testid="priority-down">
                  Move down
                </MenuItem>
                <MenuItem disabled={index === 0} onClick={() => setRank(session.id, 1)} data-testid="priority-top">
                  Move to the top
                </MenuItem>
                <MenuItem onClick={() => setRank(session.id, null)} data-testid="priority-remove">
                  Take off the list
                </MenuItem>
              </MenuButton>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

registerSection({
  id: 'priority',
  title: 'Priority',
  says: 'Your terminals in the order you ranked them: what to look at first.',
  order: 12,
  icon: '↕',
  useCount: () => useApp((s) => s.app?.sessions.reduce((count, session) => count + (session.rank !== null ? 1 : 0), 0) ?? 0) || null,
  Component: PrioritySection,
});
