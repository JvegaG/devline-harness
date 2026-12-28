import './isolate.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { runCommand } from '../bin/lib/exec.mjs';
import { evaluateGate } from '../bin/lib/gate.mjs';
import { finalJson } from '../bin/lib/last-json.mjs';
import { branchActivity, countPushes, pendingPush, pushBudget, pushHistory, readPullRequest } from '../bin/lib/pull-request.mjs';
import { clean, createRepo, openPr } from './helpers.mjs';

test('verdict: what is left to review makes the PR not eligible', () => {
  const input = { profile: { repo: 'r' }, lang: 'ts', kind: 'docs', files: ['a.ts'], lines: 1, reviewers: ['reviewer-gpt'], authorLines: { claude: 1 }, stats: [] };
  assert.ok(evaluateGate({ ...input, reviewGap: '2 commit(s) posteriores' }).reasons.includes('2 commit(s) posteriores'));
  assert.deepEqual(evaluateGate({ ...input, reviewed: false, reviewGap: 'x' }).reasons.filter((r) => r === 'x'), []);
});

test('push: opening the PR is the first; later ones count, also forced ones and those in the same second', () => {
  const at = (type, time) => ({ type, at: `2026-12-20T${time}Z` });
  const source = { createdAt: '2026-12-20T10:00:00Z', headRefName: 'a', headRepository: { name: 'r' }, headRepositoryOwner: { login: 'ana' }, baseRefName: 'main', baseRefOid: 'x' };
  const exec = (cmd, args) => {
    if (args.some((arg) => arg.includes('/activity?'))) return exec.activity.map((e) => `${e.type} ${e.at} before after`).join('\n');
    if (cmd === 'gh') return args.includes('list') ? '[]' : 'x';
    if (args.includes('before^{commit}')) throw new Error('does not exist locally');
    return '';
  };
  const count = (...activity) => { exec.activity = activity; return countPushes(pushHistory({ dir: '.', source, exec })).pushes; };
  assert.equal(count(), 1);
  assert.equal(count(at('push', '09:59:59'), at('branch_creation', '09:00:00')), 1);
  assert.equal(count(at('push', '11:00:00'), at('force_push', '12:00:00'), at('branch_deletion', '13:00:00')), 3);
  assert.equal(count(at('push', '10:00:00')), 2);
});

test('push: counted in the repo of the branch, with all the pages', () => {
  const calls = [];
  const exec = (cmd, args) => { calls.push([cmd, ...args]); return 'push 2026-12-20T11:00:00Z a b\nforce_push 2026-12-20T12:00:00Z b c\n'; };
  const source = { headRefName: 'fix/a b', headRepository: { name: 'copy' }, headRepositoryOwner: { login: 'alice' } };
  assert.deepEqual(branchActivity({ dir: '.', source, exec }).map((a) => a.type), ['push', 'force_push']);
  assert.ok(calls[0].includes('--paginate'));
  assert.ok(calls[0].some((arg) => arg.startsWith('repos/alice/copy/activity?') && arg.endsWith('refs%2Fheads%2Ffix%2Fa%20b')));
  assert.throws(() => branchActivity({ dir: '.', source: { ...source, headRepository: null }, exec }), /no longer exists/);
});

test('push: says which one is the last, stops at the limit and does not make up what is left to push', () => {
  const budget = (pushes, pending, ahead = 0) => pushBudget({ pushes, pending, source: { ahead, baseRefName: 'main' }, max: 2 });
  assert.match(budget(1, 'changes', 3).text, /push 1 of 2 · 3 local commit\(s\) not pushed\. One left/);
  assert.equal(budget(1, 'changes', 3).exhausted, false);
  assert.equal(budget(2, 'none').exhausted, true);
  assert.match(budget(5, 'changes', 1).text, /ask the owner before another push with changes, and say why/);
  assert.match(budget(1, 'unknown').text, /no up-to-date local branch/);
  assert.equal(budget(2, 'base', 1).exhausted, false);
  assert.match(budget(2, 'base', 1).text, /only bring main\. It does not use up a push/);
});

test('GPT report: the object the answer ends with counts, with or without a code block', () => {
  const report = '{\n  "findings": [\n    {"title": "x"},\n    {"title": "y"}\n  ],\n  "ready": false\n}';
  assert.deepEqual(finalJson(`ruido\n{"findings": []}\n[codex] Turn\n\`\`\`json\n${report}\n\`\`\`\n`), JSON.parse(report));
});

test('GPT report: an earlier example is not taken for the report', () => {
  assert.equal(finalJson('{"findings": []}\nreview aborted'), null);
  assert.equal(finalJson('no report\n{ broken }'), null);
  assert.equal(finalJson(''), null);
});

test('push: only bringing the base does not use one up; using the merge to change something does', () => {
  const repo = createRepo();
  repo.commit('shared.ts', 'one\nend\n');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'feat/a');
  const published = repo.commit('shared.ts', 'mine\nend\n');
  repo.git('checkout', '-q', 'main');
  repo.commit('shared.ts', 'theirs\nend\n');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-q', 'feat/a');
  const answers = openPr(repo, { head: 'feat/a', headOid: published });
  const exec = (cmd, args, dir) => {
    if (cmd !== 'gh') return runCommand(cmd, args, dir);
    const answer = answers[Object.keys(answers).find((key) => args.join(' ').includes(key))];
    return typeof answer === 'string' ? answer : JSON.stringify(answer);
  };
  const pendingAfterMerge = (prepare) => {
    repo.git('reset', '-q', '--hard', published);
    assert.throws(() => repo.git('merge', '-q', 'main'));
    repo.write('shared.ts', 'both\nend\n');
    prepare();
    repo.git('add', '-A');
    repo.git('commit', '-qm', 'merge main');
    return pendingPush({ dir: repo.dir, source: readPullRequest({ dir: repo.dir, pr: 7, exec }), exec });
  };
  assert.equal(pendingAfterMerge(() => {}), 'base');
  assert.equal(pendingAfterMerge(() => repo.write('shared.ts', 'zero\nboth\nend\n')), 'base');
  assert.equal(pendingAfterMerge(() => repo.write('shared.ts', 'both\nend\nsneaked\n')), 'changes');
  assert.equal(pendingAfterMerge(() => repo.write('base.ts', 'change sneaked\n')), 'changes');

  // A forced push that drops a published commit and brings the base is not "only the base".
  repo.git('reset', '-q', '--hard', published);
  const dropped = repo.commit('extra.ts', 'published\n');
  repo.git('reset', '-q', '--hard', published);
  repo.git('merge', '-q', '-X', 'ours', '-m', 'merge main', 'main');
  const source = { ...readPullRequest({ dir: repo.dir, pr: 7, exec }), createdAt: '2026-12-01T00:00:00Z' };
  const pushedFrom = (before) => pushHistory({ dir: repo.dir, source, exec: (cmd, args, dir) => (args.some((arg) => arg.includes('/activity?')) ? `push 2026-12-02T00:00:00Z ${before} ${repo.sha()}` : exec(cmd, args, dir)) });
  assert.equal(pushedFrom(dropped)[0].onlyBase, false);
  clean();
});
