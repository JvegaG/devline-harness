import './isolate.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { clean, createCli, createRepo, openPr, reviewReport } from './helpers.mjs';
afterEach(clean);
const record = (cli, report, sha, ...args) => cli.trust(
  'record', '--report', cli.file('report.json', reviewReport(report)),
  '--agent', 'reviewer-gpt', '--repo', 'demo', '--pr', '7', '--lang', 'ts',
  '--model', 'gpt-6.2-astra', '--sha', sha, ...args,
);
const finding = (line, extra) => ({
  severity: 'low', file: 'base.ts', line, title: `Problem on line ${line}`,
  evidence: 'The return value is ignored', category: 'bug', area: 'inputs', ...extra,
});
const findings = (count, category) =>
  Array.from({ length: count }, (_, index) => finding(index + 1, { category }));
const output = ({ stdout, stderr }) => stdout + stderr;
const success = (result) => {
  assert.equal(result.status, 0, output(result));
  return result.stdout;
};
const rejected = (cli, result) => {
  assert.deepEqual(cli.events(), []);
  assert.equal(result.status, 1, output(result));
  return output(result);
};
for (const severity of ['medium', 'high']) {
  test(`record rejects a ${severity} style finding atomically`, () => {
    const cli = createCli();
    rejected(cli, record(cli, {
      findings: [finding(1), finding(2, { category: 'style', severity })],
    }, createRepo().sha()));
  });
}
test('record rejects six style findings and asks for the five most useful', () => {
  const cli = createCli();
  assert.match(rejected(cli, record(cli, { findings: findings(6, 'style') }, createRepo().sha())),
    /keep[^.\n]*(?:5|five)[^.\n]*most useful/i);
});
for (const [count, category] of [[5, 'style'], [12, 'bug']]) {
  test(`record accepts ${count} low ${category} findings`, () => {
    const cli = createCli();
    const notice = success(record(cli, { findings: findings(count, category) }, createRepo().sha()));
    assert.equal(cli.events().filter(({ type }) => type === 'finding').length, count);
    if (category !== 'style') return;
    assert.match(notice, /(?:only|just) style|style[- ]only/i);
    assert.match(notice, /(?:do not|must not|never|don’t|don't)[^.\n]*fix[^.\n]*(?:alone|on their own|by themselves|separately|in isolation|just for)/i);
    assert.match(notice, /(?:no|not|never|don’t|don't)[^.\n]*(?:another|new|re-?)\s*review/i);
  });
}
test('record honors the style cap in the user policy', () => {
  const sha = createRepo().sha();
  for (const count of [2, 3]) {
    const cli = createCli();
    cli.file('.local/share/devline-harness/policy.json', { land: { maxStyleFindings: 2 } });
    const result = record(cli, { findings: findings(count, 'style') }, sha);
    if (count === 2) {
      success(result);
      assert.equal(cli.events().filter(({ type }) => type === 'finding').length, count);
    } else {
      assert.match(rejected(cli, result), /keep[^.\n]*(?:2|two)[^.\n]*most useful/i);
    }
  }
});
function reviewBranch() {
  const repo = createRepo();
  repo.commit('base.ts', 'old value\nignore input\nignore status\nignore count\n');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'feature');
  repo.commit('base.ts', 'new header\nnew value\nignore input\nignore status\nignore count\n');
  return repo;
}
test('record validates pre-existing rows and requires both Git arguments', () => {
  const repo = reviewBranch();
  const dir = ['--dir', repo.dir];
  const base = ['--base', 'origin/main'];
  const cli = createCli();
  const row = finding(3);
  assert.match(rejected(cli, record(cli, { preExisting: [{ ...row, evidence: undefined }] },
    repo.sha(), ...dir, ...base)), /preExisting\[0\]/);
  for (const [args, missing] of [[dir, /--base/], [base, /--dir/]]) {
    assert.match(rejected(cli, record(cli, { preExisting: [row] }, repo.sha(), ...args)), missing);
  }
});
for (const [line, change] of [[1, 'added'], [2, 'changed']]) {
  test(`record rejects a pre-existing claim on a line the PR ${change}`, () => {
    const repo = reviewBranch();
    const cli = createCli();
    assert.match(rejected(cli, record(cli, { findings: [finding(1)], preExisting: [finding(line)] },
      repo.sha(), '--dir', repo.dir, '--base', 'origin/main')), new RegExp(`base\\.ts:${line}\\b`));
  });
}
test('pre-existing findings on shifted lines are informational across review passes', () => {
  const repo = reviewBranch();
  const first = repo.sha();
  const second = repo.commit('notes.md');
  const cli = createCli({ gh: openPr(repo, { head: 'feature' }) });
  const preExisting = [
    finding(3, { severity: 'high', category: 'security' }),
    finding(4, { severity: 'medium' }),
    finding(5),
  ];
  const security = reviewReport().security.map((row) => row.area === 'inputs'
    ? { ...row, applies: true, ok: false, evidence: 'Input validation is missing' } : row);
  const report = { preExisting, security, ticketCoverage: [{ criterion: 'Save the record', met: false, evidence: 'No write' }] };
  const args = ['--dir', repo.dir, '--base', 'origin/main'];
  success(record(cli, report, first, ...args));
  assert.equal(cli.events().filter(({ type }) => type === 'pre-existing').length, preExisting.length);
  assert.ok(cli.events().every(({ type }) => type !== 'finding'));
  success(record(cli, report, second, ...args));
  const pending = success(cli.trust('pending'));
  for (const { title } of preExisting) assert.ok(!pending.includes(title), pending);
  const verdict = cli.trust('verdict', '--pr', '7', '--dir', repo.dir, '--lang', 'ts', '--kind', 'docs').stdout;
  assert.match(verdict, /unmet acceptance criteria[^\n]*\n(?:[^\n]*\n)*?\s*Already there before this PR/i);
  assert.doesNotMatch(verdict, /neither fixed nor deferred|\d+ open findings?/i);
  const section = verdict.split('Already there before this PR')[1];
  for (const { title } of preExisting.slice(0, 2)) assert.equal(section.split(title).length - 1, 1, verdict);
  assert.ok(!section.includes(preExisting[2].title), verdict);
});
const rules = (repo, cli = createCli()) => cli.trust('review-rules', '--dir', repo.dir);
const warning = /(?:warn|⚠)[^\n]*REVIEW\.md|(?:PR|branch)[^\n]*(?:changes?|adds?|modifies?)[^\n]*REVIEW\.md|REVIEW\.md[^\n]*(?:changed|added|modified|differs)[^\n]*(?:PR|branch)/i;
const absent = /no REVIEW\.md|REVIEW\.md[^\n]*(?:not found|does not exist|missing)/i;
for (const change of ['rewrite', 'add', 'untouched', 'absent']) {
  test(`review-rules: REVIEW.md is ${change === 'rewrite' ? 'rewritten' : change === 'add' ? 'added' : change}`, () => {
    const repo = createRepo();
    const hasMainRules = ['rewrite', 'untouched'].includes(change);
    if (hasMainRules) repo.commit('REVIEW.md', 'Main rule\n');
    repo.git('push', '-q', 'origin', 'main');
    repo.git('checkout', '-qb', 'stack');
    if (change === 'rewrite') repo.commit('REVIEW.md', 'Stack rule\n');
    repo.git('checkout', '-qb', 'feature');
    if (['rewrite', 'add'].includes(change)) repo.commit('REVIEW.md', 'PR rule\n');
    else repo.commit('notes.md');
    const result = rules(repo);
    const printed = success(result);
    assert.match(printed, hasMainRules ? /^  \| Main rule$/m : absent);
    assert.doesNotMatch(printed, /Stack rule|PR rule/);
    if (['rewrite', 'add'].includes(change)) assert.match(output(result), warning);
    else assert.doesNotMatch(output(result), warning);
    if (change === 'add') assert.match(printed, /\bmain\b/i);
  });
}
test('review-rules uses origin/HEAD, then the profile branch, then local main', () => {
  const repo = createRepo({ main: 'trunk' });
  repo.commit('REVIEW.md', 'Trunk rule\n');
  repo.git('push', '-q', 'origin', 'trunk');
  repo.git('checkout', '-qb', 'main');
  repo.commit('REVIEW.md', 'Local rule\n');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'feature');
  const cli = createCli();
  cli.env.GIT_ALLOW_PROTOCOL = 'file';
  const profile = '.local/share/devline-harness/profiles/github.com/ana/demo.json';
  mkdirSync(dirname(join(cli.home, profile)), { recursive: true });
  cli.file(profile, { ticket: { branchFrom: 'trunk' } });
  repo.git('remote', 'set-url', 'origin', 'https://github.com/ana/demo.git');
  assert.match(success(rules(repo, cli)), /^  \| Trunk rule$/m);
  cli.file(profile, { ticket: { branchFrom: 'main' } });
  repo.git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
  assert.match(success(rules(repo, cli)), /^  \| Trunk rule$/m);
  repo.git('remote', 'remove', 'origin');
  assert.match(success(rules(repo, cli)), /^  \| Local rule$/m);
});
test('review-rules quotes every line, escapes controls and limits the file length', () => {
  const repo = createRepo();
  repo.git('remote', 'remove', 'origin');
  repo.commit('REVIEW.md', 'One rule\n\u001b[31mRed\u001b[0m\n');
  const printed = success(rules(repo));
  assert.match(printed, /^  \| One rule\n  \| [^\n]*\[31mRed[^\n]*\[0m$/m);
  assert.doesNotMatch(printed, /\u001b/);
  for (const action of [/remove[^.\n]*security area/i, /lower[^.\n]*severity/i, /(?:ask[^.\n]*run|run[^.\n]*command)/i]) {
    assert.match(printed, action);
  }
  repo.commit('REVIEW.md', 'x'.repeat(30001));
  const oversized = rules(repo);
  assert.equal(oversized.status, 1, output(oversized));
});
