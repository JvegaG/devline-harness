import './isolate.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { computeStats, levelOf, precisionOf } from '../bin/lib/stats.mjs';
import { POLICY } from '../bin/lib/ledger.mjs';
import { polishCandidates } from '../bin/lib/runs.mjs';
import { sweep, unansweredEscapes } from '../bin/lib/sweep.mjs';
import { clean, createCli, createRepo, sweepExec } from './helpers.mjs';

afterEach(clean);

const NOW = Date.parse('2026-12-05T12:00:00Z');
const ts = '2026-12-04T12:00:00Z';
const range = (n) => Array.from({ length: n }, (_, i) => i);

function swept(n, { result = 'addressed', label = 'valid', judged = n, model = 'gpt-1', prefix = result } = {}) {
  return range(n).flatMap((i) => {
    const id = `${prefix}-${model}-${i}`;
    return [
      { ts, type: 'finding', id, agent: 'reviewer-gpt', model, repo: 'r1', lang: 'ts', pr: '1', severity: 'medium', file: 'a.ts', line: 1 },
      { ts, type: 'autolabel', id, result },
      ...(i < judged ? [{ ts, type: 'label', id, label, by: 'human' }] : []),
    ];
  });
}
const seed = (model = 'gpt-1') => ({ ts, type: 'seed', agent: 'reviewer-gpt', model, repo: 'r1', lang: 'ts', seeded: 12, found: 12, seededHigh: 12, foundHigh: 12 });
const row = (events, repo = '*') => computeStats(events, NOW).stats.find((s) => s.repo === repo && s.current);

test('precisión: atendido no significa acertado; sin lo que juzgó el dueño no hay cifra', () => {
  const s = row(swept(60, { judged: 0 }));
  assert.equal(s.precision, null);
  assert.equal(s.addressedShare, 1);
  assert.match(s.missing.join(), /20 juzgados por usted más.*precisión sin medir \(5 por juzgar\)/);
});

test('precisión: los no atendidos sin juzgar impiden dar la cifra en vez de desaparecer', () => {
  const s = row([...swept(40), ...swept(20, { result: 'unaddressed', judged: 2 })]);
  assert.equal(s.precision, null);
  assert.equal(s.unjudged, 18);
});

test('precisión: cada grupo pesa por su tamaño, no por cuánto se juzgó de él', () => {
  const groups = { addressed: { findings: 90, judged: 10, valid: 10 }, unaddressed: { findings: 10, judged: 10, valid: 0 }, unswept: { findings: 7, judged: 0, valid: 0 } };
  assert.deepEqual(precisionOf(groups), { precision: 0.9, missing: 0 });
});

test('precisión: lo que el dueño eligió juzgar antes del sweep no da una cifra', () => {
  const groups = { addressed: { findings: 0, judged: 0, valid: 0 }, unaddressed: { findings: 0, judged: 0, valid: 0 }, unswept: { findings: 1000, judged: 1, valid: 1 } };
  assert.equal(precisionOf(groups).precision, null);
});

test('una revisión limpia con otro modelo ya es el modelo actual', () => {
  const clean = { ts, type: 'reviewed', repo: 'r1', pr: '2', agents: ['reviewer-gpt'], model: 'gpt-2', lang: 'ts', sha: 'x', security: true };
  const { stats } = computeStats([...swept(3), clean], NOW);
  assert.deepEqual(stats.filter((s) => s.repo === '*').map((s) => [s.model, s.current]), [['gpt-1', false], ['gpt-2', true]]);
});

test('nivel: hace falta un mínimo juzgado por el dueño', () => {
  assert.equal(row([...swept(50, { judged: 19 }), seed()]).level, 'N0');
  assert.equal(row([...swept(50, { judged: 20 }), seed()]).level, 'N1');
});

test('cada modelo tiene su fila: cambiar de modelo no borra lo medido del anterior', () => {
  const events = [...swept(50, { model: 'gpt-1' }), seed('gpt-1'), ...swept(3, { model: 'gpt-2' })];
  const { stats } = computeStats(events, NOW);
  assert.equal(levelOf(stats, 'reviewer-gpt', 'r1', 'ts'), 0);
  assert.equal(levelOf(stats, 'reviewer-gpt', 'r1', 'ts', 'gpt-1'), 1);
  assert.deepEqual(stats.filter((s) => s.repo === '*').map((s) => [s.model, s.findings, s.current]), [['gpt-1', 50, false], ['gpt-2', 3, true]]);
});

test('un escape cuenta contra todos los modelos de ese agente', () => {
  const escape = { ts, type: 'escape', agent: 'reviewer-gpt', repo: 'r1', lang: 'ts', severity: 'medium' };
  const { stats } = computeStats([...swept(50), seed(), ...swept(1, { model: 'gpt-2' }), escape], NOW);
  assert.equal(levelOf(stats, 'reviewer-gpt', 'r1', 'ts', 'gpt-1'), 0);
});

test('los hallazgos de la misma familia se cuentan aparte', () => {
  const events = swept(5).map((e) => (e.type === 'finding' && e.id.endsWith('-0') ? { ...e, sameFamily: true } : e));
  assert.equal(row(events).sameFamilyFindings, 1);
});

test('jueces: un voto por candidato aunque se compare en los dos órdenes', () => {
  const vote = (rater, i, choice) => ({ ts, type: 'pref', repo: 'r1', lang: 'ts', item: `p-${i}`, rater, choice });
  const judge = (n, agrees) => computeStats(range(n).flatMap((i) => [vote('human', i, 'cand'), vote('judge-opus', i, 'base'), vote('judge-opus', i, agrees(i) ? 'cand' : 'base')]), NOW).stats.find((s) => s.repo === '*');
  assert.deepEqual([judge(10, () => true).judgePairs.length, judge(10, () => true).level], [10, 'N0']);
  assert.equal(judge(20, (i) => i > 0).level, 'N1');
  assert.equal(judge(20, (i) => i > 5).level, 'N0');
});

test('/polish: solo entra por nota; pulirlo lo saca', () => {
  const quality = (score) => ({ ts, type: 'quality', repo: 'r1', module: 'src', score });
  const iters = range(3).map((round) => ({ ts, type: 'iter', harness: 'forge', repo: 'r1', task: 'src', cause: 'gate', round }));
  assert.equal(polishCandidates([...iters, quality(6)], 'r1').length, 1);
  assert.equal(polishCandidates([...iters, quality(6), quality(9)], 'r1').length, 0);
  assert.equal(polishCandidates(iters, 'r1').length, 0);
});

test('/polish: a igual nota va antes el módulo que más se corrige, sin contar los cortes de cuota ni otros harness', () => {
  const quality = (module) => ({ ts, type: 'quality', repo: 'r1', module, score: 5 });
  const iter = (task, extra) => ({ ts, type: 'iter', harness: 'forge', repo: 'r1', task, cause: 'gate', ...extra });
  const low = { ts, type: 'finding', id: 'x', repo: 'r1', severity: 'low', file: 'src/c/a.ts' };
  const events = [quality('src/a'), quality('src/b'), quality('src/c'), iter('src/b'), iter('src/b'), iter('src/a', { cause: 'quota' }), iter('src/a', { harness: 'polish' }), low];
  assert.deepEqual(polishCandidates(events, 'r1').map((c) => [c.module, c.iterations]), [['src/b', 2], ['src/c', 0], ['src/a', 0]]);
});

test('la ventana de datos incluye su primer instante y nada anterior', () => {
  const at = (time) => computeStats([{ ...swept(1)[0], ts: new Date(time).toISOString() }], NOW).stats.length;
  const start = NOW - POLICY.dataWindowDays * 86_400_000;
  assert.ok(at(start));
  assert.equal(at(start - 1), 0);
});

const REVIEW = '2026-12-01T00:00:00Z';
const found = (id, line, at = REVIEW) => ({ ts: at, type: 'finding', id, agent: 'reviewer-gpt', repo: 'r1', lang: 'ts', pr: '7', severity: 'high', file: 'a.ts', line });
const reviewedPr = (pr) => ({ ts: REVIEW, type: 'reviewed', repo: 'r1', pr, agents: ['reviewer-claude'] });
const COMMITS = [{ oid: 'c1', committedDate: '2026-12-01T10:00:00Z' }];
const FIX = 'abc1234\tfix: a.ts crash\ndef5678\tfeat: other (#7)\n';
function run(events, { exec, ...options } = {}) {
  const written = [];
  const rows = [...sweep({ dir: '.', repo: 'r1', exec: sweepExec(exec), events, write: (...e) => written.push(...e), ...options })];
  return { rows, written };
}

test('sweep: marca atendidos y no atendidos, propone escapes y respeta dry-run', () => {
  const options = { exec: { log: FIX, commits: COMMITS } };
  const { rows: [first], written } = run([found('f1', 12), found('f2', 90)], options);
  assert.deepEqual([first.addressed, first.unaddressed, first.escapes.length], [['f1'], ['f2'], 1]);
  assert.deepEqual(written.map((e) => e.type), ['autolabel', 'autolabel', 'escape-candidate', 'sweep']);
  assert.deepEqual(run([found('f1', 12)], { ...options, dryRun: true }).written, []);
});

test('sweep: un arreglo anterior al hallazgo no lo atiende', () => {
  const { rows: [first] } = run([found('f1', 12), found('f2', 12, '2026-12-01T11:00:00Z')], { exec: { commits: COMMITS } });
  assert.deepEqual([first.addressed, first.unaddressed], [['f1'], ['f2']]);
});

test('sweep: lo que el revisor confirmó arreglado cuenta como atendido aunque cambiara otra línea', () => {
  const { rows: [first] } = run([found('f1', 90), { type: 'resolve', id: 'f1', by: 'r1#7' }], { exec: { commits: COMMITS } });
  assert.deepEqual(first.addressed, ['f1']);
});

test('sweep: sin nada por etiquetar no pide los commits a GitHub', () => {
  const calls = [];
  run([found('f1', 12), { type: 'autolabel', id: 'f1', result: 'addressed' }], { exec: { commits: COMMITS, calls } });
  assert.deepEqual(calls.filter((c) => /^gh (pr view|api .*commits)/.test(c)), []);
});

test('sweep: un PR ya cerrado no se vuelve a mirar, y uno todavía en su semana sí', () => {
  const sweptAt = (ts) => run([reviewedPr('8'), { ts, type: 'sweep', repo: 'r1', pr: '8', mergedAt: '2026-12-02T00:00:00Z' }]).rows.length;
  assert.equal(sweptAt('2026-12-20T00:00:00Z'), 0);
  assert.equal(sweptAt('2026-12-03T00:00:00Z'), 1);
});

test('sweep: solo es escape si corrige líneas de ese PR y no son tests', () => {
  const escapes = (exec, options) => run([reviewedPr('8')], { exec: { log: FIX, ...exec }, ...options }).rows[0].escapes;
  assert.deepEqual(escapes({}).map((e) => e.reviewers), [['reviewer-claude']]);
  assert.equal(escapes({ author: 'otro' }).length, 0);
  assert.equal(escapes({}, { testPatterns: ['^a\\.ts$'] }).length, 0);
});

test('sweep: con un merge sin squash, las líneas son de los commits de la rama', () => {
  const escapes = (parents) => run([reviewedPr('8')], { exec: { log: FIX, author: 'rama2', parents } }).rows[0].escapes.length;
  assert.equal(escapes('p1 p2'), 1);
  assert.equal(escapes('p1'), 0);
});

test('sweep: entrega cada PR al terminarlo y un error en uno no para los demás', () => {
  const exec = sweepExec({ log: FIX });
  let fails = true;
  const flaky = (cmd, args) => { if (args[0] === 'diff' && fails) { fails = false; throw new Error('se cayó'); } return exec(cmd, args); };
  const written = [];
  const rows = sweep({ dir: '.', repo: 'r1', exec: flaky, events: [reviewedPr('7'), reviewedPr('8')], write: (...e) => written.push(...e) });
  assert.match(rows.next().value.status, /^error \(se cayó/);
  assert.deepEqual(written, []);
  assert.equal(rows.next().value.status, 'merged');
  assert.ok(written.length);
});

const candidate = (pr, extra) => ({ type: 'escape-candidate', repo: 'r1', pr, sha: 'abc1234def', subject: 'fix: x', lines: 5, reviewers: ['reviewer-gpt'], ...extra });

test('escapes: siguen pendientes hasta que el dueño dice sí o no a ese PR', () => {
  const pending = (...events) => unansweredEscapes([candidate('7'), candidate('8'), candidate('9', { lines: undefined }), ...events], 'r1').map((e) => e.pr);
  assert.deepEqual(pending(), ['7', '8']);
  assert.deepEqual(pending({ type: 'escape', agent: 'reviewer-gpt', repo: 'r1', pr: '7', sha: 'abc1234' }), ['8']);
  assert.deepEqual(pending({ type: 'escape', agent: 'reviewer-claude', repo: 'r1', pr: '7', sha: 'abc1234' }), ['7', '8']);
  assert.deepEqual(pending({ type: 'escape-rejected', repo: 'r1', pr: '8', sha: 'abc1234def' }), ['7']);
});

test('escapes: dos arreglos con el mismo principio de hash son dos preguntas, y contestar por uno no cierra el otro', () => {
  const [one, other] = ['1234567aaa', '1234567bbb'].map((sha) => candidate('7', { sha, repo: 'demo' }));
  assert.deepEqual(unansweredEscapes([one, other, { ...one, type: 'escape-rejected' }], 'demo').map((e) => e.sha), ['1234567bbb']);
  const cli = createCli({ events: [one, other] });
  const reject = (sha) => cli.trust('escape', '--reject', sha, '--repo', 'demo', '--pr', '7');
  assert.match(reject('1234567').stderr, /vale para 2 commits/);
  assert.equal(reject('1234567a').status, 0);
  assert.equal(cli.events().at(-1).sha, '1234567aaa');
});

test('sweep: un candidato antiguo sin medir se vuelve a medir con --rescan', () => {
  const old = candidate('8', { lines: undefined });
  const { rows } = run([reviewedPr('8'), old], { exec: { log: FIX }, rescan: true });
  assert.equal(rows[0].escapes.length, 1);
});

test('sweep: que traer main tocara la línea no dice que este PR la arreglara', () => {
  const addressed = (commitParents) => run([reviewedPr('8'), { ...found('f1', 10), pr: '8' }], { exec: { commits: COMMITS, commitParents } }).rows.find((r) => r.pr === '8').addressed;
  assert.deepEqual([addressed(1), addressed(2)], [['f1'], []]);
});

test('sweep: hace falta corregir escapeMinLines líneas del PR para preguntar', () => {
  // Cuentan las líneas quitadas y la vecina de lo añadido: dos quitadas son tres.
  const asked = (corrected) => run([reviewedPr('8')], { exec: { log: FIX, corrected } }).rows[0].escapes.map((e) => e.lines);
  assert.deepEqual(asked(2), [POLICY.escapeMinLines]);
  assert.deepEqual(asked(1), []);
});

test('sweep: un PR que ya no cabe en la lista se pregunta aparte', () => {
  const prs = range(1000).map((i) => String(i + 100));
  const prInfo = { number: 8, state: 'MERGED', mergedAt: '2026-12-02T00:00:00Z', mergeCommit: { oid: 'own' } };
  assert.equal(run([reviewedPr('8')], { exec: { log: FIX, prs, prInfo } }).rows[0].status, 'merged');
});

test('sweep: sin lo último publicado no cierra nada', () => {
  const exec = sweepExec({ log: FIX });
  const stale = (cmd, args) => { if (args[0] === 'cat-file') throw new Error('no está'); return exec(cmd, args); };
  assert.throws(() => [...sweep({ dir: '.', repo: 'r1', exec: stale, events: [reviewedPr('8')], write: () => assert.fail('no debe escribir') })], /git fetch origin main/);
});

test('sweep: en un merge normal cada línea se cuenta una vez', () => {
  const lines = run([reviewedPr('8')], { exec: { log: FIX, parents: 'p1 p2' } }).rows[0].escapes.map((e) => e.lines);
  assert.deepEqual(lines, run([reviewedPr('8')], { exec: { log: FIX } }).rows[0].escapes.map((e) => e.lines));
});

test('sweep en la terminal: repite los escapes sin respuesta y los aplazados abiertos', () => {
  const events = [candidate('7', { repo: 'demo' }), candidate('8', { repo: 'demo' }), { ...found('f1', 1), repo: 'demo', title: 'pierde el aviso' }, { type: 'defer', id: 'f1', to: '9' }];
  const repo = createRepo();
  const gh = { 'repo view': 'main', 'git/ref/heads/main': repo.sha(), 'pr list': [], 'issues/9': 'closed' };
  const cli = createCli({ events, gh });
  const { dir } = repo;
  const { stdout, stderr } = cli.trust('sweep', '--dir', dir);
  assert.match(stdout, /1 arreglo\(s\) por confirmar[\s\S]*abc1234d «fix: x» corrige líneas de #7 \(5; reviewer-gpt\), #8 \(5/, stderr);
  assert.match(stdout, /#9 ya está cerrado y nadie confirmó que arregle f1/);
  assert.equal(cli.trust('escape', '--reject', 'abc1234def', '--repo', 'demo', '--pr', '7,8', '--reason', 'ya se sabía').status, 0);
  assert.doesNotMatch(cli.trust('sweep', '--dir', dir).stdout, /por confirmar/);
});

test('sweep en la terminal: un PR que falla se dice y se reintenta', () => {
  const repo = createRepo();
  const cli = createCli({ events: [{ ...reviewedPr('7'), repo: 'demo' }], gh: { 'repo view': 'main', 'git/ref/heads/main': repo.sha(), 'pr list': [] } });
  assert.match(cli.trust('sweep', '--dir', repo.dir).stdout, /#7: error \(GitHub no lo conoce\); no se escribió nada/);
  assert.deepEqual(cli.events().map((e) => e.type), ['reviewed']);
});

test('report: dice «sin medir» y separa atendidos de juzgados', () => {
  const recent = new Date().toISOString();
  const cli = createCli({ events: swept(6, { judged: 1 }).map((e) => ({ ...e, ts: recent })) });
  assert.match(cli.trust('report').stdout, /\| reviewer-gpt \| gpt-1 ◂ \| \* \| ts \| 6 \| 100% \| 0 \| 1 válidos de 1 \| sin medir \|/);
});

test('report: el coste de /polish no se mezcla con el de otros harness', () => {
  const cost = (harness, claudeTokens, calls) => ({ ts: new Date().toISOString(), type: 'cost', harness, outcome: 'winner', claudeTokens, ...calls });
  assert.match(createCli({ events: [...swept(1).map((e) => ({ ...e, ts: new Date().toISOString() })), cost('polish', 100, { gptCalls: 2 }), cost('polish', 100, { externalCalls: 4 }), cost('forge', 900, { externalCalls: 90 })] }).trust('report').stdout, /\/polish: 2 run\(s\).*media 100 tokens Claude y 3 llamadas/);
});
