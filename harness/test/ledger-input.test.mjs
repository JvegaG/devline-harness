import './isolate.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

import { parseArgs } from '../bin/lib/args.mjs';
import { BIN, clean, createCli, reviewReport } from './helpers.mjs';

afterEach(clean);

const FINDING = ['finding', '--agent', 'reviewer-gpt', '--repo', 'r', '--lang', 'ts'];

test('un texto que empieza por «--» se pide con =, y no se pierde', () => {
  assert.deepEqual(parseArgs(['id', '--title=--fix en a=b', '--on']), { positional: ['id'], flags: { title: '--fix en a=b', on: true } });
  const cli = createCli();
  assert.match(cli.trust(...FINDING, '--severity', 'low', '--title', '--fix en el lint').stderr, /sin valor: --title.*--title=/);
  assert.equal(cli.trust(...FINDING, '--severity', 'low', '--title=--fix en el lint').status, 0);
  assert.equal(cli.events()[0].title, '--fix en el lint');
});

test('el ledger rechaza severidades, agentes, modelos y números que no existen', () => {
  const cli = createCli();
  const rejected = [
    [...FINDING, '--severity', 'HIGH', '--title', 'x'],
    [...FINDING, '--severity', 'high', '--title', 'x', '--model', 'claude-opus'],
    ['finding', '--agent', 'revisor', '--repo', 'r', '--lang', 'ts', '--severity', 'high', '--title', 'x'],
    ['escape', '--agent', 'reviewer-gpt', '--repo', 'r', '--lang', 'ts', '--severity', 'grave', '--desc', 'x'],
    ['quality', '--repo', 'r', '--module', 'm', '--score', 'siete', '--rater', 'reviewer-gpt'],
    ['dismiss', 'noexiste'],
    ['pref', '--repo', 'r', '--lang', 'ts', '--item', 'i', '--rater', 'human', '--choice', 'otra'],
  ];
  for (const args of rejected) assert.equal(cli.trust(...args).status, 1, args.join(' '));
  assert.deepEqual(cli.events(), []);
});

test('cada comando dice qué dato le falta', () => {
  const cli = createCli();
  const missing = { record: 'report', reviewed: 'agents', authors: 'repo', quality: 'repo', defer: 'to', resolve: 'pr', escape: 'agent', seed: 'agent', pref: 'item', verdict: 'dir', pushes: 'dir', sweep: 'dir', size: 'dir', preflight: 'dir', delivery: 'label', resume: 'run', iter: 'cause', iterations: 'run', cost: 'harness' };
  for (const [command, flag] of Object.entries(missing)) assert.match(cli.trust(command).stderr, new RegExp(`faltan flags:.*--${flag}\\b`), command);
});

test('la cola del dueño: primero lo no atendido, sin lo ya juzgado ni lo atendido fuera de la muestra', () => {
  const finding = (id) => ({ type: 'finding', id, agent: 'reviewer-gpt', repo: 'r', pr: '1', severity: 'low', title: id });
  const auto = (id, result) => ({ type: 'autolabel', id, result });
  const cli = createCli({ events: [finding('zz'), auto('zz', 'addressed'), finding('a'), auto('a', 'addressed'), finding('n'), auto('n', 'unaddressed'), finding('s'), finding('j'), { type: 'label', by: 'human', id: 'j', label: 'valid' }] });
  const ids = (...args) => cli.trust('pending', ...args).stdout.trim().split('\n').map((line) => line.split(' ')[0]);
  assert.deepEqual(ids(), ['n', 'a', 's']);
  assert.deepEqual(ids('--all'), ['n', 'a', 's', 'zz']);
});

test('una escritura cortada no bloquea el ledger: se ignora y la siguiente la quita', () => {
  const cli = createCli();
  cli.file('events.jsonl', '{"type":"x"}\n{"type":"y","te');
  assert.equal(cli.trust('pending').status, 0);
  assert.equal(cli.trust('cost', '--harness', 'polish', '--run', 'r', '--repo', 'r').status, 0);
  assert.deepEqual(cli.events().map((e) => e.type), ['x', 'cost']);
});

test('una última línea entera sin salto se conserva', () => {
  const cli = createCli();
  cli.file('events.jsonl', '{"type":"x"}');
  cli.trust('cost', '--harness', 'polish', '--run', 'r', '--repo', 'r');
  assert.deepEqual(cli.events().map((e) => e.type), ['x', 'cost']);
});

test('dos registros a la vez del mismo informe dejan uno', async () => {
  const cli = createCli();
  const args = ['record', '--report', cli.file('i.json', reviewReport()), '--agent', 'reviewer-gpt', '--repo', 'r', '--pr', '1', '--lang', 'ts', '--model', 'gpt-6.2-astra', '--sha', 'a'.repeat(40)];
  const codes = await Promise.all([1, 2, 3, 4].map(() => new Promise((done) => { spawn(process.execPath, [join(BIN, 'trust.mjs'), ...args], { env: cli.env, stdio: 'ignore' }).on('exit', done); })));
  assert.deepEqual(codes.sort(), [0, 1, 1, 1]);
  assert.deepEqual(cli.events().map((e) => e.type), ['reviewed']);
});

test('una línea rota en el ledger dice cuál es', () => {
  const cli = createCli();
  cli.file('events.jsonl', '{"type":"x"}\n{"type":\n');
  assert.match(cli.trust('pending').stderr, /ledger tiene rota la línea 2: .*events\.jsonl/);
});

test('un comando que no existe sale con error', () => {
  assert.equal(createCli().trust('constructor').status, 1);
});

test('códigos de salida: tope de vueltas y GPT sin cuota', () => {
  const cli = createCli();
  const iter = (round) => cli.trust('iter', '--harness', 'forge', '--run', 'r', '--repo', 'r', '--round', round, '--agent', 'gpt', '--cause', 'gate', '--reason', 'x');
  assert.equal(iter('1').status, 0);
  assert.equal(iter('4').status, 3);
  assert.equal(cli.trust('quota').status, 0);
  cli.file('quota.json', { until: '2999-01-01T00:00:00Z' });
  assert.equal(cli.trust('quota').status, 4);
});

test('label: una etiqueta que no existe se rechaza y no se guarda', () => {
  const cli = createCli({ events: [{ type: 'finding', id: 'a1', agent: 'reviewer-gpt', repo: 'r', pr: '1', severity: 'low', title: 'x' }] });
  assert.equal(cli.trust('label', 'a1', 'valido').status, 1);
  assert.equal(cli.trust('label', 'a1').status, 1);
  assert.deepEqual(cli.events().map((e) => e.type), ['finding']);
});

test('seed: no se pueden encontrar más bugs de los sembrados', () => {
  const seed = (found) => createCli().trust('seed', '--agent', 'reviewer-gpt', '--repo', 'r', '--lang', 'ts', '--seeded', '12', '--found', String(found), '--seeded-high', '5', '--found-high', '5').status;
  assert.deepEqual([seed(12), seed(13)], [0, 1]);
});

test('modelo: con punto o con guion es el mismo, también en lo ya guardado', () => {
  const stored = (id, model) => ({ type: 'finding', id, agent: 'reviewer-claude', repo: 'demo', lang: 'ts', pr: '1', severity: 'low', title: id, model, ts: '2026-12-01T00:00:00Z' });
  const mixed = createCli({ events: [stored('a1', 'claude-opus-5.6'), stored('b2', 'claude-opus-5-6')] });
  const add = mixed.trust('finding', '--agent', 'reviewer-claude', '--repo', 'demo', '--lang', 'ts', '--pr', '1', '--severity', 'low', '--title', 'x', '--model', 'claude-opus-5.6');
  assert.equal(add.status, 0, add.stderr);
  assert.equal(mixed.events().at(-1).model, 'claude-opus-5-6');
  const { stdout } = mixed.trust('report');
  assert.match(stdout, /claude-opus-5-6/);
  assert.doesNotMatch(stdout, /claude-opus-5\.6/);
});
