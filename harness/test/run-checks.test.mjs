import './isolate.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { changedSince, snapshot } from '../bin/lib/snapshot.mjs';
import { BIN, clean, createCli, createRepo, newDir } from './helpers.mjs';

const TEST_FILE = 'acceptance/feature.test.js';
const FEATURE = 'src/feature.js';
const SESSION = 'session-1';
const GATE = `const name = process.argv[2];
require('fs').appendFileSync(process.env.GATE_LOG, require('path').basename(process.cwd()) + ':' + name + '\\n');
if (process.env.MUTATE && name === 'lint') eval(process.env.MUTATE);
if (process.env.FAIL === name) { for (let i = 1; i <= 60; i++) console.log('out-' + i + '.'); process.exit(1); }
`;
const ACCEPTANCE = `require('fs').appendFileSync(process.env.GATE_LOG, 'acceptance\\n');
require('../${FEATURE}');
`;
// Real npm takes most of a second per gate: this one only does `npm run <script>`.
const NPM = `#!/bin/sh
exec sh -c "$(node -p "require('./package.json').scripts['$2']")"
`;
const scripts = (gate) => Object.fromEntries(['typecheck', 'lint', 'test'].map((name) => [name, `node ${gate} ${name}`]));

let repo;
let cli;
let gateLog;
beforeEach(() => {
  repo = createRepo();
  cli = createCli();
  gateLog = join(newDir(), 'gates.log');
  writeFileSync(gateLog, '');
  writeFileSync(join(cli.home, 'bin', 'npm'), NPM, { mode: 0o755 });
  Object.assign(cli.env, { CLAUDE_CODE_SESSION_ID: SESSION, GATE_LOG: gateLog });
  delete cli.env.FAIL;
  delete cli.env.MUTATE;
  delete cli.env.CLAUDE_CONFIG_DIR;
});
afterEach(clean);

function project({ gates = true } = {}) {
  repo.write('gate.js', GATE);
  repo.write(TEST_FILE, ACCEPTANCE);
  repo.commit('package.json', JSON.stringify({ name: 'demo', scripts: gates ? scripts('gate.js') : {} }));
  repo.git('checkout', '-qb', 'feat');
}
const trust = (command, ...args) => cli.trust(command, '--dir', repo.dir, ...args);
const ok = (result) => { assert.equal(result.status, 0, result.stdout + result.stderr); return result; };
const refused = (result, pattern) => { assert.notEqual(result.status, 0, result.stdout); assert.match(result.stdout + result.stderr, pattern); return result; };
const open = (...args) => ok(trust('open', '--run', 'T-1', ...args));
const freeze = (tests = TEST_FILE, command = `node ${TEST_FILE}`) => trust('freeze', '--tests', tests, '--command', command);
const frozen = () => { project(); open(); ok(freeze()); writeFileSync(gateLog, ''); };
const implement = () => repo.write(FEATURE, 'module.exports = 1;\n');
const green = () => { frozen(); implement(); ok(trust('checks')); };
const gitDir = (dir = repo.dir) => execFileSync('git', ['rev-parse', '--absolute-git-dir'], { cwd: dir, encoding: 'utf8' }).trim();
const recordFile = () => join(gitDir(), 'harness-forge.json');
const record = () => JSON.parse(readFileSync(recordFile(), 'utf8'));
const unfrozen = () => JSON.parse(readFileSync(join(gitDir(), 'harness-unfrozen.json'), 'utf8'));
const inGate = (...args) => `require('child_process').execFileSync(process.execPath, ${JSON.stringify([join(BIN, 'trust.mjs'), ...args, '--dir', repo.dir])})`;
const ran = () => readFileSync(gateLog, 'utf8').split('\n').filter(Boolean);

function hook(script, input) {
  return spawnSync('bash', [join(BIN, script)], { cwd: newDir(), env: cli.env, encoding: 'utf8', input: typeof input === 'string' ? input : JSON.stringify(input) });
}
const stop = (extra = {}) => hook('stop-check.sh', { session_id: SESSION, stop_hook_active: false, background_tasks: [], ...extra });
const edit = (file, key = 'file_path') => hook('protect-tests.sh', { tool_input: { [key]: file } });
const lets = (result) => { assert.equal(result.status, 0, result.stderr); assert.equal(result.stdout, ''); };
const blocks = (result, pattern = /T-1/) => { assert.equal(result.status, 2, result.stdout + result.stderr); assert.match(result.stderr, pattern); };

test('freeze: records commit, command and blobs of the files of a folder', () => {
  project();
  open();
  ok(freeze('acceptance'));
  const { acceptance } = record();
  assert.equal(acceptance.commit, repo.sha());
  assert.equal(acceptance.command, `node ${TEST_FILE}`);
  assert.deepEqual(acceptance.files, { [TEST_FILE]: repo.git('hash-object', TEST_FILE) });
});

test('freeze: refuses without open, passing tests, missing commands, uncommitted or outside paths', () => {
  project();
  refused(freeze(), /open/i);
  open();
  refused(freeze(TEST_FILE, 'node -e 0'), /pass before the code exists/i);
  refused(freeze(TEST_FILE, 'surely-not-a-command-xyz'), /does not run|not found|cannot be run/i);
  refused(freeze(TEST_FILE, './gate.js'), /does not run|not found|cannot be run|permission/i);
  repo.write('acceptance/new.test.js', 'process.exit(1)\n');
  refused(freeze('acceptance/new.test.js'), /new\.test\.js/);
  refused(freeze('acceptance'), /acceptance/);
  rmSync(join(repo.dir, 'acceptance/new.test.js'));
  appendFileSync(join(repo.dir, TEST_FILE), '// changed\n');
  refused(freeze(), /feature\.test\.js/);
  repo.git('checkout', '--', TEST_FILE);
  const outside = join(newDir(), 'x.test.js');
  writeFileSync(outside, 'process.exit(1)\n');
  refused(freeze(outside), /x\.test\.js/);
  assert.equal(record().acceptance, null);
});

test('freeze: a second one is refused; unfreeze frees the file and clears green', () => {
  green();
  refused(freeze(), /unfreeze/);
  refused(trust('unfreeze'), /reason/);
  const { stdout } = ok(trust('unfreeze', '--reason', 'criterion 2 was wrong'));
  assert.match(trust('preflight').stdout, /say it in the PR: criterion 2 was wrong/);
  assert.match(stdout, /PR/);
  assert.match(stdout, /owner/i);
  assert.equal(record().acceptance, null);
  assert.equal(record().checks, null);
  assert.equal(unfrozen()[0].reason, 'criterion 2 was wrong');
  assert.equal(edit(join(repo.dir, TEST_FILE)).status, 0);
});

test('edit hook: blocks the frozen file by any path, and only it', () => {
  frozen();
  const link = join(newDir(), 'link');
  symlinkSync(repo.dir, link);
  const fileLink = join(newDir(), 'alias.js');
  symlinkSync(join(repo.dir, TEST_FILE), fileLink);
  for (const file of [join(repo.dir, TEST_FILE), join(link, TEST_FILE), fileLink]) {
    const result = edit(file);
    assert.equal(result.status, 2, `${file} ${result.stderr}`);
    assert.match(result.stderr, /frozen/i);
    assert.match(result.stderr, /unfreeze/);
  }
  assert.equal(edit(join(repo.dir, TEST_FILE), 'notebook_path').status, 2);
  for (const file of [join(repo.dir, FEATURE), join(repo.dir, 'acceptance/other.test.js'), join(repo.dir, 'new/folder/a.js')]) assert.equal(edit(file).status, 0, file);
  rmSync(join(repo.dir, 'acceptance'), { recursive: true });
  assert.equal(edit(join(repo.dir, TEST_FILE)).status, 2, 'the folder was deleted');
});

test('edit hook: each linked worktree has its own record', () => {
  project();
  const linked = join(newDir(), 'wt');
  repo.git('worktree', 'add', '-qb', 'other', linked);
  ok(cli.trust('open', '--dir', linked, '--run', 'T-2'));
  ok(cli.trust('freeze', '--dir', linked, '--tests', TEST_FILE, '--command', `node ${TEST_FILE}`));
  assert.ok(existsSync(join(gitDir(linked), 'harness-forge.json')));
  assert.equal(edit(join(linked, TEST_FILE)).status, 2);
  assert.equal(edit(join(repo.dir, TEST_FILE)).status, 0);
});

test('open: same run keeps the record, another is refused, no usable session id warns', () => {
  project();
  open('--manual', 'by hand');
  open();
  assert.equal(record().manual, 'by hand');
  assert.match(open('--manual', 'with a script').stdout, /updated|saved/i);
  assert.equal(record().manual, 'with a script');
  assert.equal(record().session, SESSION);
  refused(trust('open', '--run', 'T-2'), /T-1/);
  delete cli.env.CLAUDE_CODE_SESSION_ID;
  const result = ok(trust('open', '--run', 'T-1'));
  assert.match(result.stdout + result.stderr, /Stop hook/i);
  assert.equal(record().session, null);
  cli.env.CLAUDE_CODE_SESSION_ID = '../escape';
  ok(trust('open', '--run', 'T-1'));
  assert.equal(existsSync(join(cli.home, '.cache/devline-harness/escape.json')), false);
});

test('checks: needs an open run and either frozen tests or a manual way', () => {
  project();
  refused(trust('checks'), /open/i);
  open();
  refused(trust('checks'), /freeze|acceptance|manual/i);
  assert.ok(!record().checks);
});

test('checks: with --manual it records green, also with nothing to run', () => {
  project({ gates: false });
  open('--manual', 'the owner looks at it');
  ok(trust('checks'));
  assert.equal(record().checks.sha, repo.sha());
  assert.ok(record().checks.tree);
});

test('checks: green runs gates and acceptance and says if there are uncommitted changes', () => {
  frozen();
  implement();
  const { stdout } = ok(trust('checks'));
  assert.deepEqual(ran().map((line) => line.replace(/^work:/, '')).sort(), ['acceptance', 'lint', 'test', 'typecheck']);
  assert.match(stdout, /✓/);
  assert.match(stdout, /uncommitted/i);
  assert.equal(record().checks.sha, repo.sha());
  repo.commit('src/more.js');
  assert.ok(ok(trust('checks')).stdout.includes(`Checks green on ${repo.sha().slice(0, 7)}`));
});

test('checks: a frozen test changed, moved or deleted through the shell stops everything', () => {
  const changes = [
    () => appendFileSync(join(repo.dir, TEST_FILE), '// weaker\n'),
    () => renameSync(join(repo.dir, TEST_FILE), join(repo.dir, 'acceptance/moved.test.js')),
    () => rmSync(join(repo.dir, TEST_FILE), { force: true }),
  ];
  green();
  for (const change of changes) {
    writeFileSync(gateLog, '');
    change();
    const result = trust('checks');
    assert.equal(result.status, 2, result.stdout);
    assert.match(result.stdout + result.stderr, /feature\.test\.js/);
    assert.deepEqual(ran(), []);
    repo.git('checkout', '--', TEST_FILE);
  }
});

test('checks: a failing gate exits 2 with the tail of its output, and the others still run', () => {
  green();
  writeFileSync(gateLog, '');
  cli.env.FAIL = 'typecheck';
  const result = trust('checks');
  const output = result.stdout + result.stderr;
  assert.equal(result.status, 2, output);
  assert.match(output, /✗/);
  assert.match(output, /out-60\./);
  assert.doesNotMatch(output, /out-5\./);
  assert.equal(ran().length, 4);
  assert.equal(record().checks, null);
});

test('checks: any file that changes while they run, tracked or not, gives no green', () => {
  frozen();
  implement();
  repo.write('notes.txt', 'mine\n');
  const changes = { 'base.ts': "fs.appendFileSync('base.ts', 'x')", 'notes.txt': "fs.appendFileSync('notes.txt', 'x')", 'born.txt': "fs.writeFileSync('born.txt', 'x')", 'src/feature.js': "fs.rmSync('src/feature.js')" };
  for (const [file, change] of Object.entries(changes)) {
    implement();
    cli.env.MUTATE = `const fs = require('fs'); ${change}`;
    const result = trust('checks');
    const output = result.stdout + result.stderr;
    assert.equal(result.status, 2, output);
    assert.match(output, /changed while checks ran/i);
    assert.ok(output.includes(file), `${file} ${output}`);
    assert.ok(!record().checks);
  }
  implement();
  repo.write('.gitignore', 'out.log\n');
  cli.env.MUTATE = "require('fs').writeFileSync('out.log', 'x')";
  ok(trust('checks'));
});

test('checks: a command shared by a gate and the acceptance runs once', () => {
  repo.write(TEST_FILE, ACCEPTANCE);
  repo.commit('package.json', JSON.stringify({ scripts: { test: `node ${TEST_FILE}` } }));
  open();
  ok(freeze(TEST_FILE, 'npm run test'));
  implement();
  writeFileSync(gateLog, '');
  ok(trust('checks'));
  assert.deepEqual(ran(), ['acceptance']);
});

test('checks: only the stacks touched against the base run, all of them if there is no base', () => {
  repo.write('gate.js', GATE);
  for (const name of ['a', 'b']) repo.write(`${name}/package.json`, JSON.stringify({ name, scripts: scripts('../gate.js') }));
  repo.commit('stacks.txt');
  repo.git('checkout', '-qb', 'feat');
  open('--manual', 'by hand');
  const stacksRun = (...args) => {
    writeFileSync(gateLog, '');
    ok(trust('checks', ...args));
    return [...new Set(ran().map((line) => line.split(':')[0]))].sort();
  };
  repo.write('a/new.js', '1;\n');
  assert.deepEqual(stacksRun(), ['a'], 'untracked file');
  repo.commit('a/new.js', '2;\n');
  assert.deepEqual(stacksRun(), ['a'], 'committed file');
  assert.deepEqual(stacksRun('--base', 'no-such-ref'), ['a', 'b']);
  assert.deepEqual(stacksRun('--base', 'HEAD'), ['a', 'b'], 'nothing changed');
  repo.write('shared/x.js', '1;\n');
  assert.deepEqual(stacksRun(), ['a', 'b'], 'a file outside every stack');
  repo.write('package.json', JSON.stringify({ devDependencies: { prettier: '3' } }));
  assert.deepEqual(stacksRun(), ['a', 'b'], 'a stack in the root does not hide the others');
});

test('stop hook: nothing to say without a run or for a run just opened', () => {
  project();
  lets(stop());
  open();
  lets(stop());
});

test('stop hook: code without checks blocks and names what is missing and the ways out', () => {
  project();
  open('--manual', 'by hand');
  implement();
  const result = stop();
  blocks(result);
  for (const pattern of [/never/i, /devline trust checks/, /pause/, /--abandon/]) assert.match(result.stderr, pattern);
  lets(stop({ session_id: 'another-session' }));
});

test('stop hook: frozen tests with no code yet do block', () => {
  frozen();
  blocks(stop());
});

test('stop hook: a commit after green does not invalidate it, one more change does', () => {
  green();
  lets(stop());
  repo.git('add', '-A');
  repo.git('commit', '-qm', 'feature');
  lets(stop());
  repo.write('src/untracked.js', '1;\n');
  blocks(stop(), /changed/i);
  rmSync(join(repo.dir, 'src/untracked.js'));
  lets(stop());
  repo.write(FEATURE, 'module.exports = 2;\n');
  blocks(stop(), /changed/i);
});

test('snapshot: sees a change that keeps the size and the date of the file', () => {
  const file = join(repo.dir, 'same-size.js');
  const index = join(gitDir(), 'index');
  const past = new Date('2026-01-01T00:00:00Z');
  const save = (text) => { writeFileSync(file, text); utimesSync(file, past, past); };
  // As if everything happened within the second git records: only the date of the index tells that the file may have changed.
  repo.git('config', 'core.trustctime', 'false');
  save('module.exports = 1;\n');
  repo.git('add', '-A');
  utimesSync(index, past, past);
  const before = snapshot(repo.dir);
  save('module.exports = 2;\n');
  assert.deepEqual(changedSince(repo.dir, before), ['same-size.js']);
});

test('stop hook: a frozen test changed after green blocks and is named', () => {
  green();
  appendFileSync(join(repo.dir, TEST_FILE), '// weaker\n');
  blocks(stop(), /feature\.test\.js/);
});

test('stop hook: running agents let it stop silently, shells alone with a warning that is no block', () => {
  frozen();
  const command = `npm run dev ${'x'.repeat(100)}`;
  const shell = { id: '1', type: 'shell', status: 'running', command };
  const agent = { id: '2', type: 'subagent', status: 'running' };
  lets(stop({ background_tasks: [agent] }));
  lets(stop({ background_tasks: [shell, agent] }));
  lets(stop({ background_tasks: [{ id: '3', type: 'subagent' }] }));
  const warned = stop({ background_tasks: [shell] });
  assert.equal(warned.status, 0, warned.stderr);
  const { systemMessage } = JSON.parse(warned.stdout);
  assert.match(systemMessage, /NOT checked/);
  assert.match(systemMessage, /T-1/);
  assert.ok(systemMessage.includes(command.slice(0, 80)));
  assert.ok(!systemMessage.includes(command.slice(0, 81)));
  assert.equal(record().blocks, 0);
  blocks(stop({ background_tasks: [{ ...shell, status: 'completed' }] }));
  implement();
  ok(trust('checks'));
  lets(stop({ background_tasks: [shell] }));
});

test('stop hook: paused lets it stop until the code changes', () => {
  frozen();
  refused(trust('pause'), /reason/);
  ok(trust('pause', '--reason', 'which currency'));
  lets(stop());
  implement();
  blocks(stop());
});

test('stop hook: after three blocks it lets it stop and warns; the count restarts', () => {
  frozen();
  blocks(stop());
  blocks(stop({ stop_hook_active: true }));
  blocks(stop({ stop_hook_active: true }));
  const fourth = stop({ stop_hook_active: true });
  assert.equal(fourth.status, 0, fourth.stderr);
  const { systemMessage } = JSON.parse(fourth.stdout);
  assert.match(systemMessage, /T-1/);
  assert.match(systemMessage, /not\b.*checked/i);
  blocks(stop());
});

test('stop hook: its own errors never block', () => {
  frozen();
  lets(stop({ session_id: `../sessions/${SESSION}` }));
  assert.equal(hook('stop-check.sh', 'not json').status, 0);
  writeFileSync(recordFile(), '{');
  const broken = stop();
  assert.equal(broken.status, 0, broken.stderr);
  assert.equal(broken.stderr.trim().split('\n').length, 1, broken.stderr);
});

test('close: needs green and intact tests, then forgets the run', () => {
  frozen();
  assert.equal(trust('close').status, 2);
  implement();
  ok(trust('checks'));
  appendFileSync(join(repo.dir, TEST_FILE), '// weaker\n');
  assert.equal(trust('close').status, 2);
  repo.git('checkout', '--', TEST_FILE);
  ok(trust('close'));
  assert.equal(existsSync(recordFile()), false);
  const session = join(cli.home, '.cache/devline-harness/sessions', `${SESSION}.json`);
  if (existsSync(session)) assert.deepEqual(JSON.parse(readFileSync(session, 'utf8')).dirs, []);
  lets(stop());
});

test('close --abandon: deletes without conditions and prints the reason', () => {
  frozen();
  const { stdout } = ok(trust('close', '--abandon', 'the ticket was cancelled'));
  assert.match(stdout, /the ticket was cancelled/);
  assert.equal(existsSync(recordFile()), false);
  lets(stop());
});

test('preflight: warns and exits 2 when a frozen test changed', () => {
  green();
  assert.doesNotMatch(ok(trust('preflight')).stdout, /⚠.*feature\.test\.js/);
  appendFileSync(join(repo.dir, TEST_FILE), '// weaker\n');
  const result = trust('preflight');
  assert.equal(result.status, 2, result.stdout);
  assert.match(result.stdout, /⚠.*feature\.test\.js/);
});

test('resume: the run moves to the new session, with or without a saved state', () => {
  repo.write('.harness-out/forge-T-1.json', JSON.stringify({ phase: 'build', blocks: [] }));
  frozen();
  cli.env.CLAUDE_CODE_SESSION_ID = 'session-2';
  lets(stop({ session_id: 'session-2' }));
  ok(trust('resume', '--run', 'T-1'));
  blocks(stop({ session_id: 'session-2' }));
  lets(stop());
  rmSync(join(repo.dir, '.harness-out'), { recursive: true });
  cli.env.CLAUDE_CODE_SESSION_ID = 'session-3';
  ok(trust('resume', '--run', 'T-1'));
  assert.equal(record().session, 'session-3');
  blocks(stop({ session_id: 'session-3' }));
});

test('stop hook: a folder reused by another session does not block the first one', () => {
  project();
  open('--manual', 'x');
  cli.env.CLAUDE_CODE_SESSION_ID = 'session-2';
  ok(trust('resume', '--run', 'T-1'));
  ok(trust('close', '--abandon', 'done elsewhere'));
  ok(trust('open', '--run', 'T-2', '--manual', 'x'));
  implement();
  blocks(stop({ session_id: 'session-2' }), /T-2/);
  lets(stop());
});

test('freeze: names with spaces and accents are frozen and watched', () => {
  const odd = 'acceptance/año uno.test.js';
  repo.write(odd, 'process.exit(1)\n');
  project();
  open();
  ok(freeze('acceptance', 'node -e "process.exit(1)"'));
  assert.deepEqual(Object.keys(record().acceptance.files).sort(), [odd, TEST_FILE].sort());
  assert.equal(edit(join(repo.dir, odd)).status, 2);
  appendFileSync(join(repo.dir, odd), '// weaker\n');
  blocks(stop(), /año uno\.test\.js/);
});

test('stop hook: every run of the session is watched and named', () => {
  frozen();
  const linked = join(newDir(), 'wt');
  repo.git('worktree', 'add', '-qb', 'other', linked);
  ok(cli.trust('open', '--dir', linked, '--run', 'T-2', '--manual', 'by hand'));
  writeFileSync(join(linked, 'new.js'), '1;\n');
  const result = stop();
  blocks(result);
  assert.match(result.stderr, /T-2/);
});

test('stop hook: with a broken policy it says so and does not block', () => {
  frozen();
  writeFileSync(join(cli.home, '.local', 'share', 'devline-harness', 'policy.json'), '{');
  const result = stop();
  assert.equal(result.status, 0);
  assert.match(result.stderr, /stop-check: broken policy/);
});

test('without an open run, checks and pause say how to start one', () => {
  project();
  for (const args of [['checks'], ['pause', '--reason', 'x']]) refused(trust(...args), /open --run <run>.*--manual/);
});

test('open: hides .harness-out, so saving the state keeps the green', () => {
  project();
  open('--manual', 'x');
  repo.write('.harness-out/forge-T-1.json', '{"phase":"approved"}');
  assert.doesNotMatch(repo.git('status', '--porcelain'), /harness-out/);
  lets(stop());
  implement();
  ok(trust('checks'));
  repo.write('.harness-out/forge-T-1.json', '{"phase":"check"}');
  lets(stop());
  ok(trust('close'));
});

test('a test weakened in HEAD with the folder restored is still caught', () => {
  green();
  repo.write(TEST_FILE, '// weaker\n');
  repo.git('add', '-A');
  repo.git('commit', '-qm', 'weaker');
  repo.write(TEST_FILE, ACCEPTANCE);
  for (const command of ['checks', 'close', 'preflight']) {
    const result = trust(command);
    assert.equal(result.status, 2, `${command} ${result.stdout}`);
    assert.match(result.stdout + result.stderr, /feature\.test\.js/);
  }
  blocks(stop(), /feature\.test\.js/);
});

test('frozen files: line-ending filters of git cause no false alarm', () => {
  frozen();
  repo.git('config', 'core.autocrlf', 'true');
  repo.write(TEST_FILE, ACCEPTANCE.replaceAll('\n', '\r\n'));
  implement();
  ok(trust('checks'));
  ok(trust('close'));
});

for (const value of ['true', 'input']) {
  test(`freeze: a test stored with CRLF is accepted with core.autocrlf=${value}`, () => {
    project();
    repo.git('config', 'core.autocrlf', 'false');
    repo.commit('acceptance/crlf.test.js', "require('../src/feature.js')\r\n");
    repo.git('config', 'core.autocrlf', value);
    open();
    ok(freeze('acceptance/crlf.test.js', 'node acceptance/crlf.test.js'));
  });
}

test('freeze: a test that changes while its command runs is refused', () => {
  project();
  open();
  refused(freeze(TEST_FILE, `echo weaker >> ${TEST_FILE}; exit 1`), /feature\.test\.js|changed/i);
  assert.equal(record().acceptance, null);
});

test('checks: a run closed or unfrozen while they run is not written back', () => {
  frozen();
  implement();
  cli.env.MUTATE = inGate('unfreeze', '--reason', 'wrong criterion');
  refused(trust('checks'), /acceptance|frozen|changed/i);
  assert.equal(record().acceptance, null);
  assert.ok(!record().checks);
  ok(freeze(TEST_FILE, 'exit 1'));
  cli.env.MUTATE = inGate('close', '--abandon', 'dropped');
  refused(trust('checks'), /closed while/i);
  assert.equal(existsSync(recordFile()), false);
});

test('unfreezing and abandoning leave a trace that preflight prints on that branch only', () => {
  project();
  open('--manual', 'x');
  ok(trust('close', '--abandon', 'nothing was frozen'));
  assert.equal(existsSync(join(gitDir(), 'harness-unfrozen.json')), false);
  open();
  ok(freeze());
  ok(trust('unfreeze', '--reason', 'criterion 2 was wrong'));
  ok(freeze());
  ok(trust('close', '--abandon', 'started over'));
  open('--manual', 'x');
  assert.deepEqual(unfrozen().map(({ branch, run, reason }) => [branch, run, reason]), [['feat', 'T-1', 'criterion 2 was wrong'], ['feat', 'T-1', 'started over']]);
  const { stdout } = trust('preflight');
  assert.match(stdout, /⚠ The acceptance tests were unfrozen \(run T-1, \d{4}-\d\d-\d\d\).*criterion 2 was wrong/);
  assert.match(stdout, /⚠ A run with frozen acceptance tests was abandoned.*started over/);
  repo.git('checkout', '-qb', 'other');
  assert.doesNotMatch(trust('preflight').stdout, /criterion 2|started over/);
});

test('a green clears the pause and the count of blocks', () => {
  frozen();
  blocks(stop());
  ok(trust('pause', '--reason', 'which currency'));
  implement();
  blocks(stop({ stop_hook_active: true }));
  ok(trust('checks'));
  assert.equal(record().pause, null);
  assert.equal(record().blocks, 0);
});

test('stop hook: the deleted folder of a run does not hide the others', () => {
  project();
  const linked = join(newDir(), 'wt');
  repo.git('worktree', 'add', '-qb', 'gone', linked);
  ok(cli.trust('open', '--dir', linked, '--run', 'T-2', '--manual', 'x'));
  open('--manual', 'x');
  rmSync(linked, { recursive: true });
  lets(stop());
  implement();
  blocks(stop());
});

test('open: warns while the Stop hook is not registered', () => {
  project();
  const warning = /Stop hook is not registered/;
  const config = newDir();
  cli.env.CLAUDE_CONFIG_DIR = config;
  const opened = () => ok(trust('open', '--run', 'T-1', '--manual', 'x'));
  const says = () => { const { stdout, stderr } = opened(); return stdout + stderr; };
  const first = says();
  assert.match(first, warning);
  assert.ok(first.includes(join(config, 'settings.json')), first);
  writeFileSync(join(config, 'settings.json'), '{ broken');
  assert.match(says(), warning);
  writeFileSync(join(config, 'settings.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'bash ~/.claude/harness/bin/stop-check.sh' }] }] } }));
  assert.doesNotMatch(says(), warning);
  assert.doesNotMatch(says(), /runs twice/);
  cli.env.DEVLINE_PLUGIN = '1';
  assert.match(says(), /runs twice.*migrating\.md/);
  writeFileSync(join(config, 'settings.json'), '{}');
  assert.doesNotMatch(says(), /⚠ .*settings\.json/);
});
