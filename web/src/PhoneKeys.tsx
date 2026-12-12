import { useState } from 'react';
import { inputProblem, needsUser, showControl, type NamedKey, type Session } from '@aubergine/shared';
import { api } from './api';
import { useNarrowPage } from './narrow';
import { useWatching } from './store';

/** The keys a phone's keyboard lacks and a terminal is waited on for. All are from `NAMED_KEYS`. */
const KEYS: readonly { key: NamedKey; label: string; title: string }[] = [
  { key: 'Escape', label: 'Esc', title: 'Press Escape: stops an agent that is working' },
  { key: 'Tab', label: 'Tab', title: 'Press Tab' },
  { key: 'Ctrl+C', label: 'Ctrl+C', title: 'Press Ctrl+C: stops the command that is running' },
  { key: 'Up', label: '↑', title: 'Press the up arrow' },
  { key: 'Down', label: '↓', title: 'Press the down arrow' },
  { key: 'Enter', label: 'Enter', title: 'Press Enter' },
];

/**
 * Under a terminal by itself, at a phone's width: what the terminal asks, the keys a phone's keyboard does not have,
 * and a line to type. Everything goes by the input route (`POST /v1/sessions/<id>/input`) as the owner, as the Type
 * tab of the details does: a key from `NAMED_KEYS`, or text checked by `inputProblem` first and typed exactly as it
 * is. The terminal itself still takes the phone's own keyboard when it is tapped; the line is for what that keyboard
 * does badly there (dictation, a word it would correct). Not drawn for a watcher, nor at a desk. `covered`: the
 * details or the note lie over the terminal, and the keys are put away with what was typed on the line kept.
 */
export function PhoneKeys({ session, covered = false }: { session: Session; covered?: boolean }) {
  const narrow = useNarrowPage();
  const watching = useWatching();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!narrow || watching || session.state !== 'open') return null;

  const send = (body: Parameters<typeof api.sendInput>[1], after?: () => void): void => {
    setBusy(true);
    setError(null);
    void api
      .sendInput(session.id, body)
      .then(
        () => after?.(),
        (e: unknown) => setError((e as Error).message),
      )
      .finally(() => setBusy(false));
  };
  const sendLine = (): void => {
    if (text === '' || busy) return;
    const problem = inputProblem(text, false);
    if (problem) {
      setError(problem.replace(/`(enter|paste|keys)`/g, '$1'));
      return;
    }
    send({ text, paste: false, enter: true }, () => setText(''));
  };

  const asks = needsUser(session.attention) ? session.attention : null;
  return (
    <div className="phone-keys" hidden={covered} data-testid="phone-keys">
      {asks && (
        <p className={`phone-asks ${asks.state === 'waiting' ? 'is-attention' : 'is-ok'}`} data-testid="phone-asks">
          <span className={`ui-badge ${asks.state === 'waiting' ? 'is-attention' : 'is-ok'}`}>{asks.state === 'waiting' ? 'waiting for you' : 'finished'}</span>
          {asks.message && <span className="phone-asks-words">{showControl(asks.message)}</span>}
        </p>
      )}
      <div className="phone-keys-row" role="group" aria-label="Press a key in this terminal">
        {KEYS.map(({ key, label, title }) => (
          <button key={key} type="button" className="ui-button" title={title} aria-label={title} disabled={busy} onClick={() => send({ keys: [key] })} data-testid={`phone-key-${key}`}>
            {label}
          </button>
        ))}
      </div>
      <form
        className="phone-line"
        onSubmit={(event) => {
          event.preventDefault();
          sendLine();
        }}
      >
        <input
          className="ui-field"
          type="text"
          value={text}
          enterKeyHint="send"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Type a line"
          aria-label="A line to type into this terminal, with Enter after it"
          onChange={(event) => setText(event.target.value)}
          data-testid="phone-line-text"
        />
        <button type="submit" className="ui-button is-primary" disabled={busy || text === ''} aria-busy={busy} data-testid="phone-line-send">
          Send
        </button>
      </form>
      {error && (
        <p className="dialog-error" role="alert" data-testid="phone-keys-error">
          {error}
        </p>
      )}
    </div>
  );
}
