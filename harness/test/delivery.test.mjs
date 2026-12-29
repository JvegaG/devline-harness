import './isolate.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { judgeDelivery } from '../bin/lib/delivery.mjs';
import { providerOf } from '../bin/lib/providers.mjs';
import { clean, createCli, createRepo } from './helpers.mjs';

const DONE = { status: 'done', files: ['nuevo.ts'], done: ['a'], pending: [], reused: [], created: [], tests: { command: 'node --test', result: '3 en verde' } };
const GPT = providerOf('gpt');
const QUOTA = '[codex] Codex error: You hit your usage limit, try again in 2 hours';

let repo;
let cli;
beforeEach(() => { repo = createRepo(); cli = createCli(); });
afterEach(clean);

const says = (answer) => `console.log(${JSON.stringify(typeof answer === 'string' ? answer : JSON.stringify(answer))});`;
const writes = (file) => `require('node:fs').writeFileSync(${JSON.stringify(file)}, 'nuevo');`.replace("require('node:fs')", "(await import('node:fs'))");
function gpt(source, { mode = 'write', prompt = 'haz el bloque', label = 'bloque/1' } = {}) {
  cli.codex(source);
  return cli.run('agent.sh', 'gpt', label, repo.dir, mode, 'medium', cli.file('prompt.md', prompt));
}
const delivery = (label = 'bloque/1') => cli.trust('delivery', '--dir', repo.dir, '--label', label);

test('write: solo está hecho si GPT lo dice y dejó cambios', () => {
  const result = gpt(writes('nuevo.ts') + says(DONE));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /done: GPT confirma que terminó/);
  assert.equal(delivery().status, 0);
});

test('write: acabar sin decirlo no cuenta como terminado, y dice qué archivos dejó', () => {
  const result = gpt(writes('nuevo.ts') + says('listo, ya está'));
  assert.equal(result.status, 5);
  assert.match(result.stdout, /sin decir si terminó.*nuevo\.ts/);
  assert.notEqual(delivery().status, 0);
});

test('write: decir que terminó sin tocar nada no cuenta', () => {
  const result = gpt(says(DONE));
  assert.equal(result.status, 5);
  assert.match(result.stdout, /no cambió ningún archivo/);
});

test('write: a medias, lista lo que falta para que lo termine Claude', () => {
  const result = gpt(writes('nuevo.ts') + says({ status: 'incomplete', pending: ['falta el reintento'], reason: 'sin red' }));
  assert.equal(result.status, 6);
  assert.match(result.stdout, /sin red.*falta: falta el reintento/);
  assert.equal(judgeDelivery({ provider: GPT, mode: 'write', status: 0, report: { ...DONE, pending: ['algo'] }, changed: ['a'] }).state, 'incomplete');
});

test('write: confirmar con pendientes, sin criterios, sin pruebas o con archivos de otro bloque no es terminar', () => {
  const state = (extra, changed = ['nuevo.ts']) => judgeDelivery({ provider: GPT, mode: 'write', status: 0, report: { ...DONE, ...extra }, changed }).state;
  assert.equal(state({}), 'done');
  assert.equal(state({ files: ['nuevo.ts'] }, null), 'done');
  assert.equal(state({ pending: 'falta el reintento' }), 'incomplete');
  assert.equal(state({ pending: { falta: 'x' } }), 'incomplete');
  assert.equal(state({ done: [] }), 'unconfirmed');
  assert.equal(state({ files: ['/srv/repo/nuevo.ts'] }), 'done');
  assert.equal(state({ files: ['nuevo.ts:12'] }), 'done');
  assert.equal(state({ files: ['apps/web/nuevo.ts'] }), 'unconfirmed');
  assert.equal(state({ tests: { command: 'x', result: 'pass 9 · fail 3' } }), 'unconfirmed');
  assert.equal(state({ tests: { command: 'x', result: 'pass 9 · fail 0' } }), 'done');
  assert.equal(state({ tests: { command: 'x', result: 'corregidos los 2 fallos; 12 pasan' } }), 'done');
  assert.equal(state({ tests: { command: 'x', result: '3 failed, 5 passed' } }), 'unconfirmed');
  assert.equal(state({ tests: { command: 'x', result: '0 failed, 5 passed' } }), 'done');
  assert.equal(state({ tests: undefined }), 'unconfirmed');
  assert.equal(state({}, ['de-otro.ts']), 'unconfirmed');
});

test('un reintento sin Codex no hereda la entrega anterior', () => {
  assert.equal(gpt(writes('nuevo.ts') + says(DONE)).status, 0);
  cli.env.HARNESS_CODEX_DIR = join(cli.home, 'no-existe');
  assert.equal(gpt(says(DONE)).status, 4);
  assert.notEqual(delivery().status, 0);
});

test('un reintento sin encargo tampoco hereda la entrega anterior', () => {
  assert.equal(gpt(writes('nuevo.ts') + says(DONE)).status, 0);
  assert.equal(cli.run('agent.sh', 'gpt', 'bloque/1', repo.dir, 'write', 'medium', join(cli.home, 'no-existe.md')).status, 1);
  assert.notEqual(delivery().status, 0);
});

test('cuando GPT vuelve a responder, deja de constar sin cuota; un fallo suyo no lo borra', () => {
  cli.quota('gpt', '2999-01-01T00:00:00Z');
  gpt('process.exit(3);');
  assert.equal(cli.trust('quota').status, 4);
  gpt(writes('nuevo.ts') + says(DONE));
  assert.equal(cli.trust('quota').status, 0);
});

test('sin cuota: lo dice, lo recuerda y dice lo que GPT dejó a medias', () => {
  const result = gpt(writes('medio.ts') + says(QUOTA) + 'process.exitCode = 1;');
  assert.equal(result.status, 4);
  assert.match(result.stdout, /^SIN CUOTA$/m);
  assert.match(result.stdout, /medio\.ts/);
  assert.equal(cli.trust('quota').status, 4);
});

test('caída: sale con error aunque hubiera texto', () => {
  const result = gpt(writes('medio.ts') + says(DONE) + 'process.exitCode = 1;');
  assert.equal(result.status, 7);
  assert.match(result.stdout, /Codex falló \(código 1\)/);
});

test('sin el plugin de Codex se sigue con Claude', () => {
  const result = createCli().run('agent.sh');
  assert.notEqual(result.status, 0);
  cli.env.HARNESS_CODEX_DIR = join(cli.home, 'no-existe');
  const missing = cli.run('agent.sh', 'gpt', 'x', repo.dir, 'write', 'low', cli.file('p.md', 'x'));
  assert.equal(missing.status, 4);
  assert.match(missing.stdout, /NO DISPONIBLE\n.*Codex no está instalado.*\nSiguiente: claude/);
});

test('un encargo de 400 KB llega entero, con las bases de diseño y la forma de entregar', () => {
  const echo = `const { readFileSync } = await import('node:fs'); const text = readFileSync(process.argv[process.argv.indexOf('--prompt-file') + 1], 'utf8');
    console.log(JSON.stringify({ size: text.length, reuse: text.includes('Reutiliza antes de crear'), delivery: text.includes('Cómo entregas'), start: text.slice(0, 10) }));`;
  gpt(echo, { prompt: 'x'.repeat(400_000) });
  const { size, reuse, delivery: contract, start } = JSON.parse(repo.read('.harness-out/bloque_1.json'));
  assert.ok(size > 400_000);
  assert.deepEqual([reuse, contract, start], [true, true, '[bloque/1]']);
});

test('review: el encargo lleva siempre las reglas del revisor y las de seguridad, y es de solo lectura', () => {
  const echo = `const { readFileSync } = await import('node:fs'); const text = readFileSync(process.argv[process.argv.indexOf('--prompt-file') + 1], 'utf8');
    console.log(JSON.stringify({ rules: text.includes('La clase, no el caso'), security: text.includes('Seguridad: lo que se revisa siempre'), rubric: text.includes('Rúbrica de calidad'), frontmatter: text.includes('model: opus'), write: process.argv.includes('--write') }));`;
  assert.equal(gpt(echo, { mode: 'review', label: 'land-7' }).status, 0);
  assert.deepEqual(JSON.parse(repo.read('.harness-out/land-7.json')), { rules: true, security: true, rubric: true, frontmatter: false, write: false });
});

test('leer sin informe no sale con éxito, y no deja el de la vez anterior', () => {
  assert.equal(gpt(says({ findings: [] }), { mode: 'read' }).status, 0);
  assert.equal(gpt(says('no he podido'), { mode: 'read' }).status, 5);
  assert.throws(() => repo.read('.harness-out/bloque_1.json'));
});

test('modo desconocido: se rechaza antes de llamar a GPT', () => {
  assert.equal(gpt(says(DONE), { mode: 'escribir' }).status, 1);
});

test('resume: solo da por hecho lo que GPT confirmó; lo demás lo termina Claude', () => {
  gpt(writes('b.ts') + says({ ...DONE, files: ['./b.ts'] }), { label: 'b' });
  gpt(writes('c.ts') + says(QUOTA), { label: 'c' });
  gpt(writes('d.ts') + says('ya'), { label: 'd' });
  const running = (id, extra) => ({ id, status: 'running', ...extra });
  mkdirSync(join(repo.dir, '.harness-out'), { recursive: true });
  const started = { provider: 'gpt', name: 'GPT', mode: 'write', state: 'running', startedAt: new Date().toISOString(), before: null };
  writeFileSync(join(repo.dir, '.harness-out/viva.delivery.json'), JSON.stringify({ ...started, pid: process.pid }));
  writeFileSync(join(repo.dir, '.harness-out/cortada.delivery.json'), JSON.stringify({ ...started, pid: 2 ** 22 + 1 }));
  writeFileSync(join(repo.dir, '.harness-out/forge-r.json'), JSON.stringify({
    phase: 'build', round: 1, maxIterations: 4,
    blocks: [
      { id: 'A', status: 'done' }, { id: 'J', status: 'done', writer: 'gpt', label: 'b' }, { id: 'K', status: 'done', writer: 'gpt', label: 'nunca' }, { id: 'L', status: 'done', writer: 'GPT' }, { id: 'M', status: 'delivered' }, { id: 'N', status: 'done', writer: 'gpt-6.2-sol' }, { id: 'O', status: 'done', writer: 'retirado', label: 'x' }, { id: 'P', status: 'done', writer: 'implementer' }, { id: 'Q', status: 'done', writer: 'gpt+sonnet' }, { id: 'T', status: 'done', writer: '6.2 - ???' }, { id: 'R', status: 'done', writer: 'claude-opus-5-6' }, { id: 'S', status: 'done', writer: 'implementer (claude-opus-5-6[1m])' }, running('B', { writer: 'gpt', label: 'b' }), running('C', { writer: 'gpt', label: 'c' }), running('D', { writer: 'gpt', label: 'd' }),
      running('E', { writer: 'gpt', label: 'viva' }), running('F', { writer: 'gpt', label: 'cortada' }),
      running('G', { writer: 'gpt', label: 'nunca' }), running('H', { writer: 'implementer' }), { id: 'I', status: 'pending' },
    ],
  }));
  const { stdout } = cli.trust('resume', '--dir', repo.dir, '--run', 'r');
  assert.match(stdout, /^Hechos: A, J, P, R, S$/m);
  assert.match(stdout, /- K: .*no consta que su autor lo entregara/);
  assert.match(stdout, /- L: .*no consta/);
  assert.match(stdout, /- N: .*no consta/);
  assert.match(stdout, /- O: .*no consta/);
  assert.match(stdout, /- Q: .*no consta/);
  assert.match(stdout, /- T: .*no consta/);
  assert.match(stdout, /- M: .*«delivered», que no existe/);
  assert.match(stdout, /^Entregados y confirmados.*: B$/m);
  assert.match(stdout, /^Su autor sigue con ellos.*: E$/m);
  assert.match(stdout, /- C: .*sin cuota.*c\.ts/);
  assert.match(stdout, /- D: .*sin decir si terminó/);
  assert.match(stdout, /- F: .*se cortó/);
  assert.match(stdout, /^A relanzar: G, H$/m);
  assert.match(stdout, /^Pendientes: I$/m);
});
