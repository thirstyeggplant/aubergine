import { describe, expect, it } from 'vitest';
import { COMMANDS, WATCHER_COMMANDS, WATCHING_ONLY, notOffered, offeredHere } from '../commands';

describe('what a watcher is offered', () => {
  const watching = { here: false, watching: true };
  const owner = { here: false, watching: false };

  it('names only commands there are', () => {
    const ids = new Set<string>(COMMANDS.map((command) => command.id));
    for (const id of WATCHER_COMMANDS) expect(ids.has(id), id).toBe(true);
  });

  it('is what looks, moves the view or is about the page itself: nothing that makes, changes, types or ends', () => {
    const offered = COMMANDS.filter((command) => offeredHere(command, watching)).map((command) => command.id);
    for (const id of ['terminal.new', 'agent.new', 'canvas.new', 'frame.new', 'terminal.park', 'terminal.rename', 'terminal.tags', 'terminal.message', 'workflow.run', 'element.run', 'tokens.manage', 'devices.add', 'devices.show', 'terminal.peopleOnly', 'demo.remove', 'tour.start', 'project.new', 'drafts.review']) {
      expect(offered, id).not.toContain(id);
    }
    for (const id of ['palette.toggle', 'terminal.details', 'canvas.next', 'view.fit', 'attention.next', 'server.unlink', 'theme.choose', 'help.show']) expect(offered, id).toContain(id);
    // A theme is the page's own: choosing one changes nothing on the server watched.
    expect(offered.some((id) => id.startsWith('theme.use.'))).toBe(true);
  });

  it('says why, and leaves the owner everything it had', () => {
    const made = COMMANDS.find((command) => command.id === 'terminal.new')!;
    expect(notOffered(made, watching)).toBe(WATCHING_ONLY);
    expect(notOffered(made, owner)).toBeNull();
    expect(COMMANDS.filter((command) => !offeredHere(command, { here: true, watching: false }))).toEqual([]);
  });
});
