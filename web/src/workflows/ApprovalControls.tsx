import { useEffect, useState } from 'react';
import { CHECKS_WORDS, RUN_COMMENT_MAX, showControl, type Run } from '@aubergine/shared';
import { api } from '../api';
import { LinkChip } from '../links/LinkChip';
import { useApp, useWatching } from '../store';
import { decideRun } from './actions';

/**
 * The two things a person can do with a run that waits for them: approve it,
 * or send it back to an earlier element with a comment. The run view and the
 * board both show this; neither decides anything itself.
 *
 * Where the run's terminal has a pull request, it is shown with how its checks stood when last asked, and asked again
 * when this opens in full (the server asks its tool at most once a minute). Checks that fail are said beside Approve.
 * That is advice: the decision is the person's either way.
 */
export function ApprovalControls({ run, elements, compact = false }: { run: Run; elements: readonly { id: string; name: string }[]; compact?: boolean }) {
  const [sending, setSending] = useState(false);
  const [comment, setComment] = useState('');
  const [to, setTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pullRequest = useApp((s) => s.whole?.sessions.find((session) => session.id === run.sessionId)?.found?.pullRequest ?? null);
  const waiting = run.status === 'awaiting';
  // Only a person who may decide is shown the decision: a watcher reads that the run waits, where that is said.
  const watching = useWatching();
  useEffect(() => {
    // Looked at again for the one who decides; nothing is asked for a watcher.
    if (waiting && !compact && !watching && run.sessionId) void api.lookAgain(run.sessionId).catch(() => {});
  }, [waiting, compact, watching, run.sessionId, run.currentElementId]);
  const failing = pullRequest?.checks === 'failing';
  const at = elements.findIndex((e) => e.id === run.currentElementId);
  const earlier = at > 0 ? elements.slice(0, at) : [];
  const target = to ?? earlier.at(-1)?.id ?? null;
  // One line of plain text: what a comment may be.
  const clean = comment.replace(/\s+/g, ' ').trim();
  const act = async (decision: Parameters<typeof decideRun>[1]): Promise<void> => {
    setBusy(true);
    const done = await decideRun(run.id, decision);
    setBusy(false);
    if (done) {
      setSending(false);
      setComment('');
    }
  };
  if (watching || run.status !== 'awaiting' || run.currentElementId === null) return null;
  const elementId = run.currentElementId;

  return (
    <div className={`approval-controls${compact ? ' is-compact' : ''}`} data-testid="approval-controls" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {pullRequest && !compact && (
        <p className="approval-pull-request" data-testid="approval-pull-request">
          <LinkChip url={pullRequest.url} kind="pull-request" label={`PR ${pullRequest.number}`} about={showControl(pullRequest.title)} state={pullRequest.state} checks={pullRequest.checks} testid="approval-pull-request-chip" />
          {failing && <span className="approval-checks-fail"> Its {CHECKS_WORDS.failing}, as last asked. You can still approve.</span>}
        </p>
      )}
      {(!compact || sending) && (
        <input
          value={comment}
          maxLength={RUN_COMMENT_MAX}
          placeholder={sending ? 'What should change? The agent is told this.' : 'A comment for whoever does the next step (optional)'}
          aria-label="Comment"
          onChange={(e) => setComment(e.target.value)}
          data-testid="approval-comment"
        />
      )}
      {sending ? (
        <>
          <label className="wf-inline">
            <span>Back to</span>
            <select value={target ?? ''} onChange={(e) => setTo(e.target.value)} data-testid="send-back-to">
              {earlier.map((element, index) => (
                <option key={element.id} value={element.id}>
                  {index + 1}. {element.name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" disabled={busy || clean === '' || target === null} onClick={() => target && void act({ sendBack: { elementId: target, comment: clean } })} data-testid="send-back-confirm">
            Send back
          </button>
          <button type="button" className="quiet" onClick={() => setSending(false)}>
            Cancel
          </button>
        </>
      ) : (
        <>
          <button type="button" disabled={busy} onClick={() => void act({ approve: { elementId, ...(clean ? { comment: clean } : {}) } })} data-testid="approve" title={failing ? `The pull request's ${CHECKS_WORDS.failing}, as last asked` : undefined}>
            {failing ? 'Approve anyway' : 'Approve'}
          </button>
          <button type="button" className="quiet" disabled={busy || earlier.length === 0} title={earlier.length === 0 ? 'There is no earlier step to send it back to' : 'Send it back to an earlier step, with a comment the agent is told'} onClick={() => setSending(true)} data-testid="send-back">
            Send back…
          </button>
        </>
      )}
    </div>
  );
}
