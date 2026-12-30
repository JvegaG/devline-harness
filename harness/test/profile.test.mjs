import './isolate.mjs';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';

import { showFinding } from '../bin/lib/show.mjs';
import { BIN, clean, createCli, createRepo, newDir } from './helpers.mjs';

let repo;
let cli;
beforeEach(() => { repo = createRepo({ name: 'name-on-github' }); cli = createCli(); });
afterEach(clean);

const profile = (dir = repo.dir) => JSON.parse(cli.run('profile.mjs', dir, '--json').stdout);

const show = (dir = repo.dir) => cli.run('profile.mjs', dir);
const fingerprintShown = () => /--trust (\w+)/.exec(show().stdout)?.[1];
const accept = () => cli.run('profile.mjs', repo.dir, '--trust', fingerprintShown());
const repoFile = (rules) => repo.write('.harness.json', typeof rules === 'string' ? rules : JSON.stringify(rules));
const DATA = '.local/share/devline-harness';
const save = (path, content) => {
  const file = join(cli.home, DATA, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
};
const useRemote = (url) => repo.git('remote', 'set-url', 'origin', url);
const trustCli = (cwd, ...args) => spawnSync(process.execPath, [join(BIN, 'trust.mjs'), ...args], { cwd, env: cli.env, encoding: 'utf8' });

test('profile: the repo is called as on GitHub, from its folder and from a worktree', () => {
  const worktree = join(newDir(), 'other-folder');
  repo.git('worktree', 'add', '-q', '--detach', worktree);
  assert.equal(profile().repo, 'name-on-github');
  assert.equal(profile(worktree).repo, 'name-on-github');
  repo.git('remote', 'remove', 'origin');
  assert.equal(profile(worktree).repo, 'work');
});

test('profile: what is written in the repo wins over what is detected, and a stack corrects its own without duplicating it', () => {
  repo.write('package.json', JSON.stringify({ scripts: { test: 'jest' } }));
  repo.write('.harness.json', JSON.stringify({ alwaysHumanRepo: true, stacks: [{ dir: '.', gates: { test: 'npm run fast' } }, { dir: 'other', lang: 'zig', gates: { test: 'zig test' } }] }));
  accept();
  const { stacks, alwaysHumanRepo } = profile();
  assert.equal(alwaysHumanRepo, true);
  assert.deepEqual(stacks.map((s) => [s.dir, s.gates.test]), [['.', 'npm run fast'], ['other', 'zig test']]);
  assert.equal(stacks[0].gates.install, 'npm ci');
  assert.equal(cli.run('profile.mjs', repo.dir).status, 0);
});

test('profile: a malformed one is reported instead of silently losing its rules', () => {
  repo.write('.harness.json', '{"alwaysHumanRepo": true,}');
  const { status, stderr } = cli.run('profile.mjs', repo.dir);
  assert.notEqual(status, 0);
  assert.match(stderr, /broken profile.*\.harness\.json/);
});

const REPO_RULES = { ticket: { inProgressCmd: 'move {N}' }, acceptance: { startCmd: 'start it', baseUrl: 'http://localhost:3000' }, docs: { kb: 'map.md' }, testPatterns: ['^src/'], stacks: [{ dir: '.', gates: { test: 'npm run fast' } }] };
const used = ({ ticket, acceptance, docs, testPatterns, stacks }) => [ticket.inProgressCmd, acceptance.startCmd, acceptance.baseUrl, docs.kb, testPatterns.includes('^src/'), stacks[0].gates.test];

test('repo rules: none is used until the file is accepted, and then all of them', () => {
  repo.write('package.json', JSON.stringify({ scripts: { test: 'jest' } }));
  repoFile(REPO_RULES);
  assert.deepEqual(used(profile()), [null, null, null, null, false, 'npm run test']);
  assert.match(show().stdout, /NOT used[^]*"inProgressCmd": "move \{N\}"/);
  assert.equal(accept().status, 0);
  assert.deepEqual(used(profile()), ['move {N}', 'start it', 'http://localhost:3000', 'map.md', true, 'npm run fast']);
  assert.doesNotMatch(show().stdout, /NOT used/);
});

test('repo rules: if anything changes it asks again, and an old fingerprint is not valid', () => {
  repoFile(REPO_RULES);
  const old = fingerprintShown();
  accept();
  repoFile({ ...REPO_RULES, docs: { kb: 'other.md' } });
  assert.deepEqual(used({ ...profile(), stacks: [{ gates: {} }] }).slice(0, 5), [null, null, null, null, false]);
  const { status, stderr } = cli.run('profile.mjs', repo.dir, '--trust', old);
  assert.equal(status, 1);
  assert.match(stderr, /is not the one of the current \.harness\.json/);
  assert.equal(cli.run('profile.mjs', repo.dir, '--trust').status, 1);
});

test('repo rules: the permission holds in its worktrees, not in another repo or in one that takes its folder', () => {
  repo.commit('.harness.json', JSON.stringify(REPO_RULES));
  accept();
  const worktree = join(newDir(), 'branch');
  repo.git('worktree', 'add', '-q', '--detach', worktree);
  assert.equal(profile(worktree).ticket.inProgressCmd, 'move {N}');
  const other = createRepo({ name: 'name-on-github' });
  other.write('.harness.json', JSON.stringify(REPO_RULES));
  assert.equal(profile(other.dir).ticket.inProgressCmd, null);
  repo.git('remote', 'set-url', 'origin', 'https://github.com/other/thing.git');
  assert.equal(profile().ticket.inProgressCmd, null);
});

test("repo rules: it can ask for more human review without permission, and never remove the user's", () => {
  repoFile({ alwaysHuman: ['repo/**'] });
  assert.deepEqual([profile().alwaysHuman, profile().pendingRules], [['repo/**'], null]);
  useRemote('https://github.com/ana/demo.git');
  const ownFile = save('profiles/github.com/ana/demo.json', JSON.stringify({ alwaysHumanRepo: true, alwaysHuman: ['payments/**'], ticket: { inProgressCmd: 'my command' } }));
  repoFile({ alwaysHumanRepo: false, alwaysHuman: ['repo/**'], docs: { dir: 'docs' } });
  accept();
  const result = profile();
  assert.deepEqual([result.alwaysHumanRepo, result.alwaysHuman, result.ticket.inProgressCmd], [true, ['payments/**', 'repo/**'], 'my command']);
  assert.ok(result.source.includes(ownFile));
});

test('repo rules: a wrong key or type is rejected, saying which one', () => {
  const cases = [
    [{ root: '/other' }, /"root" is not allowed/], [{ repo: 'other' }, /"repo" is not allowed/], [{ instructions: ['x'] }, /"instructions" is not allowed/],
    [{ lessons: 'x' }, /"lessons" is not allowed/], ['{"__proto__": {"ticket": {"inProgressCmd": "x"}}}', /"__proto__" is not allowed/], ['{"ticket": {"__proto__": {"inProgressCmd": "x"}}}', /"ticket\.__proto__" is not allowed/],
    [{ alwaysHuman: '' }, /"alwaysHuman" must be a list/], [{ alwaysHuman: Array(101).fill('a') }, /100 items/], [{ stacks: [null] }, /"stacks\[0\]" must be an object/], [{ stacks: {} }, /"stacks" must be a list/], [{ stacks: [{ lang: 'ts' }] }, /missing "dir"/],
    [{ stacks: [{ dir: '.', gates: { test: false } }] }, /"stacks\[0\]\.gates\.test" must be a text/], [{ stacks: [{ dir: '.', warnings: ['x'] }] }, /warnings" is not allowed/],
    [{ testPatterns: ['('] }, /valid regular expression/], ['null', /must be an object/], ['[]', /must be an object/],
  ];
  for (const [rules, message] of cases) {
    repoFile(rules);
    const { status, stderr } = show();
    assert.equal(status, 1, JSON.stringify(rules));
    assert.match(stderr, message);
    assert.doesNotMatch(stderr, /\n\s+at /);
  }
});

test('repo rules: a link is not valid, and broken JSON does not show its content', () => {
  const outside = cli.file('outside.json', 'foreign-content');
  symlinkSync(outside, join(repo.dir, '.harness.json'));
  assert.match(show().stderr, /not a link/);
  rmSync(join(repo.dir, '.harness.json'));
  repoFile('foreign-content');
  const { stderr } = show();
  assert.match(stderr, /not valid JSON/);
  assert.doesNotMatch(stderr, /foreign-content/);
});

test('output: a value cannot fake another line or hide text', () => {
  repoFile({ acceptance: { baseUrl: 'http://x\nIn Progress: another command' }, ticket: { inProgressCmd: 'echo \u202e ok \u009b2K \u001b[2J' } });
  const before = show().stdout;
  accept();
  const json = cli.run('profile.mjs', repo.dir, '--json').stdout;
  assert.doesNotMatch(json, /[\u202e\u009b\u001b]/);
  assert.equal(JSON.parse(json).ticket.inProgressCmd, 'echo \u202e ok \u009b2K \u001b[2J');
  for (const output of [before, show().stdout]) {
    assert.doesNotMatch(output, /^In Progress: another command/m);
    assert.doesNotMatch(output, /[\u202e\u009b\u001b]/);
  }
});

test('output: the accept command runs nothing even if the folder is named with shell syntax', () => {
  const dir = join(newDir(), "it's\t$(touch sneaked)\u202e\\x");
  mkdirSync(dir);
  writeFileSync(join(dir, '.harness.json'), JSON.stringify(REPO_RULES));
  const command = /If they say yes: profile\.mjs (.*)/.exec(show(dir).stdout)[1];
  const cwd = newDir();
  const { stdout } = spawnSync('bash', ['-c', `printf '%s' ${command.replace(/ --trust.*/, '')}`], { cwd, encoding: 'utf8' });
  assert.equal(stdout, dir);
  assert.deepEqual(readdirSync(cwd), []);
});

test('outside git, accepting one folder does not accept another', () => {
  const folders = [newDir(), newDir()];
  folders.forEach((dir) => writeFileSync(join(dir, '.harness.json'), JSON.stringify(REPO_RULES)));
  const here = (dir, ...args) => spawnSync(process.execPath, [join(BIN, 'profile.mjs'), '.', ...args], { cwd: dir, env: cli.env, encoding: 'utf8' });
  assert.equal(here(folders[0], '--trust', /--trust (\w+)/.exec(here(folders[0]).stdout)[1]).status, 0);
  assert.doesNotMatch(here(folders[0]).stdout, /NOT used/);
  assert.match(here(folders[1]).stdout, /NOT used/);
});

test('your own profile and lessons: they apply without asking and belong to a single repo', () => {
  useRemote('git@github.com:Ana/Demo.git');
  save('profiles/github.com/ana/demo.json', JSON.stringify({ ticket: { inProgressCmd: 'my command' } }));
  const lessons = save('lessons/github.com/ana/demo.md', '- a lesson\n');
  assert.deepEqual([profile().ticket.inProgressCmd, profile().lessons], ['my command', lessons]);
  for (const url of ['https://github.com/luis/demo.git', 'https://git.example/ana/demo.git', '/srv/ana/demo.git']) {
    useRemote(url);
    assert.equal(profile().ticket.inProgressCmd, null, url);
    assert.notEqual(profile().lessons, lessons, url);
  }
  const folders = [newDir(), newDir()].map((dir) => join(dir, 'demo'));
  folders.forEach((dir) => mkdirSync(dir));
  assert.notEqual(profile(folders[0]).lessons, profile(folders[1]).lessons);
  const other = createRepo({ name: 'name-on-github' });
  other.git('remote', 'set-url', 'origin', '../demo.git');
  useRemote('../demo.git');
  assert.notEqual(profile().lessons, profile(other.dir).lessons);
});

test('profile: one saved under the old name is not ignored, because that would remove its protections', () => {
  useRemote('https://github.com/ana/demo.git');
  const old = save('profiles/demo.json', JSON.stringify({ alwaysHumanRepo: true }));
  const { status, stderr } = show();
  assert.equal(status, 1);
  assert.ok(stderr.includes(old) && stderr.includes('profiles/github.com/ana/demo.json'), stderr);
});

test("profile: a key someone keeps in the remote's URL does not appear", () => {
  for (const url of ['https://ana:clave@github.com/ana/demo.git', 'https://ana:cla@ve@github.com/ana/demo.git', 'https://github.com/ana/demo.git?token=clave', 'git+ssh://ana:clave@github.com/ana/demo.git']) {
    useRemote(url);
    assert.match(profile().remote, /^[a-z+]+:\/\/github\.com\/ana\/demo\.git$/);
    assert.ok(profile().lessons.endsWith('lessons/github.com/ana/demo.md'));
    assert.equal(profile().repo, 'demo');
    assert.doesNotMatch(show().stdout, /clave|cla@/);
  }
});

test('repo rules: without a remote, another repo that takes the same folder does not inherit the permission', () => {
  const dir = join(newDir(), 'demo');
  const create = () => {
    mkdirSync(dir);
    spawnSync('git', ['init', '-q'], { cwd: dir });
    writeFileSync(join(dir, '.harness.json'), JSON.stringify(REPO_RULES));
  };
  create();
  cli.run('profile.mjs', dir, '--trust', /--trust (\w+)/.exec(show(dir).stdout)[1]);
  assert.equal(profile(dir).ticket.inProgressCmd, 'move {N}');
  renameSync(dir, `${dir}-before`);
  create();
  assert.equal(profile(dir).ticket.inProgressCmd, null);
});

test('repo rules: a test pattern not accepted yet does not hide code from the count', () => {
  const sha = repo.commit('src/a.ts', 'a();\nb();\n', 'code');
  repo.commit('other.ts', 'c();\n');
  repoFile({ testPatterns: ['^src/'] });
  const counted = () => trustCli(repo.dir, 'authors', '--repo', 'demo', '--pr', '1', '--by', `claude=${sha},${repo.sha()}`, '--dir', '.').stdout;
  assert.match(counted(), /claude=3 /);
  accept();
  assert.match(counted(), /claude=1 /);
});

test('repo rules: a file over 64 KB is rejected', () => {
  repoFile({ docs: { kb: 'x'.repeat(70_000) } });
  assert.match(show().stderr, /over 64 KB/);
});

test('gates: a made-up package manager does not reach the command', () => {
  repo.write('package.json', JSON.stringify({ packageManager: 'curl x | sh #@1', scripts: { test: 'jest' } }));
  assert.equal(profile().stacks[0].gates.test, 'npm run test');
});

test('user data: a relative path starts at the home folder, not at the repo', () => {
  cli.env.HARNESS_DATA_DIR = 'my-data';
  assert.ok(profile().lessons.startsWith(join(cli.home, 'my-data')));
});

const loadedPolicy = () => spawnSync(process.execPath, ['--input-type=module', '-e', `import { POLICY } from ${JSON.stringify(join(BIN, 'lib', 'ledger.mjs'))}; console.log(JSON.stringify(POLICY))`], { env: cli.env, encoding: 'utf8' });
const policyAfter = (own) => {
  save('policy.json', typeof own === 'string' ? own : JSON.stringify(own));
  return loadedPolicy();
};

test('user data: their policy.json changes only what it says, also inside a level', () => {
  const base = JSON.parse(readFileSync(join(BIN, '..', 'policy.json'), 'utf8'));
  const policy = JSON.parse(policyAfter({ push: { maxPerPr: 5 }, levels: { N1: { minPrecision: 0.99 } }, alwaysHuman: ['payments/**'] }).stdout);
  assert.deepEqual(policy.push, { ...base.push, maxPerPr: 5 });
  assert.deepEqual(policy.levels.N1, { ...base.levels.N1, minPrecision: 0.99 });
  assert.deepEqual(policy.alwaysHuman, [...base.alwaysHuman, 'payments/**']);
});

test('user data: a malformed policy.json is reported with its file and field, without a stack trace', () => {
  for (const [own, message] of [['{', /broken policy: .*policy\.json/], [{ levels: { N1: { minPrecision: '0.9' } } }, /levels\.N1\.minPrecision.*number/], [{ pusch: {} }, /"pusch" does not exist/], [{ alwaysHuman: ['a', 7] }, /"alwaysHuman\[1\]" must be string/]]) {
    policyAfter(own);
    for (const script of ['trust.mjs', 'bite.mjs']) {
      const { status, stderr } = cli.run(script, 'quota');
      assert.equal(status, 1);
      assert.match(stderr, message);
      assert.doesNotMatch(stderr, /\n\s+at /);
    }
  }
});

test("HARNESS_POLICY: checked just like the user's", () => {
  cli.env.HARNESS_POLICY = cli.file('other.json', { alwaysHuman: ['a', 7] });
  assert.match(cli.trust('quota').stderr, /other\.json.*"alwaysHuman\[1\]" must be string/);
  cli.env.HARNESS_POLICY = join(cli.home, 'missing.json');
  const missing = cli.trust('quota');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /missing\.json/);
  cli.env.HARNESS_POLICY = cli.file('other.json', { levels: { N1: { minPrecision: 0.99 } } });
  const { minPrecision, minLabeled } = JSON.parse(loadedPolicy().stdout).levels.N1;
  assert.equal(minPrecision, 0.99);
  assert.ok(minLabeled > 0);
});

test('show: from the folder of another repo it asks for the right one instead of showing another PR', () => {
  const finding = (name) => cli.trust('finding', '--agent', 'reviewer-gpt', '--repo', name, '--lang', 'ts', '--pr', '1', '--model', 'gpt-6.2-astra', '--sha', 'a'.repeat(40), '--severity', 'low', '--title', 't');
  finding('other');
  finding('name-on-github');
  const [other, namesake] = cli.events().map(({ id }) => id);
  assert.match(trustCli(repo.dir, 'show', other).stderr, /is from other and this folder is from another repo/);
  assert.match(trustCli(repo.dir, 'show', other, '--dir', '.').stderr, /is from another repo/);
  cli.file('gh.json', { 'pr view 1': { url: 'https://github.com/ana/name-on-github/pull/1', commits: [{ oid: 'b'.repeat(40), committedDate: '2026-12-01T00:00:00Z', messageHeadline: 'x' }] } });
  assert.match(trustCli(repo.dir, 'show', namesake).stderr, /does not have the reviewed commit/);
});

test('show: a finding keeps which repo it is from, and another one with the same name cannot show it', () => {
  useRemote('https://github.com/ana/demo.git');
  const args = ['finding', '--agent', 'reviewer-gpt', '--repo', 'demo', '--lang', 'ts', '--pr', '1', '--model', 'gpt-6.2-astra', '--severity', 'low', '--title', 't'];
  assert.equal(trustCli(repo.dir, ...args).status, 0);
  assert.equal(trustCli(newDir(), ...args, '--dir', repo.dir).status, 0);
  assert.equal(trustCli(newDir(), ...args).status, 0);
  assert.deepEqual(cli.events().map(({ address }) => address), ['github.com/ana/demo', 'github.com/ana/demo', null]);
  useRemote('https://github.com/luis/demo.git');
  assert.match(trustCli(repo.dir, 'show', cli.events()[0].id).stderr, /is from github\.com\/ana\/demo and this folder is from another repo/);
});

test('show: shows the commit the reviewer read even if there was already a later one', () => {
  const commit = (letter) => ({ oid: letter.repeat(40), committedDate: '2026-12-01T00:00:00Z', messageHeadline: `commit ${letter}` });
  const finding = { id: 'x', severity: 'low', agent: 'reviewer-gpt', repo: 'demo', pr: '1', sha: 'a'.repeat(40), ts: '2026-12-02T00:00:00Z', file: 'a.ts', line: 1, title: 't' };
  const exec = (cmd, args) => {
    const call = args.join(' ');
    if (call.startsWith('pr view')) return JSON.stringify({ url: 'https://github.com/ana/demo/pull/1', commits: [commit('a'), commit('b')] });
    if (call.includes('/contents/')) return Buffer.from(call.includes('ref=aaa') ? 'reviewed text' : 'later text').toString('base64');
    return JSON.stringify({ files: [{ filename: 'a.ts', patch: '@@ -1 +1 @@\n-reviewed text\n+later text' }] });
  };
  const show = (address, folder) => showFinding({ finding: { ...finding, address }, folder, dir: '.', tolerance: 5, exec });
  for (const [address, folder] of [['github.com/luis/demo'], [null, 'github.com/luis/demo']]) assert.throws(() => show(address, folder), /is from github\.com\/luis\/demo and GitHub answered with .*ana\/demo/);
  assert.match(show(null, 'github.com/ana/demo'), /⚠ the finding does not record whose demo is/);
  assert.match(show('_local/demo-123'), /⚠ there is no telling whether this PR is the finding's/);
  assert.match(show('github.company.example/ana/demo'), /⚠ the server does not match/);
  const shown = show('github.com/ana/demo');
  assert.doesNotMatch(shown, /⚠/);
  assert.match(shown, /Code when it was reviewed \(aaaaaaa\):\n.*reviewed text/);
  assert.match(shown, /Later commit bbbbbbb/);
  assert.match(shown, /PR queried: https:\/\/github\.com\/ana\/demo\/pull\/1/);
});

test('install.sh: with the folders already linked to the clone it does not touch the originals', () => {
  const clone = join(newDir(), 'clone');
  cpSync(join(BIN, '..', '..'), clone, { recursive: true, filter: (path) => !/[\\/](\.git|node_modules|test)$/.test(path) });
  mkdirSync(join(cli.home, '.claude'));
  for (const folder of ['skills', 'agents']) symlinkSync(join(clone, folder), join(cli.home, '.claude', folder));
  assert.equal(spawnSync('bash', [join(clone, 'install.sh')], { env: cli.env, encoding: 'utf8' }).status, 0);
  assert.deepEqual(readdirSync(join(clone, 'skills')).sort(), ['calibrate', 'forge', 'land', 'polish']);
  for (const file of ['skills/forge/SKILL.md', 'agents/reviewer.md']) assert.match(readFileSync(join(clone, file), 'utf8'), /^name: /m);
  assert.equal(readdirSync(join(clone, 'agents')).filter((name) => name.includes('.bak')).length, 0);
});

test('install.sh: without Claude Code it stops, explains it and touches nothing', () => {
  rmSync(join(cli.home, 'bin', 'claude'));
  const only = join(cli.home, 'only');
  mkdirSync(only);
  for (const name of ['bash', 'sh', 'dirname', 'date', 'mkdir', 'ln', 'mktemp', 'sed', 'env', 'node', 'git', 'basename', 'mv', 'readlink', 'cat', 'grep', 'chmod', 'python3']) symlinkSync(execFileSync('which', [name], { encoding: 'utf8' }).trim(), join(only, name));
  // Inside Claude Code `rm` is a wrapper that looks for the real one on the PATH, so a link to it alone would find nothing.
  writeFileSync(join(only, 'rm'), `#!/bin/sh\nPATH='${process.env.PATH}'; exec rm "$@"\n`, { mode: 0o755 });
  const alone = spawnSync('bash', [join(BIN, '..', '..', 'install.sh')], { env: { ...cli.env, PATH: only, CLAUDECODE: '' }, encoding: 'utf8' });
  assert.equal(alone.status, 1);
  assert.match(alone.stderr, /Claude Code is missing/);
  assert.equal(existsSync(join(cli.home, '.claude')), false);
  // From a clone without tests: with them, install.sh would run this very suite.
  const clone = join(newDir(), 'clone');
  cpSync(join(BIN, '..', '..'), clone, { recursive: true, filter: (path) => !/[\\/](\.git|node_modules|test)$/.test(path) });
  const inSession = spawnSync('bash', [join(clone, 'install.sh')], { env: { ...cli.env, PATH: only, CLAUDECODE: '1' }, encoding: 'utf8' });
  assert.equal(inSession.status, 0, inSession.stderr);
});

test('install.sh: if the clone is ~/.claude, it says so and touches nothing', () => {
  const dir = join(cli.home, '.claude');
  mkdirSync(join(dir, 'skills', 'forge'), { recursive: true });
  cpSync(join(BIN, '..', '..', 'install.sh'), join(dir, 'install.sh'));
  const { status, stderr } = spawnSync('bash', [join(dir, 'install.sh')], { env: cli.env, encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, /cannot be ~\/\.claude/);
  assert.deepEqual(readdirSync(dir).sort(), ['install.sh', 'skills']);
});

test('user data: the folder can be changed and the ledger follows', () => {
  const data = newDir();
  delete cli.env.HARNESS_LEDGER;
  cli.env.HARNESS_DATA_DIR = data;
  assert.equal(cli.trust('finding', '--agent', 'reviewer-gpt', '--repo', 'demo', '--lang', 'ts', '--pr', '1', '--model', 'gpt-6.2-astra', '--sha', 'a'.repeat(40), '--severity', 'low', '--file', 'a.ts', '--line', '1', '--title', 't').status, 0);
  assert.ok(existsSync(join(data, 'ledger', 'events.jsonl')));
});

test('/polish hook: with the lock it blocks the tests, also in new folders', () => {
  const edit = (file) => spawnSync('bash', [join(BIN, 'protect-tests.sh')], { input: JSON.stringify({ tool_input: { file_path: join(repo.dir, file) } }), encoding: 'utf8' }).status;
  assert.equal(edit('src/a.test.ts'), 0);
  repo.write('.git/harness-polish.lock', '');
  for (const file of ['src/a.test.ts', 'src/a.e2e-spec.ts', 'new/folder/a.spec.ts', 'src/FooTest.php', 'src/a_spec.rb', 'test_a/test_x.py', 'src/a_test.go']) assert.equal(edit(file), 2, file);
  for (const file of ['src/a.ts', 'src/latest.ts', 'src/contest.php']) assert.equal(edit(file), 0, file);
});
