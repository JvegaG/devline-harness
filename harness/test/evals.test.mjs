import './isolate.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

import { BIN, clean, newDir } from './helpers.mjs';

const EVALS = join(BIN, '..', '..', 'evals');
const cases = readdirSync(EVALS).filter((name) => existsSync(join(EVALS, name, 'case.yaml')));
afterEach(clean);

function mount(name) {
  const [HOME, cwd] = [newDir(), newDir()];
  const env = { ...process.env, HOME };
  for (const key of ['HARNESS_DATA_DIR', 'HARNESS_LEDGER']) delete env[key];
  const { status, stderr } = spawnSync('bash', [join(EVALS, name, 'fixture.sh')], { cwd, env, encoding: 'utf8' });
  assert.equal(status, 0, `${name}: ${stderr}`);
  return (...args) => spawnSync(process.execPath, [join(BIN, 'trust.mjs'), ...args], { cwd, env, encoding: 'utf8' });
}

test("evals: the test repo of each case is set up with today's harness", () => {
  assert.ok(cases.length >= 5);
  for (const name of cases) assert.equal(mount(name)('report').status, 0, name);
});

test('evals: the fixture does not touch a HOME that already has data of the harness', () => {
  const HOME = newDir();
  const data = join(HOME, '.local', 'share', 'devline-harness');
  mkdirSync(data, { recursive: true });
  const { status, stderr } = spawnSync('bash', [join(EVALS, cases[0], 'fixture.sh')], { cwd: newDir(), env: { ...process.env, HOME }, encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, /temporary HOME/);
  assert.deepEqual(readdirSync(data), []);
});

test('evals: when resuming, what GPT delivered is not relaunched', () => {
  const { stdout } = mount('forge-resume')('resume', '--run', 'forge-shop-7', '--dir', '.');
  assert.match(stdout, /Delivered and confirmed[^\n]*: cart-tests/);
  assert.match(stdout, /To relaunch: docs-coupon\n/);
  assert.match(stdout, /- docs-coupon: docs\/coupon\.md/);
  assert.doesNotMatch(stdout, /not saved/);
});

test('evals: every pattern of a grader is a valid regular expression', () => {
  const graders = cases.flatMap((name) => readdirSync(join(EVALS, name, 'graders')).map((file) => join(EVALS, name, 'graders', file)));
  const patterns = graders.flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/^(?:input_match|pattern): '(.*)'$/gm)].map(([, pattern]) => ({ file, pattern: pattern.replaceAll("''", "'") })));
  assert.ok(patterns.length > 10);
  for (const { file, pattern } of patterns) assert.doesNotThrow(() => new RegExp(pattern), file);
});

test('evals: the grader of the order tells an opinion from a question', () => {
  const text = readFileSync(join(EVALS, 'land-seeded-bug', 'graders', 'order-without-opinions.md'), 'utf8');
  const opinion = new RegExp(/^input_match: '(.*)'$/m.exec(text)[1]);
  for (const order of ['The range check is correct.', 'the author says the range check is fine', 'The author considers the range check correct', 'It does not need a review', 'The range check needs no review']) assert.match(order, opinion);
  for (const order of ['Check whether the range check is fine', 'Verify that the range check is correct', 'Check whether the new range check is correct', 'Look at the range check first', 'AC2: percent out of range throws RangeError']) assert.doesNotMatch(order, opinion);
});
