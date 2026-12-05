#!/usr/bin/env node
// Brings issues in as tasks: one task for each open issue with a label, once.
//
//   AUBERGINE_TOKEN=aubt_… node examples/intake/issues.mjs --label ready
//   AUBERGINE_TOKEN=aubt_… node examples/intake/issues.mjs --label ready --repo owner/name --project <project ID>
//
// It runs once and ends: have your own cron run it, as often as you like. Nothing in Aubergine runs it.
//
// WHERE THE ISSUES COME FROM: your own `gh`, signed in as you, started without a shell with fixed
// arguments (`gh issue list --state open --label <label> --json number,title,url,body`), in the
// folder you run this in or for the repository after `--repo`. This script asks nothing of a
// network itself but the Aubergine server.
//
// WHAT IT ADDS, for each issue: a task whose title is the issue's title and whose details are the
// issue's address on a line of its own and then the beginning of what the issue says. An issue is
// written by whoever may open one: the agent that takes the task is told it as its task, so bring
// in only issues from people you would take a task from. That is what the label is for.
//
// ONCE: each task is sent with `Idempotency-Key` made of the issue's address, and an issue whose
// address is in a task the queue still holds is left alone. A task you put away may come back on a
// later day; close the issue or take the label off.
//
// WHAT HAPPENS TO THEM: with a token whose changes need review (how a token is made unless you say
// otherwise) each task waits for your yes on Runs. With a token made with review off they wait to
// be started, on the project's line where it has one (Runs, Starting tasks). Either way nothing
// starts by itself unless you switched that on.
//
// It needs an API token with the scopes `read` and `tasks:write`
// (`aubergine token create "intake" --scope read --scope tasks:write`). Node 22, no dependencies.
import { spawn } from 'node:child_process';
import { ask, oneLine, reasonOf, settings } from '../events/sse.mjs';

const USAGE = 'usage: node issues.mjs --label <label> [--repo <owner/name>] [--project <project ID>] [--dry-run]';
const TITLE_MAX = 120;
const DETAILS_MAX = 4000;
const ISSUES_MAX = 50;

export function options(argv) {
  const found = { label: null, repo: null, project: null, dryRun: false };
  for (let at = 0; at < argv.length; at += 1) {
    const word = argv[at];
    if (word === '--dry-run') found.dryRun = true;
    else if ((word === '--label' || word === '--repo' || word === '--project') && argv[at + 1] !== undefined) found[word.slice(2)] = argv[(at += 1)];
    else throw new Error(USAGE);
  }
  if (!found.label) throw new Error(USAGE);
  if (found.repo !== null && !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(found.repo)) throw new Error('What follows --repo is written owner/name.');
  if (found.project !== null && !/^[0-9a-f-]{36}$/.test(found.project)) throw new Error('What follows --project is a project ID, as `aubergine project list` shows it.');
  return found;
}

/** Text as a task may hold it: no control characters but a new line, nothing that reverses direction. */
const plain = (text) =>
  String(text ?? '')
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex -- taking control characters out is the point
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, ' ');

/** What `gh` printed, as issues: only ones with a number, a title and an https address. Anything else is left out. */
export function readIssues(printed) {
  let data;
  try {
    data = JSON.parse(printed);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  return data
    .filter((issue) => issue && typeof issue === 'object' && Number.isInteger(issue.number) && typeof issue.title === 'string' && typeof issue.url === 'string' && /^https:\/\/[^\s]+$/.test(issue.url))
    .slice(0, ISSUES_MAX)
    .map((issue) => ({ number: issue.number, title: issue.title, url: issue.url, body: typeof issue.body === 'string' ? issue.body : '' }));
}

/** The task one issue becomes. Everything in it is named in the comment at the top of this file. */
export function taskOf(issue, project) {
  const title = plain(issue.title).replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX) || `Issue ${issue.number}`;
  const said = plain(issue.body).trim();
  const details = `${issue.url}\n\n${said}`.slice(0, DETAILS_MAX).trim();
  return { title, details, source: { kind: 'issue', name: `#${issue.number}`, address: issue.url }, ...(project ? { projectId: project } : {}) };
}

/** Whether a task the queue holds is of this issue: its address stands in the task's details or its source. */
export const alreadyIn = (tasks, issue) => tasks.some((task) => task?.source?.address === issue.url || (typeof task?.details === 'string' && task.details.split('\n')[0].trim() === issue.url));

function listIssues(label, repo) {
  return new Promise((resolve, reject) => {
    const args = ['issue', 'list', '--state', 'open', '--label', label, '--limit', String(ISSUES_MAX), '--json', 'number,title,url,body', ...(repo ? ['--repo', repo] : [])];
    let out = '';
    let child;
    try {
      child = spawn(process.env.AUBERGINE_GH_BIN ?? 'gh', args, { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } });
    } catch {
      return reject(new Error('gh could not be started.'));
    }
    child.stdout.on('data', (chunk) => {
      if (out.length < 2_000_000) out += chunk.toString('utf8');
    });
    child.on('error', () => reject(new Error('gh could not be started: is it installed?')));
    child.on('close', (code) => (code === 0 ? resolve(readIssues(out)) : reject(new Error(`gh ended with ${code}: is it signed in, and is this a repository it knows?`))));
  });
}

async function tasksNow(server, project) {
  const all = [];
  let cursor = null;
  do {
    const query = new URLSearchParams({ state: 'live', limit: '200', projectId: project ?? 'all' });
    if (cursor !== null) query.set('cursor', cursor);
    const answer = await ask(server, `/v1/tasks?${query}`, { signal: AbortSignal.timeout(10_000) });
    if (!answer.ok) throw new Error(`The server did not list the tasks (${answer.status}): the token needs the scope "read".`);
    const page = await answer.json();
    all.push(...(Array.isArray(page.items) ? page.items : []));
    cursor = typeof page.nextCursor === 'string' ? page.nextCursor : null;
  } while (cursor !== null);
  return all;
}

async function main() {
  const wanted = options(process.argv.slice(2));
  const server = settings();
  const issues = await listIssues(wanted.label, wanted.repo);
  const tasks = await tasksNow(server, wanted.project);
  let added = 0;
  for (const issue of issues) {
    if (alreadyIn(tasks, issue)) continue;
    const body = taskOf(issue, wanted.project);
    if (wanted.dryRun) {
      console.log(`would add: ${body.title}  (${issue.url})`);
      continue;
    }
    const answer = await ask(server, '/v1/tasks', { method: 'POST', signal: AbortSignal.timeout(10_000), headers: { 'content-type': 'application/json', 'idempotency-key': `issue ${issue.url}`.slice(0, 200) }, body: JSON.stringify(body) });
    if (answer.status === 201 || answer.status === 200) {
      const task = await answer.json();
      added += 1;
      console.log(`${task.state === 'proposed' ? 'proposed' : 'added'}: ${body.title}  (${issue.url})`);
    } else {
      await answer.body?.cancel();
      console.error(`not added (${answer.status}): ${body.title}`);
      // Refused for a reason that holds for the rest too: as many proposals wait as may, or the token may not add.
      if (answer.status === 401 || answer.status === 403 || answer.status === 409 || answer.status === 429) break;
    }
  }
  console.log(`${issues.length} open with the label “${oneLine(wanted.label)}”, ${added} brought in.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error instanceof Error && !('cause' in error) ? error.message : reasonOf(error));
    process.exitCode = 1;
  });
}
