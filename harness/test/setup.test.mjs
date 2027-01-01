/** `devline setup`: what it says about the machine, the clashes it reports and the optional guards. */
import './isolate.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { BIN, clean, createCli, createRepo, newDir } from './helpers.mjs';

const MERGE = ['Bash(gh pr merge *)', 'Bash(gh api */merge*)', 'Bash(gh api *mergePullRequest*)', 'Bash(gh api *enablePullRequestAutoMerge*)'];
const SECRETS = [...['', '.local', '.*.local', '.development', '.production', '.staging', '.test'].map((suffix) => `Read(//**/.env${suffix})`), 'Read(~/.ssh/**)', 'Read(~/.aws/**)', 'Read(~/.gnupg/**)'];
const OWN = { model: 'opus', permissions: { allow: ['Bash(ls)'], deny: ['Bash(gh pr merge *)', 'Read(mine)'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } };
const OLD_HOOK = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'bash ~/.claude/harness/bin/stop-check.sh' }] }] } };
const EARLIER = /migrat|install\.sh|before the plugin|To look at|⚠/;

let cli;
let repo;
let settings;
beforeEach(() => {
  cli = createCli({ gh: { '--version': 'gh version 2.60.1 (2026-10-01)', 'auth status': 'Logged in' } });
  repo = createRepo();
  settings = join(cli.home, '.claude', 'settings.json');
});
afterEach(clean);

const devline = (args = [], cwd = repo.dir) => spawnSync(join(BIN, '..', '..', 'bin', 'devline'), ['setup', ...args], { env: cli.env, cwd, encoding: 'utf8' });
const ok = (result) => { assert.equal(result.status, 0, result.stdout + result.stderr); assert.equal(result.stderr, ''); return result.stdout; };
const put = (path, content) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content)); return path; };
const text = () => readFileSync(settings, 'utf8');
const saved = () => JSON.parse(text());
const deny = () => saved().permissions?.deny ?? [];
const backups = () => readdirSync(dirname(settings)).filter((name) => name.startsWith('settings.json.bak-'));
/** Every path of the home and the repository with its content and date. The fake gh writes its own log. */
const state = () => [cli.home, repo.dir].flatMap((root) => readdirSync(root, { recursive: true }).sort().filter((name) => name !== 'gh.log').map((name) => {
  const info = lstatSync(join(root, name));
  return [name, info.mode, info.isDirectory() ? null : info.mtimeMs, info.isFile() ? readFileSync(join(root, name), 'utf8') : null];
}));
/** A program that is not there, whatever the machine running the tests has. */
const without = (name) => writeFileSync(join(cli.home, 'bin', name), '#!/bin/sh\nexit 127\n', { mode: 0o755 });

test('setup: on a clean machine it says it is ready, writes nothing and has nothing to warn about', () => {
  rmSync(join(cli.home, '.local'), { recursive: true });
  const before = state();
  const stdout = ok(devline());
  for (const part of [`✓ Node ${process.versions.node}`, /✓ git \d/, '✓ gh 2.60.1, logged in', 'Writes first: gpt', '· none. To see what they do: devline setup --guards', 'Ready. In your repository, write: /forge <']) assert.match(stdout, part instanceof RegExp ? part : new RegExp(part.replace(/[.()*]/g, '\\$&')));
  assert.doesNotMatch(stdout, EARLIER);
  assert.deepEqual(state(), before);
  assert.equal(existsSync(join(cli.home, '.claude')), false);
});

test('setup: says what is missing and how to fix it, and only what is needed stops it', () => {
  without('gitleaks');
  writeFileSync(join(cli.home, 'gh.json'), JSON.stringify({ '--version': 'gh version 2.60.1' }));
  let stdout = ok(devline());
  assert.match(stdout, /· gitleaks is not installed/);
  assert.match(stdout, /⚠ gh is installed, but .*gh auth status/);
  without('gh');
  assert.match(ok(devline()), /· gh is not installed.*https:\/\/cli\.github\.com/);
  without('git');
  const { status, stdout: bad } = devline();
  assert.equal(status, 1);
  assert.match(bad, /✗ git is not installed/);
  assert.match(bad, /Not ready yet/);
});

test('setup: without a name and an email git refuses to commit, and it says so before starting', () => {
  repo.git('config', '--unset', 'user.name');
  repo.git('config', '--unset', 'user.email');
  Object.assign(cli.env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });
  for (const name of Object.keys(cli.env)) if (/^(?:GIT_(?:AUTHOR|COMMITTER)_|EMAIL$|GIT_CONFIG_COUNT)/.test(name)) delete cli.env[name];
  const { status, stdout } = devline();
  assert.equal(status, 1);
  assert.match(stdout, /✗ git has no name and email for you here[\s\S]*git config --global user\.name/);
  assert.match(ok(devline([], cli.home)), /⚠ git has no name and email for you outside your repositories/);
  cli.env.GIT_AUTHOR_NAME = 'someone';
  cli.env.GIT_AUTHOR_EMAIL = 'someone@example.com';
  assert.doesNotMatch(ok(devline()), /someone/);
});

test('setup: a skill or command of the user with the same name runs instead of ours, wherever it is', () => {
  const sub = join(repo.dir, 'packages', 'a');
  mkdirSync(sub, { recursive: true });
  const own = [
    ['forge', put(join(cli.home, '.claude', 'skills', 'forge', 'SKILL.md'), 'mine')],
    ['land', put(join(cli.home, '.claude', 'commands', 'land.md'), 'mine')],
    ['polish', put(join(repo.dir, '.claude', 'skills', 'polish', 'SKILL.md'), 'mine')],
    ['calibrate', put(join(repo.dir, '.claude', 'commands', 'calibrate.md'), 'mine')],
  ];
  put(join(cli.home, '.claude', 'skills', 'other', 'SKILL.md'), 'mine');
  const before = state();
  for (const cwd of [repo.dir, sub]) {
    const stdout = ok(devline([], cwd));
    for (const [name, path] of own) assert.ok(stdout.includes(`⚠ /${name} runs yours and not the plugin's: ${path}\n      The plugin's is always /devline:${name}.`), stdout);
    assert.equal(stdout.match(/⚠/g).length, 4);
    assert.match(stdout, /write: \/devline:forge </);
    assert.doesNotMatch(stdout, /before the plugin/);
  }
  assert.deepEqual(state(), before);
});

test('setup: an empty folder, other names or hooks of the user are not a clash', () => {
  mkdirSync(join(cli.home, '.claude', 'skills', 'forge'), { recursive: true });
  put(join(cli.home, '.claude', 'agents', 'reviewer.md'), 'mine');
  put(settings, { ...OWN, hooks: { Stop: [{ hooks: ['bash ~/mine/stop-check.sh', 'bash ~/test-harness/my/stop-check.sh', 'bash ~/test-harness/bin/stop-check.sh'].map((command) => ({ type: 'command', command })) }, null, { hooks: 'x' }] } });
  assert.doesNotMatch(ok(devline()), EARLIER);
});

test('setup: the hooks from before the plugin are named with their file and the guide, and nothing is taken out', () => {
  const byHand = 'bash /somewhere/.claude/harness/bin/protect-tests.sh';
  put(settings, { ...OLD_HOOK, permissions: OWN.permissions });
  const local = put(join(repo.dir, '.claude', 'settings.local.json'), { hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: byHand }] }] } });
  const before = state();
  const stdout = ok(devline());
  for (const part of [`⚠ ${settings} also runs`, 'bash ~/.claude/harness/bin/stop-check.sh', `⚠ ${local} also runs`, byHand, 'docs/en/migrating.md', 'Nothing was changed']) assert.ok(stdout.includes(part), part);
  assert.deepEqual(state(), before);
});

test('setup: the installation with links and the one with real folders both clash, with the guide to take them out', () => {
  const root = join(BIN, '..', '..');
  const skills = join(cli.home, '.claude', 'skills');
  mkdirSync(skills, { recursive: true });
  for (const name of ['forge', 'land', 'polish', 'calibrate']) symlinkSync(join(root, 'skills', name), join(skills, name));
  symlinkSync(join(root, 'harness'), join(cli.home, '.claude', 'harness'));
  const check = () => {
    const before = state();
    const stdout = ok(devline());
    assert.equal(stdout.match(/⚠ \/\w+ runs yours/g)?.length, 4);
    assert.match(stdout, /docs\/en\/migrating\.md/);
    if (existsSync(settings)) assert.ok(stdout.includes(`first take out ${join(cli.home, '.claude', 'harness')}, and then these hooks`), stdout);
    assert.deepEqual(state(), before);
  };
  check();
  rmSync(join(cli.home, '.claude'), { recursive: true });
  for (const name of ['forge', 'land', 'polish', 'calibrate']) put(join(skills, name, 'SKILL.md'), 'old');
  mkdirSync(join(cli.home, '.claude', 'harness'));
  put(settings, OLD_HOOK);
  check();
});

test('setup: reads the folder Claude Code is told to use', () => {
  put(settings, OLD_HOOK);
  cli.env.CLAUDE_CONFIG_DIR = newDir();
  assert.doesNotMatch(ok(devline()), EARLIER);
  ok(devline(['--guards', 'merge']));
  assert.deepEqual(saved(), OLD_HOOK);
  assert.deepEqual(JSON.parse(readFileSync(join(cli.env.CLAUDE_CONFIG_DIR, 'settings.json'), 'utf8')), { permissions: { deny: MERGE } });
  assert.match(ok(devline()), /✓ on: merge\n/);
  // Also after the folder changed: it remembers where it put them.
  const elsewhere = join(cli.env.CLAUDE_CONFIG_DIR, 'settings.json');
  delete cli.env.CLAUDE_CONFIG_DIR;
  ok(devline(['--remove-guards']));
  assert.deepEqual(JSON.parse(readFileSync(elsewhere, 'utf8')), {});
});

test('setup: settings that cannot be read are named, never overwritten', () => {
  for (const content of ['{ broken', '[]']) {
    put(settings, content);
    assert.match(ok(devline()), /⚠ .*settings\.json/);
    const { status, stderr } = devline(['--guards', 'merge']);
    assert.equal(status, 1);
    assert.match(stderr, /^setup: .*settings\.json/);
    assert.equal(text(), content);
  }
  rmSync(settings);
  symlinkSync(join(cli.home, 'nowhere', 'settings.json'), settings);
  assert.equal(devline(['--guards', 'merge']).status, 1);
  assert.ok(lstatSync(settings).isSymbolicLink());
  assert.equal(existsSync(settings), false);
});

test('setup: a broken settings.json never shows a piece of itself, because it can be a key', () => {
  const key = '{"env":{"TOKEN": SECRETO-abc123xyz}}';
  put(settings, key);
  put(join(repo.dir, '.claude', 'settings.local.json'), key);
  put(join(cli.home, '.local', 'share', 'devline-harness', 'guards.json'), { [settings]: MERGE });
  const results = [[], ['--guards', 'merge'], ['--remove-guards']].map((args) => devline(args));
  results.push(spawnSync('bash', [join(BIN, '..', '..', 'install.sh'), '--uninstall'], { env: cli.env, encoding: 'utf8' }));
  for (const { stdout, stderr } of results) {
    assert.match(stdout + stderr, /settings\.json: not valid JSON/);
    assert.doesNotMatch(stdout + stderr, /SECRET|TOKEN/);
  }
  assert.equal(text(), key);
});

test('setup: options that do not exist or do not go together change nothing', () => {
  put(settings, OWN);
  const before = state();
  for (const [args, message] of [[['x'], /unknown option: x/], [['--nope'], /unknown option: --nope/], [['--guards', 'merge', 'secrets'], /comma/], [['--guards', 'merge,nope'], /nope/], [['--guards='], /which groups/],
    [['--guards', 'merge', '--remove-guards'], /do not go together/], [['--remove-guards', 'merge'], /do not go together/]]) {
    const { status, stderr } = devline(args);
    assert.equal(status, 1, args.join(' '));
    assert.match(stderr, message);
  }
  assert.match(ok(devline(['--help'])), /^usage: devline setup/);
  assert.deepEqual(state(), before);
});

test('guards: without groups it shows them and changes nothing', () => {
  put(settings, OWN);
  const before = state();
  const stdout = ok(devline(['--guards']));
  for (const part of ['merge', 'secrets', 'discard', ...MERGE, 'Read(~/.ssh/**)', 'Bash(git clean *)']) assert.ok(stdout.includes(part), part);
  assert.deepEqual(state(), before);
});

test('guards: adds two groups once and prints what it adds', () => {
  put(settings, OWN);
  const stdout = ok(devline(['--guards', 'merge,secrets']));
  assert.deepEqual([...deny()].sort(), [...new Set([...OWN.permissions.deny, ...MERGE, ...SECRETS])].sort());
  for (const rule of [...MERGE.slice(1), ...SECRETS]) assert.ok(stdout.includes(rule), rule);
  assert.deepEqual({ ...saved(), permissions: null }, { ...OWN, permissions: null });
  assert.deepEqual(saved().permissions.allow, ['Bash(ls)']);
  assert.equal(backups().length, 1);
  assert.match(ok(devline()), /✓ on: merge, secrets\n/);
  const after = text();
  assert.match(ok(devline(['--guards', 'merge'])), /Nothing to add/);
  assert.equal(text(), after);
});

test('guards: a deny that is not a list is left as it is', () => {
  put(settings, { permissions: { deny: 'Read(mine)' } });
  const original = text();
  assert.match(devline(['--guards', 'merge']).stderr, /permissions\.deny must be a list/);
  assert.equal(text(), original);
});

test('guards --remove-guards: takes away only what it added, also across several runs', () => {
  put(settings, OWN);
  ok(devline(['--guards', 'merge']));
  ok(devline(['--guards', 'discard']));
  ok(devline(['--remove-guards']));
  assert.deepEqual(saved(), OWN);
  assert.match(ok(devline(['--remove-guards'])), /There are no guards added by the harness/);
});

test('guards: if they cannot be noted they are not added, and if they cannot be added they are not noted', () => {
  put(settings, OWN);
  const original = text();
  const notes = join(cli.home, '.local', 'share', 'devline-harness', 'guards.json');
  // A folder where the file goes fails for everyone, also for root.
  mkdirSync(`${notes}/x`, { recursive: true });
  assert.equal(devline(['--guards', 'merge']).status, 1);
  assert.equal(text(), original);
  rmSync(notes, { recursive: true });
  const config = newDir();
  cli.env.CLAUDE_CONFIG_DIR = join(config, 'a-file', 'folder');
  writeFileSync(join(config, 'a-file'), '');
  assert.equal(devline(['--guards', 'merge']).status, 1);
  delete cli.env.CLAUDE_CONFIG_DIR;
  assert.match(ok(devline(['--remove-guards'])), /There are no guards/);
});

test('guards --remove-guards: a broken file does not keep the others, and stays noted until it can be done', () => {
  ok(devline(['--guards', 'merge']));
  cli.env.CLAUDE_CONFIG_DIR = newDir();
  ok(devline(['--guards', 'merge']));
  const other = join(cli.env.CLAUDE_CONFIG_DIR, 'settings.json');
  const good = readFileSync(other, 'utf8');
  writeFileSync(other, '{ broken');
  const { status, stdout, stderr } = devline(['--remove-guards']);
  assert.equal(status, 1);
  assert.ok(stdout.includes(`From ${settings}`), stdout);
  assert.ok(stderr.includes(other), stderr);
  assert.deepEqual(saved(), {});
  writeFileSync(other, good);
  ok(devline(['--remove-guards']));
  assert.deepEqual(JSON.parse(readFileSync(other, 'utf8')), {});
});

test('guards --remove-guards: also takes out the ones install.sh added in earlier versions', () => {
  put(settings, { permissions: { deny: ['Read(mine)', ...MERGE] } });
  put(join(cli.home, '.local', 'share', 'devline-harness', 'guards.json'), { [settings]: MERGE });
  ok(devline(['--remove-guards']));
  assert.deepEqual(deny(), ['Read(mine)']);
});

test('guards: settings kept in another folder keep their link and the permissions the file had', () => {
  const real = put(join(newDir(), 'settings.json'), '{"theme":"dark"}');
  chmodSync(real, 0o644);
  mkdirSync(dirname(settings));
  symlinkSync(real, settings);
  ok(devline(['--guards', 'merge']));
  assert.ok(lstatSync(settings).isSymbolicLink());
  assert.equal(statSync(real).mode & 0o777, 0o644);
  assert.deepEqual(JSON.parse(readFileSync(real, 'utf8')).permissions.deny, MERGE);
});
