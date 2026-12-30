import './isolate.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { BIN, clean, createCli, newDir } from './helpers.mjs';

const PROTECT = 'bash ~/.claude/harness/bin/protect-tests.sh';
const STOP = 'bash ~/.claude/harness/bin/stop-check.sh';
const MERGE = ['Bash(gh pr merge *)', 'Bash(gh api */merge*)', 'Bash(gh api *mergePullRequest*)', 'Bash(gh api *enablePullRequestAutoMerge*)'];
const SECRETS = [...['', '.local', '.*.local', '.development', '.production', '.staging', '.test'].map((suffix) => `Read(//**/.env${suffix})`), 'Read(~/.ssh/**)', 'Read(~/.aws/**)', 'Read(~/.gnupg/**)'];
const OWN = { model: 'opus', permissions: { allow: ['Bash(ls)'], deny: ['Bash(gh pr merge *)', 'Read(mine)'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } };

let cli;
let settings;
beforeEach(() => {
  cli = createCli();
  mkdirSync(join(cli.home, '.claude'));
  settings = join(cli.home, '.claude', 'settings.json');
});
afterEach(clean);

const setup = (...args) => cli.run('setup.mjs', ...args);
const ok = (result) => { assert.equal(result.status, 0, result.stdout + result.stderr); return result; };
const save = (content) => writeFileSync(settings, typeof content === 'string' ? content : JSON.stringify(content));
const saved = () => JSON.parse(readFileSync(settings, 'utf8'));
const text = () => readFileSync(settings, 'utf8');
const backups = () => readdirSync(join(cli.home, '.claude')).filter((name) => name.startsWith('settings.json.bak-'));
const commands = (event) => (saved().hooks?.[event] ?? []).flatMap((entry) => entry.hooks.map((h) => h.command));
const deny = () => saved().permissions?.deny ?? [];

test('hooks: registers both once, keeps the rest and backs the file up', () => {
  save(OWN);
  const original = text();
  ok(setup('hooks', settings));
  assert.deepEqual(commands('PreToolUse'), [PROTECT]);
  assert.deepEqual(commands('Stop'), ['echo mine', STOP]);
  assert.equal(saved().model, 'opus');
  assert.deepEqual(saved().permissions, OWN.permissions);
  assert.equal(saved().hooks.PreToolUse[0].matcher, 'Edit|Write|MultiEdit|NotebookEdit');
  assert.equal(backups().length, 1);
  assert.equal(readFileSync(join(cli.home, '.claude', backups()[0]), 'utf8'), original);
  const after = text();
  assert.match(ok(setup('hooks', settings)).stdout, /✓/);
  assert.equal(text(), after);
  assert.equal(backups().length, 1);
});

test('hooks: creates a missing file and adds only what is missing', () => {
  ok(setup('hooks', settings));
  assert.equal(backups().length, 0);
  save({ hooks: { PreToolUse: saved().hooks.PreToolUse } });
  ok(setup('hooks', settings));
  assert.deepEqual(commands('PreToolUse'), [PROTECT]);
  assert.deepEqual(commands('Stop'), [STOP]);
});

test('setup: a broken settings.json is left untouched and named', () => {
  save('{ broken');
  for (const args of [['hooks', settings], ['guards', settings, 'merge'], ['guards', settings, '--remove']]) {
    const result = setup(...args);
    assert.equal(result.status, 1, args.join(' '));
    assert.match(result.stderr, /settings\.json/);
    assert.equal(text(), '{ broken');
  }
});

test('guards: without groups it shows them and changes nothing', () => {
  save(OWN);
  const original = text();
  const { stdout } = ok(setup('guards', settings));
  for (const part of ['merge', 'secrets', 'discard', ...MERGE, 'Read(~/.ssh/**)', 'Bash(git clean *)']) assert.ok(stdout.includes(part), part);
  assert.equal(text(), original);
  assert.equal(backups().length, 0);
});

test('guards: adds two groups once and prints what it adds', () => {
  save(OWN);
  const { stdout } = ok(setup('guards', settings, 'merge,secrets'));
  assert.deepEqual([...deny()].sort(), [...new Set([...OWN.permissions.deny, ...MERGE, ...SECRETS])].sort());
  for (const rule of [...MERGE.slice(1), ...SECRETS]) assert.ok(stdout.includes(rule), rule);
  assert.deepEqual(saved().permissions.allow, ['Bash(ls)']);
  assert.equal(backups().length, 1);
  assert.ok(existsSync(join(cli.home, '.local/share/devline-harness/guards.json')));
  const after = text();
  ok(setup('guards', settings, 'merge'));
  assert.equal(text(), after);
});

test('guards: an unknown group fails and changes nothing', () => {
  save(OWN);
  const original = text();
  const result = setup('guards', settings, 'merge,nope');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /nope/);
  assert.equal(text(), original);
});

test('guards: extra arguments or a deny that is not a list change nothing', () => {
  save(OWN);
  let original = text();
  const extra = setup('guards', settings, 'merge', 'secrets');
  assert.equal(extra.status, 1, extra.stdout);
  assert.match(extra.stderr, /comma/i);
  assert.equal(text(), original);
  save({ permissions: { deny: 'Read(mine)' } });
  original = text();
  for (const what of ['merge', '--remove']) {
    setup('guards', settings, what);
    assert.equal(text(), original, what);
  }
});

test('setup: a settings.json that is a broken link is named and left as it is', () => {
  symlinkSync(join(cli.home, 'nowhere', 'settings.json'), settings);
  for (const args of [['hooks', settings], ['guards', settings, 'merge']]) {
    const result = setup(...args);
    assert.equal(result.status, 1, args.join(' '));
    assert.match(result.stderr, /settings\.json/);
    assert.ok(lstatSync(settings).isSymbolicLink());
    assert.equal(existsSync(settings), false);
  }
});

test('guards --remove: takes away only what it added, also across several runs', () => {
  save(OWN);
  ok(setup('guards', settings, 'merge'));
  ok(setup('guards', settings, 'discard'));
  ok(setup('guards', settings, '--remove'));
  assert.deepEqual(deny(), OWN.permissions.deny);
  assert.equal(saved().model, 'opus');
});

/** A clone without tests: with them, install.sh would run this very suite. */
function install(...args) {
  const clone = join(newDir(), 'clone');
  cpSync(join(BIN, '..', '..'), clone, { recursive: true, filter: (path) => !/[\\/](\.git|node_modules|test)$/.test(path) });
  return spawnSync('bash', [join(clone, 'install.sh'), ...args], { env: cli.env, encoding: 'utf8' });
}

test('install.sh: a normal install registers the hooks, adds no guard and says they exist', () => {
  const { stdout } = ok(install());
  assert.deepEqual(commands('PreToolUse'), [PROTECT]);
  assert.deepEqual(commands('Stop'), [STOP]);
  assert.deepEqual(deny(), []);
  assert.match(stdout, /--guards/);
  assert.doesNotMatch(stdout, /python3/);
});

test('install.sh --guards and --remove-guards do only that', () => {
  ok(install('--guards'));
  assert.equal(existsSync(settings), false);
  ok(install('--guards', 'merge'));
  assert.deepEqual(deny(), MERGE);
  assert.deepEqual(commands('Stop'), []);
  assert.equal(existsSync(join(cli.home, '.claude', 'skills')), false);
  ok(install('--remove-guards'));
  assert.deepEqual(deny(), []);
  assert.equal(existsSync(join(cli.home, '.claude', 'skills')), false);
});

/** Everything under the user folder: a half install would leave links or a data folder. */
const everything = () => readdirSync(cli.home, { recursive: true }).sort();

test('install.sh --help shows the options and installs nothing', () => {
  const before = everything();
  for (const option of ['--help', '-h']) {
    const { status, stdout } = install(option);
    assert.equal(status, 0);
    for (const name of ['--guards', '--remove-guards', 'merge, secrets, discard']) assert.ok(stdout.includes(name), name);
  }
  assert.deepEqual(everything(), before);
});

test('install.sh: what it does not know installs nothing, so nobody believes they have guards', () => {
  const before = everything();
  for (const options of [['--guards=merge'], ['--uninstall'], ['install'], [''], ['', '--uninstall'], ['--help', '--uninstall']]) {
    const { status, stderr } = install(...options);
    assert.equal(status, 1, options.join(' '));
    assert.ok(stderr.includes(`Unknown option: '${options.at(options[0] === '--help' ? 1 : 0)}'`), stderr);
  }
  assert.deepEqual(everything(), before);
});

test('install.sh: the help and the rejection also work from a clone in ~/.claude', () => {
  cpSync(join(BIN, '..', '..', 'install.sh'), join(cli.home, '.claude', 'install.sh'));
  const run = (option) => spawnSync('bash', [join(cli.home, '.claude', 'install.sh'), option], { env: cli.env, encoding: 'utf8' });
  const [help, unknown] = [run('--help'), run('--uninstall')];
  assert.deepEqual([help.status, unknown.status], [0, 1]);
  assert.match(help.stdout, /^Usage:/);
  assert.match(unknown.stderr, /Unknown option/);
});

test('install.sh: the help and the rejection do not need a user folder', () => {
  delete cli.env.HOME;
  const [help, unknown] = [install('--help'), install('--uninstall')];
  assert.deepEqual([help.status, unknown.status], [0, 1]);
  assert.match(help.stdout, /^Usage:/);
  assert.match(unknown.stderr, /Unknown option/);
});

test('install.sh: a broken settings.json is not overwritten', () => {
  save('{ broken');
  const result = install();
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /settings\.json/);
  assert.equal(text(), '{ broken');
});

test('settings kept in another folder: the link stays, with the permissions the file had', () => {
  const real = join(newDir(), 'settings.json');
  writeFileSync(real, '{"theme":"dark"}', { mode: 0o644 });
  mkdirSync(join(cli.home, '.claude'), { recursive: true });
  const link = join(cli.home, '.claude', 'settings.json');
  symlinkSync(real, link);
  assert.equal(cli.run('setup.mjs', 'hooks', link).status, 0);
  assert.ok(lstatSync(link).isSymbolicLink());
  assert.equal(statSync(real).mode & 0o777, 0o644);
  assert.ok(JSON.parse(readFileSync(real, 'utf8')).hooks.Stop);
});
