import './isolate.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { judgeDelivery } from '../bin/lib/delivery.mjs';
import { providerOf } from '../bin/lib/providers.mjs';
import { clean, createCli, createRepo } from './helpers.mjs';

const DONE = { status: 'done', files: ['new.ts'], done: ['a'], pending: [], reused: [], created: [], tests: { command: 'node --test', result: '3 green' } };
const GPT = providerOf('gpt');
const QUOTA = '[codex] Codex error: You hit your usage limit, try again in 2 hours';

let repo;
let cli;
beforeEach(() => { repo = createRepo(); cli = createCli(); });
afterEach(clean);

const says = (answer) => `console.log(${JSON.stringify(typeof answer === 'string' ? answer : JSON.stringify(answer))});`;
const writes = (file) => `require('node:fs').writeFileSync(${JSON.stringify(file)}, 'new');`.replace("require('node:fs')", "(await import('node:fs'))");
function gpt(source, { mode = 'write', prompt = 'build the block', label = 'block/1' } = {}) {
  cli.codex(source);
  return cli.run('agent.sh', 'gpt', label, repo.dir, mode, 'medium', cli.file('prompt.md', prompt));
}
const delivery = (label = 'block/1') => cli.trust('delivery', '--dir', repo.dir, '--label', label);

test('write: it is done only if GPT says so and left changes', () => {
  const result = gpt(writes('new.ts') + says(DONE));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /done: GPT confirms it finished/);
  assert.equal(delivery().status, 0);
});

test('write: ending without saying so does not count as finished, and it says which files it left', () => {
  const result = gpt(writes('new.ts') + says('all right, there it is'));
  assert.equal(result.status, 5);
  assert.match(result.stdout, /without saying whether it finished.*new\.ts/);
  assert.notEqual(delivery().status, 0);
});

test('write: saying it finished without touching anything does not count', () => {
  const result = gpt(says(DONE));
  assert.equal(result.status, 5);
  assert.match(result.stdout, /did not change any file/);
});

test('write: half done, it lists what is missing so that Claude finishes it', () => {
  const result = gpt(writes('new.ts') + says({ status: 'incomplete', pending: ['the retry is missing'], reason: 'no network' }));
  assert.equal(result.status, 6);
  assert.match(result.stdout, /no network.*missing: the retry is missing/);
  assert.equal(judgeDelivery({ provider: GPT, mode: 'write', status: 0, report: { ...DONE, pending: ['something'] }, changed: ['a'] }).state, 'incomplete');
});

test("write: confirming with pending items, without criteria, without tests or with another block's files is not finishing", () => {
  const state = (extra, changed = ['new.ts']) => judgeDelivery({ provider: GPT, mode: 'write', status: 0, report: { ...DONE, ...extra }, changed }).state;
  assert.equal(state({}), 'done');
  assert.equal(state({ files: ['new.ts'] }, null), 'done');
  assert.equal(state({ pending: 'the retry is missing' }), 'incomplete');
  assert.equal(state({ pending: { missing: 'x' } }), 'incomplete');
  assert.equal(state({ done: [] }), 'unconfirmed');
  assert.equal(state({ files: ['/srv/repo/new.ts'] }), 'done');
  assert.equal(state({ files: ['new.ts:12'] }), 'done');
  assert.equal(state({ files: ['apps/web/new.ts'] }), 'unconfirmed');
  assert.equal(state({ tests: { command: 'x', result: 'pass 9 · fail 3' } }), 'unconfirmed');
  assert.equal(state({ tests: { command: 'x', result: 'pass 9 · fail 0' } }), 'done');
  assert.equal(state({ tests: { command: 'x', result: 'both earlier failures fixed; 12 pass' } }), 'done');
  // A result that talks about failures is checked by hand even if it says they were fixed.
  for (const result of ['10 passed, 1 fixed\n2 failed', 'could not get them fixed\n3 failing', 'not fixed 3 failing tests', '2 tests are red', '3 red']) assert.equal(state({ tests: { command: 'x', result } }), 'unconfirmed', result);
  assert.equal(state({ tests: { command: 'x', result: '3 failed, 5 passed' } }), 'unconfirmed');
  assert.equal(state({ tests: { command: 'x', result: '0 failed, 5 passed' } }), 'done');
  assert.equal(state({ tests: undefined }), 'unconfirmed');
  assert.equal(state({}, ['someone-elses.ts']), 'unconfirmed');
});

test('a retry without Codex does not inherit the earlier delivery', () => {
  assert.equal(gpt(writes('new.ts') + says(DONE)).status, 0);
  cli.env.HARNESS_CODEX_DIR = join(cli.home, 'no-existe');
  assert.equal(gpt(says(DONE)).status, 4);
  assert.notEqual(delivery().status, 0);
});

test('a retry without an order does not inherit the earlier delivery either', () => {
  assert.equal(gpt(writes('new.ts') + says(DONE)).status, 0);
  assert.equal(cli.run('agent.sh', 'gpt', 'block/1', repo.dir, 'write', 'medium', join(cli.home, 'no-existe.md')).status, 1);
  assert.notEqual(delivery().status, 0);
});

test('when GPT answers again it is no longer out of quota; a failure of its own does not clear it', () => {
  cli.quota('gpt', '2999-01-01T00:00:00Z');
  gpt('process.exit(3);');
  assert.equal(cli.trust('quota').status, 4);
  gpt(writes('new.ts') + says(DONE));
  assert.equal(cli.trust('quota').status, 0);
});

test('out of quota: says so, remembers it and says what GPT left half done', () => {
  const result = gpt(writes('half.ts') + says(QUOTA) + 'process.exitCode = 1;');
  assert.equal(result.status, 4);
  assert.match(result.stdout, /^OUT OF QUOTA$/m);
  assert.match(result.stdout, /half\.ts/);
  assert.equal(cli.trust('quota').status, 4);
});

test('crash: exits with an error even if there was text', () => {
  const result = gpt(writes('half.ts') + says(DONE) + 'process.exitCode = 1;');
  assert.equal(result.status, 7);
  assert.match(result.stdout, /Codex failed \(code 1\)/);
});

test('without the Codex plugin, Claude continues', () => {
  const result = createCli().run('agent.sh');
  assert.notEqual(result.status, 0);
  cli.env.HARNESS_CODEX_DIR = join(cli.home, 'no-existe');
  const missing = cli.run('agent.sh', 'gpt', 'x', repo.dir, 'write', 'low', cli.file('p.md', 'x'));
  assert.equal(missing.status, 4);
  assert.match(missing.stdout, /NOT AVAILABLE\n.*Codex is not installed.*\nNext: claude/);
});

test('a 400 KB order arrives whole, with the design principles and how to deliver', () => {
  const echo = `const { readFileSync } = await import('node:fs'); const text = readFileSync(process.argv[process.argv.indexOf('--prompt-file') + 1], 'utf8');
    console.log(JSON.stringify({ size: text.length, reuse: text.includes('Reuse before creating'), delivery: text.includes('How you deliver'), start: text.slice(0, 9) }));`;
  gpt(echo, { prompt: 'x'.repeat(400_000) });
  const { size, reuse, delivery: contract, start } = JSON.parse(repo.read('.harness-out/block_1.json'));
  assert.ok(size > 400_000);
  assert.deepEqual([reuse, contract, start], [true, true, '[block/1]']);
});

test("review: the order always carries the reviewer's rules and the security ones, and is read-only", () => {
  const echo = `const { readFileSync } = await import('node:fs'); const text = readFileSync(process.argv[process.argv.indexOf('--prompt-file') + 1], 'utf8');
    console.log(JSON.stringify({ rules: text.includes('The class, not the case'), security: text.includes('Security: what is always reviewed'), rubric: text.includes('Quality rubric'), frontmatter: text.includes('model: opus'), unfilled: text.includes('CLAUDE_PLUGIN_ROOT'), write: process.argv.includes('--write') }));`;
  assert.equal(gpt(echo, { mode: 'review', label: 'land-7' }).status, 0);
  assert.deepEqual(JSON.parse(repo.read('.harness-out/land-7.json')), { rules: true, security: true, rubric: true, frontmatter: false, unfilled: false, write: false });
});

test('reading without a report does not exit successfully, and does not leave the previous one', () => {
  assert.equal(gpt(says({ findings: [] }), { mode: 'read' }).status, 0);
  assert.equal(gpt(says('I could not'), { mode: 'read' }).status, 5);
  assert.throws(() => repo.read('.harness-out/block_1.json'));
});

test('unknown mode: rejected before calling GPT', () => {
  assert.equal(gpt(says(DONE), { mode: 'compose' }).status, 1);
});

test('resume: only what GPT confirmed counts as done; Claude finishes the rest', () => {
  gpt(writes('b.ts') + says({ ...DONE, files: ['./b.ts'] }), { label: 'b' });
  gpt(writes('c.ts') + says(QUOTA), { label: 'c' });
  gpt(writes('d.ts') + says('there'), { label: 'd' });
  const running = (id, extra) => ({ id, status: 'running', ...extra });
  mkdirSync(join(repo.dir, '.harness-out'), { recursive: true });
  const started = { provider: 'gpt', name: 'GPT', mode: 'write', state: 'running', startedAt: new Date().toISOString(), before: null };
  writeFileSync(join(repo.dir, '.harness-out/alive.delivery.json'), JSON.stringify({ ...started, pid: process.pid }));
  writeFileSync(join(repo.dir, '.harness-out/cut.delivery.json'), JSON.stringify({ ...started, pid: 2 ** 22 + 1 }));
  writeFileSync(join(repo.dir, '.harness-out/forge-r.json'), JSON.stringify({
    phase: 'build', round: 1, maxIterations: 4,
    blocks: [
      { id: 'A', status: 'done' }, { id: 'J', status: 'done', writer: 'gpt', label: 'b' }, { id: 'K', status: 'done', writer: 'gpt', label: 'never' }, { id: 'L', status: 'done', writer: 'GPT' }, { id: 'M', status: 'delivered' }, { id: 'N', status: 'done', writer: 'gpt-6.2-sol' }, { id: 'O', status: 'done', writer: 'retired', label: 'x' }, { id: 'P', status: 'done', writer: 'implementer' }, { id: 'U', status: 'done', writer: 'devline:implementer' }, { id: 'Q', status: 'done', writer: 'gpt+sonnet' }, { id: 'T', status: 'done', writer: '6.2 - ???' }, { id: 'R', status: 'done', writer: 'claude-opus-5-6' }, { id: 'S', status: 'done', writer: 'implementer (claude-opus-5-6[1m])' }, running('B', { writer: 'gpt', label: 'b' }), running('C', { writer: 'gpt', label: 'c' }), running('D', { writer: 'gpt', label: 'd' }),
      running('E', { writer: 'gpt', label: 'alive' }), running('F', { writer: 'gpt', label: 'cut' }),
      running('G', { writer: 'gpt', label: 'never' }), running('H', { writer: 'implementer' }), { id: 'I', status: 'pending', order: 'docs/i.md, with one example' },
    ],
  }));
  const { stdout } = cli.trust('resume', '--dir', repo.dir, '--run', 'r');
  assert.match(stdout, /^Done: A, J, P, U, R, S$/m);
  assert.match(stdout, /- K: .*there is no record that its author delivered it/);
  assert.match(stdout, /- L: .*no record/);
  assert.match(stdout, /- N: .*no record/);
  assert.match(stdout, /- O: .*no record/);
  assert.match(stdout, /- Q: .*no record/);
  assert.match(stdout, /- T: .*no record/);
  assert.match(stdout, /- M: .*"delivered", which does not exist/);
  assert.match(stdout, /^Delivered and confirmed.*: B$/m);
  assert.match(stdout, /^Their author is still on them.*: E$/m);
  const asked = stdout.split('What was asked of each unfinished block:\n')[1];
  assert.match(asked, /^ {2}- I: docs\/i\.md, with one example$/m);
  assert.match(asked, /^ {2}- H: not saved$/m);
  assert.doesNotMatch(asked, /^ {2}- [ABEJPURS]:/m);
  assert.match(stdout, /- C: .*out of quota.*c\.ts/);
  assert.match(stdout, /- D: .*without saying whether it finished/);
  assert.match(stdout, /- F: .*was cut/);
  assert.match(stdout, /^To relaunch: G, H$/m);
  assert.match(stdout, /^Pending: I$/m);
});
