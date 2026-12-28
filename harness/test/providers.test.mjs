import './isolate.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { clean, createCli, createRepo, reviewReport } from './helpers.mjs';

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
const worktrees = () => repo.git('worktree', 'list').split('\n').length;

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
  writeFileSync(join(providersDir(), '..', 'policy.json'), JSON.stringify({ providers: { order: ['dos'], exclude: ['gpt'] } }));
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
  assert.equal(worktrees(), 1);
  assert.match(repo.git('status', '--porcelain'), /^\?\? sin-commit\.ts$/);
});

test('si quien solo tenía que leer cambia algo, su informe no vale y no se deja', () => {
  for (const change of ['echo roto > base.ts', `echo roto > ${repo.dir}/base.ts`]) {
    addProvider('falso', `cat > /dev/null; ${change}; ${answer({ findings: [] })}`);
    const result = agent('falso', { mode: 'review' });
    assert.equal(result.status, 5, result.stdout);
    assert.match(result.stdout, /solo tenía que leer y cambió base\.ts/);
    assert.equal(existsSync(reportOf()), false);
    assert.equal(worktrees(), 1);
  }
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
  assert.match(agent('nadie').stderr, /no hay ningún proveedor «nadie»: claude, gpt/);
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
