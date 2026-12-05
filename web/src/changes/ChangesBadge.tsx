import { memo } from 'react';
import { workTotals, workWords, type Session } from '@aubergine/shared';
import { useApp } from '../store';

/**
 * On a terminal that changed something: the lines added and removed over every branch it worked in, and its pull
 * requests. Pressed for the files and their differences. It is drawn from the counts the page already has: nothing
 * is asked for it.
 */
export const ChangesBadge = memo(function ChangesBadge({ session, where }: { session: Session; where: 'title' | 'row' }) {
  const totals = workTotals(session.work);
  const requests = totals.pullRequests;
  return (
    <button
      type="button"
      className={`copy-chip changes-badge nodrag${where === 'row' ? ' is-row' : ''}`}
      title={`${workWords(session.work)} · Click for what changed`}
      aria-label={`What changed: ${workWords(session.work)}`}
      onClick={(event) => {
        event.stopPropagation();
        useApp.getState().viewChanges(session.id);
      }}
      data-testid="changes-badge"
      data-files={totals.files}
      data-added={totals.added}
      data-removed={totals.removed}
      data-pull-requests={requests.length}
    >
      {totals.added > 0 && <span className="changes-added">+{totals.added}</span>}
      {totals.removed > 0 && <span className="changes-removed">{'−'}{totals.removed}</span>}
      {totals.files > 0 && totals.added === 0 && totals.removed === 0 && <span>{totals.files === 1 ? '1 file' : `${totals.files} files`}</span>}
      {requests.length === 1 ? <span className="changes-requests">PR {requests[0]?.number}</span> : requests.length > 1 ? <span className="changes-requests">{requests.length} PRs</span> : null}
    </button>
  );
});
