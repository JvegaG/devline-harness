import './isolate.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { deferrals, isPlannedFix, knownFailuresText, openDeferrals, overdueText } from '../bin/lib/deferral.mjs';
import { resolveLabels } from '../bin/lib/stats.mjs';
import { targetStates, sweep } from '../bin/lib/sweep.mjs';
import { sweepExec } from './helpers.mjs';

const REVIEW = '2026-12-01T00:00:00Z';
const finding = (id, severity = 'high', pr = '7') => ({ ts: REVIEW, type: 'finding', id, agent: 'reviewer-gpt', repo: 'r1', lang: 'ts', pr, severity, file: 'a.ts', line: 90, title: `failure ${id}` });
const defer = (id, to) => ({ type: 'defer', id, to });
const resolve = (id, by) => ({ type: 'resolve', id, by });

function runSweep(events, subject) {
  const written = [];
  const [row] = [...sweep({ dir: '.', repo: 'r1', pr: '7', exec: sweepExec({ log: `abc123\t${subject}\n` }), events, write: (...e) => written.push(...e) })];
  return { row, written };
}

test('sweep: a fix deferred to another PR is not an escape', () => {
  const { row, written } = runSweep([finding('f1'), defer('f1', '8')], 'fix: wait for the turn (#8)');
  assert.deepEqual(row.escapes, []);
  assert.equal(row.planned.length, 1);
  assert.deepEqual(row.deferred, ['f1']);
  assert.deepEqual(row.unaddressed, []);
  assert.deepEqual(written.map((e) => e.type), ['sweep']);
});

test('sweep: deferring a failure does not hide the escapes another PR fixes', () => {
  const { row } = runSweep([finding('f1'), defer('f1', '8')], 'fix: something nobody saw (#9)');
  assert.equal(row.escapes.length, 1);
  assert.deepEqual(row.planned, []);
});

test('sweep: if the fix came in another PR, the original target is no longer exempt', () => {
  const { row } = runSweep([finding('f1'), defer('f1', '8'), resolve('f1', '9')], 'fix: something nobody saw (#8)');
  assert.equal(row.escapes.length, 1);
});

test('sweep: deferred to a ticket and resolved in a PR, that PR is not an escape either', () => {
  const { row } = runSweep([finding('f1'), defer('f1', '137'), resolve('f1', '8')], 'fix: wait for the turn (#8)');
  assert.deepEqual(row.escapes, []);
});

test('verdict: says which known failures are merged, the serious ones first', () => {
  const events = [finding('f1', 'low'), finding('f2', 'high'), defer('f1', '8'), defer('f2', '8')];
  const text = knownFailuresText(events, 'r1', '7');
  assert.match(text, /^⚠ If merged, 2 known failure\(s\) remain:/);
  assert.ok(text.indexOf('f2') < text.indexOf('f1'));
  assert.match(text, /fixed by #8/);
});

test('verdict: the PR that had to fix them lists them until they are confirmed', () => {
  const events = [finding('f1'), defer('f1', '8')];
  assert.match(knownFailuresText(events, 'r1', '8'), /must fix 1 deferred failure\(s\)[\s\S]*from r1#7/);
  assert.equal(knownFailuresText([...events, resolve('f1', '8')], 'r1', '8'), '');
  assert.equal(knownFailuresText(events, 'other-repo', '8'), '');
});

test('verdict: the original PR keeps warning even if the other one already fixes it', () => {
  assert.match(knownFailuresText([finding('f1'), defer('f1', '8'), resolve('f1', '8')], 'r1', '7'), /1 known failure\(s\)[\s\S]*fix confirmed there/);
});

test('deferring to another repo: that PR inherits it, not the one with the same number in this repo', () => {
  const events = [finding('f1'), defer('f1', 'r2#8')];
  assert.match(knownFailuresText(events, 'r2', '8'), /from r1#7/);
  assert.equal(knownFailuresText(events, 'r1', '8'), '');
  assert.match(knownFailuresText(events, 'r1', '7'), /fixed by r2#8/);
});

test('a finding the owner calls false or dismisses leaves nothing to fix', () => {
  const events = [finding('f1'), defer('f1', '8')];
  assert.deepEqual(openDeferrals([...events, { type: 'label', id: 'f1', by: 'human', label: 'false' }]), []);
  assert.deepEqual(openDeferrals([...events, { type: 'dismiss', id: 'f1' }]), []);
});

test('stats: deferring cancels the "addressed" an earlier sweep inferred', () => {
  const auto = { type: 'autolabel', id: 'f1', result: 'addressed' };
  assert.equal(resolveLabels([finding('f1'), auto]).auto.size, 1);
  assert.equal(resolveLabels([finding('f1'), auto, defer('f1', '8')]).auto.size, 0);
});

test('target: asks GitHub for the PR or the ticket, and without an answer does not take it as open', () => {
  const asked = [];
  const stateOf = targetStates({ dir: '.', exec: (_, args) => { asked.push(args[1]); if (args[1].endsWith('/9')) throw new Error('404'); return 'closed\n'; } });
  assert.equal(stateOf({ repo: 'r1', number: '8' }), 'closed');
  assert.equal(stateOf({ repo: 'r1', number: '8' }), 'closed');
  assert.equal(stateOf({ repo: 'r1', number: '9' }), 'unknown');
  assert.deepEqual(asked, ['repos/{owner}/r1/issues/8', 'repos/{owner}/r1/issues/9']);
});

test('sweep: warns if the target was closed without confirming the fix', () => {
  const events = [finding('f1'), defer('f1', '8')];
  assert.match(overdueText(events, 'r1', () => 'closed'), /^⚠ #8 is already closed and nobody confirmed/);
  assert.match(overdueText(events, 'r1', () => 'open'), /^Deferred to #8/);
  assert.equal(overdueText([...events, resolve('f1', '8')], 'r1', () => 'closed'), '');
});

test('deferring again changes the target, and after resolving it opens it again', () => {
  const events = [finding('f1'), defer('f1', '137'), defer('f1', '8')];
  assert.equal(openDeferrals(events)[0].to.number, '8');
  assert.equal(openDeferrals([...events, resolve('f1', '8'), defer('f1', '9')])[0].to.number, '9');
});

test('resolving without naming a repo refers to the repo it was deferred to', () => {
  const events = [finding('f1'), defer('f1', 'r2#8'), resolve('f1', '8')];
  assert.match(knownFailuresText(events, 'r1', '7'), /fixed by r2#8 \(fix confirmed there\)/);
  assert.equal(isPlannedFix(deferrals(events), { repo: 'r1', pr: '7', subject: 'fix: other (#8)' }), false);
});

test('if it is finally fixed in the same PR, it is no longer merged with the failure', () => {
  assert.equal(knownFailuresText([finding('f1'), defer('f1', '8'), resolve('f1', '7')], 'r1', '7'), '');
});

test('correcting a "false" to "valid" brings the deferral back', () => {
  const label = (value) => ({ type: 'label', id: 'f1', by: 'human', label: value });
  assert.equal(openDeferrals([finding('f1'), defer('f1', '8'), label('false'), label('valid')]).length, 1);
  assert.equal(openDeferrals([finding('f1'), defer('f1', '8'), { type: 'dismiss', id: 'f1' }, label('valid')]).length, 0);
});

test('sweep: if GitHub does not answer, it says so instead of taking it as open', () => {
  assert.match(overdueText([finding('f1'), defer('f1', '8')], 'r1', () => 'unknown'), /^⚠ Could not check/);
});

test('dismissing in bulk does not remove a deferred failure or one already fixed, and defer rejects what is not valid', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const ledger = join(dir, 'events.jsonl');
  const events = [finding('f1'), { type: 'autolabel', id: 'f1', result: 'unaddressed' }, defer('f1', '8'), finding('f3'), { type: 'autolabel', id: 'f3', result: 'unaddressed' }, defer('f3', '8'), resolve('f3', '9'), finding('f2'), { type: 'autolabel', id: 'f2', result: 'unaddressed' }];
  writeFileSync(ledger, `${events.map((e) => JSON.stringify(e)).join('\n')}\n`);
  const trust = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('../bin/trust.mjs', import.meta.url)), ...args], { env: { ...process.env, HARNESS_LEDGER: ledger }, encoding: 'utf8' });
  assert.equal(trust('defer', 'f2', '--to', '8', '--reason', ' ').status, 1);
  assert.match(trust('dismiss', '--before', '2027-01-01', '--unaddressed').stdout, /^1 finding/);
  const written = readFileSync(ledger, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).at(-1);
  assert.deepEqual([written.type, written.id], ['dismiss', 'f2']);
  assert.match(trust('defer', 'f2', '--to', '8', '--reason', 'later').stderr, /dismissed/);
});
