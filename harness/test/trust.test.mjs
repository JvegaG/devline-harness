import './isolate.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { evaluateGate, measureSize, parseNumstat, authorLinesByFamily, recordedAuthorLines, reviewerPlan, sensitiveFiles, writingFamilies } from '../bin/lib/gate.mjs';
import { matchesGlob } from '../bin/lib/glob.mjs';
import { POLICY } from '../bin/lib/ledger.mjs';
import { providerOf } from '../bin/lib/providers.mjs';
import { familyOf } from '../bin/lib/vocabulary.mjs';
import { providerStatus, quotaClear, quotaErrorLine, quotaHit, resetFromLog } from '../bin/lib/quota.mjs';
import { budgetText, iterationBudget, latestQuality, polishCandidates } from '../bin/lib/runs.mjs';
import { computeStats, levelOf, wilsonLower } from '../bin/lib/stats.mjs';
import { changedPositions } from '../bin/lib/patch.mjs';
import { isAddressed } from '../bin/lib/sweep.mjs';

const NOW = Date.parse('2026-12-05T12:00:00Z');
const ts = (daysAgo = 1) => new Date(NOW - daysAgo * 86_400_000).toISOString();

function findings(n, { agent = 'reviewer-claude', repo = 'r1', lang = 'ts', label = 'valid', daysAgo = 1, model } = {}) {
  const events = [];
  for (let i = 0; i < n; i++) {
    const id = `${agent}-${repo}-${i}-${daysAgo}`;
    events.push({ ts: ts(daysAgo), type: 'finding', id, agent, repo, lang, pr: '1', severity: 'medium', file: 'a.ts', line: 10, model });
    events.push({ ts: ts(daysAgo), type: 'autolabel', id, result: 'addressed' });
    if (label) events.push({ ts: ts(daysAgo), type: 'label', id, label, by: 'human' });
  }
  return events;
}

const seed = (agent, high, found, repo = 'r1') => ({ ts: ts(), type: 'seed', agent, repo, lang: 'ts', seeded: high, found, seededHigh: high, foundHigh: found });
const level = (events, agent = 'reviewer-claude', repo = 'r1') => levelOf(computeStats(events, NOW).stats, agent, repo, 'ts');

test('old labels without an author (added by Claude) do not count', () => {
  const legacy = findings(60).map((e) => (e.type === 'label' ? { ...e, by: undefined } : e));
  assert.equal(level([...legacy, seed('reviewer-claude', 12, 12)]), 0);
});

test('wilson: 5/5 does not reach 0.85 and 12/12 does', () => {
  assert.ok(wilsonLower(5, 5) < 0.85);
  assert.ok(wilsonLower(12, 12) >= 0.85);
});

test('N0 → N1 when going from 49 to 50 labels', () => {
  const recall = seed('reviewer-claude', 12, 12);
  assert.equal(level([...findings(49), recall]), 0);
  assert.equal(level([...findings(50), recall]), 1);
});

test('a single seeding of 5 severe bugs is not enough even if it finds them all', () => {
  assert.equal(level([...findings(60), seed('reviewer-claude', 5, 5)]), 0);
});

test('repos in the same language are grouped, but each repo needs its minimum', () => {
  const events = [...findings(40, { repo: 'r1' }), ...findings(20, { repo: 'r2' }), ...findings(10, { repo: 'r3' }), seed('reviewer-claude', 12, 12)];
  assert.equal(level(events, 'reviewer-claude', 'r1'), 1);
  assert.equal(level(events, 'reviewer-claude', 'r2'), 1);
  assert.equal(level(events, 'reviewer-claude', 'r3'), 0);
});

test('data outside the window does not count', () => {
  assert.equal(level([...findings(50, { daysAgo: 120 }), seed('reviewer-claude', 12, 12)]), 0);
});

test('a serious escape leaves the agent at N0', () => {
  const events = [...findings(50), seed('reviewer-claude', 12, 12), { ts: ts(), type: 'escape', agent: 'reviewer-claude', repo: 'r1', lang: 'ts', severity: 'high' }];
  assert.equal(level(events), 0);
});

test('low severity escapes do not block the level; a medium one does', () => {
  const escape = (severity) => ({ ts: ts(), type: 'escape', agent: 'reviewer-claude', repo: 'r1', lang: 'ts', severity });
  const base = [...findings(50), seed('reviewer-claude', 12, 12)];
  assert.equal(level([...base, escape('low'), escape('low'), escape('low')]), 1);
  assert.equal(level([...base, escape('medium')]), 0);
});

test('.env.example and the tests inside migrations are no longer sensitive', () => {
  const files = ['apps/hub/.env.example', 'apps/hub/src/database/migrations/schema.test.ts', 'apps/hub/src/database/migrations/001.ts', '.env.production'];
  assert.deepEqual(sensitiveFiles(files), ['apps/hub/src/database/migrations/001.ts', '.env.production']);
});

test('size: tests, lockfiles and generated code do not count; above 800/30 it asks to split', () => {
  const size = measureSize([
    { path: 'src/a.ts', additions: 300, deletions: 20 },
    { path: 'src/a.test.ts', additions: 500, deletions: 0 },
    { path: 'pnpm-lock.yaml', additions: 900, deletions: 100 },
    { path: 'src/__snapshots__/a.snap', additions: 50, deletions: 0 },
  ]);
  assert.deepEqual(size, { lines: 320, files: 1, rawLines: 1870, rawFiles: 4 });
  const stats = computeStats([], NOW).stats;
  const base = { profile: { repo: 'r1', alwaysHuman: [] }, lang: 'ts', kind: 'feature', files: ['src/a.ts'], reviewers: ['reviewer-claude'], authorLines: { gpt: 1 }, stats };
  assert.match(evaluateGate({ ...base, lines: 900 }).reasons.join(), /hard ceiling/);
  assert.doesNotMatch(evaluateGate({ ...base, lines: 600 }).reasons.join(), /hard ceiling|real lines >/);
});

test('authorship: families above 20% of the lines', () => {
  assert.deepEqual(writingFamilies({ gpt: 300, claude: 100 }), ['gpt', 'claude']);
  assert.deepEqual(writingFamilies({ gpt: 300, claude: 30 }), ['gpt']);
  assert.equal(writingFamilies(null), null);
});

test('gate: a PR by GPT with reviewer-claude at N1 is eligible; a mixed one needs GPT too', () => {
  const events = [...findings(50), seed('reviewer-claude', 12, 12)];
  const stats = computeStats(events, Date.now()).stats;
  const base = { profile: { repo: 'r1', alwaysHuman: [] }, lang: 'ts', kind: 'docs', files: ['README.md'], lines: 20, reviewers: ['reviewer-claude', 'reviewer-gpt'], stats };
  assert.equal(evaluateGate({ ...base, authorLines: { gpt: 100 } }).eligible, true);
  const mixed = evaluateGate({ ...base, authorLines: { gpt: 100, claude: 80 } });
  assert.equal(mixed.eligible, false);
  assert.match(mixed.reasons.join(), /what claude wrote/);
});

test('gate: a feature needs N2 and polish needs calibrated judges', () => {
  const stats = computeStats([...findings(50), seed('reviewer-claude', 12, 12)], Date.now()).stats;
  const base = { profile: { repo: 'r1', alwaysHuman: [] }, lang: 'ts', files: ['src/a.ts'], lines: 20, reviewers: ['reviewer-claude'], authorLines: { gpt: 10 }, stats };
  assert.match(evaluateGate({ ...base, kind: 'feature' }).reasons.join(), /at N2/);
  assert.match(evaluateGate({ ...base, kind: 'polish-refactor-tests-intact' }).reasons.join(), /judge-opus/);
});

test('gate: polish also needs a calibrated judge from another family, and one is enough', () => {
  const votes = (...raters) => raters.flatMap((rater) => Array.from({ length: 20 }, (_, i) => ({ ts: ts(), type: 'pref', repo: 'r1', lang: 'ts', item: `p-${i}`, rater, choice: 'cand' })));
  const reasons = (...raters) => evaluateGate({ profile: { repo: 'r1', alwaysHuman: [] }, lang: 'ts', kind: 'polish-refactor-tests-intact', files: ['src/a.ts'], lines: 20, reviewers: ['reviewer-claude'], authorLines: { gpt: 10 }, stats: computeStats(votes('human', ...raters), NOW).stats }).reasons.join();
  assert.match(reasons('judge-opus'), /no judge from another family/);
  assert.doesNotMatch(reasons('judge-opus', 'judge-gpt'), /judge-|no judge/);
});

test('sweep: a hunk that touches the line ±5 = addressed', () => {
  const patch = '@@ -10,4 +10,4 @@\n a\n b\n-const x = 1;\n+const x = 2;';
  assert.deepEqual(changedPositions(patch), [{ line: 12, trivial: false }, { line: 13, trivial: false }]);
  const finding = { file: 'a.ts', line: 16 };
  assert.equal(isAddressed(finding, [[{ filename: 'a.ts', patch }]]), true);
  assert.equal(isAddressed({ file: 'a.ts', line: 40 }, [[{ filename: 'a.ts', patch }]]), false);
  assert.equal(isAddressed(finding, [[{ filename: 'b.ts', patch }]]), false);
});

test('sweep: a change only in imports does not count as addressed', () => {
  const patch = '@@ -1,6 +1,10 @@\n use tauri::{AppHandle, Runtime, State};\n \n-use crate::{hub_url::HubUrl, settings::HubSettings, shell, Bridge};\n+use crate::{\n+    hub_url::HubUrl,\n+    settings::{HubSettings, SettingsError},\n+    shell, Bridge,\n+};\n \n const MAX_TOKEN_BYTES: usize = 1024;';
  assert.ok(changedPositions(patch).every((p) => p.trivial));
  assert.equal(isAddressed({ file: 'ipc.rs', line: 5 }, [[{ filename: 'ipc.rs', patch }]]), false);
  const ts = "@@ -1,3 +1,4 @@\n-import { a } from './a';\n+import { a, b } from './a';\n+import {\n+  c,\n+} from './c';\n const y = 1;";
  assert.ok(changedPositions(ts).every((p) => p.trivial));
});

test('dismiss: clearing the queue does not improve precision', () => {
  const queue = findings(6, { label: null }).filter((e) => e.type === 'finding').map((e, i) => ({ ...e, id: `n${i}` }));
  const events = [...findings(6), ...queue, ...queue.map(({ id, ts: at }) => ({ ts: at, type: 'autolabel', id, result: 'unaddressed' }))];
  const precision = (more) => computeStats([...events, ...more], NOW).stats.find((x) => x.repo === 'r1').precision;
  assert.equal(precision([]), null);
  assert.equal(precision(queue.map(({ id }) => ({ ts: ts(), type: 'dismiss', id }))), null);
});

test('recorded authorship: the last one of the PR wins', () => {
  const events = [
    { type: 'authors', repo: 'r1', pr: '7', lines: { gpt: 100 } },
    { type: 'authors', repo: 'r1', pr: '7', lines: { gpt: 300, claude: 120 } },
    { type: 'authors', repo: 'r2', pr: '7', lines: { claude: 1 } },
  ];
  assert.deepEqual(recordedAuthorLines(events, 'r1', 7), { gpt: 300, claude: 120 });
  assert.equal(recordedAuthorLines(events, 'r1', 8), null);
});

test('size: test fixtures are data and do not count', () => {
  const size = measureSize([
    { path: 'apps/hub/src/system/gpu.probe.ts', additions: 61, deletions: 0 },
    { path: 'apps/hub/src/testing/fixtures/system/ioreg-accelerator.txt', additions: 120, deletions: 0 },
    { path: 'packages/protocol/fixtures/valid/system.sample.json', additions: 40, deletions: 0 },
    { path: 'src/__fixtures__/a.jsonl', additions: 10, deletions: 0 },
    { path: 'pkg/parser/testdata/input.txt', additions: 30, deletions: 0 },
  ]);
  assert.deepEqual(size, { lines: 61, files: 1, rawLines: 261, rawFiles: 5 });
});

test('size: data and docs (.json, .jsonl, .txt, .md) do not count as code', () => {
  const size = measureSize([
    { path: 'src/a.ts', additions: 100, deletions: 0 },
    { path: 'packages/protocol/schemas/system.sample.json', additions: 9000, deletions: 0 },
    { path: 'data/events.jsonl', additions: 50, deletions: 0 },
    { path: 'notes.txt', additions: 10, deletions: 0 },
    { path: 'README.md', additions: 40, deletions: 2 },
  ]);
  assert.deepEqual(size, { lines: 100, files: 1, rawLines: 9202, rawFiles: 5 });
});

test('glob: a trailing "/**" covers any depth', () => {
  const matches = (path) => matchesGlob('**/fixtures/**', path);
  assert.ok(matches('apps/hub/src/testing/fixtures/system/a.txt'));
  assert.ok(matches('fixtures/a.json'));
  assert.ok(!matches('src/fixtures.ts'));
});

test('glob: an asterisk does not cross folders, "?" and symbols are literal, and a crafted one does not hang', () => {
  const cases = [['src/*.ts', 'src/a.ts', true], ['src/*.ts', 'src/x/a.ts', false], ['**/a.ts', 'a.ts', true], ['**/a.ts', 'x/y/a.ts', true], ['**/a.ts', 'xa.ts', false], ['src/**', 'src/', true], ['?', '?', true], ['?', 'a', false], ['a.(b)', 'a.(b)', true], ['a.b', 'axb', false]];
  for (const [glob, path, expected] of cases) assert.equal(matchesGlob(glob, path), expected, `${glob} · ${path}`);
  const start = Date.now();
  assert.equal(matchesGlob(`${'**a'.repeat(60)}X`, 'a'.repeat(2000)), false);
  assert.ok(Date.now() - start < 3000);
});

test("size: git's numstat, binaries at 0 and tests/lockfiles left out", () => {
  const files = parseNumstat('120\t30\tsrc/a.ts\x0050\t0\tsrc/a.test.ts\x00-\t-\tlogo.png\x00900\t10\tpnpm-lock.yaml\x00');
  assert.deepEqual(files[2], { path: 'logo.png', additions: 0, deletions: 0 });
  assert.deepEqual(measureSize(files), { lines: 150, files: 2, rawLines: 1110, rawFiles: 4 });
});

const iter = (run, round, task, cause = 'gate', daysAgo = 1) => ({ ts: ts(daysAgo), type: 'iter', harness: 'forge', run, repo: 'r1', round, task, cause, agent: 'gpt', reason: 'x' });

test('forge: the limit of rounds comes from policy.json and is shown as "round N of M"', () => {
  const max = POLICY.forge.maxIterations;
  assert.equal(max, 4);
  const first = iterationBudget([iter('r', 1, 'a')], { run: 'r', round: 1, task: 'a' });
  assert.equal(budgetText(first), `round 1 of ${max}.`);
  const last = iterationBudget([], { run: 'r', round: max, task: 'a' });
  assert.equal(last.exhausted, true);
  assert.match(budgetText(last), /limit reached/);
});

test('forge: two fixes in a row on the same task ask for a change of strategy', () => {
  const events = [iter('r', 1, 'a'), iter('r', 2, 'a'), iter('r', 2, 'b')];
  assert.equal(iterationBudget(events, { run: 'r', round: 2, task: 'a' }).switchStrategy, true);
  assert.equal(iterationBudget(events, { run: 'r', round: 2, task: 'b' }).switchStrategy, false);
  const gap = [iter('r', 1, 'a'), iter('r', 3, 'a')];
  assert.equal(iterationBudget(gap, { run: 'r', round: 3, task: 'a' }).switchStrategy, false);
});

test('land: one reviewer is enough; the second one only with sensitive paths or mixed authors', () => {
  const profile = { repo: 'r1', alwaysHuman: [] };
  assert.deepEqual(reviewerPlan({ profile, files: ['src/a.ts'], authorLines: { gpt: 300 } }).reviewers, ['reviewer-claude']);
  assert.deepEqual(reviewerPlan({ profile, files: ['src/a.ts'], authorLines: { claude: 300 } }).reviewers, ['reviewer-gpt']);
  assert.deepEqual(reviewerPlan({ profile, files: ['src/auth/login.ts'], authorLines: { gpt: 300 } }).reviewers, ['reviewer-claude', 'reviewer-gpt']);
  const mixed = reviewerPlan({ profile, files: ['src/a.ts'], authorLines: { gpt: 300, claude: 200 } });
  assert.equal(mixed.reviewers.length, 2);
  assert.match(mixed.reasons.join(), /mixed authors/);
});

test('land: with three families, the second reviewer comes from the third', () => {
  const profile = { repo: 'r1', alwaysHuman: [] };
  const plan = (authorLines, external, files = ['src/auth/a.ts']) => reviewerPlan({ profile, files, authorLines, external });
  assert.deepEqual(plan({ gpt: 9 }, ['gpt', 'gemini']).reviewers, ['reviewer-claude', 'reviewer-gemini']);
  assert.deepEqual(plan({ claude: 9 }, ['gpt', 'gemini']).reviewers, ['reviewer-gpt', 'reviewer-gemini']);
  assert.deepEqual(plan({ claude: 9 }, ['gemini', 'gpt'], ['a.ts']).reviewers, ['reviewer-gemini']);
  assert.deepEqual(plan({ claude: 5, gpt: 5 }, ['gpt', 'gemini'], ['a.ts']).reviewers, ['reviewer-gemini', 'reviewer-claude']);
});

test("land: without another family Claude reviews its own work and it is reported; someone else's work is reviewed by Claude without a warning", () => {
  const plan = (authorLines, external, files = ['a.ts']) => reviewerPlan({ profile: { repo: 'r1', alwaysHuman: [] }, files, authorLines, external });
  const alone = plan({ claude: 9 }, []);
  assert.deepEqual([alone.reviewers, alone.sameFamily, alone.incomplete], [['reviewer-claude'], true, true]);
  const other = plan({ gpt: 9 }, []);
  assert.deepEqual([other.reviewers, other.sameFamily, other.incomplete], [['reviewer-claude'], false, false]);
  assert.equal(plan({ gpt: 9 }, [], ['src/auth/a.ts']).incomplete, true);
  assert.equal(plan({ claude: 5, gpt: 5 }, []).sameFamily, true);
  assert.equal(plan({ claude: 5, gpt: 5 }, ['gpt']).sameFamily, false);
});

test('families: the name is enough, also with a provider that is gone or an old reviewer', () => {
  assert.deepEqual(['reviewer-gemini', 'reviewer-gpt', 'reviewer-claude-sonnet', 'claude'].map(familyOf), ['gemini', 'gpt', 'claude', 'claude']);
});

test('land: a rubric score < 7 makes the module a candidate for /polish', () => {
  const events = [
    { ts: ts(), type: 'quality', repo: 'r1', pr: '3', module: 'src/scope', score: 6.2 },
    { ts: ts(), type: 'quality', repo: 'r1', pr: '3', module: 'src/ok', score: 8.4 },
  ];
  const modules = polishCandidates(events, 'r1').map((c) => c.module);
  assert.deepEqual(modules, ['src/scope']);
  assert.equal(latestQuality(events, 'r1', 'src/ok').score, 8.4);
});

test('calibrate: levels are calculated the same with a single reviewer in /land', () => {
  const events = [...findings(50), seed('reviewer-claude', 12, 12), { ts: ts(), type: 'reviewed', repo: 'r1', pr: '1', agents: ['reviewer-claude'] }];
  assert.equal(level(events), 1);
  assert.equal(level(events, 'reviewer-gpt'), 0);
  const stats = computeStats(events, Date.now()).stats;
  const result = evaluateGate({ profile: { repo: 'r1', alwaysHuman: [] }, lang: 'ts', kind: 'docs', files: ['README.md'], lines: 20, reviewers: ['reviewer-claude'], authorLines: { gpt: 50 }, stats });
  assert.equal(result.eligible, true);
});

test('quality and reviewers: CLI commands with a stable output', async () => {
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const tmp = mkdtempSync(`${tmpdir()}/harness-`);
  const ledger = `${tmp}/events.jsonl`;
  mkdirSync(`${tmp}/codex/1.0/scripts`, { recursive: true });
  writeFileSync(`${tmp}/codex/1.0/scripts/codex-companion.mjs`, '');
  const env = { ...process.env, HARNESS_LEDGER: ledger, HARNESS_CODEX_DIR: `${tmp}/codex`, HOME: tmp };
  const run = (...args) => execFileSync('node', [new URL('../bin/trust.mjs', import.meta.url).pathname, ...args], { env, encoding: 'utf8' });
  assert.match(run('quality', '--repo', 'r1', '--module', 'src/scope', '--score', '6.2', '--rater', 'reviewer-gpt'), /\(reviewer-gpt\) < 7: recommend \/polish <branch> src\/scope/);
  assert.match(run('quality', '--repo', 'r1', '--get', '--module', 'src/scope'), /"score":6.2/);
  const dir = mkdtempSync(`${tmpdir()}/repo-`);
  assert.match(run('reviewers', '--dir', dir, '--files', 'src/a.ts', '--author-lines', 'gpt=100'), /^reviewer-claude\none reviewer is enough/);
  assert.match(run('reviewers', '--dir', dir, '--files', 'src/auth/x.ts', '--author-lines', 'gpt=100'), /^reviewer-claude,reviewer-gpt\nsecond reviewer because of: sensitive paths/);
});

test('authorship: only production lines count; tests by the other family do not trigger the second reviewer', () => {
  const lines = authorLinesByFamily({
    gpt: [{ path: 'src/scope/trigger.ts', additions: 280, deletions: 20 }],
    claude: [{ path: 'src/scope/trigger.test.ts', additions: 400, deletions: 0 }, { path: 'e2e/scope.spec.ts', additions: 120, deletions: 0 }],
  }, ['\\.(spec|test)\\.[cm]?[jt]sx?$']);
  assert.deepEqual(lines, { gpt: 300, claude: 0 });
  const profile = { repo: 'r1', alwaysHuman: [] };
  assert.deepEqual(reviewerPlan({ profile, files: ['src/scope/trigger.ts'], authorLines: lines }).reviewers, ['reviewer-claude']);
  assert.deepEqual(reviewerPlan({ profile, files: ['src/a.ts'], authorLines: { gpt: 300, claude: 40 } }).reviewers, ['reviewer-claude']);
});

test('verdict: a PR without a recorded /land is not eligible', () => {
  const stats = computeStats([...findings(50), seed('reviewer-claude', 12, 12)], Date.now()).stats;
  const base = { profile: { repo: 'r1', alwaysHuman: [] }, lang: 'ts', kind: 'docs', files: ['README.md'], lines: 20, reviewers: ['reviewer-claude'], authorLines: { gpt: 50 }, stats };
  assert.match(evaluateGate({ ...base, reviewed: false }).reasons.join(), /no recorded review/);
  assert.equal(evaluateGate(base).eligible, true);
});

test('candidates for /polish: the score carries its rater', () => {
  const events = [{ ts: ts(), type: 'quality', repo: 'r1', module: 'src/x', score: 6, rater: 'reviewer-gpt' }];
  assert.equal(polishCandidates(events, 'r1')[0].rater, 'reviewer-gpt');
});

test('quota: the state expires and the provider is available again', () => {
  const gpt = { ...providerOf('gpt'), installed: () => true };
  const end = NOW + POLICY.providers.retryAfterMinutes * 60_000;
  quotaHit(gpt, 'Error: usage limit reached', NOW);
  assert.match(providerStatus(gpt, NOW + 1000).reason, /^out of quota until /);
  assert.equal(providerStatus(gpt, end - 1).available, false);
  assert.equal(providerStatus(gpt, end + 1).available, true);
  quotaClear(gpt);
  assert.equal(providerStatus(gpt, NOW).available, true);
  assert.match(providerStatus({ ...gpt, installed: () => false }, NOW).reason, /Codex is not installed/);
  assert.equal(resetFromLog('429: try again in 2 hours', NOW), NOW + 120 * 60_000);
});

test("quota: only Codex's error line counts, not GPT's work that mentions 429", () => {
  const real = 'trabajando…\n[codex] Codex error: You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 11:01 PM.\n[codex] Turn failed.';
  const work = '- HTTP 408, 429 and 503 are transient. 429 uses backoff; client quota and rate limit documented.\n=== GPT finished ===';
  assert.match(quotaErrorLine(providerOf('gpt'), real), /usage limit/);
  assert.equal(quotaErrorLine(providerOf('gpt'), work), null);
  const at = new Date(NOW); at.setHours(23, 1, 0, 0);
  const expected = at.getTime() <= NOW ? at.getTime() + 86_400_000 : at.getTime();
  assert.equal(resetFromLog(quotaErrorLine(providerOf('gpt'), real), NOW), expected);
});

test('quota: with the weekly limit Codex gives the day, and it is respected', () => {
  const now = new Date(2026, 11, 22, 18, 31).getTime();
  const line = (when) => `[codex] Codex error: You’ve hit your usage limit. Upgrade to Pro or try again at ${when}.`;
  assert.equal(resetFromLog(line('Dec 26th, 2026 5:03 PM'), now), new Date(2026, 11, 26, 17, 3).getTime());
  assert.equal(resetFromLog(line('January 1st, 2027 12:05 AM'), now), new Date(2027, 0, 1, 0, 5).getTime());
  assert.equal(resetFromLog(line('Dec 2nd, 2026 5:03 PM'), now), null);
});
