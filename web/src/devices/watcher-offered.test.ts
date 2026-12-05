import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COMMAND_IDS, type CommandId } from '@aubergine/shared';
import { COMMANDS, WATCHER_COMMANDS, offered, offeredHere } from '../commands';
import { terminalActions } from '../panel/sections/terminals';

const watching = { here: false, watching: true };
const owner = { here: true, watching: false };
const may = (state: typeof watching) => (id: CommandId) => offered(id, state);

describe('whether a command is offered, asked by its name', () => {
  it('answers as the palette does, for every command', () => {
    for (const command of COMMANDS) {
      expect(offered(command.id, watching), command.id).toBe(offeredHere(command, watching));
      expect(offered(command.id, owner), command.id).toBe(true);
    }
  });

  it('gives a watcher the places that are read, the Library with them, and nothing that makes or changes', () => {
    for (const id of ['canvas.show', 'library.open', 'workflows.open', 'queue.open', 'board.open', 'settings.show', 'help.show'] as const) expect(offered(id, watching), id).toBe(true);
    for (const id of ['terminal.new', 'terminal.rename', 'terminal.pin', 'terminal.prioritize', 'terminal.group', 'terminal.theme', 'terminal.end', 'terminal.park', 'terminal.moveToCanvas', 'canvas.rename', 'canvas.pin', 'projects.open', 'sharing.open', 'project.new', 'drafts.review', 'tour.start', 'agent.switchedOn', 'history.open', 'outside.open'] as const) {
      expect(offered(id, watching), id).toBe(false);
    }
  });
});

describe('the menu of a terminal, in its row and in its details', () => {
  const session = { state: 'open', pinned: false, rank: null } as Parameters<typeof terminalActions>[0];
  const where = { here: true, parked: false, canMove: true, hasNotes: true, desktop: true };

  it('is every line for the owner, as it was', () => {
    expect(terminalActions(session, { ...where, may: may(owner) })).toEqual(terminalActions(session, where));
    expect(terminalActions(session, where).map((action) => action.key)).toEqual(['details', 'rename', 'tags', 'pin', 'priority', 'group', 'theme', 'desktop', 'tab', 'move', 'park', 'end']);
  });

  it('is what looks for a watcher: the details and a browser tab', () => {
    expect(terminalActions(session, { ...where, may: may(watching) }).map((action) => action.key)).toEqual(['details', 'tab']);
  });

  it('never runs a command a watcher is not offered, wherever the terminal is', () => {
    for (const here of [true, false]) {
      for (const parked of [true, false]) {
        const lines = terminalActions(session, { ...where, here, parked, may: may(watching) });
        for (const line of lines) if (line.command) expect(WATCHER_COMMANDS.has(line.command), line.command).toBe(true);
        // Bringing a parked terminal back changes the canvas: not a line of a watcher's menu.
        if (parked) expect(lines.map((line) => line.key)).not.toContain('go');
      }
    }
    expect(terminalActions(session, { ...where, here: false, parked: true }).map((line) => line.key)).toContain('go');
  });
});

/** Every `.tsx` under `web/src` that is not a test. */
function components(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return components(path);
    return entry.name.endsWith('.tsx') && !entry.name.includes('.test.') ? [path] : [];
  });
}

describe('a component that draws a line for a command a watcher is not offered', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const ids = new Set<string>(COMMAND_IDS);
  /**
   * Mounted only where its command is offered, so it asks nothing itself: the terminals open elsewhere (the canvas
   * asks for `outside.open`), the token and activity screens (opened by their commands alone), and the dialog that
   * starts a run (opened from lines that are left out).
   */
  const MOUNTED_BY_ITS_COMMAND = new Set(['OutsidePanel.tsx', 'TokenScreen.tsx', 'workflows/RunDialog.tsx']);

  it('asks whether it is offered, or whether the page is watching', () => {
    const silent: string[] = [];
    for (const file of components(root)) {
      const name = relative(root, file).split('\\').join('/');
      const text = readFileSync(file, 'utf8');
      const named = [...text.matchAll(/(?:runCommand|actHere|onAct)\((?:[^,()]*,\s*)?'([a-zA-Z.]+)'\)/g)].map((match) => match[1] as string).filter((id) => ids.has(id));
      const closed = named.filter((id) => !WATCHER_COMMANDS.has(id));
      if (closed.length === 0 || MOUNTED_BY_ITS_COMMAND.has(name)) continue;
      if (!/\b(useOffered|offered|useWatching)\b/.test(text)) silent.push(`${name}: ${[...new Set(closed)].join(', ')}`);
    }
    expect(silent).toEqual([]);
  });

  it('is looked for among files that are there', () => {
    const names = new Set(components(root).map((file) => relative(root, file).split('\\').join('/')));
    for (const name of MOUNTED_BY_ITS_COMMAND) expect(names.has(name), name).toBe(true);
  });
});
