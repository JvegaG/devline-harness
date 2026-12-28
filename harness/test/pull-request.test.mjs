import './isolate.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseNumstat } from '../bin/lib/gate.mjs';
import { changedFiles, readPullRequest, reviewGap } from '../bin/lib/pull-request.mjs';

const TRUST = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'trust.mjs');
const temporary = [];
const newDir = () => { const path = mkdtempSync(join(tmpdir(), 'harness-pr-')); temporary.push(path); return path; };
const clean = () => temporary.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true }));

let dir;
const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const sha = (ref = 'HEAD') => git('rev-parse', ref);
function commit(file, text = `${file}\n`) {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
  git('add', '-A');
  git('commit', '-qm', file);
  return sha();
}
const branch = (name) => git('checkout', '-qb', name);

function initRepo(main = 'main') {
  dir = newDir();
  const origin = newDir();
  execFileSync('git', ['init', '-q', '--bare', origin]);
  git('init', '-q', '-b', main);
  for (const [key, value] of [['user.email', 'test@example.com'], ['user.name', 'test'], ['core.hooksPath', '/dev/null'], ['commit.gpgsign', 'false']]) git('config', key, value);
  git('remote', 'add', 'origin', origin);
  commit('base.ts');
  git('push', '-q', 'origin', main);
}

// Git de verdad y GitHub simulado, con lo que GitHub declararía para ese PR.
function pullRequest({ head, base = 'main', headOid = sha(head), baseOid = sha(`origin/${base}`), baseTip = baseOid, stacked = false, fork = false, total = 2 }) {
  const github = (args) => {
    const call = args.join(' ');
    if (call.startsWith('pr view')) return JSON.stringify({ number: 1, headRefName: head, headRefOid: headOid, baseRefName: base, baseRefOid: baseOid, isCrossRepository: fork, changedFiles: total });
    if (call.startsWith('pr list')) return JSON.stringify(stacked ? [{ number: 2 }] : []);
    if (call.includes('/pulls/1/files')) return '{"path":"github.ts","from":null,"additions":1,"deletions":0}\n{"path":"b.ts","from":"src/auth/b.ts","additions":0,"deletions":0}\n';
    if (call.includes('/git/ref/heads/') && baseTip) return `${baseTip}\n`;
    throw new Error(`gh ${call}: HTTP ${baseTip === null ? 404 : 503}`);
  };
  const exec = (cmd, args, cwd) => (cmd === 'gh' ? github(args)
    : execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  const source = readPullRequest({ dir, pr: 1, exec });
  return {
    source,
    paths: () => changedFiles({ dir, source, exec }).map((f) => f.path),
    gap: (reviewed) => reviewGap({ dir, source, sha: reviewed, exec }),
  };
}

beforeEach(() => initRepo());
afterEach(clean);
after(clean);

test('PR: las correcciones locales sin subir entran en la medida', () => {
  branch('feat/a');
  const published = commit('a.ts');
  commit('fix.ts');
  const pr = pullRequest({ head: 'feat/a', headOid: published });
  assert.equal(pr.source.local, true);
  assert.equal(pr.source.ahead, 1);
  assert.deepEqual(pr.paths(), ['a.ts', 'fix.ts']);
});

test('PR: sin rama local se usan los archivos que da GitHub', () => {
  const pr = pullRequest({ head: 'feat/otra-maquina', headOid: 'f'.repeat(40) });
  assert.equal(pr.source.local, false);
  assert.equal(pr.source.diverged, false);
  assert.deepEqual(pr.paths(), ['github.ts', 'b.ts']);
});

test('PR: un push desde otra máquina se nota aunque origin/* siga atrasado aquí', () => {
  branch('feat/a');
  const reviewed = commit('a.ts');
  git('push', '-q', 'origin', 'feat/a');
  const pr = pullRequest({ head: 'feat/a', headOid: 'f'.repeat(40) });
  assert.equal(pr.source.diverged, true);
  assert.match(pr.gap(reviewed), /no contiene lo publicado/);
});

test('PR: una rama local que perdió lo publicado no da por revisado el trabajo nuevo', () => {
  branch('feat/a');
  const reviewed = commit('a.ts');
  git('reset', '-q', '--hard', 'main');
  commit('nuevo.ts');
  assert.match(pullRequest({ head: 'feat/a', headOid: reviewed }).gap(reviewed), /no contiene lo publicado/);
});

test('PR apilado: los commits locales de la rama de abajo no cuentan como del de arriba', () => {
  branch('feat/low');
  const lowPublished = commit('low.ts');
  git('push', '-q', 'origin', 'feat/low');
  commit('low-fix.ts');
  branch('feat/high');
  commit('high.ts');
  assert.deepEqual(pullRequest({ head: 'feat/high', base: 'feat/low', baseOid: lowPublished, stacked: true }).paths(), ['high.ts']);
});

test('PR apilado: sirve aunque la rama de abajo ya no exista en GitHub', () => {
  branch('feat/low');
  const low = commit('low.ts');
  branch('feat/high');
  commit('high.ts');
  assert.deepEqual(pullRequest({ head: 'feat/high', base: 'feat/low', baseOid: low, baseTip: null }).paths(), ['high.ts']);
});

test('PR apilado: tras el squash del de abajo solo queda lo propio', () => {
  branch('feat/low');
  commit('low.ts');
  branch('feat/high');
  commit('high.ts');
  git('checkout', '-q', 'main');
  git('merge', '-q', '--squash', 'feat/low');
  git('commit', '-qm', 'low squashed');
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', 'feat/high');
  git('merge', '-q', '--no-edit', 'main');
  assert.deepEqual(pullRequest({ head: 'feat/high' }).paths(), ['high.ts']);
});

test('PR: un commit local sin subir de la base viaja en el PR si la base no es otro PR', () => {
  for (const base of ['main', 'release']) {
    initRepo(base);
    commit('src/auth/sin-subir.ts');
    branch('feat/a');
    commit('a.ts');
    assert.deepEqual(pullRequest({ head: 'feat/a', base }).paths(), ['a.ts', 'src/auth/sin-subir.ts']);
  }
});

test('PR: con la base recién traída no se cuentan los archivos de la base', () => {
  const oldBase = sha('origin/main');
  branch('feat/a');
  commit('a.ts');
  git('checkout', '-q', 'main');
  commit('de-otro-pr.ts');
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', 'feat/a');
  git('merge', '-q', '--no-edit', 'main');
  assert.deepEqual(pullRequest({ head: 'feat/a', baseOid: oldBase, baseTip: sha('main') }).paths(), ['a.ts']);
});

test('revisión: traer la base no deja nada pendiente; un commit propio sí', () => {
  branch('feat/a');
  const reviewed = commit('a.ts');
  git('checkout', '-q', 'main');
  commit('de-otro-pr.ts');
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', 'feat/a');
  git('merge', '-q', '--no-edit', 'main');
  assert.equal(pullRequest({ head: 'feat/a' }).gap(reviewed), null);
  commit('fix.ts');
  assert.match(pullRequest({ head: 'feat/a' }).gap(reviewed), /^1 commit/);
});

test('revisión: traer una rama de arreglos que no es la base cuenta como trabajo sin revisar', () => {
  branch('feat/a');
  const reviewed = commit('a.ts');
  branch('arreglos');
  commit('f1.ts');
  commit('f2.ts');
  git('checkout', '-q', 'feat/a');
  git('merge', '-q', '--no-ff', '--no-edit', 'arreglos');
  assert.match(pullRequest({ head: 'feat/a' }).gap(reviewed), /^2 commit/);
});

test('revisión: un conflicto resuelto a mano al traer la base también se revisa', () => {
  branch('feat/a');
  const reviewed = commit('base.ts', 'mío\n');
  git('checkout', '-q', 'main');
  commit('base.ts', 'suyo\n');
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', 'feat/a');
  assert.throws(() => git('merge', '-q', '--no-edit', 'main'));
  commit('base.ts', 'mezcla\n');
  assert.match(pullRequest({ head: 'feat/a' }).gap(reviewed), /^1 commit/);
});

test('revisión: sin commit anotado, o con uno que ya no está, no se da por cubierta', () => {
  branch('feat/a');
  const gone = commit('a.ts');
  git('commit', '-q', '--amend', '-m', 'reescrito');
  const pr = pullRequest({ head: 'feat/a' });
  for (const movable of [undefined, 'HEAD', 'feat/a']) assert.match(pr.gap(movable), /no anotó/);
  assert.match(pr.gap(gone), /ya no está en la rama/);
});

test('reviewed: exige el hash del commit revisado, no un nombre que se mueve', () => {
  const env = { ...process.env, HARNESS_LEDGER: join(newDir(), 'l.jsonl') };
  const reviewed = (...extra) => spawnSync('node', [TRUST, 'reviewed', '--repo', 'r', '--pr', '1', '--agents', 'reviewer-gpt', ...extra], { encoding: 'utf8', env });
  for (const extra of [[], ['--sha'], ['--sha', 'HEAD'], ['--sha', 'deadbee']]) {
    assert.equal(reviewed(...extra).status, 1);
    assert.match(reviewed(...extra).stderr, /--sha/);
  }
  assert.equal(reviewed('--sha', 'a'.repeat(40)).status, 0);
});

test('numstat: renombres, binarios y nombres con flecha conservan su ruta de verdad', () => {
  commit('src/auth/rules => helper.ts', 'una\n');
  commit('viejo.ts', 'a\nb\nc\nd\n');
  const from = sha();
  commit('src/auth/rules => helper.ts', 'dos\n');
  git('mv', 'viejo.ts', 'nuevo.ts');
  commit('imagen.bin', '\0\0');
  assert.deepEqual(parseNumstat(git('diff', '--numstat', '-z', from)).sort((a, b) => a.path.localeCompare(b.path)), [
    { path: 'imagen.bin', additions: 0, deletions: 0 },
    { path: 'nuevo.ts', from: 'viejo.ts', additions: 0, deletions: 0 },
    { path: 'src/auth/rules => helper.ts', additions: 1, deletions: 1 },
  ]);
});

test('instalado por enlaces: profile.mjs también responde', () => {
  const link = join(newDir(), 'bin');
  execFileSync('ln', ['-s', dirname(TRUST), link]);
  const output = execFileSync('node', [join(link, 'profile.mjs'), dir, '--json'], { encoding: 'utf8' });
  assert.ok(JSON.parse(output).repo);
});

test('PR de un fork: no se confunde con una rama de aquí que se llama igual', () => {
  const published = sha();
  commit('solo-de-aqui.ts');
  const pr = pullRequest({ head: 'main', headOid: published, fork: true });
  assert.equal(pr.source.local, false);
  assert.equal(pr.source.ahead, 0);
});

test('PR: si la base retrocede en GitHub, un origin/main atrasado no esconde archivos', () => {
  const published = sha();
  commit('src/auth/retirado.ts');
  git('push', '-q', 'origin', 'main');
  branch('feat/a');
  commit('a.ts');
  assert.deepEqual(pullRequest({ head: 'feat/a', baseTip: published }).paths(), ['a.ts', 'src/auth/retirado.ts']);
});

test('revisión: quedarse con el lado de la base en un conflicto borra lo revisado y se revisa', () => {
  branch('feat/a');
  const reviewed = commit('base.ts', 'regla revisada\n');
  git('checkout', '-q', 'main');
  commit('base.ts', 'suyo\n');
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', 'feat/a');
  assert.throws(() => git('merge', '-q', '--no-edit', 'main'));
  git('checkout', '--theirs', 'base.ts');
  git('commit', '-qam', 'merge');
  assert.match(pullRequest({ head: 'feat/a' }).gap(reviewed), /^1 commit/);
});

test('revisión: en una pila, traer el squash de lo que ya estaba no cuenta', () => {
  branch('feat/low');
  commit('base.ts', 'uno\n');
  const low = commit('base.ts', 'dos\n');
  branch('feat/high');
  const reviewed = commit('base.ts', 'tres\n');
  git('checkout', '-q', 'main');
  git('merge', '-q', '--squash', low);
  git('commit', '-qm', 'low squashed');
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', 'feat/high');
  git('merge', '-q', '-s', 'ours', '--no-edit', 'main');
  assert.equal(pullRequest({ head: 'feat/high' }).gap(reviewed), null);
});

test('revisión: tras el squash del de abajo, resolver a su favor borra lo propio y se revisa', () => {
  branch('feat/low');
  const low = commit('base.ts', 'dos\n');
  branch('feat/high');
  const reviewed = commit('base.ts', 'tres\n');
  git('checkout', '-q', 'main');
  commit('base.ts', 'uno\n');
  git('checkout', low, '--', 'base.ts');
  git('commit', '-qm', 'low squashed');
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', 'feat/high');
  assert.throws(() => git('merge', '-q', '--no-edit', 'main'));
  git('checkout', '--theirs', 'base.ts');
  git('commit', '-qam', 'merge');
  assert.match(pullRequest({ head: 'feat/high' }).gap(reviewed), /^1 commit/);
});

test('PR: si falta traer lo último de la base, lo dice en vez de medir mal', () => {
  branch('feat/a');
  commit('a.ts');
  assert.throws(() => pullRequest({ head: 'feat/a', baseTip: 'e'.repeat(40) }).paths(), /git fetch origin main/);
});

test('PR: si GitHub no da todos los archivos, lo dice en vez de medir de menos', () => {
  assert.throws(() => pullRequest({ head: 'feat/otra', headOid: 'f'.repeat(40), total: 3001 }).paths(), /solo da 2 de 3001/);
});

test('PR: si GitHub falla al dar la base, no se mide con una base vieja', () => {
  branch('feat/a');
  commit('a.ts');
  assert.throws(() => pullRequest({ head: 'feat/a', baseTip: '' }).paths(), /HTTP 503/);
});
