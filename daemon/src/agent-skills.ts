import { closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmdirSync, unlinkSync, writeSync } from 'node:fs';
import { lstat, mkdir, open, readdir } from 'node:fs/promises';
import path from 'node:path';
import { KEPT_SKILLS_DIR, KEPT_SKILLS_MAX, SKILL_FILE, keptSkillNameProblem, keptSkillStarter, keptSkillsManifest } from '@aubergine/shared';

/**
 * The skills Aubergine keeps for the agents it starts: `agent-skills/` in the data folder. This module is the one
 * place that folder is looked at and written. It is laid out as a plugin of the agent, and the folder is named on
 * the launch line of an agent Aubergine starts; nothing is written into the agent's own configuration.
 *
 * Nothing in a skill is read here: only which folders hold a `SKILL.md`. The folder is handed over whole, and the
 * agent that loads it follows links; so a link anywhere in it, a skill's folder included, means it is not handed
 * over at all, and that is said. What is written here is the manifest (only where there is none), a starter by
 * `aubergine skill new`, and a skill of the library that the owner read and accepted: never over anything that is
 * there (but the file such an install wrote, when the owner accepts its newer version), never through a link.
 */

export interface KeptSkills {
  /** The folder, whether or not it is there. */
  root: string;
  /** The skills in it, by name, sorted. */
  names: string[];
  /** Why none of them is handed to an agent, in a sentence, or null. */
  problem: string | null;
}

export const keptSkillsRoot = (dataDir: string): string => path.join(dataDir, KEPT_SKILLS_DIR);

type Kind = 'missing' | 'folder' | 'file' | 'link' | 'other';

async function kindOf(file: string): Promise<Kind> {
  try {
    const stats = await lstat(file);
    return stats.isSymbolicLink() ? 'link' : stats.isDirectory() ? 'folder' : stats.isFile() ? 'file' : 'other';
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'other';
  }
}

/** What is kept now, read afresh. A folder that is not there is no skills and no problem. */
export async function readKeptSkills(dataDir: string): Promise<KeptSkills> {
  const root = keptSkillsRoot(dataDir);
  const none = (problem: string | null): KeptSkills => ({ root, names: [], problem });
  const folder = path.join(root, 'skills');
  for (const [place, words] of [
    [root, KEPT_SKILLS_DIR],
    [folder, `${KEPT_SKILLS_DIR}/skills`],
  ] as const) {
    const kind = await kindOf(place);
    if (kind === 'missing') return none(null);
    if (kind === 'link') return none(`${words} is a link, and links are not followed. No kept skill is handed to an agent.`);
    if (kind !== 'folder') return none(`${words} is not a folder. No kept skill is handed to an agent.`);
  }
  let entries: string[];
  try {
    entries = (await readdir(folder)).filter((name) => !name.startsWith('.')).sort();
  } catch {
    return none(`${KEPT_SKILLS_DIR}/skills could not be listed. No kept skill is handed to an agent.`);
  }
  const names: string[] = [];
  const wrong: string[] = [];
  for (const name of entries.slice(0, KEPT_SKILLS_MAX + 1)) {
    const kind = await kindOf(path.join(folder, name));
    // Named only when it is a name a skill could have: anything else is counted, never printed.
    const shown = keptSkillNameProblem(name) === null ? name : 'one with a name a skill cannot have';
    if (kind === 'link') wrong.push(`${shown} is a link`);
    else if (kind !== 'folder') continue;
    else if (keptSkillNameProblem(name) !== null) wrong.push(`${shown} is there`);
    else {
      const file = await kindOf(path.join(folder, name, SKILL_FILE));
      if (file === 'file') names.push(name);
      else if (file === 'link') wrong.push(`${shown} has a ${SKILL_FILE} that is a link`);
    }
  }
  if (entries.length > KEPT_SKILLS_MAX) return { root, names, problem: `There are more than ${KEPT_SKILLS_MAX} folders in ${KEPT_SKILLS_DIR}/skills. No kept skill is handed to an agent.` };
  if (wrong.length > 0) return { root, names, problem: `In ${KEPT_SKILLS_DIR}/skills, ${wrong.slice(0, 3).join(', ')}${wrong.length > 3 ? `, and ${wrong.length - 3} more are wrong` : ''}. Links are not followed and a skill has a plain name, so no kept skill is handed to an agent until that is put right.` };
  return { root, names, problem: null };
}

/** Writes a file only where no name is there, a link included. False when something was there. */
async function writeNew(file: string, text: string): Promise<boolean> {
  let handle;
  try {
    handle = await open(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EEXIST' || code === 'ELOOP') return false;
    throw error;
  }
  try {
    await handle.writeFile(text, 'utf8');
  } finally {
    await handle.close();
  }
  return true;
}

/**
 * The folder to name on an agent's launch line, or null: when there is no skill, or something in the folder is
 * wrong. The manifest is written first where there is none, so that the plugin has the name the skills are called by.
 */
export async function keptSkillsFolderForAgents(dataDir: string): Promise<string | null> {
  const kept = await readKeptSkills(dataDir);
  if (kept.problem !== null || kept.names.length === 0) return null;
  const manifestFolder = path.join(kept.root, '.claude-plugin');
  const kind = await kindOf(manifestFolder);
  if (kind === 'link' || kind === 'file' || kind === 'other') return null;
  try {
    if (kind === 'missing') await mkdir(manifestFolder);
    if ((await kindOf(path.join(manifestFolder, 'plugin.json'))) === 'link') return null;
    await writeNew(path.join(manifestFolder, 'plugin.json'), keptSkillsManifest());
  } catch {
    return null;
  }
  return kept.root;
}

/** Why a starter was not written, in a sentence. */
export class SkillWriteError extends Error {}

/** Writes a skill to start from, `skills/<name>/SKILL.md`: never over anything that is there, never through a link. */
export async function writeSkillStarter(dataDir: string, name: string): Promise<string> {
  const nameProblem = keptSkillNameProblem(name);
  if (nameProblem) throw new SkillWriteError(nameProblem);
  if ((await kindOf(dataDir)) !== 'folder') throw new SkillWriteError(`The data folder (${dataDir}) is not there. Nothing was written: start the server once, or make the folder.`);
  const root = keptSkillsRoot(dataDir);
  const folder = path.join(root, 'skills');
  for (const place of [root, folder]) {
    const kind = await kindOf(place);
    if (kind === 'missing') await mkdir(place);
    else if (kind !== 'folder') throw new SkillWriteError(`${place} is ${kind === 'link' ? 'a link, and links are not followed' : 'not a folder'}. Nothing was written.`);
  }
  const own = path.join(folder, name);
  try {
    await mkdir(own);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new SkillWriteError(`There is already something named ${name} in ${folder}. Nothing was written.`);
    throw new SkillWriteError(`${own} could not be made: ${(error as Error).message}`);
  }
  const file = path.join(own, SKILL_FILE);
  if (!(await writeNew(file, keptSkillStarter(name)))) throw new SkillWriteError(`There is already a ${SKILL_FILE} in ${own}. Nothing was written.`);
  return file;
}

/* ---------- A skill installed from the library: the owner read it and accepted its digest ---------- */

const kindNow = (file: string): Kind => {
  try {
    const stats = lstatSync(file);
    return stats.isSymbolicLink() ? 'link' : stats.isDirectory() ? 'folder' : stats.isFile() ? 'file' : 'other';
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'other';
  }
};

/** The folders down to a skill's own, each a real folder; null where one is a link, is something else, or is not there. */
function placeOf(dataDir: string, name: string): string | null {
  if (keptSkillNameProblem(name) !== null) return null;
  const root = keptSkillsRoot(dataDir);
  const own = path.join(root, 'skills', name);
  return [root, path.join(root, 'skills'), own].every((place) => kindNow(place) === 'folder') ? own : null;
}

/** The text of a kept skill's file; null when it is not there as a regular file below real folders. */
export function keptSkillText(dataDir: string, name: string): string | null {
  const own = placeOf(dataDir, name);
  if (own === null) return null;
  let handle: number;
  try {
    handle = openSync(path.join(own, SKILL_FILE), constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return null;
  }
  try {
    return readFileSync(handle, 'utf8');
  } catch {
    return null;
  } finally {
    closeSync(handle);
  }
}

/** Writes a skill the owner accepted, `skills/<name>/SKILL.md`: never where anything of that name is, never through a link. */
export function installKeptSkill(dataDir: string, name: string, text: string): void {
  const nameProblem = keptSkillNameProblem(name);
  if (nameProblem) throw new SkillWriteError(nameProblem);
  if (kindNow(dataDir) !== 'folder') throw new SkillWriteError('The data folder is not there.');
  const root = keptSkillsRoot(dataDir);
  const folder = path.join(root, 'skills');
  for (const place of [root, folder]) {
    const kind = kindNow(place);
    if (kind === 'missing') mkdirSync(place);
    else if (kind !== 'folder') throw new SkillWriteError(`${path.relative(dataDir, place)} in the data folder is ${kind === 'link' ? 'a link, and links are not followed' : 'not a folder'}.`);
  }
  if (readdirSync(folder).filter((entry) => !entry.startsWith('.')).length >= KEPT_SKILLS_MAX) throw new SkillWriteError(`${KEPT_SKILLS_MAX} skills are kept already, and with more none is handed to an agent.`);
  const own = path.join(folder, name);
  try {
    mkdirSync(own);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new SkillWriteError(`A skill named ${name} is kept already.`);
    throw new SkillWriteError(`The folder of the skill ${name} could not be made.`);
  }
  let handle: number;
  try {
    handle = openSync(path.join(own, SKILL_FILE), constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644);
  } catch {
    rmdirSync(own);
    throw new SkillWriteError(`The file of the skill ${name} could not be written.`);
  }
  try {
    writeSync(handle, text);
  } finally {
    closeSync(handle);
  }
}

/** Puts a newer version in place of a kept skill's file, whole: written beside it first, so that it is never half there. Throws where the file is not there. */
export function replaceKeptSkill(dataDir: string, name: string, text: string): void {
  const own = placeOf(dataDir, name);
  if (own === null || kindNow(path.join(own, SKILL_FILE)) !== 'file') throw new SkillWriteError(`No skill named ${name} is kept.`);
  // Beside the skills, not among them: a file half written is never in a folder an agent is handed as a skill.
  const tmp = path.join(keptSkillsRoot(dataDir), `.${name}.${process.pid}.tmp`);
  if (kindNow(tmp) !== 'missing') unlinkSync(tmp);
  const handle = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644);
  try {
    writeSync(handle, text);
  } finally {
    closeSync(handle);
  }
  renameSync(tmp, path.join(own, SKILL_FILE));
}

/** Removes a kept skill's file, and its folder where nothing else is in it. What the owner put beside the file stays. */
export function removeKeptSkill(dataDir: string, name: string): void {
  const own = placeOf(dataDir, name);
  if (own === null) return;
  if (kindNow(path.join(own, SKILL_FILE)) === 'file') unlinkSync(path.join(own, SKILL_FILE));
  try {
    rmdirSync(own);
  } catch {
    // Something else is in it: it is the owner's, and stays.
  }
}
