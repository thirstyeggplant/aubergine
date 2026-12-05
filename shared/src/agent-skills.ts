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
