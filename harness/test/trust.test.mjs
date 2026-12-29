import './isolate.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { evaluateGate, measureSize, parseNumstat, authorLinesByFamily, recordedAuthorLines, reviewerPlan, sensitiveFiles, writingFamilies } from '../bin/lib/gate.mjs';
import { matchesGlob } from '../bin/lib/glob.mjs';
import { POLICY } from '../bin/lib/ledger.mjs';
import { providerOf } from '../bin/lib/providers.mjs';
import { familyOf } from '../bin/lib/vocabulary.mjs';
import { providerStatus, quotaClear, quotaErrorLine, quotaHit, resetFromLog } from '../bin/lib/quota.mjs';
import { budgetText, iterationBudget, latestQuality, polishCandidates } from '../bin/lib/runs.mjs';
import { computeStats, levelOf, wilsonLower } from '../bin/lib/stats.mjs';
import { changedPositions } from '../bin/lib/patch.mjs';
import { isAddressed } from '../bin/lib/sweep.mjs';

const NOW = Date.parse('2026-12-05T12:00:00Z');
const ts = (daysAgo = 1) => new Date(NOW - daysAgo * 86_400_000).toISOString();

function findings(n, { agent = 'reviewer-claude', repo = 'r1', lang = 'ts', label = 'valid', daysAgo = 1, model } = {}) {
  const events = [];
  for (let i = 0; i < n; i++) {
    const id = `${agent}-${repo}-${i}-${daysAgo}`;
    events.push({ ts: ts(daysAgo), type: 'finding', id, agent, repo, lang, pr: '1', severity: 'medium', file: 'a.ts', line: 10, model });
    events.push({ ts: ts(daysAgo), type: 'autolabel', id, result: 'addressed' });
    if (label) events.push({ ts: ts(daysAgo), type: 'label', id, label, by: 'human' });
  }
  return events;
}

const seed = (agent, high, found, repo = 'r1') => ({ ts: ts(), type: 'seed', agent, repo, lang: 'ts', seeded: high, found, seededHigh: high, foundHigh: found });
const level = (events, agent = 'reviewer-claude', repo = 'r1') => levelOf(computeStats(events, NOW).stats, agent, repo, 'ts');

test('las etiquetas antiguas sin autor (puestas por Claude) no cuentan', () => {
  const legacy = findings(60).map((e) => (e.type === 'label' ? { ...e, by: undefined } : e));
  assert.equal(level([...legacy, seed('reviewer-claude', 12, 12)]), 0);
});

test('wilson: 5/5 no llega a 0.85 y 12/12 sí', () => {
  assert.ok(wilsonLower(5, 5) < 0.85);
  assert.ok(wilsonLower(12, 12) >= 0.85);
});

test('N0 → N1 al pasar de 49 a 50 etiquetas', () => {
  const recall = seed('reviewer-claude', 12, 12);
  assert.equal(level([...findings(49), recall]), 0);
  assert.equal(level([...findings(50), recall]), 1);
});

test('una sola siembra de 5 graves no basta aunque las encuentre todas', () => {
  assert.equal(level([...findings(60), seed('reviewer-claude', 5, 5)]), 0);
});

test('se agrupan repos del mismo lenguaje, pero cada repo necesita su mínimo', () => {
  const events = [...findings(40, { repo: 'r1' }), ...findings(20, { repo: 'r2' }), ...findings(10, { repo: 'r3' }), seed('reviewer-claude', 12, 12)];
  assert.equal(level(events, 'reviewer-claude', 'r1'), 1);
  assert.equal(level(events, 'reviewer-claude', 'r2'), 1);
  assert.equal(level(events, 'reviewer-claude', 'r3'), 0);
});

test('los datos fuera de la ventana no cuentan', () => {
  assert.equal(level([...findings(50, { daysAgo: 120 }), seed('reviewer-claude', 12, 12)]), 0);
});

test('un escape grave deja al agente en N0', () => {
  const events = [...findings(50), seed('reviewer-claude', 12, 12), { ts: ts(), type: 'escape', agent: 'reviewer-claude', repo: 'r1', lang: 'ts', severity: 'high' }];
  assert.equal(level(events), 0);
});

test('los escapes de severidad baja no bloquean el nivel; uno medio sí', () => {
  const escape = (severity) => ({ ts: ts(), type: 'escape', agent: 'reviewer-claude', repo: 'r1', lang: 'ts', severity });
  const base = [...findings(50), seed('reviewer-claude', 12, 12)];
  assert.equal(level([...base, escape('low'), escape('low'), escape('low')]), 1);
  assert.equal(level([...base, escape('medium')]), 0);
});

test('.env.example y los tests dentro de migrations ya no son sensibles', () => {
  const files = ['apps/hub/.env.example', 'apps/hub/src/database/migrations/schema.test.ts', 'apps/hub/src/database/migrations/001.ts', '.env.production'];
  assert.deepEqual(sensitiveFiles(files), ['apps/hub/src/database/migrations/001.ts', '.env.production']);
});

test('tamaño: tests, lockfiles y generado no cuentan; por encima de 800/30 se pide partir', () => {
  const size = measureSize([
    { path: 'src/a.ts', additions: 300, deletions: 20 },
    { path: 'src/a.test.ts', additions: 500, deletions: 0 },
    { path: 'pnpm-lock.yaml', additions: 900, deletions: 100 },
    { path: 'src/__snapshots__/a.snap', additions: 50, deletions: 0 },
  ]);
  assert.deepEqual(size, { lines: 320, files: 1, rawLines: 1870, rawFiles: 4 });
  const stats = computeStats([], NOW).stats;
  const base = { profile: { repo: 'r1', alwaysHuman: [] }, lang: 'ts', kind: 'feature', files: ['src/a.ts'], reviewers: ['reviewer-claude'], authorLines: { gpt: 1 }, stats };
  assert.match(evaluateGate({ ...base, lines: 900 }).reasons.join(), /techo duro/);
  assert.doesNotMatch(evaluateGate({ ...base, lines: 600 }).reasons.join(), /techo duro|líneas reales >/);
});

test('autoría: familias por encima del 20 % de líneas', () => {
  assert.deepEqual(writingFamilies({ gpt: 300, claude: 100 }), ['gpt', 'claude']);
  assert.deepEqual(writingFamilies({ gpt: 300, claude: 30 }), ['gpt']);
  assert.equal(writingFamilies(null), null);
});

test('gate: PR de GPT con reviewer-claude en N1 es elegible; mixto exige también a GPT', () => {
  const events = [...findings(50), seed('reviewer-claude', 12, 12)];
  const stats = computeStats(events, Date.now()).stats;
  const base = { profile: { repo: 'r1', alwaysHuman: [] }, lang: 'ts', kind: 'docs', files: ['README.md'], lines: 20, reviewers: ['reviewer-claude', 'reviewer-gpt'], stats };
  assert.equal(evaluateGate({ ...base, authorLines: { gpt: 100 } }).eligible, true);
  const mixed = evaluateGate({ ...base, authorLines: { gpt: 100, claude: 80 } });
  assert.equal(mixed.eligible, false);
  assert.match(mixed.reasons.join(), /escrito por claude/);
});

test('gate: feature necesita N2 y polish necesita jueces calibrados', () => {
  const stats = computeStats([...findings(50), seed('reviewer-claude', 12, 12)], Date.now()).stats;
  const base = { profile: { repo: 'r1', alwaysHuman: [] }, lang: 'ts', files: ['src/a.ts'], lines: 20, reviewers: ['reviewer-claude'], authorLines: { gpt: 10 }, stats };
  assert.match(evaluateGate({ ...base, kind: 'feature' }).reasons.join(), /hace falta N2|en N2/);
  assert.match(evaluateGate({ ...base, kind: 'polish-refactor-tests-intact' }).reasons.join(), /judge-opus/);
});

test('gate: polish pide además un juez calibrado de otra familia, y basta con uno', () => {
  const votes = (...raters) => raters.flatMap((rater) => Array.from({ length: 20 }, (_, i) => ({ ts: ts(), type: 'pref', repo: 'r1', lang: 'ts', item: `p-${i}`, rater, choice: 'cand' })));
  const reasons = (...raters) => evaluateGate({ profile: { repo: 'r1', alwaysHuman: [] }, lang: 'ts', kind: 'polish-refactor-tests-intact', files: ['src/a.ts'], lines: 20, reviewers: ['reviewer-claude'], authorLines: { gpt: 10 }, stats: computeStats(votes('human', ...raters), NOW).stats }).reasons.join();
  assert.match(reasons('judge-opus'), /ningún juez de otra familia/);
  assert.doesNotMatch(reasons('judge-opus', 'judge-gpt'), /judge-|ningún juez/);
});

test('sweep: hunk que toca la línea ±5 = atendido', () => {
  const patch = '@@ -10,4 +10,4 @@\n a\n b\n-const x = 1;\n+const x = 2;';
  assert.deepEqual(changedPositions(patch), [{ line: 12, trivial: false }, { line: 13, trivial: false }]);
  const finding = { file: 'a.ts', line: 16 };
  assert.equal(isAddressed(finding, [[{ filename: 'a.ts', patch }]]), true);
  assert.equal(isAddressed({ file: 'a.ts', line: 40 }, [[{ filename: 'a.ts', patch }]]), false);
  assert.equal(isAddressed(finding, [[{ filename: 'b.ts', patch }]]), false);
});

test('sweep: un cambio solo de imports no cuenta como atendido (caso real #1)', () => {
  const patch = '@@ -1,6 +1,10 @@\n use tauri::{AppHandle, Runtime, State};\n \n-use crate::{hub_url::HubUrl, settings::HubSettings, shell, Bridge};\n+use crate::{\n+    hub_url::HubUrl,\n+    settings::{HubSettings, SettingsError},\n+    shell, Bridge,\n+};\n \n const MAX_TOKEN_BYTES: usize = 1024;';
  assert.ok(changedPositions(patch).every((p) => p.trivial));
  assert.equal(isAddressed({ file: 'ipc.rs', line: 5 }, [[{ filename: 'ipc.rs', patch }]]), false);
  const ts = "@@ -1,3 +1,4 @@\n-import { a } from './a';\n+import { a, b } from './a';\n+import {\n+  c,\n+} from './c';\n const y = 1;";
  assert.ok(changedPositions(ts).every((p) => p.trivial));
});

test('dismiss: limpiar la cola no mejora la precisión', () => {
  const queue = findings(6, { label: null }).filter((e) => e.type === 'finding').map((e, i) => ({ ...e, id: `n${i}` }));
  const events = [...findings(6), ...queue, ...queue.map(({ id, ts: at }) => ({ ts: at, type: 'autolabel', id, result: 'unaddressed' }))];
  const precision = (more) => computeStats([...events, ...more], NOW).stats.find((x) => x.repo === 'r1').precision;
  assert.equal(precision([]), null);
  assert.equal(precision(queue.map(({ id }) => ({ ts: ts(), type: 'dismiss', id }))), null);
});

test('autoría registrada: gana la última del PR', () => {
  const events = [
    { type: 'authors', repo: 'r1', pr: '7', lines: { gpt: 100 } },
    { type: 'authors', repo: 'r1', pr: '7', lines: { gpt: 300, claude: 120 } },
    { type: 'authors', repo: 'r2', pr: '7', lines: { claude: 1 } },
  ];
  assert.deepEqual(recordedAuthorLines(events, 'r1', 7), { gpt: 300, claude: 120 });
  assert.equal(recordedAuthorLines(events, 'r1', 8), null);
});

test('tamaño: las fixtures de test son datos y no cuentan', () => {
  const size = measureSize([
    { path: 'apps/hub/src/system/gpu.probe.ts', additions: 61, deletions: 0 },
    { path: 'apps/hub/src/testing/fixtures/system/ioreg-accelerator.txt', additions: 120, deletions: 0 },
    { path: 'packages/protocol/fixtures/valid/system.sample.json', additions: 40, deletions: 0 },
    { path: 'src/__fixtures__/a.jsonl', additions: 10, deletions: 0 },
    { path: 'pkg/parser/testdata/input.txt', additions: 30, deletions: 0 },
  ]);
  assert.deepEqual(size, { lines: 61, files: 1, rawLines: 261, rawFiles: 5 });
});

test('tamaño: datos y docs (.json, .jsonl, .txt, .md) no cuentan como código', () => {
  const size = measureSize([
    { path: 'src/a.ts', additions: 100, deletions: 0 },
    { path: 'packages/protocol/schemas/system.sample.json', additions: 9000, deletions: 0 },
    { path: 'data/events.jsonl', additions: 50, deletions: 0 },
    { path: 'notes.txt', additions: 10, deletions: 0 },
    { path: 'README.md', additions: 40, deletions: 2 },
  ]);
  assert.deepEqual(size, { lines: 100, files: 1, rawLines: 9202, rawFiles: 5 });
});

test('glob: «/**» final cube cualquier profundidad', () => {
  const matches = (path) => matchesGlob('**/fixtures/**', path);
  assert.ok(matches('apps/hub/src/testing/fixtures/system/a.txt'));
  assert.ok(matches('fixtures/a.json'));
  assert.ok(!matches('src/fixtures.ts'));
});

test('glob: un asterisco no cruza carpetas, «?» y los símbolos son literales, y uno preparado no cuelga', () => {
  const cases = [['src/*.ts', 'src/a.ts', true], ['src/*.ts', 'src/x/a.ts', false], ['**/a.ts', 'a.ts', true], ['**/a.ts', 'x/y/a.ts', true], ['**/a.ts', 'xa.ts', false], ['src/**', 'src/', true], ['?', '?', true], ['?', 'a', false], ['a.(b)', 'a.(b)', true], ['a.b', 'axb', false]];
  for (const [glob, path, expected] of cases) assert.equal(matchesGlob(glob, path), expected, `${glob} · ${path}`);
  const start = Date.now();
  assert.equal(matchesGlob(`${'**a'.repeat(60)}X`, 'a'.repeat(2000)), false);
  assert.ok(Date.now() - start < 3000);
});

test('size: numstat de git, binarios a 0 y tests/lockfiles fuera', () => {
  const files = parseNumstat('120\t30\tsrc/a.ts\x0050\t0\tsrc/a.test.ts\x00-\t-\tlogo.png\x00900\t10\tpnpm-lock.yaml\x00');
  assert.deepEqual(files[2], { path: 'logo.png', additions: 0, deletions: 0 });
  assert.deepEqual(measureSize(files), { lines: 150, files: 2, rawLines: 1110, rawFiles: 4 });
});

const iter = (run, round, task, cause = 'gate', daysAgo = 1) => ({ ts: ts(daysAgo), type: 'iter', harness: 'forge', run, repo: 'r1', round, task, cause, agent: 'gpt', reason: 'x' });

test('forge: el tope de vueltas sale de policy.json y se muestra como «vuelta N de M»', () => {
  const max = POLICY.forge.maxIterations;
  assert.equal(max, 4);
  const first = iterationBudget([iter('r', 1, 'a')], { run: 'r', round: 1, task: 'a' });
  assert.equal(budgetText(first), `vuelta 1 de ${max}.`);
  const last = iterationBudget([], { run: 'r', round: max, task: 'a' });
  assert.equal(last.exhausted, true);
  assert.match(budgetText(last), /tope alcanzado/);
});

test('forge: dos correcciones seguidas a la misma tarea piden cambiar de estrategia', () => {
  const events = [iter('r', 1, 'a'), iter('r', 2, 'a'), iter('r', 2, 'b')];
  assert.equal(iterationBudget(events, { run: 'r', round: 2, task: 'a' }).switchStrategy, true);
  assert.equal(iterationBudget(events, { run: 'r', round: 2, task: 'b' }).switchStrategy, false);
  const gap = [iter('r', 1, 'a'), iter('r', 3, 'a')];
  assert.equal(iterationBudget(gap, { run: 'r', round: 3, task: 'a' }).switchStrategy, false);
});

test('land: un revisor basta; el segundo solo con rutas sensibles o autores mezclados', () => {
  const profile = { repo: 'r1', alwaysHuman: [] };
  assert.deepEqual(reviewerPlan({ profile, files: ['src/a.ts'], authorLines: { gpt: 300 } }).reviewers, ['reviewer-claude']);
  assert.deepEqual(reviewerPlan({ profile, files: ['src/a.ts'], authorLines: { claude: 300 } }).reviewers, ['reviewer-gpt']);
  assert.deepEqual(reviewerPlan({ profile, files: ['src/auth/login.ts'], authorLines: { gpt: 300 } }).reviewers, ['reviewer-claude', 'reviewer-gpt']);
  const mixed = reviewerPlan({ profile, files: ['src/a.ts'], authorLines: { gpt: 300, claude: 200 } });
  assert.equal(mixed.reviewers.length, 2);
  assert.match(mixed.reasons.join(), /autores mezclados/);
});

test('land: con tres familias, el segundo revisor sale de la tercera', () => {
  const profile = { repo: 'r1', alwaysHuman: [] };
  const plan = (authorLines, external, files = ['src/auth/a.ts']) => reviewerPlan({ profile, files, authorLines, external });
  assert.deepEqual(plan({ gpt: 9 }, ['gpt', 'gemini']).reviewers, ['reviewer-claude', 'reviewer-gemini']);
  assert.deepEqual(plan({ claude: 9 }, ['gpt', 'gemini']).reviewers, ['reviewer-gpt', 'reviewer-gemini']);
  assert.deepEqual(plan({ claude: 9 }, ['gemini', 'gpt'], ['a.ts']).reviewers, ['reviewer-gemini']);
  assert.deepEqual(plan({ claude: 5, gpt: 5 }, ['gpt', 'gemini'], ['a.ts']).reviewers, ['reviewer-gemini', 'reviewer-claude']);
});

test('land: sin otra familia revisa Claude lo suyo y se dice; lo de otro lo revisa Claude sin aviso', () => {
  const plan = (authorLines, external, files = ['a.ts']) => reviewerPlan({ profile: { repo: 'r1', alwaysHuman: [] }, files, authorLines, external });
  const alone = plan({ claude: 9 }, []);
  assert.deepEqual([alone.reviewers, alone.sameFamily, alone.incomplete], [['reviewer-claude'], true, true]);
  const other = plan({ gpt: 9 }, []);
  assert.deepEqual([other.reviewers, other.sameFamily, other.incomplete], [['reviewer-claude'], false, false]);
  assert.equal(plan({ gpt: 9 }, [], ['src/auth/a.ts']).incomplete, true);
  assert.equal(plan({ claude: 5, gpt: 5 }, []).sameFamily, true);
  assert.equal(plan({ claude: 5, gpt: 5 }, ['gpt']).sameFamily, false);
});

test('familias: el nombre basta, también con un proveedor que ya no está o un revisor de antes', () => {
  assert.deepEqual(['reviewer-gemini', 'reviewer-gpt', 'reviewer-claude-sonnet', 'claude'].map(familyOf), ['gemini', 'gpt', 'claude', 'claude']);
});

test('land: la nota de rúbrica < 7 convierte el módulo en candidato a /polish', () => {
  const events = [
    { ts: ts(), type: 'quality', repo: 'r1', pr: '3', module: 'src/scope', score: 6.2 },
    { ts: ts(), type: 'quality', repo: 'r1', pr: '3', module: 'src/ok', score: 8.4 },
  ];
  const modules = polishCandidates(events, 'r1').map((c) => c.module);
  assert.deepEqual(modules, ['src/scope']);
  assert.equal(latestQuality(events, 'r1', 'src/ok').score, 8.4);
});

test('calibrate: los niveles se calculan igual con un solo revisor en /land', () => {
  const events = [...findings(50), seed('reviewer-claude', 12, 12), { ts: ts(), type: 'reviewed', repo: 'r1', pr: '1', agents: ['reviewer-claude'] }];
  assert.equal(level(events), 1);
  assert.equal(level(events, 'reviewer-gpt'), 0);
  const stats = computeStats(events, Date.now()).stats;
  const result = evaluateGate({ profile: { repo: 'r1', alwaysHuman: [] }, lang: 'ts', kind: 'docs', files: ['README.md'], lines: 20, reviewers: ['reviewer-claude'], authorLines: { gpt: 50 }, stats });
  assert.equal(result.eligible, true);
});

test('quality y reviewers: comandos CLI con salida estable', async () => {
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const tmp = mkdtempSync(`${tmpdir()}/harness-`);
  const ledger = `${tmp}/events.jsonl`;
  mkdirSync(`${tmp}/codex/1.0/scripts`, { recursive: true });
  writeFileSync(`${tmp}/codex/1.0/scripts/codex-companion.mjs`, '');
  const env = { ...process.env, HARNESS_LEDGER: ledger, HARNESS_CODEX_DIR: `${tmp}/codex`, HOME: tmp };
  const run = (...args) => execFileSync('node', [new URL('../bin/trust.mjs', import.meta.url).pathname, ...args], { env, encoding: 'utf8' });
  assert.match(run('quality', '--repo', 'r1', '--module', 'src/scope', '--score', '6.2', '--rater', 'reviewer-gpt'), /\(reviewer-gpt\) < 7: recomendar \/polish <rama> src\/scope/);
  assert.match(run('quality', '--repo', 'r1', '--get', '--module', 'src/scope'), /"score":6.2/);
  const dir = mkdtempSync(`${tmpdir()}/repo-`);
  assert.match(run('reviewers', '--dir', dir, '--files', 'src/a.ts', '--author-lines', 'gpt=100'), /^reviewer-claude\nun revisor basta/);
  assert.match(run('reviewers', '--dir', dir, '--files', 'src/auth/x.ts', '--author-lines', 'gpt=100'), /^reviewer-claude,reviewer-gpt\nsegundo revisor por: rutas sensibles/);
});

test('autoría: solo cuentan líneas de producción; tests de la otra familia no activan el segundo revisor', () => {
  const lines = authorLinesByFamily({
    gpt: [{ path: 'src/scope/trigger.ts', additions: 280, deletions: 20 }],
    claude: [{ path: 'src/scope/trigger.test.ts', additions: 400, deletions: 0 }, { path: 'e2e/scope.spec.ts', additions: 120, deletions: 0 }],
  }, ['\\.(spec|test)\\.[cm]?[jt]sx?$']);
  assert.deepEqual(lines, { gpt: 300, claude: 0 });
  const profile = { repo: 'r1', alwaysHuman: [] };
  assert.deepEqual(reviewerPlan({ profile, files: ['src/scope/trigger.ts'], authorLines: lines }).reviewers, ['reviewer-claude']);
  assert.deepEqual(reviewerPlan({ profile, files: ['src/a.ts'], authorLines: { gpt: 300, claude: 40 } }).reviewers, ['reviewer-claude']);
});

test('verdict: un PR sin /land registrado no es elegible', () => {
  const stats = computeStats([...findings(50), seed('reviewer-claude', 12, 12)], Date.now()).stats;
  const base = { profile: { repo: 'r1', alwaysHuman: [] }, lang: 'ts', kind: 'docs', files: ['README.md'], lines: 20, reviewers: ['reviewer-claude'], authorLines: { gpt: 50 }, stats };
  assert.match(evaluateGate({ ...base, reviewed: false }).reasons.join(), /sin revisión registrada/);
  assert.equal(evaluateGate(base).eligible, true);
});

test('candidatos a /polish: la nota lleva su rater', () => {
  const events = [{ ts: ts(), type: 'quality', repo: 'r1', module: 'src/x', score: 6, rater: 'reviewer-gpt' }];
  assert.equal(polishCandidates(events, 'r1')[0].rater, 'reviewer-gpt');
});

test('cuota: el estado caduca y el proveedor vuelve a estar disponible', () => {
  const gpt = { ...providerOf('gpt'), installed: () => true };
  const end = NOW + POLICY.providers.retryAfterMinutes * 60_000;
  quotaHit(gpt, 'Error: usage limit reached', NOW);
  assert.match(providerStatus(gpt, NOW + 1000).reason, /^sin cuota hasta /);
  assert.equal(providerStatus(gpt, end - 1).available, false);
  assert.equal(providerStatus(gpt, end + 1).available, true);
  quotaClear(gpt);
  assert.equal(providerStatus(gpt, NOW).available, true);
  assert.match(providerStatus({ ...gpt, installed: () => false }, NOW).reason, /Codex no está instalado/);
  assert.equal(resetFromLog('429: try again in 2 hours', NOW), NOW + 120 * 60_000);
});

test('cuota: solo la línea de error de Codex cuenta, no el trabajo de GPT que menciona 429', () => {
  const real = 'trabajando…\n[codex] Codex error: You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 11:01 PM.\n[codex] Turn failed.';
  const work = '- HTTP 408, 429 y 503 son transitorios. El 429 usa backoff; quota del cliente y rate limit documentados.\n=== GPT terminó ===';
  assert.match(quotaErrorLine(providerOf('gpt'), real), /usage limit/);
  assert.equal(quotaErrorLine(providerOf('gpt'), work), null);
  const at = new Date(NOW); at.setHours(23, 1, 0, 0);
  const expected = at.getTime() <= NOW ? at.getTime() + 86_400_000 : at.getTime();
  assert.equal(resetFromLog(quotaErrorLine(providerOf('gpt'), real), NOW), expected);
});

test('cuota: con el límite semanal Codex da el día y se respeta', () => {
  const now = new Date(2026, 11, 22, 18, 31).getTime();
  const line = (when) => `[codex] Codex error: You’ve hit your usage limit. Upgrade to Pro or try again at ${when}.`;
  assert.equal(resetFromLog(line('Dec 26th, 2026 5:03 PM'), now), new Date(2026, 11, 26, 17, 3).getTime());
  assert.equal(resetFromLog(line('January 1st, 2027 12:05 AM'), now), new Date(2027, 0, 1, 0, 5).getTime());
  assert.equal(resetFromLog(line('Dec 2nd, 2026 5:03 PM'), now), null);
});
