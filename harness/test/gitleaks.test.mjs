import './isolate.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { runCommand } from '../bin/lib/exec.mjs';
import { gitleaksFindings } from '../bin/lib/gitleaks.mjs';
import { BIN, clean, createRepo } from './helpers.mjs';

const skip = spawnSync('gitleaks', ['version']).error ? 'gitleaks no está instalado' : false;
after(clean);

/** Un token que no está en ninguna de las dos ramas: se escribió al resolver el conflicto. */
function repoWithSecretInMerge({ also } = {}) {
  const repo = createRepo();
  const commit = (text) => { writeFileSync(join(repo.dir, 'a.txt'), text); repo.git('add', '-A'); repo.git('commit', '-qm', 'x'); };
  commit('base\n');
  repo.git('checkout', '-qb', 'feat/a');
  commit('rama\n');
  repo.git('checkout', '-q', 'main');
  commit('principal\n');
  repo.git('checkout', '-q', 'feat/a');
  spawnSync('git', ['merge', 'main'], { cwd: repo.dir });
  if (also) repo.write(also, 'inocuo\n');
  commit(`token = "${['ghp', 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5'].join('_')}"\n`);
  assert.equal(repo.git('rev-list', '--merges', '--count', 'HEAD').toString().trim(), '1');
  return repo.dir;
}

test('secretos: la orden del CI ve el que se metió al resolver un merge', { skip }, () => {
  const workflow = readFileSync(join(BIN, '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');
  const command = /run: (gitleaks git .*)/.exec(workflow)[1];
  assert.equal(spawnSync('bash', ['-c', command], { cwd: repoWithSecretInMerge() }).status, 1);
});

test('secretos: gitleaks desde preflight también lo ve', { skip }, () => {
  const dir = repoWithSecretInMerge();
  mkdirSync(join(dir, 'b'));
  writeFileSync(join(dir, 'b', 'c.txt'), readFileSync(join(dir, 'a.txt')));
  spawnSync('sh', ['-c', 'git add -A && git commit -qm x'], { cwd: dir });
  const found = gitleaksFindings({ dir, base: 'main', exec: runCommand });
  assert.deepEqual(found.map(({ file, line }) => `${file}:${line}`).sort(), ['a.txt:1', 'b/c.txt:1']);
});

test('secretos: en un merge sin conflicto, una carpeta que se llama b/ sigue en la ruta', { skip }, () => {
  const repo = createRepo();
  repo.git('checkout', '-qb', 'feat/a');
  repo.commit('a.txt');
  repo.git('checkout', '-q', 'main');
  repo.commit('c.txt');
  repo.git('checkout', '-q', 'feat/a');
  repo.git('merge', '-q', '--no-commit', 'main');
  repo.commit('b/z.txt', `token = "${['ghp', 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5'].join('_')}"\n`);
  assert.equal(repo.git('rev-list', '--merges', '--count', 'HEAD'), '1');
  assert.deepEqual(gitleaksFindings({ dir: repo.dir, base: 'main', exec: runCommand }).map(({ file }) => file), ['b/z.txt']);
});

test('secretos: con un conflicto en `a.txt` y otro archivo en `b/a.txt`, se dicen los dos', { skip }, () => {
  const dir = repoWithSecretInMerge({ also: 'b/a.txt' });
  assert.deepEqual(gitleaksFindings({ dir, base: 'main', exec: runCommand }).map(({ file }) => file).sort(), ['a.txt', 'b/a.txt']);
});
