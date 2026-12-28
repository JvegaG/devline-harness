import './isolate.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { writingFamilies, authorLinesByFamily, evaluateGate, independenceReason, reviewPasses, reviewerPlan } from '../bin/lib/gate.mjs';
import { POLICY } from '../bin/lib/ledger.mjs';
import { reportProblems } from '../bin/lib/review-report.mjs';
import { BIN, clean, createCli, createRepo, openPr, reviewReport } from './helpers.mjs';

const now = new Date().toISOString();
const MODEL = 'claude-opus-5-6';
const reviewed = (extra) => ({ ts: now, type: 'reviewed', repo: 'demo', pr: '7', agents: ['reviewer-gpt'], model: 'gpt-6.2-astra', security: true, sameFamily: false, ...extra });
const finding = (id, extra) => ({ ts: now, type: 'finding', id, agent: 'reviewer-gpt', repo: 'demo', lang: 'ts', pr: '7', severity: 'high', file: 'a.ts', line: 1, title: `borra datos ${id}`, ...extra });
const authors = (lines) => ({ ts: now, type: 'authors', repo: 'demo', pr: '7', lines });

let repo;
let head;
beforeEach(() => {
  repo = createRepo();
  repo.git('checkout', '-qb', 'feat/a');
  head = repo.commit('README.md', 'texto\n');
});
afterEach(clean);

const cliWith = (...events) => createCli({ events: [authors({ claude: 5 }), ...events], gh: openPr(repo, { head: 'feat/a' }) });
const verdict = (cli, ...extra) => cli.trust('verdict', '--pr', '7', '--dir', repo.dir, '--lang', 'ts', '--kind', 'docs', ...extra);
const reasons = (cli) => JSON.parse(verdict(cli, '--json').stdout).reasons.join('\n');

test('verdict: un grave sin arreglar ni aplazar se dice y quita la elegibilidad', () => {
  const { stdout } = verdict(cliWith(reviewed({ sha: head }), finding('f1'), finding('f2', { severity: 'low' }), finding('f3', { severity: 'medium' })));
  assert.match(stdout, /NO elegible/);
  assert.match(stdout, /2 hallazgo\(s\) graves o medios sin arreglar[\s\S]*f1 high a\.ts:1 borra datos f1[\s\S]*f3 medium/);
  assert.doesNotMatch(stdout, /f2 low/);
});

test('verdict: deja de decirlo si se arregla aquí, se aplaza, se descarta o es estilo; reabrirlo lo devuelve', () => {
  const closings = [{ type: 'resolve', id: 'f1', by: '7' }, { type: 'dismiss', id: 'f1' }, { type: 'label', by: 'human', id: 'f1', label: 'style' }, { type: 'defer', id: 'f1', to: '8' }];
  for (const closing of closings) assert.doesNotMatch(reasons(cliWith(reviewed({ sha: head }), finding('f1'), closing)), /sin arreglar ni aplazar/, closing.type);
  assert.match(reasons(cliWith(reviewed({ sha: head }), finding('f1'), closings[0], { type: 'reopen', id: 'f1' })), /sin arreglar ni aplazar/);
  assert.match(reasons(cliWith(reviewed({ sha: head }), finding('f1'), { type: 'resolve', id: 'f1', by: '99' })), /sin arreglar ni aplazar/);
});

test('verdict y reviewers dicen los fallos aplazados y los heredados', () => {
  const own = cliWith(reviewed({ sha: head }), finding('f1'), { type: 'defer', id: 'f1', to: '8' });
  assert.match(verdict(own).stdout, /^PR 7 NO elegible[\s\S]*\n⚠ Si se mergea, quedan 1 fallo\(s\) conocido\(s\):\n.*lo arregla #8/);
  const inherited = cliWith(finding('f1', { pr: '3' }), { type: 'defer', id: 'f1', to: '7' });
  assert.match(cli(inherited).stdout, /Este PR debe arreglar 1 fallo/);
  assert.match(verdict(inherited).stdout, /Este PR debe arreglar 1 fallo/);
  function cli(c) { return c.trust('reviewers', '--dir', repo.dir, '--pr', '7'); }
});

test('verdict: dice cuando Claude revisó a Claude, y con qué modelo', () => {
  assert.match(reasons(cliWith(reviewed({ sha: head, agents: ['reviewer-claude'], model: MODEL }))), /misma familia.*claude-opus-5-6/);
  assert.doesNotMatch(reasons(cliWith(reviewed({ sha: head }))), /misma familia/);
});

test('verdict: dice cuando solo las correcciones las releyó la misma familia', () => {
  const events = [reviewed({ sha: 'a' }), reviewed({ sha: 'b', agents: ['reviewer-claude'], model: MODEL })];
  assert.match(independenceReason(reviewPasses(events, 'demo', '7'), { claude: 5 }), /la primera revisión fue independiente/);
  assert.equal(independenceReason(reviewPasses(events, 'demo', '7'), { gpt: 5 }), null);
});

test('dos revisores sobre el mismo commit son una pasada y basta con que uno sea de fuera', () => {
  const passes = reviewPasses([reviewed({ sha: 'a' }), reviewed({ sha: 'a', agents: ['reviewer-claude'], model: MODEL, sameFamily: true })], 'demo', '7');
  assert.equal(passes.length, 1);
  assert.equal(independenceReason(passes, { claude: 5 }), null);
});

test('verdict: los revisores salen del ledger; pedirlos por flag no los inventa', () => {
  assert.match(verdict(cliWith(), '--reviewers', 'reviewer-gpt').stdout, /sin revisión registrada/);
});

test('verdict: una revisión sin apartado de seguridad no basta', () => {
  assert.match(reasons(cliWith(reviewed({ sha: head, security: false }))), /áreas de seguridad/);
  assert.doesNotMatch(reasons(cliWith(reviewed({ sha: head }))), /áreas de seguridad/);
});

test('autoría: un PR de solo docs tiene autor, y una familia mal escrita se rechaza', () => {
  const docs = [{ path: 'README.md', additions: 40, deletions: 2 }];
  assert.deepEqual(authorLinesByFamily({ claude: docs }), { claude: 42 });
  assert.deepEqual(reviewerPlan({ profile: { repo: 'r' }, files: ['README.md'], authorLines: { claude: 42 } }).reviewers, ['reviewer-gpt']);
  const typo = createCli().trust('authors', '--repo', 'r', '--pr', '1', '--lines', 'sonnet=50');
  assert.equal(typo.status, 1);
  assert.match(typo.stderr, /familia «sonnet» desconocida/);
});

test('autoría desconocida: no se da por independiente', () => {
  const result = evaluateGate({ profile: { repo: 'r' }, lang: 'ts', kind: 'docs', files: ['a.md'], lines: 1, reviewers: ['reviewer-claude'], authorLines: null, stats: [] });
  assert.match(result.reasons.join(), /autoría desconocida/);
});

const record = (cli, report, ...extra) => cli.trust('record', '--report', cli.file('informe.json', report), '--agent', 'reviewer-gpt', '--repo', 'demo', '--pr', '7', '--lang', 'ts', '--model', 'gpt-6.2-astra', '--sha', head, ...extra);
const bug = { severity: 'high', file: 'a.ts', line: 3, title: 'cualquiera lee lo de otro', evidence: 'GET /a/2 con sesión de 1', category: 'security' };

test('record: guarda hallazgos, notas y seguridad de una vez, y el veredicto los ve', () => {
  const cli = cliWith();
  const result = record(cli, reviewReport({ findings: [bug], quality: [{ module: 'src/a', final: 6.1 }] }));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\[seguridad\] a\.ts:3.*escribe el testigo/);
  assert.match(result.stdout, /\/polish para src\/a \(6\.1\)/);
  assert.deepEqual(cli.events().map((e) => e.type), ['authors', 'finding', 'quality', 'reviewed']);
  assert.match(reasons(cli), /cualquiera lee lo de otro/);
});

test('record: un informe incompleto no deja nada a medias', () => {
  const cli = cliWith();
  const withoutArea = reviewReport({ findings: [bug] });
  withoutArea.security = withoutArea.security.filter(({ area }) => area !== 'permisos');
  const result = record(cli, withoutArea);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /falta el área «permisos»/);
  assert.deepEqual(cli.events().map((e) => e.type), ['authors']);
});

test('record: la segunda pasada cierra lo arreglado y reabre lo que no', () => {
  const cli = cliWith(finding('f1'), finding('f2'), finding('f3', { pr: '3' }), { type: 'defer', id: 'f3', to: '7' });
  record(cli, reviewReport({ previous: [{ id: 'f1', fixed: true, evidence: 'a.ts:1 valida' }, { id: 'f2', fixed: false, evidence: 'sigue' }, { id: 'f3', fixed: true, evidence: 'hecho' }] }));
  const { stdout } = verdict(cli);
  assert.match(stdout, /1 hallazgo\(s\) graves[\s\S]*f2 high/);
  assert.doesNotMatch(stdout, /f1 high|debe arreglar/);
  const other = record(cliWith(finding('f9', { pr: '4' })), reviewReport({ previous: [{ id: 'f9', fixed: true, evidence: 'x' }] }));
  assert.match(other.stderr, /no son de este PR/);
});

test('record: la misma revisión no se anota dos veces', () => {
  const cli = cliWith();
  assert.equal(record(cli, reviewReport()).status, 0);
  assert.match(record(cli, reviewReport()).stderr, /ya tiene registrada/);
});

test('informe: un área de seguridad mal sin hallazgo que la recoja no pasa', () => {
  const report = reviewReport();
  report.security[0] = { area: 'entradas', applies: true, ok: false, evidence: 'sin límite' };
  assert.match(reportProblems(report).join(), /ningún hallazgo lo recoge/);
  const ofArea = (area) => ({ ...bug, category: 'security', area });
  assert.deepEqual(reportProblems({ ...report, findings: [ofArea('entradas')] }), []);
  assert.match(reportProblems({ ...report, findings: [ofArea('red')] }).join(), /ningún hallazgo lo recoge/);
  assert.match(reportProblems({ ...report, previous: [{ id: 'x', fixed: false, evidence: 'e' }] }).join(), /ningún hallazgo lo recoge/);
  report.security[0].previous = 'x';
  assert.deepEqual(reportProblems({ ...report, previous: [{ id: 'x', fixed: false, evidence: 'e' }] }), []);
  report.security[0] = { area: 'entradas', applies: true, ok: true, evidence: ' ' };
  assert.match(reportProblems(report).join(), /no dice qué se miró/);
});

test('las áreas de security.md son las que exige la política', () => {
  const table = [...readFileSync(join(BIN, '..', 'security.md'), 'utf8').matchAll(/^\| `([a-z-]+)`/gm)].map(([, area]) => area);
  assert.deepEqual(table.sort(), [...POLICY.land.securityAreas].sort());
});

test('verdict: con --files no se da por comprobado qué commit se revisó', () => {
  assert.match(verdict(cliWith(reviewed({ sha: head })), '--files', 'a.ts', '--lines', '1').stdout, /con --files no se comprueba/);
});

const activity = (...rows) => ({ '/activity?': rows.map((row) => row.join(' ')).join('\n') });

test('pushes: traer main tras un merge no cuenta; con algo propio, sí', () => {
  repo.git('checkout', '-q', 'main');
  repo.commit('de-otro-pr.ts');
  repo.git('push', '-q', 'origin', 'main');
  repo.git('checkout', '-q', 'feat/a');
  const fix = repo.commit('fix.ts');
  repo.git('merge', '-q', '--no-edit', 'main');
  const withBase = repo.sha();
  const pushes = (gh) => createCli({ gh }).trust('pushes', '--dir', repo.dir, '--pr', '7');

  const pending = pushes({ ...openPr(repo, { head: 'feat/a', headOid: fix }), ...activity(['push', '2026-12-21T10:00:00Z', head, fix]) });
  assert.equal(pending.status, 0, pending.stderr);
  assert.match(pending.stdout, /push 2 de 2 · 2 commit\(s\) locales sin subir que solo traen main\. No gasta push/);

  const uploaded = pushes({ ...openPr(repo, { head: 'feat/a' }), ...activity(['push', '2026-12-21T10:00:00Z', fix, withBase]) });
  assert.match(uploaded.stdout, /push 1 de 2 \(y 1 que solo trajeron la base/);

  const mixed = pushes({ ...openPr(repo, { head: 'feat/a' }), ...activity(['push', '2026-12-21T10:00:00Z', head, withBase]) });
  assert.equal(mixed.status, 3);
  assert.match(mixed.stdout, /push 2 de 2 ·.*Tope alcanzado/);
});

test('un hallazgo sin archivo o sin línea no se puede seguir después', () => {
  const problems = (where) => reportProblems(reviewReport({ findings: [{ severity: 'low', title: 't', evidence: 'e', ...where }] })).join();
  assert.match(problems({ file: 'a.ts' }), /sin archivo y línea/);
  assert.match(problems({ line: 3 }), /sin archivo y línea/);
  assert.equal(problems({ file: 'a.ts', line: 3 }), '');
});

test('una familia cuenta como autora justo en el umbral', () => {
  const share = POLICY.mixedAuthorShare * 100;
  assert.deepEqual(writingFamilies({ gpt: 100 - share, claude: share }), ['gpt', 'claude']);
  assert.deepEqual(writingFamilies({ gpt: 101 - share, claude: share - 1 }), ['gpt']);
});

test('verdict: un grave heredado sin confirmar quita la elegibilidad, y sale también en --json', () => {
  const cli = cliWith(reviewed({ sha: head }), finding('f1', { pr: '3' }), { type: 'defer', id: 'f1', to: '7' });
  assert.match(reasons(cli), /sin arreglar ni aplazar[\s\S]*f1 high.*demo#3/);
  assert.match(JSON.parse(verdict(cli, '--json').stdout).knownFailures.join(), /debe arreglar 1 fallo/);
  assert.match(verdict(cli).stdout, /^PR \S+ NO elegible[\s\S]*debe arreglar 1 fallo/);
});

test('record: un heredado que se arregló y vuelve a fallar se reabre', () => {
  const cli = cliWith(finding('f1', { pr: '3' }), { type: 'defer', id: 'f1', to: '7' }, { type: 'resolve', id: 'f1', by: 'demo#7' });
  assert.equal(record(cli, reviewReport({ previous: [{ id: 'f1', fixed: false, evidence: 'ha vuelto' }] })).status, 0);
  assert.match(reasons(cli), /f1 high/);
});

test('un hallazgo propio solo lo cierra quien relee el arreglo, y en otro commit', () => {
  const cli = cliWith(finding('f1', { sha: head }));
  assert.match(cli.trust('resolve', 'f1', '--pr', '7').stderr, /lo cierra quien relee/);
  assert.match(record(cli, reviewReport({ previous: [{ id: 'f1', fixed: true, evidence: 'x' }] })).stderr, /en este mismo commit/);
  assert.match(reasons(cli), /f1 high/);
});

test('record: una fila que no es un objeto no deja nada a medias', () => {
  for (const extra of [{ failurePaths: [null] }, { tests: [null] }, { tests: [{ criterion: 'x' }] }, { findings: ['x'] }]) {
    const cli = cliWith();
    assert.equal(record(cli, reviewReport(extra)).status, 1, JSON.stringify(extra));
    assert.deepEqual(cli.events().map((e) => e.type), ['authors']);
  }
});

test('independencia: una corrección de pocas líneas también tiene autor', () => {
  const events = [reviewed({ sha: 'a', agents: ['reviewer-claude'], model: MODEL }), reviewed({ sha: 'b', agents: ['reviewer-claude'], model: MODEL })];
  assert.match(independenceReason(reviewPasses(events, 'demo', '7'), { gpt: 100, claude: 1 }), /también escribió en el PR/);
  assert.equal(independenceReason(reviewPasses(events, 'demo', '7'), { gpt: 100 }), null);
});

test('quien no entregó informe no aporta independencia a quien sí', () => {
  const passes = reviewPasses([reviewed({ sha: 'a', agents: ['reviewer-claude'], model: MODEL }), reviewed({ sha: 'a', security: false })], 'demo', '7');
  assert.deepEqual(passes[0].agents, ['reviewer-claude']);
  assert.match(independenceReason(passes, { claude: 5 }), /misma familia/);
});

test('el modelo de cada revisor es el que revisó este PR, no el de otro con el mismo commit', () => {
  const [pass] = reviewPasses([reviewed({ sha: 'a' }), { ...reviewed({ sha: 'a', model: 'gpt-9' }), pr: '8' }], 'demo', '7');
  assert.equal(pass.modelOf.get('reviewer-gpt'), reviewed({}).model);
});

test('defer: aplazar un hallazgo a su propio PR no lo quita de los abiertos', () => {
  const cli = cliWith(reviewed({ sha: head }), finding('f1'));
  for (const to of ['7', 'demo#7']) assert.match(cli.trust('defer', 'f1', '--to', to, '--reason', 'x').stderr, /es de ese mismo PR/);
  assert.equal(cli.trust('defer', 'f1', '--to', '8', '--reason', 'x').status, 0);
});

test('verdict: lo descartado sin juzgar se dice, venga de quien venga', () => {
  const dismissed = (...more) => verdict(cliWith(reviewed({ sha: head }), finding('f1'), { type: 'dismiss', id: 'f1' }, ...more)).stdout;
  assert.match(dismissed(), /1 hallazgo\(s\) graves o medios descartados sin arreglar[\s\S]*f1 high/);
  assert.doesNotMatch(dismissed({ type: 'label', by: 'human', id: 'f1', label: 'false' }), /descartados/);
});

test('verdict: un criterio del ticket sin cumplir quita la elegibilidad', () => {
  const cli = cliWith();
  assert.equal(record(cli, reviewReport({ ticketCoverage: [{ criterion: 'C1 rearma', met: false, evidence: 'no' }, { criterion: 'C2', met: true, evidence: 'sí' }] })).status, 0);
  assert.match(reasons(cli), /sin cumplir.*: C1 rearma$/m);
});

test('verdict: con correcciones y la autoría de antes, dice que no se sabe quién las escribió', () => {
  const passes = [reviewed({ sha: 'a'.repeat(40) }), reviewed({ sha: head })];
  assert.match(reasons(cliWith(...passes)), /la autoría es anterior/);
  assert.doesNotMatch(reasons(cliWith(passes[0], authors({ gpt: 5, claude: 1 }), passes[1])), /la autoría es anterior/);
  assert.doesNotMatch(reasons(cliWith(passes[1])), /la autoría es anterior/);
});

test('verdict: una rama local sin revisión registrada tampoco es elegible', () => {
  const local = createCli().trust('verdict', '--dir', repo.dir, '--lang', 'ts', '--kind', 'docs', '--files', 'README.md', '--lines', '1', '--reviewers', 'reviewer-gpt', '--author-lines', 'claude=1');
  assert.match(local.stdout, /sin revisión registrada/);
});

test('verdict: el criterio sin cumplir sigue ahí hasta que otra pasada diga que se cumple', () => {
  const cli = cliWith(authors({ claude: 5 }));
  const cover = (met, criterion = 'C1') => ({ ticketCoverage: [{ criterion, met, evidence: 'x' }] });
  const at = (sha, report) => cli.trust('record', '--report', cli.file('i.json', reviewReport(report)), '--agent', 'reviewer-gpt', '--repo', 'demo', '--pr', '7', '--lang', 'ts', '--model', 'gpt-6.2-astra', '--sha', sha);
  at('a'.repeat(40), cover(false)); at('b'.repeat(40), {});
  assert.match(reasons(cli), /sin cumplir/);
  at('d'.repeat(40), cover(true, 'C2'));
  assert.match(reasons(cli), /sin cumplir[^\n]*C1/);
  at('c'.repeat(40), cover(true, 'c1 · guarda el dato'));
  assert.doesNotMatch(reasons(cli), /sin cumplir/);
});

test('verdict: también se dice lo descartado que otro PR le dejó o que el dueño dio por válido, no lo arreglado', () => {
  const out = (...events) => verdict(cliWith(reviewed({ sha: head }), ...events, { type: 'dismiss', id: 'f1' })).stdout;
  assert.match(out(finding('f1', { pr: '3' }), { type: 'defer', id: 'f1', to: '7' }), /descartados[\s\S]*f1 high/);
  assert.match(out(finding('f1'), { type: 'label', by: 'human', id: 'f1', label: 'valid' }), /descartados[\s\S]*f1 high/);
  assert.doesNotMatch(out(finding('f1'), { type: 'resolve', id: 'f1', by: 'demo#7' }), /descartados/);
});

test('verdict: la autoría tiene que ser posterior a la penúltima revisión, no solo a la primera', () => {
  const [a, b] = ['a', 'b'].map((c) => reviewed({ sha: c.repeat(40) }));
  assert.match(reasons(cliWith(a, authors({ gpt: 5, claude: 1 }), b, reviewed({ sha: head }))), /la autoría es anterior/);
  const elsewhere = { ...authors({ gpt: 1 }), pr: '8' };
  assert.match(reasons(cliWith(a, authors({ gpt: 5 }), b, elsewhere, reviewed({ sha: head }))), /la autoría es anterior/);
  assert.doesNotMatch(reasons(cliWith(a, b, authors({ gpt: 5, claude: 1 }), reviewed({ sha: head }))), /la autoría es anterior/);
});

test('record: el informe tiene que decir qué criterios comprobó, y avisa si no comprobó ninguno', () => {
  const cli = cliWith();
  const { ticketCoverage, ...without } = reviewReport();
  assert.deepEqual(ticketCoverage, []);
  assert.match(record(cli, without).stderr, /falta «ticketCoverage»/);
  assert.match(record(cli, reviewReport()).stdout, /no comprueba ningún criterio/);
  assert.doesNotMatch(record(cli, reviewReport({ ticketCoverage: [{ criterion: 'C1', met: true, evidence: 'a.ts:1' }] })).stdout, /ningún criterio/);
});
