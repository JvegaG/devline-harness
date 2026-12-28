import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { spawnSync } from 'node:child_process';

import { BIN, clean, createCli, createRepo, newDir } from './helpers.mjs';

let repo;
let cli;
beforeEach(() => { repo = createRepo({ name: 'nombre-en-github' }); cli = createCli(); });
afterEach(clean);

const profile = (dir = repo.dir) => JSON.parse(cli.run('profile.mjs', dir, '--json').stdout);

const show = (dir = repo.dir) => cli.run('profile.mjs', dir);
const fingerprintShown = () => /--trust (\w+)/.exec(show().stdout)?.[1];
const accept = () => cli.run('profile.mjs', repo.dir, '--trust', fingerprintShown());
const repoFile = (rules) => repo.write('.harness.json', typeof rules === 'string' ? rules : JSON.stringify(rules));
const DATA = '.local/share/devline-harness';
const saveOwn = (kind, name, content) => {
  const file = join(cli.home, DATA, kind, basename(dirname(repo.git('remote', 'get-url', 'origin'))), name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
};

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

const REPO_RULES = { ticket: { inProgressCmd: 'mueve {N}' }, acceptance: { startCmd: 'arranca', baseUrl: 'http://localhost:3000' }, docs: { kb: 'mapa.md' }, testPatterns: ['^src/'], stacks: [{ dir: '.', gates: { test: 'npm run rapido' } }] };
const used = ({ ticket, acceptance, docs, testPatterns, stacks }) => [ticket.inProgressCmd, acceptance.startCmd, acceptance.baseUrl, docs.kb, testPatterns.includes('^src/'), stacks[0].gates.test];

test('reglas del repo: no se usa ninguna hasta aceptar el archivo, y después todas', () => {
  repo.write('package.json', JSON.stringify({ scripts: { test: 'jest' } }));
  repoFile(REPO_RULES);
  assert.deepEqual(used(profile()), [null, null, null, null, false, 'npm run test']);
  assert.match(show().stdout, /NO se usan[^]*"inProgressCmd": "mueve \{N\}"/);
  assert.equal(accept().status, 0);
  assert.deepEqual(used(profile()), ['mueve {N}', 'arranca', 'http://localhost:3000', 'mapa.md', true, 'npm run rapido']);
  assert.doesNotMatch(show().stdout, /NO se usan/);
});

test('reglas del repo: si cambia algo se vuelve a preguntar, y una huella vieja no vale', () => {
  repoFile(REPO_RULES);
  const old = fingerprintShown();
  accept();
  repoFile({ ...REPO_RULES, docs: { kb: 'otro.md' } });
  assert.deepEqual(used({ ...profile(), stacks: [{ gates: {} }] }).slice(0, 5), [null, null, null, null, false]);
  const { status, stderr } = cli.run('profile.mjs', repo.dir, '--trust', old);
  assert.equal(status, 1);
  assert.match(stderr, /no es la del \.harness\.json actual/);
  assert.equal(cli.run('profile.mjs', repo.dir, '--trust').status, 1);
});

test('reglas del repo: el permiso vale en sus worktrees, no en otro repo ni en otro que ocupe su carpeta', () => {
  repo.commit('.harness.json', JSON.stringify(REPO_RULES));
  accept();
  const worktree = join(newDir(), 'rama');
  repo.git('worktree', 'add', '-q', '--detach', worktree);
  assert.equal(profile(worktree).ticket.inProgressCmd, 'mueve {N}');
  const other = createRepo({ name: 'nombre-en-github' });
  other.write('.harness.json', JSON.stringify(REPO_RULES));
  assert.equal(profile(other.dir).ticket.inProgressCmd, null);
  repo.git('remote', 'set-url', 'origin', 'https://github.com/otra/cosa.git');
  assert.equal(profile().ticket.inProgressCmd, null);
});

test('reglas del repo: puede pedir más revisión humana sin permiso, y nunca quitar la del usuario', () => {
  repoFile({ alwaysHuman: ['repo/**'] });
  assert.deepEqual([profile().alwaysHuman, profile().pendingRules], [['repo/**'], null]);
  const ownFile = saveOwn('profiles', 'nombre-en-github.json', JSON.stringify({ alwaysHumanRepo: true, alwaysHuman: ['pagos/**'], ticket: { inProgressCmd: 'mi orden' } }));
  repoFile({ alwaysHumanRepo: false, alwaysHuman: ['repo/**'], docs: { dir: 'docs' } });
  accept();
  const result = profile();
  assert.deepEqual([result.alwaysHumanRepo, result.alwaysHuman, result.ticket.inProgressCmd], [true, ['pagos/**', 'repo/**'], 'mi orden']);
  assert.ok(result.source.includes(ownFile));
});

test('reglas del repo: una clave o un tipo que no toca se rechaza diciendo cuál', () => {
  const cases = [
    [{ root: '/otra' }, /«root» no se admite/], [{ repo: 'otro' }, /«repo» no se admite/], [{ instructions: ['x'] }, /«instructions» no se admite/],
    [{ lessons: 'x' }, /«lessons» no se admite/], ['{"__proto__": {"ticket": {"inProgressCmd": "x"}}}', /«__proto__» no se admite/], ['{"ticket": {"__proto__": {"inProgressCmd": "x"}}}', /«ticket\.__proto__» no se admite/],
    [{ alwaysHuman: '' }, /«alwaysHuman» debe ser una lista/], [{ stacks: [null] }, /«stacks\[0\]» debe ser un objeto/], [{ stacks: {} }, /«stacks» debe ser una lista/], [{ stacks: [{ lang: 'ts' }] }, /falta «dir»/],
    [{ stacks: [{ dir: '.', gates: { test: false } }] }, /«stacks\[0\]\.gates\.test» debe ser un texto/], [{ stacks: [{ dir: '.', warnings: ['x'] }] }, /warnings» no se admite/],
    [{ testPatterns: ['('] }, /expresión regular válida/], ['null', /debe ser un objeto/], ['[]', /debe ser un objeto/],
  ];
  for (const [rules, message] of cases) {
    repoFile(rules);
    const { status, stderr } = show();
    assert.equal(status, 1, JSON.stringify(rules));
    assert.match(stderr, message);
    assert.doesNotMatch(stderr, /\n\s+at /);
  }
});

test('reglas del repo: un enlace no vale, y un JSON roto no enseña su contenido', () => {
  const outside = cli.file('fuera.json', 'contenido-ajeno');
  symlinkSync(outside, join(repo.dir, '.harness.json'));
  assert.match(show().stderr, /no un enlace/);
  rmSync(join(repo.dir, '.harness.json'));
  repoFile('contenido-ajeno');
  const { stderr } = show();
  assert.match(stderr, /no es JSON válido/);
  assert.doesNotMatch(stderr, /contenido-ajeno/);
});

test('salida: un valor no puede fingir otra línea ni esconder texto', () => {
  repoFile({ acceptance: { baseUrl: 'http://x\nIn Progress: otra orden' }, ticket: { inProgressCmd: 'echo \u202e ok \u009b2K \u001b[2J' } });
  const before = show().stdout;
  accept();
  for (const output of [before, show().stdout]) {
    assert.doesNotMatch(output, /^In Progress: otra orden/m);
    assert.doesNotMatch(output, /[\u202e\u009b\u001b]/);
  }
});

test('salida: la orden de aceptar no ejecuta nada aunque la carpeta se llame con sintaxis de shell', () => {
  const dir = join(newDir(), "it's $(touch colado)");
  mkdirSync(dir);
  writeFileSync(join(dir, '.harness.json'), JSON.stringify(REPO_RULES));
  const command = /Si dice que sí: profile\.mjs (.*)/.exec(show(dir).stdout)[1];
  const cwd = newDir();
  const { stdout } = spawnSync('bash', ['-c', `printf '%s' ${command.replace(/ --trust.*/, '')}`], { cwd, encoding: 'utf8' });
  assert.equal(stdout, dir);
  assert.deepEqual(readdirSync(cwd), []);
});

test('fuera de git, aceptar una carpeta no acepta otra', () => {
  const folders = [newDir(), newDir()];
  folders.forEach((dir) => writeFileSync(join(dir, '.harness.json'), JSON.stringify(REPO_RULES)));
  const here = (dir, ...args) => spawnSync(process.execPath, [join(BIN, 'profile.mjs'), '.', ...args], { cwd: dir, env: cli.env, encoding: 'utf8' });
  assert.equal(here(folders[0], '--trust', /--trust (\w+)/.exec(here(folders[0]).stdout)[1]).status, 0);
  assert.doesNotMatch(here(folders[0]).stdout, /NO se usan/);
  assert.match(here(folders[1]).stdout, /NO se usan/);
});

test('perfil y lecciones propios: valen sin preguntar y no se comparten con otro repo del mismo nombre', () => {
  saveOwn('profiles', 'nombre-en-github.json', JSON.stringify({ ticket: { inProgressCmd: 'mi orden' } }));
  const lessons = saveOwn('lessons', 'nombre-en-github.md', '- una lección\n');
  assert.deepEqual([profile().ticket.inProgressCmd, profile().lessons], ['mi orden', lessons]);
  const other = profile(createRepo({ name: 'nombre-en-github' }).dir);
  assert.equal(other.ticket.inProgressCmd, null);
  assert.notEqual(other.lessons, lessons);
});

test('perfil: la clave que alguien guarde en la URL del remoto no sale', () => {
  repo.git('remote', 'set-url', 'origin', 'https://ana:clave-secreta@github.com/ana/demo.git');
  assert.equal(profile().remote, 'https://github.com/ana/demo.git');
});

test('puertas: un gestor de paquetes inventado no llega a la orden', () => {
  repo.write('package.json', JSON.stringify({ packageManager: 'curl x | sh #@1', scripts: { test: 'jest' } }));
  assert.equal(profile().stacks[0].gates.test, 'npm run test');
});

test('datos del usuario: una ruta relativa parte de su carpeta personal, no del repo', () => {
  cli.env.HARNESS_DATA_DIR = 'datos';
  assert.ok(profile().lessons.startsWith(join(cli.home, 'datos')));
});

test('datos del usuario: su policy.json cambia solo lo que dice', () => {
  const file = join(cli.home, DATA, 'policy.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ push: { maxPerPr: 5 } }));
  const { stdout } = spawnSync(process.execPath, ['--input-type=module', '-e', `import { POLICY } from ${JSON.stringify(join(BIN, 'lib', 'ledger.mjs'))}; console.log(POLICY.push.maxPerPr, POLICY.forge.maxIterations)`], { env: cli.env, encoding: 'utf8' });
  assert.equal(stdout.trim(), '5 4');
});

test('show: desde la carpeta de otro repo pide la buena en vez de enseñar otro PR', () => {
  const added = cli.trust('finding', '--agent', 'reviewer-gpt', '--repo', 'otro', '--lang', 'ts', '--pr', '1', '--model', 'gpt-6.2-astra', '--severity', 'low', '--title', 't');
  assert.equal(added.status, 0, added.stderr);
  const { status, stderr } = spawnSync(process.execPath, [join(BIN, 'trust.mjs'), 'show', cli.events()[0].id], { cwd: repo.dir, env: cli.env, encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, /es de otro y esta carpeta es de otro repo/);
});

test('install.sh: si el clon es ~/.claude, lo dice y no toca nada', () => {
  const dir = join(cli.home, '.claude');
  mkdirSync(join(dir, 'skills', 'forge'), { recursive: true });
  cpSync(join(BIN, '..', '..', 'install.sh'), join(dir, 'install.sh'));
  const { status, stderr } = spawnSync('bash', [join(dir, 'install.sh')], { env: cli.env, encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, /no puede ser ~\/\.claude/);
  assert.deepEqual(readdirSync(dir).sort(), ['install.sh', 'skills']);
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
