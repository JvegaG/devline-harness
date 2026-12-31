import './isolate.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { writingFamilies, authorLinesByFamily, evaluateGate, independenceReason, reviewPasses, reviewerPlan } from '../bin/lib/gate.mjs';
import { POLICY } from '../bin/lib/ledger.mjs';
import { reportProblems } from '../bin/lib/review-report.mjs';
import { BIN, clean, createCli, createRepo, openPr, reviewReport } from './helpers.mjs';

const now = new Date().toISOString();
const MODEL = 'claude-opus-5-6';
const reviewed = (extra) => ({ ts: now, type: 'reviewed', repo: 'demo', pr: '7', agents: ['reviewer-gpt'], model: 'gpt-6.2-astra', security: true, sameFamily: false, ...extra });
const finding = (id, extra) => ({ ts: now, type: 'finding', id, agent: 'reviewer-gpt', repo: 'demo', lang: 'ts', pr: '7', severity: 'high', file: 'a.ts', line: 1, title: `deletes data ${id}`, ...extra });
const authors = (lines) => ({ ts: now, type: 'authors', repo: 'demo', pr: '7', lines });

let repo;
let head;
beforeEach(() => {
  repo = createRepo();
  repo.git('checkout', '-qb', 'feat/a');
  head = repo.commit('README.md', 'text\n');
});
afterEach(clean);

const cliWith = (...events) => createCli({ events: [authors({ claude: 5 }), ...events], gh: openPr(repo, { head: 'feat/a' }) });
const verdict = (cli, ...extra) => cli.trust('verdict', '--pr', '7', '--dir', repo.dir, '--lang', 'ts', '--kind', 'docs', ...extra);
const reasons = (cli) => JSON.parse(verdict(cli, '--json').stdout).reasons.join('\n');

test('verdict: a serious finding neither fixed nor deferred is reported and makes the PR not eligible', () => {
  const { stdout } = verdict(cliWith(reviewed({ sha: head }), finding('f1'), finding('f2', { severity: 'low' }), finding('f3', { severity: 'medium' })));
  assert.match(stdout, /NOT eligible/);
  assert.match(stdout, /2 high or medium finding\(s\) neither fixed nor deferred[\s\S]*f1 high a\.ts:1 deletes data f1[\s\S]*f3 medium/);
  assert.doesNotMatch(stdout, /f2 low/);
});

test('verdict: stops reporting it if it is fixed here, deferred, dismissed or style; reopening it brings it back', () => {
  const closings = [{ type: 'resolve', id: 'f1', by: '7' }, { type: 'dismiss', id: 'f1' }, { type: 'label', by: 'human', id: 'f1', label: 'style' }, { type: 'defer', id: 'f1', to: '8' }];
  for (const closing of closings) assert.doesNotMatch(reasons(cliWith(reviewed({ sha: head }), finding('f1'), closing)), /neither fixed nor deferred/, closing.type);
  assert.match(reasons(cliWith(reviewed({ sha: head }), finding('f1'), closings[0], { type: 'reopen', id: 'f1' })), /neither fixed nor deferred/);
  assert.match(reasons(cliWith(reviewed({ sha: head }), finding('f1'), { type: 'resolve', id: 'f1', by: '99' })), /neither fixed nor deferred/);
});

test('verdict and reviewers report deferred and inherited failures', () => {
  const own = cliWith(reviewed({ sha: head }), finding('f1'), { type: 'defer', id: 'f1', to: '8' });
  assert.match(verdict(own).stdout, /^PR 7 NOT eligible[\s\S]*\n⚠ If merged, 1 known failure\(s\) remain:\n.*fixed by #8/);
  const inherited = cliWith(finding('f1', { pr: '3' }), { type: 'defer', id: 'f1', to: '7' });
  assert.match(cli(inherited).stdout, /This PR must fix 1 deferred failure/);
  assert.match(verdict(inherited).stdout, /This PR must fix 1 deferred failure/);
  function cli(c) { return c.trust('reviewers', '--dir', repo.dir, '--pr', '7'); }
});

test('verdict: says when Claude reviewed Claude, and with which model', () => {
  assert.match(reasons(cliWith(reviewed({ sha: head, agents: ['reviewer-claude'], model: MODEL }))), /same-family.*claude-opus-5-6/);
  assert.doesNotMatch(reasons(cliWith(reviewed({ sha: head }))), /same-family/);
});

test('verdict: says when only the fixes were read by the same family', () => {
  const events = [reviewed({ sha: 'a' }), reviewed({ sha: 'b', agents: ['reviewer-claude'], model: MODEL })];
  assert.match(independenceReason(reviewPasses(events, 'demo', '7'), { claude: 5 }), /the first review was independent/);
  assert.equal(independenceReason(reviewPasses(events, 'demo', '7'), { gpt: 5 }), null);
});

test('two reviewers on the same commit are one pass, and one from outside is enough', () => {
  const passes = reviewPasses([reviewed({ sha: 'a' }), reviewed({ sha: 'a', agents: ['reviewer-claude'], model: MODEL, sameFamily: true })], 'demo', '7');
  assert.equal(passes.length, 1);
  assert.equal(independenceReason(passes, { claude: 5 }), null);
});

test('verdict: reviewers come from the ledger; asking for them with a flag does not make them up', () => {
  assert.match(verdict(cliWith(), '--reviewers', 'reviewer-gpt').stdout, /no recorded review/);
});

test('verdict: a review without the security part is not enough', () => {
  assert.match(reasons(cliWith(reviewed({ sha: head, security: false }))), /security areas/);
  assert.doesNotMatch(reasons(cliWith(reviewed({ sha: head }))), /security areas/);
});

test('authorship: a docs-only PR has an author, and a misspelled family is rejected', () => {
  const docs = [{ path: 'README.md', additions: 40, deletions: 2 }];
  assert.deepEqual(authorLinesByFamily({ claude: docs }), { claude: 42 });
  assert.deepEqual(reviewerPlan({ profile: { repo: 'r' }, files: ['README.md'], authorLines: { claude: 42 } }).reviewers, ['reviewer-gpt']);
  const typo = createCli().trust('authors', '--repo', 'r', '--pr', '1', '--lines', 'sonnet=50');
  assert.equal(typo.status, 1);
  assert.match(typo.stderr, /unknown family "sonnet"/);
});

test('unknown authorship: not taken as independent', () => {
  const result = evaluateGate({ profile: { repo: 'r' }, lang: 'ts', kind: 'docs', files: ['a.md'], lines: 1, reviewers: ['reviewer-claude'], authorLines: null, stats: [] });
  assert.match(result.reasons.join(), /unknown authorship/);
});

const record = (cli, report, ...extra) => cli.trust('record', '--report', cli.file('report.json', report), '--agent', 'reviewer-gpt', '--repo', 'demo', '--pr', '7', '--lang', 'ts', '--model', 'gpt-6.2-astra', '--sha', head, ...extra);
const bug = { severity: 'high', file: 'a.ts', line: 3, title: "anyone reads someone else's data", evidence: 'GET /a/2 with the session of 1', category: 'security' };

test('record: saves findings, scores and security in one go, and the verdict sees them', () => {
  const cli = cliWith();
  const result = record(cli, reviewReport({ findings: [bug], quality: [{ module: 'src/a', final: 6.1 }] }));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\[security\] a\.ts:3.*write its witness/);
  assert.match(result.stdout, /\/polish for src\/a \(6\.1\)/);
  assert.deepEqual(cli.events().map((e) => e.type), ['authors', 'finding', 'quality', 'reviewed']);
  assert.match(reasons(cli), /anyone reads someone else's data/);
});

test('a report written before the harness was in English can still be recorded', () => {
  const former = ['entradas', 'permisos', 'inyeccion', 'secretos', 'datos-privados', 'red', 'archivos', 'abuso', 'dependencias', 'modelos'];
  const security = former.map((area) => ({ area, applies: area === 'red', ok: area !== 'red', evidence: 'x' }));
  const finding = { severity: 'high', title: 't', file: 'a.ts', line: 1, evidence: 'e', category: 'security', area: 'red' };
  const cli = createCli();
  const result = record(cli, reviewReport({ findings: [finding], security }));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(cli.events().find(({ type }) => type === 'finding').area, 'network');
});

test('record: an incomplete report leaves nothing half done', () => {
  const cli = cliWith();
  const withoutArea = reviewReport({ findings: [bug] });
  withoutArea.security = withoutArea.security.filter(({ area }) => area !== 'permissions');
  const result = record(cli, withoutArea);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /the area "permissions" is missing/);
  assert.deepEqual(cli.events().map((e) => e.type), ['authors']);
});

test('record: the second pass closes what was fixed and reopens what was not', () => {
  const cli = cliWith(finding('f1'), finding('f2'), finding('f3', { pr: '3' }), { type: 'defer', id: 'f3', to: '7' });
  record(cli, reviewReport({ previous: [{ id: 'f1', fixed: true, evidence: 'a.ts:1 validates' }, { id: 'f2', fixed: false, evidence: 'still there' }, { id: 'f3', fixed: true, evidence: 'done' }] }));
  const { stdout } = verdict(cli);
  assert.match(stdout, /1 high or medium finding\(s\)[\s\S]*f2 high/);
  assert.doesNotMatch(stdout, /f1 high|must fix/);
  const other = record(cliWith(finding('f9', { pr: '4' })), reviewReport({ previous: [{ id: 'f9', fixed: true, evidence: 'x' }] }));
  assert.match(other.stderr, /neither from this PR/);
});

test('record: the same review is not recorded twice', () => {
  const cli = cliWith();
  assert.equal(record(cli, reviewReport()).status, 0);
  assert.match(record(cli, reviewReport()).stderr, /already has a recorded review/);
});

test('report: a security area marked as wrong without a finding does not pass', () => {
  const report = reviewReport();
  report.security[0] = { area: 'inputs', applies: true, ok: false, evidence: 'no limit' };
  assert.match(reportProblems(report).join(), /no finding covers it/);
  const ofArea = (area) => ({ ...bug, category: 'security', area });
  assert.deepEqual(reportProblems({ ...report, findings: [ofArea('inputs')] }), []);
  assert.match(reportProblems({ ...report, findings: [ofArea('network')] }).join(), /no finding covers it/);
  assert.match(reportProblems({ ...report, previous: [{ id: 'x', fixed: false, evidence: 'e' }] }).join(), /no finding covers it/);
  report.security[0].previous = 'x';
  assert.deepEqual(reportProblems({ ...report, previous: [{ id: 'x', fixed: false, evidence: 'e' }] }), []);
  report.security[0] = { area: 'inputs', applies: true, ok: true, evidence: ' ' };
  assert.match(reportProblems(report).join(), /does not say what was checked/);
});

test('the areas in security.md are the ones the policy requires', () => {
  const table = [...readFileSync(join(BIN, '..', 'security.md'), 'utf8').matchAll(/^\| `([a-z-]+)`/gm)].map(([, area]) => area);
  assert.deepEqual(table.sort(), [...POLICY.land.securityAreas].sort());
});

test('verdict: with --files the reviewed commit is not taken as checked', () => {
  assert.match(verdict(cliWith(reviewed({ sha: head })), '--files', 'a.ts', '--lines', '1').stdout, /with --files there is no check/);
});

const activity = (...rows) => ({ '/activity?': rows.map((row) => row.join(' ')).join('\n') });

test('pushes: bringing main after a merge does not count; with something of its own, it does', () => {
  repo.git('checkout', '-q', 'main');
  repo.commit('from-another-pr.ts');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-q', 'feat/a');
  const fix = repo.commit('fix.ts');
  repo.git('merge', '-q', '--no-edit', 'main');
  const withBase = repo.sha();
  const pushes = (gh) => createCli({ gh }).trust('pushes', '--dir', repo.dir, '--pr', '7');

  const pending = pushes({ ...openPr(repo, { head: 'feat/a', headOid: fix }), ...activity(['push', '2026-12-21T10:00:00Z', head, fix]) });
  assert.equal(pending.status, 0, pending.stderr);
  assert.match(pending.stdout, /push 2 of 2 · 2 local commit\(s\) not pushed that only bring main\. It does not use up a push/);

  const uploaded = pushes({ ...openPr(repo, { head: 'feat/a' }), ...activity(['push', '2026-12-21T10:00:00Z', fix, withBase]) });
  assert.match(uploaded.stdout, /push 1 of 2 \(and 1 that only brought the base/);

  const mixed = pushes({ ...openPr(repo, { head: 'feat/a' }), ...activity(['push', '2026-12-21T10:00:00Z', head, withBase]) });
  assert.equal(mixed.status, 3);
  assert.match(mixed.stdout, /push 2 of 2 ·.*Limit reached/);
});

test('a finding without a file or a line cannot be followed later', () => {
  const problems = (where) => reportProblems(reviewReport({ findings: [{ severity: 'low', title: 't', evidence: 'e', ...where }] })).join();
  assert.match(problems({ file: 'a.ts' }), /no file and line/);
  assert.match(problems({ line: 3 }), /no file and line/);
  assert.equal(problems({ file: 'a.ts', line: 3 }), '');
});

test('a family counts as an author right at the threshold', () => {
  const share = POLICY.mixedAuthorShare * 100;
  assert.deepEqual(writingFamilies({ gpt: 100 - share, claude: share }), ['gpt', 'claude']);
  assert.deepEqual(writingFamilies({ gpt: 101 - share, claude: share - 1 }), ['gpt']);
});

test('verdict: an inherited serious finding not confirmed makes the PR not eligible, and it is in --json too', () => {
  const cli = cliWith(reviewed({ sha: head }), finding('f1', { pr: '3' }), { type: 'defer', id: 'f1', to: '7' });
  assert.match(reasons(cli), /neither fixed nor deferred[\s\S]*f1 high.*demo#3/);
  assert.match(JSON.parse(verdict(cli, '--json').stdout).knownFailures.join(), /must fix 1 deferred failure/);
  assert.match(verdict(cli).stdout, /^PR \S+ NOT eligible[\s\S]*must fix 1 deferred failure/);
});

test('record: an inherited one that was fixed and fails again is reopened', () => {
  const cli = cliWith(finding('f1', { pr: '3' }), { type: 'defer', id: 'f1', to: '7' }, { type: 'resolve', id: 'f1', by: 'demo#7' });
  assert.equal(record(cli, reviewReport({ previous: [{ id: 'f1', fixed: false, evidence: 'it came back' }] })).status, 0);
  assert.match(reasons(cli), /f1 high/);
});

test("a PR's own finding is closed only by whoever reads the fix, and on another commit", () => {
  const cli = cliWith(finding('f1', { sha: head }));
  assert.match(cli.trust('resolve', 'f1', '--pr', '7').stderr, /whoever reads the fix closes it/);
  assert.match(record(cli, reviewReport({ previous: [{ id: 'f1', fixed: true, evidence: 'x' }] })).stderr, /in this same commit/);
  assert.match(reasons(cli), /f1 high/);
});

test('record: a row that is not an object leaves nothing half done', () => {
  for (const extra of [{ failurePaths: [null] }, { tests: [null] }, { tests: [{ criterion: 'x' }] }, { findings: ['x'] }]) {
    const cli = cliWith();
    assert.equal(record(cli, reviewReport(extra)).status, 1, JSON.stringify(extra));
    assert.deepEqual(cli.events().map((e) => e.type), ['authors']);
  }
});

test('independence: a fix of a few lines has an author too', () => {
  const events = [reviewed({ sha: 'a', agents: ['reviewer-claude'], model: MODEL }), reviewed({ sha: 'b', agents: ['reviewer-claude'], model: MODEL })];
  assert.match(independenceReason(reviewPasses(events, 'demo', '7'), { gpt: 100, claude: 1 }), /also wrote in the PR/);
  assert.equal(independenceReason(reviewPasses(events, 'demo', '7'), { gpt: 100 }), null);
});

test('whoever delivered no report adds no independence to whoever did', () => {
  const passes = reviewPasses([reviewed({ sha: 'a', agents: ['reviewer-claude'], model: MODEL }), reviewed({ sha: 'a', security: false })], 'demo', '7');
  assert.deepEqual(passes[0].agents, ['reviewer-claude']);
  assert.match(independenceReason(passes, { claude: 5 }), /same-family/);
});

test("each reviewer's model is the one that reviewed this PR, not another one with the same commit", () => {
  const [pass] = reviewPasses([reviewed({ sha: 'a' }), { ...reviewed({ sha: 'a', model: 'gpt-9' }), pr: '8' }], 'demo', '7');
  assert.equal(pass.modelOf.get('reviewer-gpt'), reviewed({}).model);
});

test('defer: deferring a finding to its own PR does not remove it from the open ones', () => {
  const cli = cliWith(reviewed({ sha: head }), finding('f1'));
  for (const to of ['7', 'demo#7']) assert.match(cli.trust('defer', 'f1', '--to', to, '--reason', 'x').stderr, /is from that same PR/);
  assert.equal(cli.trust('defer', 'f1', '--to', '8', '--reason', 'x').status, 0);
});

test('verdict: what was dismissed without judging is reported, whoever did it', () => {
  const dismissed = (...more) => verdict(cliWith(reviewed({ sha: head }), finding('f1'), { type: 'dismiss', id: 'f1' }, ...more)).stdout;
  assert.match(dismissed(), /1 high or medium finding\(s\) dismissed without a fix[\s\S]*f1 high/);
  assert.doesNotMatch(dismissed({ type: 'label', by: 'human', id: 'f1', label: 'false' }), /dismissed/);
});

test('verdict: an unmet criterion makes the PR not eligible', () => {
  const cli = cliWith();
  assert.equal(record(cli, reviewReport({ ticketCoverage: [{ criterion: 'C1 rearms', met: false, evidence: 'no' }, { criterion: 'C2', met: true, evidence: 'yes' }] })).status, 0);
  assert.match(reasons(cli), /unmet acceptance criteria.*: C1 rearms$/m);
});

test('verdict: with fixes and the earlier authorship, it says there is no telling who wrote them', () => {
  const passes = [reviewed({ sha: 'a'.repeat(40) }), reviewed({ sha: head })];
  assert.match(reasons(cliWith(...passes)), /the authorship is older/);
  assert.doesNotMatch(reasons(cliWith(passes[0], authors({ gpt: 5, claude: 1 }), passes[1])), /the authorship is older/);
  assert.doesNotMatch(reasons(cliWith(passes[1])), /the authorship is older/);
});

test('verdict: a local branch without a recorded review is not eligible either', () => {
  const local = createCli().trust('verdict', '--dir', repo.dir, '--lang', 'ts', '--kind', 'docs', '--files', 'README.md', '--lines', '1', '--reviewers', 'reviewer-gpt', '--author-lines', 'claude=1');
  assert.match(local.stdout, /no recorded review/);
});

test('verdict: an unmet criterion stays until another pass says it is met', () => {
  const cli = cliWith(authors({ claude: 5 }));
  const cover = (met, criterion = 'C1') => ({ ticketCoverage: [{ criterion, met, evidence: 'x' }] });
  const at = (sha, report) => cli.trust('record', '--report', cli.file('i.json', reviewReport(report)), '--agent', 'reviewer-gpt', '--repo', 'demo', '--pr', '7', '--lang', 'ts', '--model', 'gpt-6.2-astra', '--sha', sha);
  at('a'.repeat(40), cover(false)); at('b'.repeat(40), {});
  assert.match(reasons(cli), /unmet acceptance/);
  at('d'.repeat(40), cover(true, 'C2'));
  assert.match(reasons(cli), /unmet acceptance[^\n]*C1/);
  at('c'.repeat(40), cover(true, 'c1 · saves the data'));
  assert.doesNotMatch(reasons(cli), /unmet acceptance/);
});

test('verdict: also reports what was dismissed that another PR left to it or the owner called valid, not what was fixed', () => {
  const out = (...events) => verdict(cliWith(reviewed({ sha: head }), ...events, { type: 'dismiss', id: 'f1' })).stdout;
  assert.match(out(finding('f1', { pr: '3' }), { type: 'defer', id: 'f1', to: '7' }), /dismissed[\s\S]*f1 high/);
  assert.match(out(finding('f1'), { type: 'label', by: 'human', id: 'f1', label: 'valid' }), /dismissed[\s\S]*f1 high/);
  assert.doesNotMatch(out(finding('f1'), { type: 'resolve', id: 'f1', by: 'demo#7' }), /dismissed/);
});

test('verdict: the authorship must be later than the last review but one, not only than the first', () => {
  const [a, b] = ['a', 'b'].map((c) => reviewed({ sha: c.repeat(40) }));
  assert.match(reasons(cliWith(a, authors({ gpt: 5, claude: 1 }), b, reviewed({ sha: head }))), /the authorship is older/);
  const elsewhere = { ...authors({ gpt: 1 }), pr: '8' };
  assert.match(reasons(cliWith(a, authors({ gpt: 5 }), b, elsewhere, reviewed({ sha: head }))), /the authorship is older/);
  assert.doesNotMatch(reasons(cliWith(a, b, authors({ gpt: 5, claude: 1 }), reviewed({ sha: head }))), /the authorship is older/);
});

test('record: the report must say which criteria it checked, and it warns if it checked none', () => {
  const cli = cliWith();
  const { ticketCoverage, ...without } = reviewReport();
  assert.deepEqual(ticketCoverage, []);
  assert.match(record(cli, without).stderr, /"ticketCoverage" is missing/);
  assert.match(record(cli, reviewReport()).stdout, /does not check any acceptance criterion/);
  assert.doesNotMatch(record(cli, reviewReport({ ticketCoverage: [{ criterion: 'C1', met: true, evidence: 'a.ts:1' }] })).stdout, /any acceptance criterion/);
});

test('record: the average of the rubric is computed from the scores, not taken from the reviewer', () => {
  const scores = { correctness: 9, design: 8, readability: 8, dry: 9, conventions: 10, comments: 10, size: 9 };
  const cli = createCli();
  const quality = [{ module: 'src/a', scores, final: 2 }, { module: 'src/b', scores: { ...scores, correctness: 0 } }, { module: 'src/c', final: 7.8 }];
  const result = record(cli, reviewReport({ quality }));
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(cli.events().filter(({ type }) => type === 'quality').map(({ score }) => score), [8.8, 6.1, 7.8]);
  assert.match(result.stdout, /recommend \/polish for src\/b \(6\.1\)/);
});

test('record: decimals in the scores do not take a module under the bar of /polish', () => {
  const cli = createCli();
  const scores = { correctness: 6.4, design: 7.7, readability: 8.1, dry: 6.1, conventions: 5.3, comments: 6.4, size: 8.2 };
  const { status, stdout, stderr } = record(cli, reviewReport({ quality: [{ module: 'src/a', scores }] }));
  assert.equal(status, 0, stderr);
  assert.equal(cli.events().find(({ type }) => type === 'quality').score, 7);
  assert.doesNotMatch(stdout, /recommend \/polish/);
});

test('record: a score just under the bar of /polish stays under it', () => {
  const cli = createCli();
  const scores = Object.fromEntries(['correctness', 'design', 'readability', 'dry', 'conventions', 'comments', 'size'].map((name) => [name, 6.94999999]));
  assert.match(record(cli, reviewReport({ quality: [{ module: 'src/a', scores }] })).stdout, /recommend \/polish for src\/a \(6\.9\)/);
});

test('record: a score with a dimension missing or out of range is rejected', () => {
  const scores = { correctness: 9, design: 8, readability: 8, dry: 9, conventions: 10, comments: 10, size: 9 };
  for (const wrong of [{ ...scores, dry: undefined }, { ...scores, size: 11 }, { ...scores, design: '8' }, {}, null, false, 0, '']) {
    const cli = createCli();
    const result = record(cli, reviewReport({ quality: [{ module: 'src/a', scores: wrong, final: 10 }] }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /quality\[0\]/);
    assert.equal(cli.events().length, 0);
  }
});

test('the judges of /polish receive the instructions of a repo that only has CLAUDE.md', () => {
  const skill = readFileSync(join(BIN, '..', '..', 'skills', 'polish', 'SKILL.md'), 'utf8');
  const judges = skill.slice(skill.indexOf('## Pairwise judge'));
  assert.match(judges, /`devline:judge` receives[^\n]*CLAUDE\.md/);
  assert.match(judges, /paste the rubric and those same instructions/);
});
