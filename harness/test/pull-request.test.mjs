import './isolate.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseNumstat } from '../bin/lib/gate.mjs';
import { changedFiles, readPullRequest, reviewGap } from '../bin/lib/pull-request.mjs';

const TRUST = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'trust.mjs');
const temporary = [];
const newDir = () => { const path = mkdtempSync(join(tmpdir(), 'harness-pr-')); temporary.push(path); return path; };
const clean = () => temporary.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true }));

let dir;
const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const sha = (ref = 'HEAD') => git('rev-parse', ref);
function commit(file, text = `${file}\n`) {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
  git('add', '-A');
  git('commit', '-qm', file);
  return sha();
}
const branch = (name) => git('checkout', '-qb', name);

function initRepo(main = 'main') {
  dir = newDir();
  const origin = newDir();
  execFileSync('git', ['init', '-q', '--bare', origin]);
  git('init', '-q', '-b', main);
  for (const [key, value] of [['user.email', 'test@example.com'], ['user.name', 'test'], ['core.hooksPath', '/dev/null'], ['commit.gpgsign', 'false']]) git('config', key, value);
  git('remote', 'add', 'origin', origin);
  commit('base.ts');
  git('push', '-q', 'origin', main);
}

// Real git and simulated GitHub, with what GitHub would declare for that PR.
function pullRequest({ head, base = 'main', headOid = sha(head), baseOid = sha(`origin/${base}`), baseTip = baseOid, stacked = false, fork = false, total = 2 }) {
  const github = (args) => {
    const call = args.join(' ');
    if (call.startsWith('pr view')) return JSON.stringify({ number: 1, headRefName: head, headRefOid: headOid, baseRefName: base, baseRefOid: baseOid, isCrossRepository: fork, changedFiles: total });
    if (call.startsWith('pr list')) return JSON.stringify(stacked ? [{ number: 2 }] : []);
    if (call.includes('/pulls/1/files')) return '{"path":"github.ts","from":null,"additions":1,"deletions":0}\n{"path":"b.ts","from":"src/auth/b.ts","additions":0,"deletions":0}\n';
    if (call.includes('/git/ref/heads/') && baseTip) return `${baseTip}\n`;
    throw new Error(`gh ${call}: HTTP ${baseTip === null ? 404 : 503}`);
  };
  const exec = (cmd, args, cwd) => (cmd === 'gh' ? github(args)
    : execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  const source = readPullRequest({ dir, pr: 1, exec });
  return {
    source,
    paths: () => changedFiles({ dir, source, exec }).map((f) => f.path),
    gap: (reviewed) => reviewGap({ dir, source, sha: reviewed, exec }),
  };
}

beforeEach(() => initRepo());
afterEach(clean);
after(clean);

test('PR: local fixes not pushed yet are part of the measurement', () => {
  branch('feat/a');
  const published = commit('a.ts');
  commit('fix.ts');
  const pr = pullRequest({ head: 'feat/a', headOid: published });
  assert.equal(pr.source.local, true);
  assert.equal(pr.source.ahead, 1);
  assert.deepEqual(pr.paths(), ['a.ts', 'fix.ts']);
});

test('PR: without a local branch, the files GitHub gives are used', () => {
  const pr = pullRequest({ head: 'feat/other-machine', headOid: 'f'.repeat(40) });
  assert.equal(pr.source.local, false);
  assert.equal(pr.source.diverged, false);
  assert.deepEqual(pr.paths(), ['github.ts', 'b.ts']);
});

test('PR: a push from another machine shows even if origin/* is still behind here', () => {
  branch('feat/a');
  const reviewed = commit('a.ts');
  git('push', '-q', 'origin', 'feat/a');
  const pr = pullRequest({ head: 'feat/a', headOid: 'f'.repeat(40) });
  assert.equal(pr.source.diverged, true);
  assert.match(pr.gap(reviewed), /does not contain what is published/);
});

test('PR: a local branch that lost what was published does not take new work as reviewed', () => {
  branch('feat/a');
  const reviewed = commit('a.ts');
  git('reset', '-q', '--hard', 'main');
  commit('new.ts');
  assert.match(pullRequest({ head: 'feat/a', headOid: reviewed }).gap(reviewed), /does not contain what is published/);
});

test("stacked PR: local commits of the lower branch do not count as the upper one's", () => {
  branch('feat/low');
  const lowPublished = commit('low.ts');
  git('push', '-q', 'origin', 'feat/low');
  commit('low-fix.ts');
  branch('feat/high');
  commit('high.ts');
  assert.deepEqual(pullRequest({ head: 'feat/high', base: 'feat/low', baseOid: lowPublished, stacked: true }).paths(), ['high.ts']);
});

test('stacked PR: it works even if the lower branch no longer exists on GitHub', () => {
  branch('feat/low');
  const low = commit('low.ts');
  branch('feat/high');
  commit('high.ts');
  assert.deepEqual(pullRequest({ head: 'feat/high', base: 'feat/low', baseOid: low, baseTip: null }).paths(), ['high.ts']);
});

test('stacked PR: after the squash of the lower one only its own work is left', () => {
  branch('feat/low');
  commit('low.ts');
  branch('feat/high');
  commit('high.ts');
  git('checkout', '-q', 'main');
  git('merge', '-q', '--squash', 'feat/low');
  git('commit', '-qm', 'low squashed');
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', 'feat/high');
  git('merge', '-q', '--no-edit', 'main');
  assert.deepEqual(pullRequest({ head: 'feat/high' }).paths(), ['high.ts']);
});

test('PR: a local commit of the base not pushed travels in the PR if the base is not another PR', () => {
  for (const base of ['main', 'release']) {
    initRepo(base);
    commit('src/auth/not-pushed.ts');
    branch('feat/a');
    commit('a.ts');
    assert.deepEqual(pullRequest({ head: 'feat/a', base }).paths(), ['a.ts', 'src/auth/not-pushed.ts']);
  }
});

test('PR: with the base just brought in, the files of the base are not counted', () => {
  const oldBase = sha('origin/main');
  branch('feat/a');
  commit('a.ts');
  git('checkout', '-q', 'main');
  commit('from-another-pr.ts');
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', 'feat/a');
  git('merge', '-q', '--no-edit', 'main');
  assert.deepEqual(pullRequest({ head: 'feat/a', baseOid: oldBase, baseTip: sha('main') }).paths(), ['a.ts']);
});

test('review: bringing the base leaves nothing pending; a commit of its own does', () => {
  branch('feat/a');
  const reviewed = commit('a.ts');
  git('checkout', '-q', 'main');
  commit('from-another-pr.ts');
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', 'feat/a');
  git('merge', '-q', '--no-edit', 'main');
  assert.equal(pullRequest({ head: 'feat/a' }).gap(reviewed), null);
  commit('fix.ts');
  assert.match(pullRequest({ head: 'feat/a' }).gap(reviewed), /^1 commit/);
});

test('review: bringing a branch of fixes that is not the base counts as unreviewed work', () => {
  branch('feat/a');
  const reviewed = commit('a.ts');
  branch('arreglos');
  commit('f1.ts');
  commit('f2.ts');
  git('checkout', '-q', 'feat/a');
  git('merge', '-q', '--no-ff', '--no-edit', 'arreglos');
  assert.match(pullRequest({ head: 'feat/a' }).gap(reviewed), /^2 commit/);
});

test('review: a conflict resolved by hand while bringing the base is reviewed too', () => {
  branch('feat/a');
  const reviewed = commit('base.ts', 'mine\n');
  git('checkout', '-q', 'main');
  commit('base.ts', 'suyo\n');
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', 'feat/a');
  assert.throws(() => git('merge', '-q', '--no-edit', 'main'));
  commit('base.ts', 'mezcla\n');
  assert.match(pullRequest({ head: 'feat/a' }).gap(reviewed), /^1 commit/);
});

test('review: without a recorded commit, or with one that is gone, it is not taken as covered', () => {
  branch('feat/a');
  const gone = commit('a.ts');
  git('commit', '-q', '--amend', '-m', 'reescrito');
  const pr = pullRequest({ head: 'feat/a' });
  for (const movable of [undefined, 'HEAD', 'feat/a']) assert.match(pr.gap(movable), /did not record/);
  assert.match(pr.gap(gone), /no longer in the branch/);
});

test('reviewed: requires the hash of the reviewed commit, not a name that moves', () => {
  const env = { ...process.env, HARNESS_LEDGER: join(newDir(), 'l.jsonl') };
  const reviewed = (...extra) => spawnSync('node', [TRUST, 'reviewed', '--repo', 'r', '--pr', '1', '--agents', 'reviewer-gpt', ...extra], { encoding: 'utf8', env });
  for (const extra of [[], ['--sha'], ['--sha', 'HEAD'], ['--sha', 'deadbee']]) {
    assert.equal(reviewed(...extra).status, 1);
    assert.match(reviewed(...extra).stderr, /--sha/);
  }
  assert.equal(reviewed('--sha', 'a'.repeat(40)).status, 0);
});

test('numstat: renames, binaries and names with an arrow keep their real path', () => {
  commit('src/auth/rules => helper.ts', 'one\n');
  commit('old.ts', 'a\nb\nc\nd\n');
  const from = sha();
  commit('src/auth/rules => helper.ts', 'two\n');
  git('mv', 'old.ts', 'new.ts');
  commit('imagen.bin', '\0\0');
  assert.deepEqual(parseNumstat(git('diff', '--numstat', '-z', from)).sort((a, b) => a.path.localeCompare(b.path)), [
    { path: 'imagen.bin', additions: 0, deletions: 0 },
    { path: 'new.ts', from: 'old.ts', additions: 0, deletions: 0 },
    { path: 'src/auth/rules => helper.ts', additions: 1, deletions: 1 },
  ]);
});

test('installed through links: profile.mjs answers too', () => {
  const link = join(newDir(), 'bin');
  execFileSync('ln', ['-s', dirname(TRUST), link]);
  const output = execFileSync('node', [join(link, 'profile.mjs'), dir, '--json'], { encoding: 'utf8' });
  assert.ok(JSON.parse(output).repo);
});

test('PR from a fork: not mistaken for a branch here with the same name', () => {
  const published = sha();
  commit('only-here.ts');
  const pr = pullRequest({ head: 'main', headOid: published, fork: true });
  assert.equal(pr.source.local, false);
  assert.equal(pr.source.ahead, 0);
});

test('PR: if the base goes back on GitHub, an outdated origin/main does not hide files', () => {
  const published = sha();
  commit('src/auth/retirado.ts');
  git('push', '-q', 'origin', 'main');
  branch('feat/a');
  commit('a.ts');
  assert.deepEqual(pullRequest({ head: 'feat/a', baseTip: published }).paths(), ['a.ts', 'src/auth/retirado.ts']);
});

test("review: keeping the base's side in a conflict deletes what was reviewed, and is reviewed", () => {
  branch('feat/a');
  const reviewed = commit('base.ts', 'regla revisada\n');
  git('checkout', '-q', 'main');
  commit('base.ts', 'suyo\n');
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', 'feat/a');
  assert.throws(() => git('merge', '-q', '--no-edit', 'main'));
  git('checkout', '--theirs', 'base.ts');
  git('commit', '-qam', 'merge');
  assert.match(pullRequest({ head: 'feat/a' }).gap(reviewed), /^1 commit/);
});

test('review: in a stack, bringing the squash of what was already there does not count', () => {
  branch('feat/low');
  commit('base.ts', 'one\n');
  const low = commit('base.ts', 'two\n');
  branch('feat/high');
  const reviewed = commit('base.ts', 'tres\n');
  git('checkout', '-q', 'main');
  git('merge', '-q', '--squash', low);
  git('commit', '-qm', 'low squashed');
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', 'feat/high');
  git('merge', '-q', '-s', 'ours', '--no-edit', 'main');
  assert.equal(pullRequest({ head: 'feat/high' }).gap(reviewed), null);
});

test('review: after the squash of the lower one, resolving in its favour deletes its own work, and is reviewed', () => {
  branch('feat/low');
  const low = commit('base.ts', 'two\n');
  branch('feat/high');
  const reviewed = commit('base.ts', 'tres\n');
  git('checkout', '-q', 'main');
  commit('base.ts', 'one\n');
  git('checkout', low, '--', 'base.ts');
  git('commit', '-qm', 'low squashed');
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', 'feat/high');
  assert.throws(() => git('merge', '-q', '--no-edit', 'main'));
  git('checkout', '--theirs', 'base.ts');
  git('commit', '-qam', 'merge');
  assert.match(pullRequest({ head: 'feat/high' }).gap(reviewed), /^1 commit/);
});

test('PR: if the latest base has not been fetched, it says so instead of measuring wrong', () => {
  branch('feat/a');
  commit('a.ts');
  assert.throws(() => pullRequest({ head: 'feat/a', baseTip: 'e'.repeat(40) }).paths(), /git fetch origin main/);
});

test('PR: if GitHub does not give all the files, it says so instead of measuring too little', () => {
  assert.throws(() => pullRequest({ head: 'feat/other', headOid: 'f'.repeat(40), total: 3001 }).paths(), /only gives 2 of 3001/);
});

test('PR: if GitHub fails to give the base, it is not measured against an old one', () => {
  branch('feat/a');
  commit('a.ts');
  assert.throws(() => pullRequest({ head: 'feat/a', baseTip: '' }).paths(), /HTTP 503/);
});
