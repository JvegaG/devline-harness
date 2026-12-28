import './isolate.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { deferrals, isPlannedFix, knownFailuresText, openDeferrals, overdueText } from '../bin/lib/deferral.mjs';
import { resolveLabels } from '../bin/lib/stats.mjs';
import { targetStates, sweep } from '../bin/lib/sweep.mjs';
import { sweepExec } from './helpers.mjs';

const REVIEW = '2026-12-01T00:00:00Z';
const finding = (id, severity = 'high', pr = '7') => ({ ts: REVIEW, type: 'finding', id, agent: 'reviewer-gpt', repo: 'r1', lang: 'ts', pr, severity, file: 'a.ts', line: 90, title: `fallo ${id}` });
const defer = (id, to) => ({ type: 'defer', id, to });
const resolve = (id, by) => ({ type: 'resolve', id, by });

function runSweep(events, subject) {
  const written = [];
  const [row] = [...sweep({ dir: '.', repo: 'r1', pr: '7', exec: sweepExec({ log: `abc123\t${subject}\n` }), events, write: (...e) => written.push(...e) })];
  return { row, written };
}

test('sweep: el arreglo aplazado a otro PR no es un escape (caso real hub#216 → hub#218)', () => {
  const { row, written } = runSweep([finding('f1'), defer('f1', '8')], 'fix: wait for the turn (#8)');
  assert.deepEqual(row.escapes, []);
  assert.equal(row.planned.length, 1);
  assert.deepEqual(row.deferred, ['f1']);
  assert.deepEqual(row.unaddressed, []);
  assert.deepEqual(written.map((e) => e.type), ['sweep']);
});

test('sweep: aplazar un fallo no tapa los escapes que arregla otro PR', () => {
  const { row } = runSweep([finding('f1'), defer('f1', '8')], 'fix: something nobody saw (#9)');
  assert.equal(row.escapes.length, 1);
  assert.deepEqual(row.planned, []);
});

test('sweep: si el arreglo llegó en otro PR, el destino original deja de estar exento', () => {
  const { row } = runSweep([finding('f1'), defer('f1', '8'), resolve('f1', '9')], 'fix: something nobody saw (#8)');
  assert.equal(row.escapes.length, 1);
});

test('sweep: aplazado a un ticket y resuelto en un PR, ese PR tampoco es un escape', () => {
  const { row } = runSweep([finding('f1'), defer('f1', '137'), resolve('f1', '8')], 'fix: wait for the turn (#8)');
  assert.deepEqual(row.escapes, []);
});

test('verdict: dice con qué fallos conocidos se mergea, primero los graves', () => {
  const events = [finding('f1', 'low'), finding('f2', 'high'), defer('f1', '8'), defer('f2', '8')];
  const text = knownFailuresText(events, 'r1', '7');
  assert.match(text, /^⚠ Si se mergea, quedan 2 fallo\(s\) conocido\(s\):/);
  assert.ok(text.indexOf('f2') < text.indexOf('f1'));
  assert.match(text, /lo arregla #8/);
});

test('verdict: el PR que debía arreglarlo los lista hasta que se confirman', () => {
  const events = [finding('f1'), defer('f1', '8')];
  assert.match(knownFailuresText(events, 'r1', '8'), /debe arreglar 1 fallo\(s\) aplazado\(s\)[\s\S]*de r1#7/);
  assert.equal(knownFailuresText([...events, resolve('f1', '8')], 'r1', '8'), '');
  assert.equal(knownFailuresText(events, 'otro-repo', '8'), '');
});

test('verdict: el PR de origen sigue avisando aunque el otro ya lo arregle', () => {
  assert.match(knownFailuresText([finding('f1'), defer('f1', '8'), resolve('f1', '8')], 'r1', '7'), /1 fallo\(s\)[\s\S]*arreglo confirmado allí/);
});

test('aplazar a otro repo: lo hereda ese PR y no el del mismo número en este', () => {
  const events = [finding('f1'), defer('f1', 'r2#8')];
  assert.match(knownFailuresText(events, 'r2', '8'), /de r1#7/);
  assert.equal(knownFailuresText(events, 'r1', '8'), '');
  assert.match(knownFailuresText(events, 'r1', '7'), /lo arregla r2#8/);
});

test('un hallazgo que el dueño da por falso o descarta no deja nada que arreglar', () => {
  const events = [finding('f1'), defer('f1', '8')];
  assert.deepEqual(openDeferrals([...events, { type: 'label', id: 'f1', by: 'human', label: 'false' }]), []);
  assert.deepEqual(openDeferrals([...events, { type: 'dismiss', id: 'f1' }]), []);
});

test('estadísticas: aplazar anula el «atendido» que dedujo un sweep anterior', () => {
  const auto = { type: 'autolabel', id: 'f1', result: 'addressed' };
  assert.equal(resolveLabels([finding('f1'), auto]).auto.size, 1);
  assert.equal(resolveLabels([finding('f1'), auto, defer('f1', '8')]).auto.size, 0);
});

test('destino: pregunta a GitHub por el PR o el ticket, y sin respuesta no lo da por abierto', () => {
  const asked = [];
  const stateOf = targetStates({ dir: '.', exec: (_, args) => { asked.push(args[1]); if (args[1].endsWith('/9')) throw new Error('404'); return 'closed\n'; } });
  assert.equal(stateOf({ repo: 'r1', number: '8' }), 'closed');
  assert.equal(stateOf({ repo: 'r1', number: '8' }), 'closed');
  assert.equal(stateOf({ repo: 'r1', number: '9' }), 'unknown');
  assert.deepEqual(asked, ['repos/{owner}/r1/issues/8', 'repos/{owner}/r1/issues/9']);
});

test('sweep: avisa si el destino se cerró sin confirmar el arreglo', () => {
  const events = [finding('f1'), defer('f1', '8')];
  assert.match(overdueText(events, 'r1', () => 'closed'), /^⚠ #8 ya está cerrado y nadie confirmó/);
  assert.match(overdueText(events, 'r1', () => 'open'), /^Aplazado a #8/);
  assert.equal(overdueText([...events, resolve('f1', '8')], 'r1', () => 'closed'), '');
});

test('aplazar otra vez cambia el destino, y tras resolverlo lo abre de nuevo', () => {
  const events = [finding('f1'), defer('f1', '137'), defer('f1', '8')];
  assert.equal(openDeferrals(events)[0].to.number, '8');
  assert.equal(openDeferrals([...events, resolve('f1', '8'), defer('f1', '9')])[0].to.number, '9');
});

test('resolver sin decir repo se refiere al repo al que se aplazó', () => {
  const events = [finding('f1'), defer('f1', 'r2#8'), resolve('f1', '8')];
  assert.match(knownFailuresText(events, 'r1', '7'), /lo arregla r2#8 \(arreglo confirmado allí\)/);
  assert.equal(isPlannedFix(deferrals(events), { repo: 'r1', pr: '7', subject: 'fix: other (#8)' }), false);
});

test('si al final se arregla en el mismo PR, deja de mergearse con el fallo', () => {
  assert.equal(knownFailuresText([finding('f1'), defer('f1', '8'), resolve('f1', '7')], 'r1', '7'), '');
});

test('rectificar un «false» a «valid» recupera el aplazamiento', () => {
  const label = (value) => ({ type: 'label', id: 'f1', by: 'human', label: value });
  assert.equal(openDeferrals([finding('f1'), defer('f1', '8'), label('false'), label('valid')]).length, 1);
  assert.equal(openDeferrals([finding('f1'), defer('f1', '8'), { type: 'dismiss', id: 'f1' }, label('valid')]).length, 0);
});

test('sweep: si GitHub no responde, lo dice en vez de darlo por abierto', () => {
  assert.match(overdueText([finding('f1'), defer('f1', '8')], 'r1', () => 'unknown'), /^⚠ No se pudo comprobar/);
});

test('dismiss por lotes no borra un fallo aplazado, ni uno ya arreglado, y defer rechaza lo que no vale', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const ledger = join(dir, 'events.jsonl');
  const events = [finding('f1'), { type: 'autolabel', id: 'f1', result: 'unaddressed' }, defer('f1', '8'), finding('f3'), { type: 'autolabel', id: 'f3', result: 'unaddressed' }, defer('f3', '8'), resolve('f3', '9'), finding('f2'), { type: 'autolabel', id: 'f2', result: 'unaddressed' }];
  writeFileSync(ledger, `${events.map((e) => JSON.stringify(e)).join('\n')}\n`);
  const trust = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('../bin/trust.mjs', import.meta.url)), ...args], { env: { ...process.env, HARNESS_LEDGER: ledger }, encoding: 'utf8' });
  assert.equal(trust('defer', 'f2', '--to', '8', '--reason', ' ').status, 1);
  assert.match(trust('dismiss', '--before', '2027-01-01', '--unaddressed').stdout, /^1 hallazgo/);
  const written = readFileSync(ledger, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).at(-1);
  assert.deepEqual([written.type, written.id], ['dismiss', 'f2']);
  assert.match(trust('defer', 'f2', '--to', '8', '--reason', 'luego').stderr, /descartó/);
});
