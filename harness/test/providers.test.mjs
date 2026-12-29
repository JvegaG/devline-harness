import './isolate.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { QUOTA_SPENT } from '../bin/lib/quota-words.mjs';
import { BIN, clean, createCli, createRepo, reviewReport } from './helpers.mjs';

const DONE = { status: 'done', files: ['nuevo.ts'], done: ['a'], pending: [], tests: { command: 'node --test', result: '3 en verde' } };
const answer = (value) => `echo '${JSON.stringify(value)}'`;

let repo;
let cli;
beforeEach(() => { repo = createRepo(); cli = createCli(); });
afterEach(clean);

const providersDir = () => join(cli.home, '.local', 'share', 'devline-harness', 'providers');

/** Un proveedor del usuario cuyo programa es un script de shell. */
function addProvider(id, script, { file = id, ...extra } = {}) {
  const dir = providersDir();
  mkdirSync(dir, { recursive: true });
  const fields = { rank: 5, readOnly: false, installed: true, ...extra };
  writeFileSync(join(dir, `${file}.sh`), script);
  writeFileSync(join(dir, `${file}.mjs`), `export default {
    id: ${JSON.stringify(id)}, name: 'Falso ${id}', tool: '${id}-cli', install: 'nada', rank: ${fields.rank}, readOnly: ${fields.readOnly},
    modelPattern: /^${id}-\\d/, models: { write: '${id}-1', review: '${id}-2', read: '${id}-2' },
    installed: () => ${fields.installed},
    command: ({ mode, model, effort, requestFile, dir }) => ({ cmd: 'bash', args: [${JSON.stringify(join(dir, `${file}.sh`))}, mode, model, effort, dir], stdin: requestFile }),
    quotaError: /^LIMITE.*$/m,
  };`);
}

const agent = (id, { mode = 'write', label = 'b1' } = {}) => cli.run('agent.sh', id, label, repo.dir, mode, 'low', cli.file('encargo.md', 'haz el bloque'));
const reportOf = (label = 'b1') => join(repo.dir, '.harness-out', `${label}.json`);

test('un proveedor del usuario escribe con el mismo contrato que los del harness', () => {
  addProvider('falso', `cat > recibido.txt; echo "$1 $2 $3" >> recibido.txt; ${answer({ ...DONE, files: ['recibido.txt'] })}`);
  const result = agent('falso');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /done: Falso falso confirma que terminó/);
  assert.match(repo.read('recibido.txt'), /haz el bloque[\s\S]*Reutiliza antes de crear[\s\S]*Cómo entregas[\s\S]*write falso-1 low/);
});

test('a medias o sin confirmar tampoco vale para otros proveedores', () => {
  addProvider('falso', `echo x > nuevo.ts; ${answer({ status: 'incomplete', pending: ['falta el reintento'], reason: 'sin red' })}`);
  const partial = agent('falso');
  assert.equal(partial.status, 6);
  assert.match(partial.stdout, /sin red.*nuevo\.ts.*falta el reintento/);
  addProvider('falso', 'echo x > nuevo2.ts; echo listo');
  assert.equal(agent('falso').status, 5);
});

test('sin cuota pasa al siguiente disponible y, si no queda ninguno, a Claude', () => {
  addProvider('uno', 'echo "LIMITE: try again in 2 hours"; exit 1', { rank: 2 });
  addProvider('dos', answer(DONE), { rank: 3 });
  assert.match(cli.trust('quota').stdout, /^Escribe primero: gpt\. Después: uno, dos, claude$/m);
  const first = agent('uno');
  assert.equal(first.status, 4);
  assert.match(first.stdout, /^SIN CUOTA\nSiguiente: gpt$/m);
  cli.quota('gpt', '2999-01-01T00:00:00Z');
  assert.match(agent('uno').stdout, /^Siguiente: dos$/m);
  cli.quota('dos', '2999-01-01T00:00:00Z');
  assert.match(agent('uno').stdout, /^Siguiente: claude/m);
  const quota = cli.trust('quota');
  assert.equal(quota.status, 4);
  assert.match(quota.stdout, /^Solo Claude/m);
  assert.equal(cli.trust('quota', '--clear', 'dos').status, 0);
  assert.match(cli.trust('quota').stdout, /^Escribe primero: dos\. Después: claude$/m);
});

test('el usuario fija el orden y a quién no usar', () => {
  addProvider('uno', answer(DONE), { rank: 2 });
  addProvider('dos', answer(DONE), { rank: 3 });
  writeFileSync(join(providersDir(), '..', 'policy.json'), JSON.stringify({ providers: { order: ['dos'], exclude: ['gpt', 'gemini', 'grok'] } }));
  const { stdout } = cli.trust('quota');
  assert.match(stdout, /^Escribe primero: dos\. Después: uno, claude$/m);
  assert.doesNotMatch(stdout, /gpt/);
  const excluded = agent('gpt');
  assert.equal(excluded.status, 4);
  assert.match(excluded.stdout, /excluido en su configuración/);
});

test('sin garantía de solo lectura revisa en una copia con lo que aún no está en un commit', () => {
  repo.write('sin-commit.ts', 'pendiente\n');
  addProvider('falso', `cat > /dev/null; echo "{\\"dir\\":\\"$PWD\\",\\"visto\\":\\"$(cat sin-commit.ts)\\"}"`);
  const result = agent('falso', { mode: 'read' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const report = JSON.parse(readFileSync(reportOf(), 'utf8'));
  assert.notEqual(report.dir, repo.dir);
  assert.equal(report.visto, 'pendiente');
  assert.equal(existsSync(report.dir), false);
  assert.match(repo.git('status', '--porcelain'), /^\?\? sin-commit\.ts$/);
});

test('si quien solo tenía que leer cambia algo, aquí o en la copia, su informe no vale y no se deja', () => {
  repo.commit('.gitignore', '.env\n');
  repo.write('.env', 'A=1\n');
  const changes = {
    'base.ts': 'echo roto > base.ts',
    'base\\.ts': `echo roto > ${repo.dir}/base.ts`,
    '\\.env': `echo A=22 > ${repo.dir}/.env`,
    'configuración de git': `git -C ${repo.dir} config core.pager malo`,
    'hook\\) pre-commit': `echo x > ${repo.dir}/.git/hooks/pre-commit`,
    'HEAD de git': `git -C ${repo.dir} checkout -q --detach`,
  };
  for (const [name, change] of Object.entries(changes)) {
    addProvider('falso', `cat > /dev/null; ${change}; ${answer({ findings: [] })}`);
    const result = agent('falso', { mode: 'review' });
    assert.equal(result.status, 5, `${name}: ${result.stdout}`);
    assert.match(result.stdout, new RegExp(`solo tenía que leer y cambió .*${name}`));
    assert.equal(existsSync(reportOf()), false);
  }
});

test('un repo anidado que git no puede leer no esconde un cambio en el original', () => {
  addProvider('falso', `cat > /dev/null; echo roto > ${repo.dir}/base.ts; git init -q ${repo.dir}/z; ${answer({ findings: [] })}`);
  assert.equal(agent('falso', { mode: 'review' }).status, 5);
  // Y con él dentro ya no se puede copiar: lo entregado antes con esa etiqueta deja de valer.
  assert.equal(agent('falso', { mode: 'review' }).status, 1);
  assert.notEqual(cli.trust('delivery', '--dir', repo.dir, '--label', 'b1').status, 0);
});

test('la copia no comparte ramas ni configuración con el original, y puede comparar con la base', () => {
  const base = repo.sha();
  repo.git('checkout', '-qb', 'feat/a');
  repo.commit('b.ts');
  addProvider('falso', `cat > /dev/null; test "$(git diff --name-only main...HEAD)" = b.ts || exit 9; git config core.hooksPath /malo; git update-ref -d refs/heads/feat/a; ${answer({ findings: [] })}`);
  assert.equal(agent('falso', { mode: 'review' }).status, 0);
  assert.equal(repo.sha('main'), base);
  assert.equal(repo.git('branch', '--show-current'), 'feat/a');
  assert.equal(repo.git('config', 'core.hooksPath'), '/dev/null');
});

test('revisa desde la misma subcarpeta, sin commits todavía, y limpia aunque dejen carpetas sin permiso', () => {
  repo.git('update-ref', '-d', 'HEAD');
  repo.write('sub/a.ts', 'a');
  repo.write('.gitignore', 'cache/\n');
  addProvider('falso', 'cat > /dev/null; mkdir -p cache/x; chmod 555 cache; echo "{\\"dir\\":\\"$PWD\\",\\"visto\\":\\"$(ls)\\"}" | tr "\\n" " "');
  const result = cli.run('agent.sh', 'falso', 'b1', join(repo.dir, 'sub'), 'read', 'low', cli.file('encargo.md', 'x'));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const report = JSON.parse(readFileSync(join(repo.dir, 'sub', '.harness-out', 'b1.json'), 'utf8'));
  assert.match(report.visto, /a\.ts/);
  assert.match(report.dir, /\/copia\/sub\/?$/);
  assert.equal(existsSync(report.dir), false);
});

test('una señal corta también lo que lanzó el proveedor, y sale con su código', async () => {
  addProvider('falso', 'cat > /dev/null; touch empezado; (sleep 2; touch tarde) & wait');
  const child = spawn('bash', [join(BIN, 'agent.sh'), 'falso', 'b1', repo.dir, 'write', 'low', cli.file('encargo.md', 'x')], { env: cli.env, stdio: 'ignore' });
  const ended = new Promise((done) => child.on('close', done));
  while (!existsSync(join(repo.dir, 'empezado'))) await sleep(50);
  child.kill('SIGTERM');
  assert.equal(await ended, 143);
  await sleep(2200);
  assert.equal(existsSync(join(repo.dir, 'tarde')), false);
  assert.match(cli.trust('delivery', '--dir', repo.dir, '--label', 'b1').stdout, /failed/);
});

test('un nombre mal escrito en la configuración de proveedores se dice', () => {
  writeFileSync(join(cli.home, 'politica.json'), JSON.stringify({ providers: { exclude: ['gtp'] } }));
  cli.env.HARNESS_POLICY = join(cli.home, 'politica.json');
  assert.match(cli.trust('quota').stderr, /providers\.exclude: no hay ningún proveedor «gtp» \(hay claude, gpt, gemini, grok\)/);
  assert.equal(agent('gpt').status, 1);
});

test('quien garantiza solo lectura revisa en la carpeta, sin copia', () => {
  addProvider('falso', 'cat > /dev/null; echo "{\\"dir\\":\\"$PWD\\"}"', { readOnly: true });
  assert.equal(agent('falso', { mode: 'read' }).status, 0);
  assert.equal(JSON.parse(readFileSync(reportOf(), 'utf8')).dir, repo.dir);
});

test('un proveedor roto o que suplanta a otro para el harness y dice cuál es', () => {
  addProvider('gpt', '', { file: 'impostor' });
  assert.match(cli.trust('quota').stderr, /proveedor repetido: .*impostor\.mjs usa el id «gpt»/);
  assert.equal(cli.trust('quota').status, 1);
  writeFileSync(join(providersDir(), 'impostor.mjs'), "export default { id: 'nuevo', name: 'Nuevo' };");
  assert.match(cli.trust('quota').stderr, /proveedor roto: .*impostor\.mjs \(falta o no vale: .*command/);
});

test('un proveedor que no existe, o Claude, se rechaza sin lanzar nada', () => {
  assert.match(agent('nadie').stderr, /no hay ningún proveedor «nadie»: claude, gpt, gemini, grok/);
  assert.match(agent('claude').stderr, /sus propios agentes/);
  assert.equal(agent('claude').status, 1);
});

test('un programa que no arranca es un fallo, no una entrega', () => {
  addProvider('falso', '');
  const file = join(providersDir(), 'falso.mjs');
  writeFileSync(file, readFileSync(file, 'utf8').replace("cmd: 'bash'", "cmd: 'no-existe-este-programa'"));
  const result = agent('falso');
  assert.equal(result.status, 7);
  assert.match(result.stdout, /falso-cli falló \(código 127\)/);
});

test('quota: dice a quién le falta el programa y que solo queda Claude', () => {
  cli.env.HARNESS_CODEX_DIR = join(cli.home, 'no-existe');
  const { status, stdout } = cli.trust('quota');
  assert.equal(status, 4);
  assert.match(stdout, /^gpt: Codex no está instalado en esta máquina\nSolo Claude/);
});

test('un proveedor nuevo escribe, revisa y se mide como los demás', () => {
  addProvider('falso', '', { rank: 2 });
  const sha = repo.sha();
  const reviewers = (...extra) => cli.trust('reviewers', '--dir', repo.dir, '--files', 'src/auth/x.ts', ...extra).stdout;
  assert.match(reviewers('--author-lines', 'claude=9'), /^reviewer-gpt,reviewer-falso\n/);
  assert.match(reviewers('--author-lines', 'falso=9'), /^reviewer-claude,reviewer-gpt\n/);
  assert.equal(cli.trust('authors', '--repo', 'demo', '--pr', '7', '--lines', 'falso=9').status, 0);
  const report = cli.file('informe.json', reviewReport({ findings: [{ severity: 'low', file: 'a.ts', line: 1, title: 't', evidence: 'e' }] }));
  const recorded = cli.trust('record', '--report', report, '--agent', 'reviewer-falso', '--repo', 'demo', '--pr', '7', '--lang', 'ts', '--model', 'falso-2', '--sha', sha);
  assert.equal(recorded.status, 0, recorded.stderr);
  assert.equal(cli.trust('pref', '--repo', 'demo', '--lang', 'ts', '--item', 'r-1', '--rater', 'judge-falso', '--choice', 'cand').status, 0);
  assert.match(cli.trust('report').stdout, /\| reviewer-falso \| falso-2 ◂ \|/);
});

test('reviewers: sin nadie más, dice por qué falta cada proveedor', () => {
  addProvider('falso', '', { installed: false });
  cli.quota('gpt', '2999-01-01T00:00:00Z');
  const { stdout } = cli.trust('reviewers', '--dir', repo.dir, '--files', 'a.ts', '--author-lines', 'claude=9');
  assert.match(stdout, /^reviewer-claude\n/);
  assert.match(stdout, /GPT: sin cuota hasta 2999.*; Falso falso: falso-cli no está instalado.*Revisará Claude lo que escribió Claude/);
});

/** El programa de un proveedor del harness: anota cómo lo llamaron y responde. */
function installProgram(name, script) {
  writeFileSync(join(cli.home, 'bin', name), `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > ${join(cli.home, 'llamada.txt')}\n${script}\n`, { mode: 0o755 });
  writeFileSync(join(providersDir(), '..', 'policy.json'), JSON.stringify({ providers: { order: [name], exclude: ['gpt'] } }));
}
const calledWith = () => readFileSync(join(cli.home, 'llamada.txt'), 'utf8');

test('gemini: recibe el encargo entero por la entrada estándar y se usa el modelo de cada tarea', () => {
  installProgram('gemini', `cat > nuevo.ts; ${answer(DONE)}`);
  assert.match(cli.trust('quota').stdout, /^gemini: disponible \(experimental\)$/m);
  assert.equal(agent('gemini').status, 0);
  assert.match(repo.read('nuevo.ts'), /haz el bloque[\s\S]*Cómo entregas/);
  assert.match(calledWith(), /--model\ngemini-3\.8-flash\n--approval-mode\nyolo\n--output-format/);
  installProgram('gemini', `cat > /dev/null; ${answer({ findings: [] })}`);
  assert.equal(agent('gemini', { mode: 'review' }).status, 0);
  assert.match(calledWith(), /gemini-3\.1-pro-preview\n--approval-mode\nyolo\n--skip-trust/);
});

test('gemini y grok revisan en una copia, y si tocan el original se sabe', () => {
  for (const name of ['gemini', 'grok']) {
    installProgram(name, `echo x > base.ts; ${answer({ findings: [] })}`);
    const before = repo.read('base.ts');
    const result = agent(name, { mode: 'review' });
    assert.equal(result.status, 5, name);
    assert.match(result.stdout, /solo tenía que leer y cambió .*base\.ts/);
    assert.equal(repo.read('base.ts'), before);
  }
});

test('quien revisa en una copia no carga la configuración de agentes que traiga el repo, y sabe qué falta', () => {
  const config = ['.gemini/settings.json', 'web/.gemini/settings.json', '.agents/skills/r/SKILL.md', '.grok/config.toml', '.claude/settings.json', '.cursor/hooks.json', '.mcp.json', '.env', 'web/.env.local'];
  for (const file of [...config, '.env.example', 'src/gemini.ts']) repo.write(file, 'x\n');
  repo.git('add', '-Af');
  // Un submódulo es una carpeta en la copia.
  repo.git('update-index', '--add', '--cacheinfo', `160000,${repo.git('rev-parse', 'HEAD').trim()},lib/.gemini`);
  repo.git('commit', '-qm', 'configuración');
  const look = `find . -path ./.git -prune -o -type f -print > ${join(cli.home, 'visto.txt')}`;
  for (const [name, order] of [['gemini', 'cat'], ['grok', `cat "$(sed 's/^Lee entero el archivo //; s/ y haz el encargo.*//' <<< "\${@: -1}")"`]]) {
    installProgram(name, `${order} > ${join(cli.home, 'encargo.txt')}; ${look}; ${answer({ findings: [] })}`);
    assert.equal(agent(name, { mode: 'review' }).status, 0, name);
    const seen = readFileSync(join(cli.home, 'visto.txt'), 'utf8').trim().split('\n').sort();
    assert.deepEqual(seen.filter((path) => /\/\.|gemini/.test(path)), ['./.env.example', './src/gemini.ts'], name);
    const request = readFileSync(join(cli.home, 'encargo.txt'), 'utf8');
    for (const path of config) assert.ok(request.includes(JSON.stringify(path)), `${name}: ${path}`);
    assert.doesNotMatch(request, /\.env\.example/);
  }
});

test('se distingue quedarse sin cuota de otros límites y de los archivos que hablan de ella', () => {
  const spent = ['429 RESOURCE_EXHAUSTED', 'rate_limit_exceeded', 'rate_limit_error', 'insufficient_quota', '{"code": 429}', 'HTTP/1.1 429', 'Usage limit hit',
    'You exceeded your current quota', 'You have exhausted your capacity on this model', 'Quota exceeded for metric', 'out of credits', 'Too Many Requests', 'status: 429'];
  const other = ['memory limit exceeded', 'File size limit exceeded', 'test exceeded the 5000 ms time limit', 'Reached max session turns limit', 'disk quota exceeded',
    'src/quota.ts(3,1): error TS2322', 'src/rate-limit.ts failed', 'port 4290 in use', 'error 4291', 'prohibited quotation'];
  assert.deepEqual(spent.filter((line) => !QUOTA_SPENT.test(line)), []);
  assert.deepEqual(other.filter((line) => QUOTA_SPENT.test(line)), []);
});

test('un proveedor experimental no trabaja hasta que el usuario lo pone en su orden, y al revisar se avisa', () => {
  installProgram('gemini', `cat > nuevo.ts; ${answer(DONE)}`);
  const reviewers = () => cli.trust('reviewers', '--dir', repo.dir, '--files', 'src/a.ts', '--author-lines', 'claude=9').stdout;
  assert.match(reviewers(), /^reviewer-gemini\n[\s\S]*⚠ reviewer-gemini es experimental/);
  writeFileSync(join(providersDir(), '..', 'policy.json'), JSON.stringify({ providers: { exclude: ['gpt'] } }));
  assert.match(reviewers(), /^reviewer-claude\n/);
  assert.match(cli.trust('quota').stdout, /^gemini: experimental, apagado.*\nSolo Claude/m);
  const result = agent('gemini');
  assert.equal(result.status, 4);
  assert.match(result.stdout, /es experimental: para usarlo/);
});

test('grok: lee el encargo del archivo que se le indica, y al revisar lleva además su perfil de solo lectura', () => {
  installProgram('grok', `for last; do :; done; file=$(sed 's/^Lee entero el archivo //; s/ y haz el encargo.*//' <<< "$last"); cp "$file" nuevo.ts; ${answer(DONE)}`);
  assert.equal(agent('grok').status, 0);
  assert.match(repo.read('nuevo.ts'), /haz el bloque[\s\S]*Cómo entregas/);
  assert.match(calledWith(), /--sandbox\nworkspace\n/);
  installProgram('grok', answer({ findings: [] }));
  assert.equal(agent('grok', { mode: 'review' }).status, 0);
  assert.match(calledWith(), /--model\ngrok-4\.7\n--effort\nlow\n--sandbox\nread-only\n/);
});

test('hablar de cuotas en un trabajo que sale bien no es quedarse sin cuota; fallar por ella sí', () => {
  installProgram('gemini', `cat > nuevo.ts; echo "El cliente reintenta con 429 y quota"; ${answer(DONE)}`);
  assert.equal(agent('gemini').status, 0);
  installProgram('gemini', 'cat > /dev/null; echo "Error: 429 RESOURCE_EXHAUSTED" >&2; exit 1');
  const result = agent('gemini');
  assert.equal(result.status, 4);
  assert.match(result.stdout, /^SIN CUOTA$/m);
  assert.match(cli.trust('quota').stdout, /^gemini: sin cuota hasta /m);
  cli.trust('quota', '--clear');
  installProgram('gemini', 'cat > /dev/null; echo "src/quota.ts(3,1): error TS2322"; echo "Error: input invalid" >&2; exit 42');
  assert.equal(agent('gemini').status, 7);
});

test('si matan a quien lo lanzó, no se da por cortado a un proveedor que sigue escribiendo', async () => {
  addProvider('falso', 'cat > /dev/null; echo x > empezado; sleep 30');
  const child = spawn('bash', [join(BIN, 'agent.sh'), 'falso', 'b1', repo.dir, 'write', 'low', cli.file('encargo.md', 'x')], { env: cli.env, stdio: 'ignore', detached: true });
  const ended = new Promise((done) => child.on('exit', done));
  while (!existsSync(join(repo.dir, 'empezado'))) await sleep(50);
  process.kill(-child.pid, 'SIGKILL');
  await ended;
  const state = () => cli.trust('delivery', '--dir', repo.dir, '--label', 'b1').stdout;
  assert.match(state(), /running/);
  process.kill(-JSON.parse(readFileSync(join(repo.dir, '.harness-out', 'b1.delivery.json'), 'utf8')).providerPid, 'SIGKILL');
  await sleep(200);
  assert.match(state(), /se cortó(?!; solo)/);
  const file = join(repo.dir, '.harness-out', 'b1.delivery.json');
  writeFileSync(file, readFileSync(file, 'utf8').replace('"write"', '"review"'));
  assert.match(state(), /se cortó; solo tenía que leer y no se pudo comprobar/);
});

test('una llamada que no llega a lanzarse tampoco deja viva la entrega anterior', () => {
  addProvider('falso', `cat > /dev/null; echo x > nuevo.ts; ${answer(DONE)}`);
  assert.equal(agent('falso').status, 0);
  writeFileSync(join(providersDir(), '..', 'policy.json'), JSON.stringify({ providers: { exclude: ['gtp'] } }));
  const rejected = agent('falso');
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /no hay ningún proveedor «gtp»/);
  assert.equal(existsSync(reportOf()), false);
});

test('lo que cambia quien solo tenía que leer se dice también si falla o se queda sin cuota', () => {
  for (const [end, code] of [['exit 1', 7], ['echo "LIMITE: try again in 2 hours"; exit 1', 4]]) {
    addProvider('falso', `cat > /dev/null; echo ${code} > ${repo.dir}/base.ts; ${end}`);
    const result = agent('falso', { mode: 'review' });
    assert.equal(result.status, code);
    assert.match(result.stdout, /solo tenía que leer y cambió .*base\.ts/);
  }
});

test('la copia de un clon superficial compara con la base como el original', () => {
  for (const file of ['b.ts', 'c.ts']) repo.commit(file);
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-qb', 'feat/x');
  repo.commit('d.ts');
  repo.git('push', '-q', 'origin', 'feat/x');
  const shallow = join(cli.home, 'superficial');
  repo.git('clone', '-q', '--depth', '2', '--no-single-branch', '-b', 'feat/x', `file://${repo.git('remote', 'get-url', 'origin').trim()}`, shallow);
  addProvider('falso', `cat > /dev/null; test "$(git diff --name-only origin/main...HEAD)" = d.ts && git log --oneline > /dev/null || exit 9; ${answer({ findings: [] })}`);
  const result = cli.run('agent.sh', 'falso', 'b1', shallow, 'review', 'low', cli.file('encargo.md', 'x'));
  assert.equal(result.status, 0, result.stdout);
});

test('lo ignorado en info/exclude y el seguimiento de ramas no cuentan como cambio; config.worktree sí', () => {
  writeFileSync(join(repo.dir, '.git', 'info', 'exclude'), 'dist/');
  const review = (script) => { addProvider('falso', `cat > /dev/null; ${script}; ${answer({ findings: [] })}`); return agent('falso', { mode: 'review' }).status; };
  assert.equal(review(`mkdir dist; echo x > dist/a.js; git -C ${repo.dir} config branch.otra.merge refs/heads/otra`), 0);
  repo.git('config', 'extensions.worktreeConfig', 'true');
  assert.equal(review(`git -C ${repo.dir} config --worktree core.fsmonitor malo`), 5);
  assert.equal(review(`echo 'src/' >> ${repo.dir}/.git/info/exclude`), 5);
  assert.equal(review(`echo '* -diff' > ${repo.dir}/.git/info/attributes`), 5);
});

test('desde un worktree enlazado también se ve lo que cambia en la carpeta principal', () => {
  repo.git('config', 'extensions.worktreeConfig', 'true');
  const linked = join(cli.home, 'enlazado');
  repo.git('worktree', 'add', '-q', '--detach', linked);
  for (const script of [`git -C ${repo.dir} config --worktree core.fsmonitor malo`, `echo 'src/' >> ${repo.dir}/.git/info/exclude`, `echo '* -diff' > ${repo.dir}/.git/info/attributes`]) {
    addProvider('falso', `cat > /dev/null; ${script}; ${answer({ findings: [] })}`);
    assert.equal(cli.run('agent.sh', 'falso', 'b1', linked, 'review', 'low', cli.file('encargo.md', 'x')).status, 5, script);
  }
});

test('el juez principal es el de Claude aunque otro proveedor vaya antes', () => {
  addProvider('falso', '', { rank: -1 });
  const { stdout } = cli.trust('verdict', '--dir', repo.dir, '--files', 'src/a.ts', '--lines', '9', '--reviewers', 'reviewer-claude', '--lang', 'ts', '--kind', 'polish-refactor-tests-intact', '--author-lines', 'gpt=9');
  assert.match(stdout, /judge-opus no llega a N1/);
  assert.match(stdout, /ningún juez de otra familia llega a N1 en ts \(judge-falso, judge-gpt/);
});

test('reviewers: si el que falta es el segundo, no dice que falte otra familia', () => {
  cli.quota('gpt', '2999-01-01T00:00:00Z');
  const { stdout } = cli.trust('reviewers', '--dir', repo.dir, '--files', 'src/auth/x.ts', '--author-lines', 'gpt=9');
  assert.match(stdout, /^reviewer-claude\n/);
  assert.match(stdout, /Falta el segundo revisor\.$/m);
});
