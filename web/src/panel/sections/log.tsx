import { useMemo, useState } from 'react';
import { WithLinks } from '../../links/LinkChip';
import { logDays, whoWords } from '../../note-log';
import { useApp } from '../../store';
import { Segmented } from '../../ui';
import { wholeLog, type LogChoice } from '../../whole-log';
import { registerSection } from '../registry';

const CHOICES = [
  { value: 'all', label: 'Everything', testid: 'log-all' },
  { value: 'decisions', label: 'Decisions', testid: 'log-decisions' },
] as const;

/** The log of every terminal of the project in one list, the newest first, or the decisions alone. Each entry leads to its terminal's details. */
function LogSection() {
  const sessions = useApp((s) => s.app?.sessions);
  const [choice, setChoice] = useState<LogChoice>('all');
  const { lines, older } = useMemo(() => wholeLog(sessions ?? [], choice), [sessions, choice]);
  const days = logDays(lines.map((line) => ({ ...line, at: line.entry.at })), new Date());
  const open = (sessionId: string): void => useApp.getState().openDrawer({ section: 'terminals', kind: 'notes', id: sessionId });
  return (
    <div className="log-section" data-testid="log-section">
      <Segmented label="What is listed" value={choice} options={CHOICES} onChange={setChoice} />
      {lines.length === 0 && (
        <p className="list-empty" data-testid="log-empty">
          {choice === 'decisions' ? 'What is decided, and why, will be listed here. You tick “A decision” when you add to a terminal’s log; an agent marks one with: aubergine note --decision "…"' : 'What you and the agents add to each terminal’s log will be listed here, newest first.'}
        </p>
      )}
      {days.map((day, index) => (
        <section key={`${day.day}-${index}`} className="note-day" aria-label={day.label}>
          <h4 className="note-day-head">
            <time dateTime={day.day}>{day.label}</time>
          </h4>
          {day.entries.map(({ sessionId, sessionName, entry }) => (
            <article key={entry.id} className={`note-entry kind-${entry.kind}`} data-testid="log-entry" data-kind={entry.kind}>
              <button type="button" className="quiet ui-start log-terminal" title="Open this terminal’s details" onClick={() => open(sessionId)} data-testid="log-terminal">
                {sessionName}
              </button>
              <header>
                <span className="note-author">{whoWords(entry)}</span>
                <time dateTime={entry.at} title={new Date(entry.at).toLocaleString()}>
                  {new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </time>
              </header>
              <p>
                <WithLinks text={entry.text} />
              </p>
            </article>
          ))}
        </section>
      ))}
      {older > 0 && (
        <p className="list-empty" data-testid="log-older">
          {older} older {older === 1 ? 'entry is' : 'entries are'} not listed here. Each terminal’s own log has all of its entries.
        </p>
      )}
    </div>
  );
}

registerSection({
  id: 'log',
  title: 'Log',
  says: 'What every terminal noted and decided, newest first.',
  order: 35,
  icon: '≡',
  Component: LogSection,
});
