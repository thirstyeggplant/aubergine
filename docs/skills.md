# Skills Aubergine keeps

A skill is a folder with a `SKILL.md`: instructions an agent reads when it decides they fit what it is doing. An agent has its own places for skills. This page is about one more place, which Aubergine keeps and hands to every agent it starts, so that the terminals on your canvases share the same skills without anything being written into the agent's own configuration.

## Where they are

```
<data folder>/agent-skills/
  .claude-plugin/plugin.json     written by Aubergine where there is none
  skills/
    <name>/SKILL.md              one folder for each skill
```

`aubergine skill path` prints the folder. `aubergine skill new <name>` writes a skill to start from, never over anything that is there. `aubergine skill` lists what is kept, by the name an agent calls each: `aubergine:<name>`.

A name is lower-case letters, digits and hyphens, at most 64.

## How an agent gets them

When Aubergine starts an agent ("New terminal" with an agent, Resume agent, a task or a schedule that makes one), it adds the folder to the launch line as a plugin for that one session (`--plugin-dir`). Inside the agent a kept skill is `/aubergine:<name>`.

- An agent that is already running does not get a skill written since it started. Start it again, or resume it.
- An agent you start yourself by typing its command does not get them.
- With no skill kept, nothing is added to the launch line.

The list of an agent's skills (a terminal's menu, **How this agent is set up…**, then **Skills**) shows them as from Aubergine, and says under "What Aubergine added" how many are kept. It says what is configured, not what the running agent loaded.

## What is refused

The folder is handed over whole, and an agent follows links. So while a link is anywhere in it (the folder itself, `skills`, a skill's folder or its `SKILL.md`), while a folder in `skills` has a name a skill cannot have, or while there are more than 100, **no** kept skill is handed to an agent, and `aubergine skill` and the panel say why.

## What this is not

A skill is followed by an agent with everything that agent may do. Whoever can write the data folder can add one, and an agent runs as you: nothing here keeps an agent from writing a skill that later agents read. Read what is in the folder. Aubergine does not review, run or change what a skill says, and switches none on or off for one project or one terminal.

Checked on 2026-12-04 against the agent installed here (2.1.322): its help documents `--plugin-dir`, and its own validator accepts a folder laid out this way. Not tried: a real agent started by Aubergine using a kept skill.
