import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { spawnSync } from 'node:child_process';

import { BIN, clean, createCli, createRepo, newDir } from './helpers.mjs';

let repo;
let cli;
beforeEach(() => { repo = createRepo({ name: 'nombre-en-github' }); cli = createCli(); });
afterEach(clean);

const profile = (dir = repo.dir) => JSON.parse(cli.run('profile.mjs', dir, '--json').stdout);

test('perfil: el repo se llama como en GitHub, desde su carpeta y desde un worktree', () => {
  const worktree = join(newDir(), 'otra-carpeta');
  repo.git('worktree', 'add', '-q', '--detach', worktree);
  assert.equal(profile().repo, 'nombre-en-github');
  assert.equal(profile(worktree).repo, 'nombre-en-github');
  repo.git('remote', 'remove', 'origin');
  assert.equal(profile(worktree).repo, 'trabajo');
});

test('perfil: lo escrito en el repo gana a lo detectado, y un stack corrige el suyo sin duplicarlo', () => {
  repo.write('package.json', JSON.stringify({ scripts: { test: 'jest' } }));
  repo.write('.harness.json', JSON.stringify({ alwaysHumanRepo: true, stacks: [{ dir: '.', gates: { test: 'npm run rapido' } }, { dir: 'otro', lang: 'zig', gates: { test: 'zig test' } }] }));
  const { stacks, alwaysHumanRepo } = profile();
  assert.equal(alwaysHumanRepo, true);
  assert.deepEqual(stacks.map((s) => [s.dir, s.gates.test]), [['.', 'npm run rapido'], ['otro', 'zig test']]);
  assert.equal(stacks[0].gates.install, 'npm ci');
  assert.equal(cli.run('profile.mjs', repo.dir).status, 0);
});

test('perfil: uno mal escrito se dice en vez de perder sus reglas en silencio', () => {
  repo.write('.harness.json', '{"alwaysHumanRepo": true,}');
  const { status, stderr } = cli.run('profile.mjs', repo.dir);
  assert.notEqual(status, 0);
  assert.match(stderr, /perfil roto.*\.harness\.json/);
});

test('hook de /polish: con el candado bloquea los tests, también en carpetas nuevas', () => {
  const edit = (file) => spawnSync('bash', [join(BIN, 'protect-tests.sh')], { input: JSON.stringify({ tool_input: { file_path: join(repo.dir, file) } }), encoding: 'utf8' }).status;
  assert.equal(edit('src/a.test.ts'), 0);
  repo.write('.git/harness-polish.lock', '');
  for (const file of ['src/a.test.ts', 'src/a.e2e-spec.ts', 'nueva/carpeta/a.spec.ts', 'src/FooTest.php', 'src/a_spec.rb', 'test_a/test_x.py', 'src/a_test.go']) assert.equal(edit(file), 2, file);
  for (const file of ['src/a.ts', 'src/latest.ts', 'src/contest.php']) assert.equal(edit(file), 0, file);
});
