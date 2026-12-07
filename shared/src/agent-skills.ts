/**
 * Skills Aubergine keeps for the agents it starts: `agent-skills/` in the data folder, laid out as one plugin of
 * the agent (`skills/<name>/SKILL.md`), and handed to an agent on its launch line. The agent's own configuration is
 * never written. A skill there is instructions an agent follows with everything that agent may do: whoever can
 * write the data folder can add one, an agent that runs as the owner included.
 */

/** The folder in the data folder. */
export const KEPT_SKILLS_DIR = 'agent-skills';
/** The name of the plugin the folder is: a kept skill is `/aubergine:<name>` in the agent. */
export const KEPT_SKILLS_PLUGIN = 'aubergine';
/** The most skills that are kept; with more, none is handed over and it is said. */
export const KEPT_SKILLS_MAX = 100;
/** The file of a skill, in its folder. */
export const SKILL_FILE = 'SKILL.md';

const KEPT_SKILL_NAME = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

/** Why a name cannot be a kept skill's, in a sentence, or null. Lower-case letters, digits and hyphens: it is a folder's name and a command's. */
export function keptSkillNameProblem(name: string): string | null {
  return KEPT_SKILL_NAME.test(name) ? null : 'A skill is named with lower-case letters, digits and hyphens, at most 64, beginning and ending with a letter or a digit.';
}

/** The manifest written into the folder when it has none. */
export function keptSkillsManifest(): string {
  return `${JSON.stringify({ name: KEPT_SKILLS_PLUGIN, description: 'Skills kept by Aubergine and handed to the agents it starts.' }, null, 2)}\n`;
}

/** A skill to start from. The name was checked by `keptSkillNameProblem`. */
export function keptSkillStarter(name: string): string {
  return [
    '---',
    `name: ${name}`,
    'description: Say in one or two sentences what this is for and when to use it. An agent decides from this line whether to read the rest.',
    '---',
    '',
    `# ${name}`,
    '',
    'Write here what an agent should do, step by step, as you would tell a colleague.',
    '',
    '- What to check first.',
    '- What to do, and in which order.',
    '- What done looks like.',
    '',
  ].join('\n');
}

/* ---------- A skill as an item of a library ---------- */

/** What a skill's file may be at most, as an item of a library. */
export const SKILL_TEXT_MAX = 200_000;

/**
 * The name a skill's file gives itself: `name:` in the head between its first two `---` lines. Null when the file
 * has no head or no name there. Nothing else of the head is read.
 */
export function skillNameOf(text: string): string | null {
  const lines = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return null;
  for (const line of lines.slice(1, 200)) {
    if (line.trim() === '---') return null;
    const found = /^name:\s*(.*?)\s*$/.exec(line);
    if (found) return found[1]!.replace(/^(['"])(.*)\1$/, '$2');
  }
  return null;
}

/** A skill as a library holds it and as it is kept once installed: its name and its file, whole. */
export interface SkillContent {
  name: string;
  text: string;
}

/** Reads a skill's file. Throws, with a sentence, when it cannot be a kept skill. */
export function readSkillFile(text: unknown): SkillContent {
  if (typeof text !== 'string') throw new Error('A skill is a text file.');
  if (text.length > SKILL_TEXT_MAX) throw new Error(`A skill's file is at most ${SKILL_TEXT_MAX} characters.`);
  if (text.includes('\0')) throw new Error('A skill is a text file.');
  const name = skillNameOf(text);
  if (name === null) throw new Error('Its file has no head that names it: it begins with a line "---", then "name: <its name>", and the head ends with another "---".');
  const problem = keptSkillNameProblem(name);
  if (problem) throw new Error(problem);
  return { name, text };
}

/**
 * Everything a reviewer of a skill reads: what installing it does, and then its file, whole. The file is what an
 * agent is given; nothing in it is left out or drawn.
 */
export function skillReviewText(skill: SkillContent): string {
  return [
    `Skill: ${skill.name}`,
    '',
    `Installing it writes one file among the skills Aubergine keeps (${KEPT_SKILLS_DIR}/skills/${skill.name}/${SKILL_FILE} in the data folder). Every agent Aubergine starts from then on is handed it, as /${KEPT_SKILLS_PLUGIN}:${skill.name}; an agent that is running now is not. An agent decides by itself when to use a skill, and follows it with everything that agent may do. Only this one file is installed: a script or another file the skill speaks of is not.`,
    '',
    '=== Its file, whole ===',
    skill.text,
  ].join('\n');
}
