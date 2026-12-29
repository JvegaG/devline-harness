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
  return (...args) => spawnSync(process.execPath, [join(HOME, '.claude', 'harness', 'bin', 'trust.mjs'), ...args], { cwd, env, encoding: 'utf8' });
}

test("evals: the test repo of each case is set up with today's harness", () => {
  assert.ok(cases.length >= 5);
  for (const name of cases) assert.equal(mount(name)('report').status, 0, name);
});

test('evals: the fixture does not touch a HOME that already has the harness', () => {
  const HOME = newDir();
  mkdirSync(join(HOME, '.claude', 'harness'), { recursive: true });
  const { status, stderr } = spawnSync('bash', [join(EVALS, cases[0], 'fixture.sh')], { cwd: newDir(), env: { ...process.env, HOME }, encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, /temporary HOME/);
  assert.deepEqual(readdirSync(join(HOME, '.claude', 'harness')), []);
});

test('evals: when resuming, what GPT delivered is not relaunched', () => {
  const { stdout } = mount('forge-resume')('resume', '--run', 'forge-shop-7', '--dir', '.');
  assert.match(stdout, /Delivered and confirmed[^\n]*: cart-tests/);
  assert.match(stdout, /To relaunch: docs-coupon\n/);
});

test('evals: every pattern of a grader is a valid regular expression', () => {
  const graders = cases.flatMap((name) => readdirSync(join(EVALS, name, 'graders')).map((file) => join(EVALS, name, 'graders', file)));
  const patterns = graders.flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/^(?:input_match|pattern): '(.*)'$/gm)].map(([, pattern]) => ({ file, pattern: pattern.replaceAll("''", "'") })));
  assert.ok(patterns.length > 10);
  for (const { file, pattern } of patterns) assert.doesNotThrow(() => new RegExp(pattern), file);
});
