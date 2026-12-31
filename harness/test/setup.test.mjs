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
const deny = () => saved().permissions?.deny ?? [];

test('setup: a broken settings.json is left untouched and named', () => {
  save('{ broken');
  for (const args of [['uninstall', settings], ['guards', settings, 'merge'], ['guards', settings, '--remove']]) {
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
  for (const args of [['uninstall', settings], ['guards', settings, 'merge']]) {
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

const ROOT = join(BIN, '..', '..');
const script = (...args) => spawnSync('bash', [join(ROOT, 'install.sh'), ...args], { env: cli.env, encoding: 'utf8' });
const SKILLS = ['forge', 'land', 'polish', 'calibrate'];
const AGENTS = ['e2e-tester', 'implementer', 'judge', 'refactorer', 'reviewer', 'scout'];
const claude = (...path) => join(cli.home, '.claude', ...path);
const there = (path) => Boolean(lstatSync(path, { throwIfNoEntry: false }));
/** Everything under the user folder, to see that nothing else moved. */
const everything = () => readdirSync(cli.home, { recursive: true }).sort();

/** What earlier versions of install.sh left in ~/.claude, linked to a clone. */
function oldInstall(clone = ROOT) {
  for (const folder of ['skills', 'agents']) mkdirSync(claude(folder), { recursive: true });
  for (const name of SKILLS) symlinkSync(join(clone, 'skills', name), claude('skills', name));
  for (const name of AGENTS) symlinkSync(join(clone, 'agents', `${name}.md`), claude('agents', `${name}.md`));
  symlinkSync(join(clone, 'harness'), claude('harness'));
  save({ ...OWN, hooks: {
    PreToolUse: [{ matcher: 'Edit|Write|MultiEdit|NotebookEdit', hooks: [{ type: 'command', command: PROTECT }] }],
    Stop: [...OWN.hooks.Stop, { hooks: [{ type: 'command', command: STOP }] }],
  } });
}

test('install.sh --uninstall: takes out the links and the hooks, and nothing else', () => {
  oldInstall();
  const before = text();
  mkdirSync(claude('skills', 'mine'));
  writeFileSync(claude('agents', 'mine.md'), 'mine');
  const data = join(cli.home, '.local/share/devline-harness');
  mkdirSync(join(data, 'ledger'));
  writeFileSync(join(data, 'ledger', 'events.jsonl'), '{"type":"mine"}\n');
  ok(script('--uninstall'));
  assert.deepEqual(readdirSync(claude('skills')), ['mine']);
  assert.deepEqual(readdirSync(claude('agents')), ['mine.md']);
  assert.equal(there(claude('harness')), false);
  assert.deepEqual(saved(), OWN);
  assert.equal(readFileSync(claude(backups()[0]), 'utf8'), before);
  assert.deepEqual(readdirSync(data).sort(), ['ledger', 'policy.json']);
  assert.equal(readFileSync(join(data, 'ledger', 'events.jsonl'), 'utf8'), '{"type":"mine"}\n');
  assert.ok(existsSync(join(ROOT, 'skills', 'forge', 'SKILL.md')));
  const after = everything();
  assert.match(ok(script('--uninstall')).stdout, /Nothing of the old installation/);
  assert.deepEqual(everything(), after);
});

test('install.sh --uninstall: also when the clone was deleted before', () => {
  oldInstall(join(cli.home, 'deleted-clone'));
  ok(script('--uninstall'));
  assert.deepEqual([...readdirSync(claude('skills')), ...readdirSync(claude('agents'))], []);
  assert.equal(there(claude('harness')), false);
});

test('install.sh --uninstall: what has our names but is not ours stays, and it says so', () => {
  const other = newDir();
  mkdirSync(join(other, 'skills', 'land'), { recursive: true });
  mkdirSync(claude('skills', 'forge'), { recursive: true });
  symlinkSync(join(other, 'skills', 'land'), claude('skills', 'land'));
  symlinkSync(join(other, 'missing', 'skills', 'polish'), claude('skills', 'polish'));
  const { stdout } = ok(script('--uninstall'));
  for (const name of ['forge', 'land', 'polish']) {
    assert.ok(there(claude('skills', name)), name);
    assert.ok(stdout.includes(claude('skills', name)), name);
  }
});

test('install.sh --uninstall: with the whole folder linked to the clone, the originals stay', () => {
  const clone = join(newDir(), 'clone');
  for (const folder of ['skills', 'agents', 'harness/bin']) cpSync(join(ROOT, folder), join(clone, folder), { recursive: true });
  for (const folder of ['skills', 'agents']) symlinkSync(join(clone, folder), claude(folder));
  ok(script('--uninstall'));
  assert.deepEqual(readdirSync(join(clone, 'skills')).sort(), [...SKILLS].sort());
  assert.deepEqual(readdirSync(join(clone, 'agents')).sort(), AGENTS.map((name) => `${name}.md`));
});

test('install.sh --uninstall: also cleans the settings of CLAUDE_CONFIG_DIR, where the hooks were copied', () => {
  oldInstall();
  cli.env.CLAUDE_CONFIG_DIR = newDir();
  const copied = join(cli.env.CLAUDE_CONFIG_DIR, 'settings.json');
  writeFileSync(copied, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }, { type: 'command', command: STOP }] }] } }));
  ok(script('--uninstall'));
  assert.deepEqual(JSON.parse(readFileSync(copied, 'utf8')), { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } });
  assert.deepEqual(saved(), OWN);
});

test('install.sh --uninstall: a broken settings.json is not overwritten, and the links stay too', () => {
  oldInstall();
  save('{ broken');
  const before = everything();
  const result = script('--uninstall');
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /settings\.json/);
  assert.equal(text(), '{ broken');
  assert.deepEqual(everything(), before);
});

test('install.sh --guards and --remove-guards do only that', () => {
  ok(script('--guards'));
  assert.equal(existsSync(settings), false);
  ok(script('--guards', 'merge'));
  assert.deepEqual(deny(), MERGE);
  ok(script('--remove-guards'));
  assert.deepEqual(deny(), []);
});

test('install.sh: alone it installs nothing and says how it is done now', () => {
  const before = everything();
  const { status, stderr } = script();
  assert.equal(status, 1);
  assert.match(stderr, /\/plugin install devline --marketplace JvegaG\/devline-harness/);
  assert.deepEqual(everything(), before);
});

test('install.sh: the help and the rejection change nothing and do not need a user folder', () => {
  const before = everything();
  delete cli.env.HOME;
  for (const option of ['--help', '-h']) {
    const { stdout } = ok(script(option));
    for (const name of ['--uninstall', '--guards', '--remove-guards', 'merge, secrets, discard']) assert.ok(stdout.includes(name), name);
  }
  for (const [options, named] of [[['--guards=merge'], '--guards=merge'], [['install'], 'install'], [[''], ''], [['--help', '--uninstall'], '--uninstall'], [['--uninstall', 'x'], 'x']]) {
    const { status, stderr } = script(...options);
    assert.equal(status, 1, options.join(' '));
    assert.ok(stderr.includes(`Unknown option: '${named}'`), stderr);
  }
  assert.deepEqual(everything(), before);
});

test('settings kept in another folder: the link stays, with the permissions the file had', () => {
  const real = join(newDir(), 'settings.json');
  writeFileSync(real, '{"theme":"dark"}', { mode: 0o644 });
  mkdirSync(join(cli.home, '.claude'), { recursive: true });
  const link = join(cli.home, '.claude', 'settings.json');
  symlinkSync(real, link);
  assert.equal(cli.run('setup.mjs', 'guards', link, 'merge').status, 0);
  assert.ok(lstatSync(link).isSymbolicLink());
  assert.equal(statSync(real).mode & 0o777, 0o644);
  assert.deepEqual(JSON.parse(readFileSync(real, 'utf8')).permissions.deny, MERGE);
});
