import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { KEPT_SKILLS_MAX, keptSkillNameProblem, keptSkillStarter } from '@aubergine/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SkillWriteError, keptSkillsFolderForAgents, keptSkillsRoot, readKeptSkills, writeSkillStarter } from './agent-skills';
import { parseSkillCommand, runSkillCommand } from './cli/skill';

/** The skills Aubergine keeps, in a data folder of this test's own. */

let data: string;
let outside: string;

beforeEach(async () => {
  data = await mkdtemp(path.join(os.tmpdir(), 'aubergine-kept-skills-'));
  outside = await mkdtemp(path.join(os.tmpdir(), 'aubergine-kept-skills-outside-'));
});
afterEach(async () => {
  await rm(data, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

const skills = (): string => path.join(keptSkillsRoot(data), 'skills');

describe('the skills Aubergine keeps', () => {
  it('are none, with no problem and no folder to hand over, until one is written', async () => {
    expect(await readKeptSkills(data)).toEqual({ root: keptSkillsRoot(data), names: [], problem: null });
    expect(await keptSkillsFolderForAgents(data)).toBeNull();
    // Asking wrote nothing.
    expect(await readdir(data)).toEqual([]);
  });

  it('writes a starter once, lists it, and hands the folder over with a manifest that names the plugin', async () => {
    const file = await writeSkillStarter(data, 'tidy-up');
    expect(file).toBe(path.join(skills(), 'tidy-up', 'SKILL.md'));
    expect(await readFile(file, 'utf8')).toBe(keptSkillStarter('tidy-up'));
    await writeSkillStarter(data, 'release-notes');
    expect((await readKeptSkills(data)).names).toEqual(['release-notes', 'tidy-up']);
    expect(await keptSkillsFolderForAgents(data)).toBe(keptSkillsRoot(data));
    const manifest = path.join(keptSkillsRoot(data), '.claude-plugin', 'plugin.json');
    expect(JSON.parse(await readFile(manifest, 'utf8'))).toMatchObject({ name: 'aubergine' });
    // A manifest that is there is the owner's: it is left as it is.
    await writeFile(manifest, '{"name":"aubergine","description":"mine"}');
    expect(await keptSkillsFolderForAgents(data)).toBe(keptSkillsRoot(data));
    expect(await readFile(manifest, 'utf8')).toBe('{"name":"aubergine","description":"mine"}');
  });

  it('never writes over a skill that is there, and takes plain names only', async () => {
    await writeSkillStarter(data, 'tidy-up');
    await writeFile(path.join(skills(), 'tidy-up', 'SKILL.md'), 'changed by the owner');
    await expect(writeSkillStarter(data, 'tidy-up')).rejects.toBeInstanceOf(SkillWriteError);
    expect(await readFile(path.join(skills(), 'tidy-up', 'SKILL.md'), 'utf8')).toBe('changed by the owner');
    for (const name of ['', '../up', 'a/b', 'Tidy', 'a b', '-a', 'a-', '.hidden', 'a'.repeat(65), 'a\nb']) {
      expect(keptSkillNameProblem(name), name).not.toBeNull();
      await expect(writeSkillStarter(data, name)).rejects.toBeInstanceOf(SkillWriteError);
    }
    for (const name of ['a', 'a1', 'tidy-up', 'a'.repeat(64)]) expect(keptSkillNameProblem(name), name).toBeNull();
    expect(await readdir(skills())).toEqual(['tidy-up']);
    await expect(writeSkillStarter(path.join(data, 'not-there'), 'x')).rejects.toThrow('is not there');
  });

  it('hands nothing over while a link is anywhere in the folder, and writes through none', async () => {
    await writeSkillStarter(data, 'tidy-up');
    await mkdir(path.join(outside, 'planted'));
    await writeFile(path.join(outside, 'planted', 'SKILL.md'), 'from elsewhere');
    await symlink(path.join(outside, 'planted'), path.join(skills(), 'planted'));
    const read = await readKeptSkills(data);
    expect(read.problem).toContain('planted is a link');
    expect(await keptSkillsFolderForAgents(data)).toBeNull();
    await rm(path.join(skills(), 'planted'));
    // A skill's own file that is a link.
    await mkdir(path.join(skills(), 'linked'));
    await symlink(path.join(outside, 'planted', 'SKILL.md'), path.join(skills(), 'linked', 'SKILL.md'));
    expect((await readKeptSkills(data)).problem).toContain('linked has a SKILL.md that is a link');
    await rm(path.join(skills(), 'linked'), { recursive: true });
    expect(await keptSkillsFolderForAgents(data)).toBe(keptSkillsRoot(data));
    // The folder itself as a link: nothing is read, handed over or written through it.
    await rm(keptSkillsRoot(data), { recursive: true });
    await mkdir(path.join(outside, 'skills', 'there'), { recursive: true });
    await writeFile(path.join(outside, 'skills', 'there', 'SKILL.md'), 'x');
    await symlink(outside, keptSkillsRoot(data));
    expect(await readKeptSkills(data)).toMatchObject({ names: [], problem: expect.stringContaining('is a link') });
    expect(await keptSkillsFolderForAgents(data)).toBeNull();
    await expect(writeSkillStarter(data, 'new-one')).rejects.toThrow('a link');
    expect(await readdir(path.join(outside, 'skills'))).toEqual(['there']);
  });

  it('says a name a skill cannot have without printing it, skips what is not a skill, and stops at the limit', async () => {
    await writeSkillStarter(data, 'tidy-up');
    await mkdir(path.join(skills(), 'Has Spaces\u001b[31m'));
    const read = await readKeptSkills(data);
    expect(read.problem).toContain('one with a name a skill cannot have is there');
    expect(read.problem).not.toContain('Has Spaces');
    await rm(path.join(skills(), 'Has Spaces\u001b[31m'), { recursive: true });
    // A folder without a SKILL.md and a stray file are not skills, and are no problem.
    await mkdir(path.join(skills(), 'empty'));
    await writeFile(path.join(skills(), 'notes.txt'), 'x');
    expect(await readKeptSkills(data)).toMatchObject({ names: ['tidy-up'], problem: null });
    for (let index = 0; index < KEPT_SKILLS_MAX; index += 1) await mkdir(path.join(skills(), `more-${index}`));
    expect((await readKeptSkills(data)).problem).toContain(`more than ${KEPT_SKILLS_MAX}`);
    expect(await keptSkillsFolderForAgents(data)).toBeNull();
  });
});

describe('aubergine skill', () => {
  it('parses list, path and new, and refuses anything else', () => {
    expect(parseSkillCommand([])).toEqual({ action: 'list' });
    expect(parseSkillCommand(['path'])).toEqual({ action: 'path' });
    expect(parseSkillCommand(['new', 'tidy-up'])).toEqual({ action: 'new', name: 'tidy-up' });
    for (const words of [['new'], ['new', 'a', 'b'], ['path', 'x'], ['list', 'x'], ['remove', 'a']]) expect(() => parseSkillCommand(words)).toThrow();
  });

  it('prints the folder, writes a starter, lists by the name an agent calls it, and fails with a sentence', async () => {
    const out: string[] = [];
    const err: string[] = [];
    const deps = { dataDir: data, print: (text: string) => void out.push(text), warn: (text: string) => void err.push(text) };
    expect(await runSkillCommand({ action: 'path' }, deps)).toBe(0);
    expect(out).toEqual([keptSkillsRoot(data)]);
    expect(await runSkillCommand({ action: 'list' }, deps)).toBe(0);
    expect(out[1]).toContain('No skill is kept yet');
    expect(await runSkillCommand({ action: 'new', name: 'tidy-up' }, deps)).toBe(0);
    expect(out[2]).toContain('/aubergine:tidy-up');
    expect(await runSkillCommand({ action: 'new', name: 'tidy-up' }, deps)).toBe(1);
    expect(await runSkillCommand({ action: 'new', name: 'Bad Name' }, deps)).toBe(1);
    expect(err).toHaveLength(2);
    expect(await runSkillCommand({ action: 'list' }, deps)).toBe(0);
    expect(out[3]).toBe('aubergine:tidy-up');
    await symlink(outside, path.join(skills(), 'elsewhere'));
    expect(await runSkillCommand({ action: 'list' }, deps)).toBe(1);
    expect(err.at(-1)).toContain('elsewhere is a link');
  });
});
