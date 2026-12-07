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

## Sharing skills: the library

A skill can be an item of a [library source](library.md), so that a team keeps its skills in one folder or one Git repository and everyone installs from it.

To publish one you keep:

```
aubergine library export <name> --skill --to <folder>
```

It writes the skill's file to `skills/<name>/SKILL.md` in that folder and adds or updates its entry in the folder's index, with the next version when the file changed. Only `SKILL.md` is published: a script or another file beside it is not. Nothing is committed or pushed; that is yours to do.

To use what someone published: add their folder or repository as a source (`aubergine library add …`, or the Library page), and install the skill from there. Before anything is written you are shown the whole file, and what is installed is the file whose digest you were shown, or nothing. It is written among the skills Aubergine keeps, under the name in its head, and never over a skill of that name that is there already. When the publisher changes it, the Library says an update is there; you read the new file beside the one you have, and accepting puts it in place of yours. If you changed your copy since, that is said first. Removing it from the Library's installed items removes its file, and leaves anything you put beside it.

The versions of a skill are the publisher's: the version in the index, and for a Git source the commit that was read. What was installed, from where and at which version and commit, is kept with it.

Reading is the one control. A skill from a source is instructions an agent follows with everything it may do; nothing checks what it asks for.

## What is refused

The folder is handed over whole, and an agent follows links. So while a link is anywhere in it (the folder itself, `skills`, a skill's folder or its `SKILL.md`), while a folder in `skills` has a name a skill cannot have, or while there are more than 100, **no** kept skill is handed to an agent, and `aubergine skill` and the panel say why.

## What this is not

A skill is followed by an agent with everything that agent may do. Whoever can write the data folder can add one, and an agent runs as you: nothing here keeps an agent from writing a skill that later agents read. Read what is in the folder. Aubergine does not review, run or change what a skill says, and switches none on or off for one project or one terminal.

Checked on 2026-12-04 against the agent installed here (2.1.322): its help documents `--plugin-dir`, and its own validator accepts a folder laid out this way. Not tried: a real agent started by Aubergine using a kept skill, a skill installed from a Git source on another computer (the tests use folders on this one).
