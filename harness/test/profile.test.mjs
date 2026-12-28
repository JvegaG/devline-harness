import './isolate.mjs';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';

import { showFinding } from '../bin/lib/show.mjs';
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
const save = (path, content) => {
  const file = join(cli.home, DATA, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
};
const useRemote = (url) => repo.git('remote', 'set-url', 'origin', url);
const trustCli = (cwd, ...args) => spawnSync(process.execPath, [join(BIN, 'trust.mjs'), ...args], { cwd, env: cli.env, encoding: 'utf8' });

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
  useRemote('https://github.com/ana/demo.git');
  const ownFile = save('profiles/github.com/ana/demo.json', JSON.stringify({ alwaysHumanRepo: true, alwaysHuman: ['pagos/**'], ticket: { inProgressCmd: 'mi orden' } }));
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
    [{ alwaysHuman: '' }, /«alwaysHuman» debe ser una lista/], [{ alwaysHuman: Array(101).fill('a') }, /100 elementos/], [{ stacks: [null] }, /«stacks\[0\]» debe ser un objeto/], [{ stacks: {} }, /«stacks» debe ser una lista/], [{ stacks: [{ lang: 'ts' }] }, /falta «dir»/],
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
  const json = cli.run('profile.mjs', repo.dir, '--json').stdout;
  assert.doesNotMatch(json, /[\u202e\u009b\u001b]/);
  assert.equal(JSON.parse(json).ticket.inProgressCmd, 'echo \u202e ok \u009b2K \u001b[2J');
  for (const output of [before, show().stdout]) {
    assert.doesNotMatch(output, /^In Progress: otra orden/m);
    assert.doesNotMatch(output, /[\u202e\u009b\u001b]/);
  }
});

test('salida: la orden de aceptar no ejecuta nada aunque la carpeta se llame con sintaxis de shell', () => {
  const dir = join(newDir(), "it's\t$(touch colado)\u202e\\x");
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

test('perfil y lecciones propios: valen sin preguntar y son de un solo repo', () => {
  useRemote('git@github.com:Ana/Demo.git');
  save('profiles/github.com/ana/demo.json', JSON.stringify({ ticket: { inProgressCmd: 'mi orden' } }));
  const lessons = save('lessons/github.com/ana/demo.md', '- una lección\n');
  assert.deepEqual([profile().ticket.inProgressCmd, profile().lessons], ['mi orden', lessons]);
  for (const url of ['https://github.com/luis/demo.git', 'https://git.example/ana/demo.git', '/srv/ana/demo.git']) {
    useRemote(url);
    assert.equal(profile().ticket.inProgressCmd, null, url);
    assert.notEqual(profile().lessons, lessons, url);
  }
  const folders = [newDir(), newDir()].map((dir) => join(dir, 'demo'));
  folders.forEach((dir) => mkdirSync(dir));
  assert.notEqual(profile(folders[0]).lessons, profile(folders[1]).lessons);
  const other = createRepo({ name: 'nombre-en-github' });
  other.git('remote', 'set-url', 'origin', '../demo.git');
  useRemote('../demo.git');
  assert.notEqual(profile().lessons, profile(other.dir).lessons);
});

test('perfil: uno guardado con el nombre de antes no se ignora, porque quitaría sus protecciones', () => {
  useRemote('https://github.com/ana/demo.git');
  const old = save('profiles/demo.json', JSON.stringify({ alwaysHumanRepo: true }));
  const { status, stderr } = show();
  assert.equal(status, 1);
  assert.ok(stderr.includes(old) && stderr.includes('profiles/github.com/ana/demo.json'), stderr);
});

test('perfil: la clave que alguien guarde en la URL del remoto no sale', () => {
  for (const url of ['https://ana:clave@github.com/ana/demo.git', 'https://ana:cla@ve@github.com/ana/demo.git', 'https://github.com/ana/demo.git?token=clave', 'git+ssh://ana:clave@github.com/ana/demo.git']) {
    useRemote(url);
    assert.match(profile().remote, /^[a-z+]+:\/\/github\.com\/ana\/demo\.git$/);
    assert.ok(profile().lessons.endsWith('lessons/github.com/ana/demo.md'));
    assert.equal(profile().repo, 'demo');
    assert.doesNotMatch(show().stdout, /clave|cla@/);
  }
});

test('reglas del repo: sin remoto, otro repo que ocupe la misma carpeta no hereda el permiso', () => {
  const dir = join(newDir(), 'demo');
  const create = () => {
    mkdirSync(dir);
    spawnSync('git', ['init', '-q'], { cwd: dir });
    writeFileSync(join(dir, '.harness.json'), JSON.stringify(REPO_RULES));
  };
  create();
  cli.run('profile.mjs', dir, '--trust', /--trust (\w+)/.exec(show(dir).stdout)[1]);
  assert.equal(profile(dir).ticket.inProgressCmd, 'mueve {N}');
  renameSync(dir, `${dir}-antes`);
  create();
  assert.equal(profile(dir).ticket.inProgressCmd, null);
});

test('reglas del repo: un patrón de tests sin aceptar no esconde código a quien lo cuenta', () => {
  const sha = repo.commit('src/a.ts', 'a();\nb();\n', 'código');
  repo.commit('otro.ts', 'c();\n');
  repoFile({ testPatterns: ['^src/'] });
  const counted = () => trustCli(repo.dir, 'authors', '--repo', 'demo', '--pr', '1', '--by', `claude=${sha},${repo.sha()}`, '--dir', '.').stdout;
  assert.match(counted(), /claude=3 /);
  accept();
  assert.match(counted(), /claude=1 /);
});

test('reglas del repo: un archivo de más de 64 KB se rechaza', () => {
  repoFile({ docs: { kb: 'x'.repeat(70_000) } });
  assert.match(show().stderr, /pasa de 64 KB/);
});

test('puertas: un gestor de paquetes inventado no llega a la orden', () => {
  repo.write('package.json', JSON.stringify({ packageManager: 'curl x | sh #@1', scripts: { test: 'jest' } }));
  assert.equal(profile().stacks[0].gates.test, 'npm run test');
});

test('datos del usuario: una ruta relativa parte de su carpeta personal, no del repo', () => {
  cli.env.HARNESS_DATA_DIR = 'datos';
  assert.ok(profile().lessons.startsWith(join(cli.home, 'datos')));
});

const loadedPolicy = () => spawnSync(process.execPath, ['--input-type=module', '-e', `import { POLICY } from ${JSON.stringify(join(BIN, 'lib', 'ledger.mjs'))}; console.log(JSON.stringify(POLICY))`], { env: cli.env, encoding: 'utf8' });
const policyAfter = (own) => {
  save('policy.json', typeof own === 'string' ? own : JSON.stringify(own));
  return loadedPolicy();
};

test('datos del usuario: su policy.json cambia solo lo que dice, también dentro de un nivel', () => {
  const base = JSON.parse(readFileSync(join(BIN, '..', 'policy.json'), 'utf8'));
  const policy = JSON.parse(policyAfter({ push: { maxPerPr: 5 }, levels: { N1: { minPrecision: 0.99 } }, alwaysHuman: ['pagos/**'] }).stdout);
  assert.deepEqual(policy.push, { ...base.push, maxPerPr: 5 });
  assert.deepEqual(policy.levels.N1, { ...base.levels.N1, minPrecision: 0.99 });
  assert.deepEqual(policy.alwaysHuman, [...base.alwaysHuman, 'pagos/**']);
});

test('datos del usuario: una policy.json mal escrita se dice con su archivo y su campo, sin traza', () => {
  for (const [own, message] of [['{', /política rota: .*policy\.json/], [{ levels: { N1: { minPrecision: '0.9' } } }, /levels\.N1\.minPrecision.*number/], [{ pusch: {} }, /«pusch» no existe/], [{ alwaysHuman: ['a', 7] }, /«alwaysHuman\[1\]» debe ser string/]]) {
    policyAfter(own);
    for (const script of ['trust.mjs', 'bite.mjs']) {
      const { status, stderr } = cli.run(script, 'quota');
      assert.equal(status, 1);
      assert.match(stderr, message);
      assert.doesNotMatch(stderr, /\n\s+at /);
    }
  }
});

test('HARNESS_POLICY: se comprueba igual que la del usuario', () => {
  cli.env.HARNESS_POLICY = cli.file('otra.json', { alwaysHuman: ['a', 7] });
  assert.match(cli.trust('quota').stderr, /otra\.json.*«alwaysHuman\[1\]» debe ser string/);
  cli.env.HARNESS_POLICY = join(cli.home, 'no-esta.json');
  const missing = cli.trust('quota');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /no-esta\.json/);
  cli.env.HARNESS_POLICY = cli.file('otra.json', { levels: { N1: { minPrecision: 0.99 } } });
  const { minPrecision, minLabeled } = JSON.parse(loadedPolicy().stdout).levels.N1;
  assert.equal(minPrecision, 0.99);
  assert.ok(minLabeled > 0);
});

test('show: desde la carpeta de otro repo pide la buena en vez de enseñar otro PR', () => {
  const finding = (name) => cli.trust('finding', '--agent', 'reviewer-gpt', '--repo', name, '--lang', 'ts', '--pr', '1', '--model', 'gpt-6.2-astra', '--sha', 'a'.repeat(40), '--severity', 'low', '--title', 't');
  finding('otro');
  finding('nombre-en-github');
  const [other, namesake] = cli.events().map(({ id }) => id);
  assert.match(trustCli(repo.dir, 'show', other).stderr, /es de otro y esta carpeta es de otro repo/);
  assert.match(trustCli(repo.dir, 'show', other, '--dir', '.').stderr, /es de otro repo/);
  cli.file('gh.json', { 'pr view 1': { url: 'https://github.com/ana/nombre-en-github/pull/1', commits: [{ oid: 'b'.repeat(40), committedDate: '2026-12-01T00:00:00Z', messageHeadline: 'x' }] } });
  assert.match(trustCli(repo.dir, 'show', namesake).stderr, /no tiene el commit revisado/);
});

test('show: un hallazgo guarda de qué repo es, y otro que se llama igual no puede enseñarlo', () => {
  useRemote('https://github.com/ana/demo.git');
  const args = ['finding', '--agent', 'reviewer-gpt', '--repo', 'demo', '--lang', 'ts', '--pr', '1', '--model', 'gpt-6.2-astra', '--severity', 'low', '--title', 't'];
  assert.equal(trustCli(repo.dir, ...args).status, 0);
  assert.equal(trustCli(newDir(), ...args, '--dir', repo.dir).status, 0);
  assert.equal(trustCli(newDir(), ...args).status, 0);
  assert.deepEqual(cli.events().map(({ address }) => address), ['github.com/ana/demo', 'github.com/ana/demo', null]);
  useRemote('https://github.com/luis/demo.git');
  assert.match(trustCli(repo.dir, 'show', cli.events()[0].id).stderr, /es de github\.com\/ana\/demo y esta carpeta es de otro repo/);
});

test('show: enseña el commit que leyó el revisor aunque ya hubiera otro posterior', () => {
  const commit = (letter) => ({ oid: letter.repeat(40), committedDate: '2026-12-01T00:00:00Z', messageHeadline: `commit ${letter}` });
  const finding = { id: 'x', severity: 'low', agent: 'reviewer-gpt', repo: 'demo', pr: '1', sha: 'a'.repeat(40), ts: '2026-12-02T00:00:00Z', file: 'a.ts', line: 1, title: 't' };
  const exec = (cmd, args) => {
    const call = args.join(' ');
    if (call.startsWith('pr view')) return JSON.stringify({ url: 'https://github.com/ana/demo/pull/1', commits: [commit('a'), commit('b')] });
    if (call.includes('/contents/')) return Buffer.from(call.includes('ref=aaa') ? 'lo revisado' : 'lo de después').toString('base64');
    return JSON.stringify({ files: [{ filename: 'a.ts', patch: '@@ -1 +1 @@\n-lo revisado\n+lo de después' }] });
  };
  const show = (address, folder) => showFinding({ finding: { ...finding, address }, folder, dir: '.', tolerance: 5, exec });
  for (const [address, folder] of [['github.com/luis/demo'], [null, 'github.com/luis/demo']]) assert.throws(() => show(address, folder), /es de github\.com\/luis\/demo y GitHub ha contestado con .*ana\/demo/);
  assert.match(show(null, 'github.com/ana/demo'), /⚠ el hallazgo no guarda de quién es demo/);
  assert.match(show('_local/demo-123'), /⚠ no se sabe si este PR es el del hallazgo/);
  assert.match(show('github.empresa.example/ana/demo'), /⚠ el servidor no coincide/);
  const shown = show('github.com/ana/demo');
  assert.doesNotMatch(shown, /⚠/);
  assert.match(shown, /Código al revisar \(aaaaaaa\):\n.*lo revisado/);
  assert.match(shown, /Commit posterior bbbbbbb/);
  assert.match(shown, /PR consultado: https:\/\/github\.com\/ana\/demo\/pull\/1/);
});

test('install.sh: con las carpetas ya enlazadas al clon no toca los originales', () => {
  const clone = join(newDir(), 'clon');
  cpSync(join(BIN, '..', '..'), clone, { recursive: true, filter: (path) => !/[\\/](\.git|node_modules|test)$/.test(path) });
  mkdirSync(join(cli.home, '.claude'));
  for (const folder of ['skills', 'agents']) symlinkSync(join(clone, folder), join(cli.home, '.claude', folder));
  assert.equal(spawnSync('bash', [join(clone, 'install.sh')], { env: cli.env, encoding: 'utf8' }).status, 0);
  assert.deepEqual(readdirSync(join(clone, 'skills')).sort(), ['calibrate', 'forge', 'land', 'polish']);
  for (const file of ['skills/forge/SKILL.md', 'agents/reviewer.md']) assert.match(readFileSync(join(clone, file), 'utf8'), /^name: /m);
  assert.equal(readdirSync(join(clone, 'agents')).filter((name) => name.includes('.bak')).length, 0);
});

test('install.sh: sin Claude Code se para, lo explica y no toca nada', () => {
  rmSync(join(cli.home, 'bin', 'claude'));
  const only = join(cli.home, 'solo');
  mkdirSync(only);
  for (const name of ['bash', 'sh', 'dirname', 'date', 'mkdir', 'ln', 'mktemp', 'rm', 'sed', 'env', 'node', 'git', 'basename', 'mv', 'readlink', 'cat', 'grep', 'chmod', 'python3']) symlinkSync(execFileSync('which', [name], { encoding: 'utf8' }).trim(), join(only, name));
  const alone = spawnSync('bash', [join(BIN, '..', '..', 'install.sh')], { env: { ...cli.env, PATH: only, CLAUDECODE: '' }, encoding: 'utf8' });
  assert.equal(alone.status, 1);
  assert.match(alone.stderr, /Falta Claude Code/);
  assert.equal(existsSync(join(cli.home, '.claude')), false);
  // Desde un clon sin tests: con ellos, install.sh lanzaría esta misma suite.
  const clone = join(newDir(), 'clon');
  cpSync(join(BIN, '..', '..'), clone, { recursive: true, filter: (path) => !/[\\/](\.git|node_modules|test)$/.test(path) });
  const inSession = spawnSync('bash', [join(clone, 'install.sh')], { env: { ...cli.env, PATH: only, CLAUDECODE: '1' }, encoding: 'utf8' });
  assert.equal(inSession.status, 0, inSession.stderr);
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
