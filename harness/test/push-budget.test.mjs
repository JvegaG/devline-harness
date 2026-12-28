import './isolate.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { runCommand } from '../bin/lib/exec.mjs';
import { evaluateGate } from '../bin/lib/gate.mjs';
import { finalJson } from '../bin/lib/last-json.mjs';
import { branchActivity, countPushes, pendingPush, pushBudget, pushHistory, readPullRequest } from '../bin/lib/pull-request.mjs';
import { clean, createRepo, openPr } from './helpers.mjs';

test('verdict: lo que falta por revisar quita la elegibilidad', () => {
  const input = { profile: { repo: 'r' }, lang: 'ts', kind: 'docs', files: ['a.ts'], lines: 1, reviewers: ['reviewer-gpt'], authorLines: { claude: 1 }, stats: [] };
  assert.ok(evaluateGate({ ...input, reviewGap: '2 commit(s) posteriores' }).reasons.includes('2 commit(s) posteriores'));
  assert.deepEqual(evaluateGate({ ...input, reviewed: false, reviewGap: 'x' }).reasons.filter((r) => r === 'x'), []);
});

test('push: abrir el PR es el primero; cuentan los posteriores, también los forzados y los del mismo segundo', () => {
  const at = (type, time) => ({ type, at: `2026-12-20T${time}Z` });
  const source = { createdAt: '2026-12-20T10:00:00Z', headRefName: 'a', headRepository: { name: 'r' }, headRepositoryOwner: { login: 'ana' }, baseRefName: 'main', baseRefOid: 'x' };
  const exec = (cmd, args) => {
    if (args.some((arg) => arg.includes('/activity?'))) return exec.activity.map((e) => `${e.type} ${e.at} antes despues`).join('\n');
    if (cmd === 'gh') return args.includes('list') ? '[]' : 'x';
    if (args.includes('antes^{commit}')) throw new Error('no existe en local');
    return '';
  };
  const count = (...activity) => { exec.activity = activity; return countPushes(pushHistory({ dir: '.', source, exec })).pushes; };
  assert.equal(count(), 1);
  assert.equal(count(at('push', '09:59:59'), at('branch_creation', '09:00:00')), 1);
  assert.equal(count(at('push', '11:00:00'), at('force_push', '12:00:00'), at('branch_deletion', '13:00:00')), 3);
  assert.equal(count(at('push', '10:00:00')), 2);
});

test('push: se cuentan en el repo de la rama, con todas las páginas', () => {
  const calls = [];
  const exec = (cmd, args) => { calls.push([cmd, ...args]); return 'push 2026-12-20T11:00:00Z a b\nforce_push 2026-12-20T12:00:00Z b c\n'; };
  const source = { headRefName: 'fix/a b', headRepository: { name: 'copia' }, headRepositoryOwner: { login: 'alice' } };
  assert.deepEqual(branchActivity({ dir: '.', source, exec }).map((a) => a.type), ['push', 'force_push']);
  assert.ok(calls[0].includes('--paginate'));
  assert.ok(calls[0].some((arg) => arg.startsWith('repos/alice/copia/activity?') && arg.endsWith('refs%2Fheads%2Ffix%2Fa%20b')));
  assert.throws(() => branchActivity({ dir: '.', source: { ...source, headRepository: null }, exec }), /ya no existe/);
});

test('push: avisa de cuál es el último, se para en el tope y no inventa lo que falta por subir', () => {
  const budget = (pushes, pending, ahead = 0) => pushBudget({ pushes, pending, source: { ahead, baseRefName: 'main' }, max: 2 });
  assert.match(budget(1, 'changes', 3).text, /push 1 de 2 · 3 commit\(s\) locales sin subir\. Queda uno/);
  assert.equal(budget(1, 'changes', 3).exhausted, false);
  assert.equal(budget(2, 'none').exhausted, true);
  assert.match(budget(5, 'changes', 1).text, /se pide antes al dueño con el motivo/);
  assert.match(budget(1, 'unknown').text, /sin rama local al día/);
  assert.equal(budget(2, 'base', 1).exhausted, false);
  assert.match(budget(2, 'base', 1).text, /solo traen main\. No gasta push/);
});

test('informe de GPT: vale el objeto con el que termina la respuesta, con o sin bloque de código', () => {
  const report = '{\n  "findings": [\n    {"title": "x"},\n    {"title": "y"}\n  ],\n  "ready": false\n}';
  assert.deepEqual(finalJson(`ruido\n{"findings": []}\n[codex] Turn\n\`\`\`json\n${report}\n\`\`\`\n=== GPT terminó ===\n`), JSON.parse(report));
});

test('informe de GPT: un ejemplo anterior no se toma por informe', () => {
  assert.equal(finalJson('{"findings": []}\nreview aborted\n=== GPT terminó ==='), null);
  assert.equal(finalJson('sin informe\n{ roto }'), null);
  assert.equal(finalJson(''), null);
});

test('push: solo traer la base no gasta; aprovechar el merge para cambiar algo, sí', () => {
  const repo = createRepo();
  repo.commit('shared.ts', 'uno\nfinal\n');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'feat/a');
  const published = repo.commit('shared.ts', 'mio\nfinal\n');
  repo.git('checkout', '-q', 'main');
  repo.commit('shared.ts', 'suyo\nfinal\n');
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
    repo.write('shared.ts', 'los dos\nfinal\n');
    prepare();
    repo.git('add', '-A');
    repo.git('commit', '-qm', 'merge main');
    return pendingPush({ dir: repo.dir, source: readPullRequest({ dir: repo.dir, pr: 7, exec }), exec });
  };
  assert.equal(pendingAfterMerge(() => {}), 'base');
  assert.equal(pendingAfterMerge(() => repo.write('shared.ts', 'cero\nlos dos\nfinal\n')), 'base');
  assert.equal(pendingAfterMerge(() => repo.write('shared.ts', 'los dos\nfinal\ncolado\n')), 'changes');
  assert.equal(pendingAfterMerge(() => repo.write('base.ts', 'cambio colado\n')), 'changes');

  // Un push forzado que tira un commit publicado y trae la base no es «solo la base».
  repo.git('reset', '-q', '--hard', published);
  const dropped = repo.commit('extra.ts', 'publicado\n');
  repo.git('reset', '-q', '--hard', published);
  repo.git('merge', '-q', '-X', 'ours', '-m', 'merge main', 'main');
  const source = { ...readPullRequest({ dir: repo.dir, pr: 7, exec }), createdAt: '2026-12-01T00:00:00Z' };
  const pushedFrom = (before) => pushHistory({ dir: repo.dir, source, exec: (cmd, args, dir) => (args.some((arg) => arg.includes('/activity?')) ? `push 2026-12-02T00:00:00Z ${before} ${repo.sha()}` : exec(cmd, args, dir)) });
  assert.equal(pushedFrom(dropped)[0].onlyBase, false);
  clean();
});
