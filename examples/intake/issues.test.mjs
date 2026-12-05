// Tests of the parts of the intake example that decide what is added: what is read from the tool,
// what a task holds, and which issues are left alone. Made-up values throughout.
//   node --test examples/intake/issues.test.mjs
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { alreadyIn, options, readIssues, taskOf } from './issues.mjs';

const issue = (more = {}) => ({ number: 12, title: 'The retry gives up too early', url: 'https://tracker.example.com/acme/app/issues/12', body: 'It stops after one try.\r\nIt should try three times.', ...more });

describe('the options', () => {
  test('a label is needed, and nothing unknown is taken', () => {
    assert.deepEqual(options(['--label', 'ready']), { label: 'ready', repo: null, project: null, dryRun: false });
    assert.deepEqual(options(['--label', 'ready', '--repo', 'acme/app', '--dry-run']), { label: 'ready', repo: 'acme/app', project: null, dryRun: true });
    assert.throws(() => options([]), /usage/);
    assert.throws(() => options(['--label']), /usage/);
    assert.throws(() => options(['--label', 'ready', '--run', 'x']), /usage/);
    assert.throws(() => options(['--label', 'ready', '--repo', 'acme app']), /owner\/name/);
    assert.throws(() => options(['--label', 'ready', '--project', 'first']), /project ID/);
  });
});

describe('what is read from the tool', () => {
  test('only issues with a number, a title and an https address', () => {
    const printed = JSON.stringify([issue(), { number: 'x', title: 't', url: 'https://a.example' }, { number: 3, title: 't', url: 'javascript:alert(1)' }, { number: 4, title: 't', url: 'http://plain.example/4' }, null, issue({ number: 13, url: 'https://tracker.example.com/acme/app/issues/13', body: null })]);
    assert.deepEqual(readIssues(printed).map((i) => [i.number, i.body.length > 0]), [[12, true], [13, false]]);
    assert.deepEqual(readIssues('not json'), []);
    assert.deepEqual(readIssues('{"number":1}'), []);
  });
});

describe('the task an issue becomes', () => {
  test('its title on one line, its address first in the details, and where it came from', () => {
    const task = taskOf(issue({ title: 'The retry\n gives up\u0007 too early ‮' }), null);
    assert.equal(task.title, 'The retry gives up too early');
    assert.equal(task.details, 'https://tracker.example.com/acme/app/issues/12\n\nIt stops after one try.\nIt should try three times.');
    assert.deepEqual(task.source, { kind: 'issue', name: '#12', address: 'https://tracker.example.com/acme/app/issues/12' });
    assert.equal('projectId' in task, false);
    assert.equal(taskOf(issue(), '01900000-0000-7000-8000-000000000001').projectId, '01900000-0000-7000-8000-000000000001');
  });
  test('is bounded, and an empty title still names the issue', () => {
    const task = taskOf(issue({ title: ' \n ', body: 'x'.repeat(10_000) }), null);
    assert.equal(task.title, 'Issue 12');
    assert.equal(task.details.length, 4000);
    assert.equal(taskOf(issue({ title: 'y'.repeat(500) }), null).title.length, 120);
  });
});

describe('once', () => {
  test('an issue whose address is in a task the queue holds is left alone', () => {
    const one = issue();
    assert.equal(alreadyIn([], one), false);
    assert.equal(alreadyIn([{ source: { kind: 'issue', address: one.url }, details: '' }], one), true);
    // What an agent proposed by hand: the address on the first line of the details.
    assert.equal(alreadyIn([{ source: { kind: 'api' }, details: `${one.url}\n\nFix it.` }], one), true);
    assert.equal(alreadyIn([{ source: { kind: 'api' }, details: `See also ${one.url}` }], one), false);
    assert.equal(alreadyIn([{ source: { kind: 'issue', address: 'https://tracker.example.com/acme/app/issues/120' }, details: '' }], one), false);
  });
});
