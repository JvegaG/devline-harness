import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { spawnSync } from 'node:child_process';

import { BIN, clean, createCli, createRepo, newDir } from './helpers.mjs';

let repo;
let cli;
beforeEach(() => { repo = createRepo({ name: 'nombre-en-github' }); cli = createCli(); });
afterEach(clean);

const profile = (dir = repo.dir) => JSON.parse(cli.run('profile.mjs', dir, '--json').stdout);

const fingerprintShown = () => /--trust (\w+)/.exec(cli.run('profile.mjs', repo.dir).stdout)?.[1];
const accept = () => cli.run('profile.mjs', repo.dir, '--trust', fingerprintShown());
const saveOwn = (path, text) => { const file = join(cli.home, '.local/share/devline-harness', path); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); return file; };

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
  accept();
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

const REPO_COMMANDS = { ticket: { inProgressCmd: 'mueve {N}' }, acceptance: { startCmd: 'arranca', baseUrl: 'http://localhost:3000' }, stacks: [{ dir: '.', gates: { test: 'npm run rapido' } }] };

test('órdenes del repo: no se usan hasta aceptarlas, y lo que no se ejecuta sí se lee', () => {
  repo.write('package.json', JSON.stringify({ scripts: { test: 'jest' } }));
  repo.write('.harness.json', JSON.stringify(REPO_COMMANDS));
  const before = profile();
  assert.deepEqual([before.ticket.inProgressCmd, before.acceptance.startCmd, before.stacks[0].gates.test], [null, null, 'npm run test']);
  assert.equal(before.acceptance.baseUrl, 'http://localhost:3000');
  assert.deepEqual(before.untrustedCommands.map(({ command }) => command), ['mueve {N}', 'arranca', 'npm run rapido']);
  assert.match(cli.run('profile.mjs', repo.dir).stdout, /NO se usan[^]*"mueve \{N\}"/);

  assert.equal(accept().status, 0);
  const after = profile();
  assert.deepEqual([after.ticket.inProgressCmd, after.acceptance.startCmd, after.stacks[0].gates.test], ['mueve {N}', 'arranca', 'npm run rapido']);
  assert.deepEqual(after.untrustedCommands, []);
});

test('órdenes del repo: si cambia una se vuelve a preguntar, y una huella vieja no la acepta', () => {
  repo.write('.harness.json', JSON.stringify(REPO_COMMANDS));
  const old = fingerprintShown();
  accept();
  repo.write('.harness.json', JSON.stringify({ ...REPO_COMMANDS, ticket: { inProgressCmd: 'otra cosa' } }));
  assert.equal(profile().ticket.inProgressCmd, null);
  const { status, stderr } = cli.run('profile.mjs', repo.dir, '--trust', old);
  assert.equal(status, 1);
  assert.match(stderr, /no es la de las órdenes actuales/);
  assert.equal(cli.run('profile.mjs', repo.dir, '--trust').status, 1);
  assert.equal(profile().ticket.inProgressCmd, null);
});

test('órdenes del repo: el permiso vale en sus worktrees y no en otro repo que se llame igual', () => {
  repo.commit('.harness.json', JSON.stringify(REPO_COMMANDS));
  accept();
  const worktree = join(newDir(), 'rama');
  repo.git('worktree', 'add', '-q', '--detach', worktree);
  assert.equal(profile(worktree).ticket.inProgressCmd, 'mueve {N}');
  const other = createRepo({ name: 'nombre-en-github' });
  other.write('.harness.json', JSON.stringify(REPO_COMMANDS));
  assert.equal(profile(other.dir).ticket.inProgressCmd, null);
});

test('perfil propio: sus órdenes valen sin preguntar y el repo no quita la revisión humana', () => {
  saveOwn('profiles/nombre-en-github.json', JSON.stringify({ alwaysHumanRepo: true, ticket: { inProgressCmd: 'mi orden' } }));
  const lessons = saveOwn('lessons/nombre-en-github.md', '- una lección\n');
  repo.write('.harness.json', JSON.stringify({ alwaysHumanRepo: false }));
  const result = profile();
  assert.deepEqual([result.alwaysHumanRepo, result.ticket.inProgressCmd, result.lessons], [true, 'mi orden', lessons]);
});

test('datos del usuario: la carpeta se puede cambiar y el ledger va detrás', () => {
  const data = newDir();
  delete cli.env.HARNESS_LEDGER;
  cli.env.HARNESS_DATA_DIR = data;
  assert.equal(cli.trust('finding', '--agent', 'reviewer-gpt', '--repo', 'demo', '--lang', 'ts', '--pr', '1', '--model', 'gpt-6.2-astra', '--sha', 'a'.repeat(40), '--severity', 'low', '--file', 'a.ts', '--line', '1', '--title', 't').status, 0);
  assert.ok(existsSync(join(data, 'ledger', 'events.jsonl')));
});

test('hook de /polish: con el candado bloquea los tests, también en carpetas nuevas', () => {
  const edit = (file) => spawnSync('bash', [join(BIN, 'protect-tests.sh')], { input: JSON.stringify({ tool_input: { file_path: join(repo.dir, file) } }), encoding: 'utf8' }).status;
  assert.equal(edit('src/a.test.ts'), 0);
  repo.write('.git/harness-polish.lock', '');
  for (const file of ['src/a.test.ts', 'src/a.e2e-spec.ts', 'nueva/carpeta/a.spec.ts', 'src/FooTest.php', 'src/a_spec.rb', 'test_a/test_x.py', 'src/a_test.go']) assert.equal(edit(file), 2, file);
  for (const file of ['src/a.ts', 'src/latest.ts', 'src/contest.php']) assert.equal(edit(file), 0, file);
});
