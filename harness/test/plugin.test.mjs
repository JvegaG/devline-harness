/** What makes this repo a Claude Code plugin: the manifests, the hooks, the command and the names the skills use. */
import './isolate.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

import { BIN, clean, createCli, createRepo, newDir } from './helpers.mjs';

const ROOT = join(BIN, '..', '..');
const read = (...path) => readFileSync(join(ROOT, ...path), 'utf8');
const json = (...path) => JSON.parse(read(...path));
const SKILLS = readdirSync(join(ROOT, 'skills'));
const AGENTS = readdirSync(join(ROOT, 'agents')).map((file) => file.replace(/\.md$/, ''));
const TEXTS = [...SKILLS.map((name) => `skills/${name}/SKILL.md`), ...AGENTS.map((name) => `agents/${name}.md`)];
const TOOLS = ['setup', 'trust', 'profile', 'bite', 'agent'];
afterEach(clean);

const devline = (cli, args, options) => spawnSync(join(ROOT, 'bin', 'devline'), args, { env: cli.env, encoding: 'utf8', ...options });
const frontmatterName = (file) => /^---\n[\s\S]*?^name: (.+)$/m.exec(read(file))?.[1];

/** A PATH with what the scripts need and only the Node given, or none. */
function onlyNode(cli, version) {
  const bin = newDir();
  for (const name of ['bash', 'dirname', 'realpath', 'cat']) symlinkSync(spawnSync('which', [name], { encoding: 'utf8' }).stdout.trim(), join(bin, name));
  if (version) writeFileSync(join(bin, 'node'), `#!/bin/bash\necho ${version}\n`, { mode: 0o755 });
  cli.env.PATH = bin;
}

test('the plugin and its marketplace have the same name, and only the plugin says the version', () => {
  const plugin = json('.claude-plugin', 'plugin.json');
  const { name, plugins } = json('.claude-plugin', 'marketplace.json');
  assert.equal(plugin.name, 'devline');
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
  assert.equal(name, 'devline');
  assert.deepEqual(plugins.map((entry) => [entry.name, entry.source, entry.version]), [['devline', './', undefined]]);
});

test('the changelog starts with the version people receive', () => {
  const [latest] = [...read('CHANGELOG.md').matchAll(/^## (\S+) \(/gm)].map(([, version]) => version);
  assert.equal(latest, json('.claude-plugin', 'plugin.json').version);
});

test('every skill and agent keeps its name: it is what makes /forge work without the prefix', () => {
  for (const name of SKILLS) assert.equal(frontmatterName(`skills/${name}/SKILL.md`), name);
  for (const name of AGENTS) assert.equal(frontmatterName(`agents/${name}.md`), name);
});

test('the skills and agents use what the plugin brings, not the old installation', () => {
  for (const file of TEXTS) {
    const text = read(file);
    assert.doesNotMatch(text, /\.claude\/harness|\b(?:trust|bite|profile)\.mjs|\bagent\.sh/, file);
    for (const [, tool] of text.matchAll(/`devline ([\w-]+)/g)) assert.ok(TOOLS.includes(tool), `${file}: devline ${tool}`);
    for (const [, path] of text.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]*[\w/])/g)) assert.ok(existsSync(join(ROOT, path)), `${file}: ${path}`);
  }
});

test('the skills call agents and other skills with the full name, and they exist', () => {
  for (const file of TEXTS.filter((path) => path.startsWith('skills'))) {
    const text = read(file);
    for (const [, name] of text.matchAll(/devline:([\w-]+)/g)) assert.ok([...AGENTS, ...SKILLS].includes(name), `${file}: devline:${name}`);
    for (const name of AGENTS) assert.ok(!text.includes(`subagent_type: ${name}`) && !text.includes(`\`${name}\``), `${file}: ${name} without devline:`);
  }
});

test('hooks: each one runs its script, also from a folder with spaces', () => {
  const { hooks } = json('hooks', 'hooks.json');
  assert.deepEqual(Object.keys(hooks), ['PreToolUse', 'Stop']);
  assert.equal(hooks.PreToolUse[0].matcher, 'Edit|Write|MultiEdit|NotebookEdit');
  const root = join(newDir(), 'a plugin');
  cpSync(BIN, join(root, 'harness', 'bin'), { recursive: true });
  const cli = createCli();
  for (const [name, [{ hooks: [{ command }] }]] of Object.entries(hooks)) {
    const { status, stderr } = spawnSync('bash', ['-c', command.replaceAll('${CLAUDE_PLUGIN_ROOT}', root)], { env: cli.env, cwd: cli.home, input: '{}', encoding: 'utf8' });
    assert.deepEqual([status, stderr], [0, ''], name);
  }
});

test('hooks: without a valid Node they warn and do not block', () => {
  for (const version of [null, 'v18.20.0', 'v22.12.0']) {
    const cli = createCli();
    onlyNode(cli, version);
    for (const script of ['protect-tests.sh', 'stop-check.sh']) {
      const { status, stderr } = spawnSync('bash', [join(BIN, script)], { env: cli.env, input: '{}', encoding: 'utf8' });
      assert.equal(status, 1, `${script} ${version}`);
      assert.match(stderr, /Node 22\.13 or later is needed/);
    }
  }
});

test('devline: reaches each tool with its arguments, its input and its exit code', () => {
  const cli = createCli();
  assert.match(devline(cli, ['trust']).stdout, /^usage: devline trust </);
  assert.equal(devline(cli, ['trust', 'nope']).status, 1);
  assert.match(devline(cli, ['bite']).stderr, /missing flags/);
  assert.match(devline(cli, ['agent']).stderr, /usage: devline agent/);
  const folder = join(newDir(), 'with spaces');
  mkdirSync(folder);
  assert.match(devline(cli, ['profile', folder]).stdout, /^# /);
});

test('devline: works through a link, and says what there is when the command is wrong', () => {
  const cli = createCli();
  const link = join(newDir(), 'devline');
  symlinkSync(join(ROOT, 'bin', 'devline'), link);
  assert.match(spawnSync(link, ['trust'], { env: cli.env, encoding: 'utf8' }).stdout, /^usage: devline trust/);
  assert.equal(devline(cli, ['--help']).status, 0);
  for (const args of [[], ['nope'], ['../trust'], ['uninstall']]) {
    const { status, stderr } = devline(cli, args);
    assert.equal(status, 1);
    assert.match(stderr, /usage: devline/);
  }
  assert.ok(statSync(join(ROOT, 'bin', 'devline')).mode & 0o100);
});

test('devline: without Node, or with an old one, it says which is needed', () => {
  for (const [version, found] of [[null, /and none was found/], ['v22.12.0', /v22\.12\.0/]]) {
    const cli = createCli();
    onlyNode(cli, version);
    for (const tool of TOOLS) {
      const { status, stderr } = devline(cli, [tool]);
      assert.equal(status, 1);
      assert.match(stderr, /Node 22\.13 or later is needed/);
      assert.match(stderr, found);
    }
  }
});

test('devline: finds the Node of nvm when the one in the PATH does not work', () => {
  const cli = createCli();
  onlyNode(cli, 'v18.0.0');
  cli.env.NVM_DIR = newDir();
  writeFileSync(join(cli.env.NVM_DIR, 'nvm.sh'), `nvm() { export PATH="${join(process.execPath, '..')}:$PATH"; }\n`);
  assert.match(devline(cli, ['trust']).stdout, /^usage: devline trust/);
});

test('on a clean machine nothing talks about earlier installations, and ~/.claude is not touched', () => {
  const cli = createCli();
  const repo = createRepo();
  cli.env.CLAUDE_CODE_SESSION_ID = '0f0e0d0c-1111-4222-8333-444455556666';
  for (const args of [['trust', 'quota'], ['profile', repo.dir], ['trust', 'open', '--dir', repo.dir, '--run', 'r'], ['trust', 'report']]) {
    const { status, stdout, stderr } = devline(cli, args);
    assert.equal(status, 0, stderr);
    assert.equal(stderr, '', args.join(' '));
    assert.doesNotMatch(stdout, /install\.sh|migrat|before the plugin|twice/i);
  }
  assert.equal(existsSync(join(cli.home, '.claude')), false);
});
