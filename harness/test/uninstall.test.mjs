import './isolate.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { BIN, clean, createCli, newDir } from './helpers.mjs';

const PROTECT = 'bash ~/.claude/harness/bin/protect-tests.sh';
const STOP = 'bash ~/.claude/harness/bin/stop-check.sh';
const OWN = { model: 'opus', permissions: { allow: ['Bash(ls)'], deny: ['Bash(gh pr merge *)', 'Read(mine)'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } };

let cli;
let settings;
beforeEach(() => {
  cli = createCli();
  mkdirSync(join(cli.home, '.claude'));
  settings = join(cli.home, '.claude', 'settings.json');
});
afterEach(clean);

const ok = (result) => { assert.equal(result.status, 0, result.stdout + result.stderr); return result; };
const save = (content) => writeFileSync(settings, typeof content === 'string' ? content : JSON.stringify(content));
const saved = () => JSON.parse(readFileSync(settings, 'utf8'));
const text = () => readFileSync(settings, 'utf8');
const backups = () => readdirSync(join(cli.home, '.claude')).filter((name) => name.startsWith('settings.json.bak-'));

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
  save({ ...OWN, hooks: hooksOf(...OWN.hooks.Stop) });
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

/** Every path under ~/.claude with its kind, content and date: what has to be the same if nothing was touched. */
function state(dir = claude()) {
  return readdirSync(dir, { recursive: true }).sort().map((name) => {
    const info = lstatSync(join(dir, name));
    const content = info.isSymbolicLink() ? readlinkSync(join(dir, name)) : info.isFile() ? readFileSync(join(dir, name), 'utf8') : 'folder';
    return [name, info.mode, info.mtimeMs, content];
  });
}
/** Left on purpose: it says so with its own code, and never tells to go on as if it had finished. */
function unfinished(result) {
  assert.equal(result.status, 2, result.stdout + result.stderr);
  assert.match(result.stderr, /NOT finished/);
  assert.doesNotMatch(result.stdout, /install the plugin|\/plugin install|✓/);
  return result.stdout;
}
const hooksOf = (...before) => ({
  PreToolUse: [{ matcher: 'Edit|Write|MultiEdit|NotebookEdit', hooks: [{ type: 'command', command: PROTECT }] }],
  Stop: [...before, { hooks: [{ type: 'command', command: STOP }] }],
});

test('install.sh --uninstall: real folders and files stay identical, with their hooks, and it names them', () => {
  for (const name of SKILLS) { mkdirSync(claude('skills', name), { recursive: true }); writeFileSync(claude('skills', name, 'SKILL.md'), `old ${name}`); }
  mkdirSync(claude('agents'));
  for (const name of AGENTS) writeFileSync(claude('agents', `${name}.md`), `old ${name}`);
  cpSync(join(ROOT, 'harness', 'bin'), claude('harness', 'bin'), { recursive: true });
  save({ ...OWN, hooks: hooksOf(...OWN.hooks.Stop) });
  const before = state();
  const stdout = unfinished(script('--uninstall'));
  assert.deepEqual(state(), before);
  for (const path of [claude('harness'), ...SKILLS.map((name) => claude('skills', name)), ...AGENTS.map((name) => claude('agents', `${name}.md`))]) assert.ok(stdout.includes(`${path}\n`), path);
  assert.match(stdout, /2 hook\(s\) left in .*settings\.json/);
  assert.match(stdout, /\/forge, \/land, \/polish, \/calibrate would still run those.*\/devline:forge/);
});

test('install.sh --uninstall: with links and real folders mixed, only the links go', () => {
  oldInstall();
  rmSync(claude('skills', 'forge'));
  mkdirSync(claude('skills', 'forge'));
  writeFileSync(claude('skills', 'forge', 'SKILL.md'), 'mine');
  const { status, stdout, stderr } = script('--uninstall');
  assert.equal(status, 2, stdout);
  assert.match(stderr, /NOT finished/);
  assert.deepEqual(readdirSync(claude('skills')), ['forge']);
  assert.equal(readFileSync(claude('skills', 'forge', 'SKILL.md'), 'utf8'), 'mine');
  assert.match(stdout, /⚠ .*\/forge would still run/);
  // Its hooks ran from the link that is gone.
  assert.equal(there(claude('harness')), false);
  assert.deepEqual(saved(), OWN);
});

test('install.sh --uninstall: links with our names to somewhere else stay, and it says so', () => {
  const other = newDir();
  for (const name of ['skills/land', 'harness']) mkdirSync(join(other, name), { recursive: true });
  mkdirSync(claude('skills'));
  symlinkSync(join(other, 'skills', 'land'), claude('skills', 'land'));
  symlinkSync(join(other, 'missing', 'skills', 'polish'), claude('skills', 'polish'));
  symlinkSync(join(other, 'harness'), claude('harness'));
  save({ hooks: hooksOf() });
  const before = state();
  const stdout = unfinished(script('--uninstall'));
  assert.deepEqual(state(), before);
  for (const path of [claude('skills', 'land'), claude('skills', 'polish'), claude('harness')]) assert.ok(stdout.includes(path), path);
});

test('install.sh --uninstall: a hook someone wrote in their own way stays, and it says which one', () => {
  oldInstall();
  const own = `bash ${claude('harness', 'bin', 'stop-check.sh')}`;
  save({ hooks: hooksOf({ hooks: [{ type: 'command', command: own }] }) });
  const { status, stdout, stderr } = script('--uninstall');
  assert.equal(status, 2, stdout);
  assert.match(stderr, /NOT finished/);
  assert.ok(stdout.includes(`      ${own}\n`), stdout);
  assert.deepEqual(saved(), { hooks: { Stop: [{ hooks: [{ type: 'command', command: own }] }] } });
  mkdirSync(claude('harness'));
  const before = state();
  const again = unfinished(script('--uninstall'));
  assert.ok(again.includes(own));
  assert.ok(again.includes(`First take out ${claude('harness')}`), again);
  assert.deepEqual(state(), before);
});

test('install.sh --uninstall: odd entries in the hooks do not stop it', () => {
  const odd = { SessionEnd: [{ hooks: [{ type: 'command', command: 'bash ~/test-harness/my/stop-check.sh' }] }], Stop: [null, 'x', {}, { hooks: 'x' }, { hooks: [null, {}, { command: 7 }] }], PreToolUse: null };
  save({ hooks: { ...odd, Stop: [...odd.Stop, { hooks: [{ type: 'command', command: STOP }] }] } });
  ok(script('--uninstall'));
  assert.deepEqual(saved(), { hooks: odd });
});

test('install.sh --uninstall: on a clean machine it changes nothing and says there was nothing', () => {
  rmSync(join(cli.home, '.local'), { recursive: true });
  const before = everything();
  const { stdout } = ok(script('--uninstall'));
  assert.match(stdout, /Nothing of the old installation/);
  assert.doesNotMatch(stdout, /measurements|guards/);
  assert.deepEqual(everything(), before);
});

test('install.sh --uninstall: with the whole folder linked to the clone, the originals stay', () => {
  const clone = join(newDir(), 'clone');
  for (const folder of ['skills', 'agents', 'harness/bin']) cpSync(join(ROOT, folder), join(clone, folder), { recursive: true });
  for (const folder of ['skills', 'agents']) symlinkSync(join(clone, folder), claude(folder));
  const before = readdirSync(clone, { recursive: true }).sort();
  unfinished(script('--uninstall'));
  assert.deepEqual(readdirSync(clone, { recursive: true }).sort(), before);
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

test('install.sh: a broken or unreadable settings.json is named and left as it is', () => {
  for (const content of ['{ broken', '[]']) {
    save(content);
    const { status, stderr } = script('--uninstall');
    assert.equal(status, 1);
    assert.match(stderr, /settings\.json/);
    assert.equal(text(), content);
  }
  rmSync(settings);
  symlinkSync(join(cli.home, 'nowhere', 'settings.json'), settings);
  assert.equal(script('--uninstall').status, 1);
  assert.ok(lstatSync(settings).isSymbolicLink());
  assert.equal(existsSync(settings), false);
});

test('install.sh: whoever asks it for the guards is told where they are now', () => {
  const before = everything();
  for (const args of [['--guards', 'merge'], ['--remove-guards']]) {
    const { status, stderr } = script(...args);
    assert.equal(status, 1);
    assert.ok(stderr.includes(`devline setup ${args.join(' ')}`), stderr);
  }
  assert.deepEqual(everything(), before);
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
    assert.match(stdout, /--uninstall/);
  }
  for (const [options, named] of [[['--uninstal'], '--uninstal'], [['install'], 'install'], [[''], ''], [['--help', '--uninstall'], '--uninstall'], [['--uninstall', 'x'], 'x']]) {
    const { status, stderr } = script(...options);
    assert.equal(status, 1, options.join(' '));
    assert.ok(stderr.includes(`Unknown option: '${named}'`), stderr);
  }
  assert.deepEqual(everything(), before);
});

