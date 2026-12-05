import { KEPT_SKILLS_PLUGIN, showControl } from '@aubergine/shared';
import { SkillWriteError, keptSkillsRoot, readKeptSkills, writeSkillStarter } from '../agent-skills';
import { UsageError } from './commands';

/**
 * `aubergine skill`: the skills Aubergine keeps for the agents it starts, where they are, and one to start from.
 * The folder is read and written with the server's own module; the server is not needed and nothing is started.
 * Only `new` writes: one folder with one file, never over anything that is there and never through a link.
 */

export type SkillCommand = { action: 'list' } | { action: 'path' } | { action: 'new'; name: string };

export function parseSkillCommand(words: readonly string[]): SkillCommand {
  const [action, ...rest] = words;
  if (action === undefined || action === 'list') {
    if (rest.length > 0) throw new UsageError('skill list takes no arguments');
    return { action: 'list' };
  }
  if (action === 'path') {
    if (rest.length > 0) throw new UsageError('skill path takes no arguments');
    return { action: 'path' };
  }
  if (action === 'new') {
    const [name, ...more] = rest;
    if (name === undefined || more.length > 0) throw new UsageError('skill new needs one name');
    return { action: 'new', name };
  }
  throw new UsageError('skill needs "list", "path" or "new <name>"');
}

export interface SkillCommandDeps {
  /** The data folder, from `dataDir()`. */
  dataDir: string;
  print: (text: string) => void;
  warn: (text: string) => void;
}

export async function runSkillCommand(command: SkillCommand, deps: SkillCommandDeps): Promise<number> {
  if (command.action === 'path') {
    deps.print(keptSkillsRoot(deps.dataDir));
    return 0;
  }
  if (command.action === 'new') {
    try {
      const written = await writeSkillStarter(deps.dataDir, command.name);
      deps.print(`Wrote ${written}. Change it to say what an agent should do. An agent Aubergine starts from now on has it as /${KEPT_SKILLS_PLUGIN}:${command.name}; one that is already running does not.`);
      return 0;
    } catch (error) {
      if (!(error instanceof SkillWriteError)) throw error;
      deps.warn(showControl(error.message));
      return 1;
    }
  }
  const kept = await readKeptSkills(deps.dataDir);
  if (kept.names.length === 0 && kept.problem === null) deps.print('No skill is kept yet. aubergine skill new <name> writes one to start from.');
  for (const name of kept.names) deps.print(`${KEPT_SKILLS_PLUGIN}:${name}`);
  if (kept.problem !== null) {
    deps.warn(showControl(kept.problem));
    return 1;
  }
  if (kept.names.length > 0) deps.warn('These are handed to every agent Aubergine starts. An agent you start yourself by typing its command does not get them.');
  return 0;
}
