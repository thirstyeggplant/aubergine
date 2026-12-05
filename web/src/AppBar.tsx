import { useMemo } from 'react';
import { forYou, type PageName } from '@aubergine/shared';
import { useWaitingWords } from './AttentionQueue';
import { waitingQueue } from './attention';
import { runCommand } from './commands';
import { ProjectSwitcher } from './projects/ProjectSwitcher';
import { itemsOfListing, useRepositoryListing } from './review/repository-source';
import { hint } from './shortcuts';
import { lookersWords } from './devices/words';
import { useApp, useWatching } from './store';
import { useEndedRuns } from './workflows/ended-runs';
import { Badge, Button, MenuButton, MenuItem } from './ui';
import { useNarrowPage } from './narrow';

/**
 * The one thing in the bar for what waits on the owner: a count, in the colour of waiting while it is not zero.
 * It opens the owner's list, which holds the terminals that wait, the drafts to read and the rest.
 */
function ForYou() {
  const whole = useApp((s) => s.whole);
  const ended = useEndedRuns((e) => e.items);
  // One number from one source: the items of the owner's list, over every project. The Queue's list is the same function.
  const list = useMemo(() => (whole ? forYou(whole, Date.now(), ended) : null), [whole, ended]);
  const total = list?.items.length ?? 0;
  const waiting = useWaitingWords();
  // Said apart for whoever asks: how many terminals wait, and how many things wait to be read.
  const waitingCount = useApp((s) => waitingQueue(s.whole?.sessions ?? [], s.whole?.runs ?? []).length);
  const reviews = useApp((s) => (s.whole?.drafts ?? []).filter((d) => d.status === 'waiting').length + (s.whole?.themeProposals.waiting.length ?? 0));
  // Workflow files in repositories that were never accepted, or changed since: they are read from the Workflows page, and are not items of the list.
  const files = itemsOfListing(useRepositoryListing()).length;
  return (
    <button type="button" className={total > 0 ? 'attention-button' : 'quiet'} onClick={() => runCommand('queue.open')} title={hint('queue.open', [`Everything that waits on you${total > 0 ? `: ${total}` : ''}`, waiting].filter(Boolean).join('. '))} data-testid="for-you" data-count={total} data-waiting={waitingCount} data-review={reviews + files}>
      For you
      {total > 0 && (
        <span className="for-you-count" data-testid="for-you-count">
          {total}
        </span>
      )}
    </button>
  );
}

/**
 * The top of the page: where you are (the name, the project), the screens that are
 * about the whole project, and at the right what waits for you. The canvases have
 * the row below to themselves, and the bar over a canvas holds only what acts on that canvas.
 */
/** The lines of the top bar's menu at a phone's width: the list of terminals first, then the pages, then what is the page's own. */
const PLACES: readonly (readonly [Parameters<typeof runCommand>[0], string, string, (PageName | null)?])[] = [
  ['canvas.show', 'Terminals', 'toolbar-canvas', null],
  ['queue.open', 'Runs', 'toolbar-runs', 'runs'],
  ['workflows.open', 'Workflows', 'toolbar-workflows', 'workflows'],
  ['library.open', 'Library', 'toolbar-library', 'library'],
  ['settings.show', 'Settings', 'toolbar-settings'],
  ['help.show', 'Help', 'toolbar-help'],
];

export function AppBar() {
  const live = useApp((s) => s.live);
  const watching = useWatching();
  const lookers = useApp((s) => s.lookers);
  const canvasId = useApp((s) => s.canvasId);
  const here = useMemo(() => lookersWords(lookers, canvasId), [lookers, canvasId]);
  useApp((s) => s.settings.shortcuts);
  const page = useApp((s) => s.page);
  const narrow = useNarrowPage();
  // A place in the app: the one being looked at is marked, and pressing it again leads back to the canvas.
  const screen = (command: Parameters<typeof runCommand>[0], words: string, title: string, testid: string, place?: PageName | null): React.ReactElement => (
    <Button kind="quiet" className={place !== undefined ? 'appbar-place' : undefined} aria-current={place !== undefined && place === page ? 'page' : undefined} onClick={() => runCommand(command)} title={hint(command, title)} data-testid={testid}>
      {words}
    </Button>
  );
  return (
    <header className="appbar" data-part="top-bar" data-testid="appbar">
      <span className="brand" data-testid="brand">
        Aubergine
      </span>
      <ProjectSwitcher />
      {/* One line under all of the places, from the first to the last; the stretch under the one being looked at is the accent. */}
      {!narrow && (
      <nav className="appbar-group appbar-places" aria-label="Places of this project">
        {screen('canvas.show', 'Canvas', 'The canvas, as you left it', 'toolbar-canvas', null)}
        {/* In the order work goes through them, as the strip under each page's name says. */}
        {screen('library.open', 'Library', 'Workflows and steps others published, to read and install', 'toolbar-library', 'library')}
        {screen('workflows.open', 'Workflows', 'Make, change and run workflows', 'toolbar-workflows', 'workflows')}
        {screen('queue.open', 'Runs', 'Work for agents, from waiting to done, and everything that waits on you', 'toolbar-runs', 'runs')}
      </nav>
      )}
      <span className="appbar-group appbar-status" role="group" aria-label="What needs you">
        {!live && <span className="warning">Reconnecting…</span>}
        {watching && (
          <Badge title="This device is a watcher on this server: you can look at everything here, and change nothing. What you try to change is refused." data-testid="watching">
            Watching
          </Badge>
        )}
        {here && (
          <Badge title={here.title} data-testid="lookers">
            {here.says}
          </Badge>
        )}
        <ForYou />
        {narrow ? (
          // At a phone's width the top bar is one row: the places and what is used seldom are the lines of one menu.
          <MenuButton label="Menu" kind="quiet" againstWindow title="The places of this project, Settings and Help" testid="appbar-menu" menuTestid="appbar-menu-list">
            {PLACES.map(([command, words, testid, place]) => (
              <MenuItem key={command} aria-current={place !== undefined && place === page ? 'page' : undefined} onClick={() => runCommand(command)} data-testid={testid}>
                {words}
              </MenuItem>
            ))}
          </MenuButton>
        ) : (
          <>
            {screen('settings.show', 'Settings', 'How the page looks, and notifications', 'toolbar-settings')}
            {screen('help.show', 'Help', 'What you can do here, and the keyboard shortcuts', 'toolbar-help')}
          </>
        )}
      </span>
    </header>
  );
}
