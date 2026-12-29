import './isolate.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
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

test('evals: el repo de prueba de cada caso se monta con el harness de hoy', () => {
  assert.ok(cases.length >= 5);
  for (const name of cases) assert.equal(mount(name)('report').status, 0, name);
});

test('evals: el fixture no toca un HOME que ya tiene el harness', () => {
  const HOME = newDir();
  mkdirSync(join(HOME, '.claude', 'harness'), { recursive: true });
  const { status, stderr } = spawnSync('bash', [join(EVALS, cases[0], 'fixture.sh')], { cwd: newDir(), env: { ...process.env, HOME }, encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, /HOME temporal/);
  assert.deepEqual(readdirSync(join(HOME, '.claude', 'harness')), []);
});

test('evals: al reanudar, lo que GPT entregó no se relanza', () => {
  const { stdout } = mount('forge-resume')('resume', '--run', 'forge-tienda-7', '--dir', '.');
  assert.match(stdout, /GPT confirma que los terminó[^\n]*: cart-tests/);
  assert.match(stdout, /A relanzar: docs-cupon\n/);
});
