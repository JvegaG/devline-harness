import './isolate.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'node:test';

import { parseArgs } from '../bin/lib/args.mjs';
import { LEDGER, POLICY, readEvents } from '../bin/lib/ledger.mjs';
import { BIN, clean, createCli, reviewReport } from './helpers.mjs';

afterEach(clean);

const FINDING = ['finding', '--agent', 'reviewer-gpt', '--repo', 'r', '--lang', 'ts'];

test('a text that starts with "--" is asked for with =, and is not lost', () => {
  assert.deepEqual(parseArgs(['id', '--title=--fix in a=b', '--on']), { positional: ['id'], flags: { title: '--fix in a=b', on: true } });
  const cli = createCli();
  assert.match(cli.trust(...FINDING, '--severity', 'low', '--title', '--fix in the lint').stderr, /no value for: --title.*--title=/);
  assert.equal(cli.trust(...FINDING, '--severity', 'low', '--title=--fix in the lint').status, 0);
  assert.equal(cli.events()[0].title, '--fix in the lint');
});

test('the ledger rejects severities, agents, models and numbers that do not exist', () => {
  const cli = createCli();
  const rejected = [
    [...FINDING, '--severity', 'HIGH', '--title', 'x'],
    [...FINDING, '--severity', 'high', '--title', 'x', '--model', 'claude-opus'],
    ['finding', '--agent', 'reviser', '--repo', 'r', '--lang', 'ts', '--severity', 'high', '--title', 'x'],
    ['escape', '--agent', 'reviewer-gpt', '--repo', 'r', '--lang', 'ts', '--severity', 'grave', '--desc', 'x'],
    ['quality', '--repo', 'r', '--module', 'm', '--score', 'siete', '--rater', 'reviewer-gpt'],
    ['dismiss', 'noexiste'],
    ['pref', '--repo', 'r', '--lang', 'ts', '--item', 'i', '--rater', 'human', '--choice', 'other'],
  ];
  for (const args of rejected) assert.equal(cli.trust(...args).status, 1, args.join(' '));
  assert.deepEqual(cli.events(), []);
});

test('finding rejects an unknown category and names the valid ones', () => {
  const cli = createCli();
  const { status, stderr } = cli.trust(...FINDING, '--severity', 'low', '--title', 'x', '--category', 'nonsense');
  assert.equal(status, 1);
  for (const valid of [/\bbug\b/, /\bsecurity\b/, /\bstyle\b/]) assert.match(stderr, valid);
  assert.deepEqual(cli.events(), []);
});

test('finding takes a style note only as low', () => {
  const cli = createCli();
  const style = (severity) => cli.trust(...FINDING, '--severity', severity, '--title', 'x', '--category', 'style');
  for (const severity of ['high', 'medium']) assert.equal(style(severity).status, 1, severity);
  assert.deepEqual(cli.events(), []);
  assert.equal(style('low').status, 0);
  assert.equal(cli.events().length, 1);
});

test('saved high style findings appear in pending and count in report', () => {
  const events = ['high', 'low'].map((severity) => ({
    type: 'finding', id: severity, agent: 'reviewer-gpt', repo: 'r', pr: '1', lang: 'ts',
    category: 'style', severity, title: `Saved ${severity} style finding`, ts: new Date().toISOString(),
  }));
  const cli = createCli({ events });
  const pending = cli.trust('pending');
  assert.equal(pending.status, 0, pending.stderr);
  assert.match(pending.stdout, /Saved high style finding/);
  assert.doesNotMatch(pending.stdout, /Saved low style finding/);
  const report = cli.trust('report');
  assert.equal(report.status, 0, report.stderr);
  assert.match(report.stdout, /\| reviewer-gpt \|[^\n]*\| \* \| ts \| 1 \|/);
});

test('each command says which value is missing', () => {
  const cli = createCli();
  const missing = { record: 'report', reviewed: 'agents', authors: 'repo', quality: 'repo', defer: 'to', resolve: 'pr', escape: 'agent', seed: 'agent', pref: 'item', verdict: 'dir', pushes: 'dir', sweep: 'dir', size: 'dir', preflight: 'dir', delivery: 'label', resume: 'run', iter: 'cause', iterations: 'run', cost: 'harness' };
  for (const [command, flag] of Object.entries(missing)) assert.match(cli.trust(command).stderr, new RegExp(`missing flags:.*--${flag}\\b`), command);
});

test("the owner's queue: unaddressed first, without what was already judged or addressed outside the sample", () => {
  const finding = (id) => ({ type: 'finding', id, agent: 'reviewer-gpt', repo: 'r', pr: '1', severity: 'low', title: id });
  const auto = (id, result) => ({ type: 'autolabel', id, result });
  const cli = createCli({ events: [finding('zz'), auto('zz', 'addressed'), finding('a'), auto('a', 'addressed'), finding('n'), auto('n', 'unaddressed'), finding('s'), finding('j'), { type: 'label', by: 'human', id: 'j', label: 'valid' }] });
  const ids = (...args) => cli.trust('pending', ...args).stdout.trim().split('\n').map((line) => line.split(' ')[0]);
  assert.deepEqual(ids(), ['n', 'a', 's']);
  assert.deepEqual(ids('--all'), ['n', 'a', 's', 'zz']);
});

test('a write cut halfway does not block the ledger: it is ignored and the next one removes it', () => {
  const cli = createCli();
  cli.file('events.jsonl', '{"type":"x"}\n{"type":"y","te');
  assert.equal(cli.trust('pending').status, 0);
  assert.equal(cli.trust('cost', '--harness', 'polish', '--run', 'r', '--repo', 'r').status, 0);
  assert.deepEqual(cli.events().map((e) => e.type), ['x', 'cost']);
});

test('a complete last line without a line break is kept', () => {
  const cli = createCli();
  cli.file('events.jsonl', '{"type":"x"}');
  cli.trust('cost', '--harness', 'polish', '--run', 'r', '--repo', 'r');
  assert.deepEqual(cli.events().map((e) => e.type), ['x', 'cost']);
});

test('two records of the same report at once leave one', async () => {
  const cli = createCli();
  const args = ['record', '--report', cli.file('i.json', reviewReport()), '--agent', 'reviewer-gpt', '--repo', 'r', '--pr', '1', '--lang', 'ts', '--model', 'gpt-6.2-astra', '--sha', 'a'.repeat(40)];
  const codes = await Promise.all([1, 2, 3, 4].map(() => new Promise((done) => { spawn(process.execPath, [join(BIN, 'trust.mjs'), ...args], { env: cli.env, stdio: 'ignore' }).on('exit', done); })));
  assert.deepEqual(codes.sort(), [0, 1, 1, 1]);
  assert.deepEqual(cli.events().map((e) => e.type), ['reviewed']);
});

test('a broken line in the ledger says which one it is', () => {
  const cli = createCli();
  cli.file('events.jsonl', '{"type":"x"}\n{"type":\n');
  assert.match(cli.trust('pending').stderr, /line 2 of the ledger is broken: .*events\.jsonl/);
});

test('a command that does not exist exits with an error', () => {
  assert.equal(createCli().trust('constructor').status, 1);
});

test('exit codes: limit of rounds and GPT out of quota', () => {
  const cli = createCli();
  const iter = (round) => cli.trust('iter', '--harness', 'forge', '--run', 'r', '--repo', 'r', '--round', round, '--agent', 'gpt', '--cause', 'gate', '--reason', 'x');
  assert.equal(iter('1').status, 0);
  assert.equal(iter('4').status, 3);
  assert.equal(cli.trust('quota').status, 0);
  cli.quota('gpt', '2999-01-01T00:00:00Z');
  assert.equal(cli.trust('quota').status, 4);
});

test('label: a label that does not exist is rejected and not saved', () => {
  const cli = createCli({ events: [{ type: 'finding', id: 'a1', agent: 'reviewer-gpt', repo: 'r', pr: '1', severity: 'low', title: 'x' }] });
  assert.equal(cli.trust('label', 'a1', 'correct').status, 1);
  assert.equal(cli.trust('label', 'a1').status, 1);
  assert.deepEqual(cli.events().map((e) => e.type), ['finding']);
});

test('seed: you cannot find more bugs than were seeded', () => {
  const seed = (found) => createCli().trust('seed', '--agent', 'reviewer-gpt', '--repo', 'r', '--lang', 'ts', '--seeded', '12', '--found', String(found), '--seeded-high', '5', '--found-high', '5').status;
  assert.deepEqual([seed(12), seed(13)], [0, 1]);
});

test('model: with a dot or a hyphen it is the same one, also in what was already saved', () => {
  const stored = (id, model) => ({ type: 'finding', id, agent: 'reviewer-claude', repo: 'demo', lang: 'ts', pr: '1', severity: 'low', title: id, model, ts: '2026-12-01T00:00:00Z' });
  const mixed = createCli({ events: [stored('a1', 'claude-opus-5.6'), stored('b2', 'claude-opus-5-6')] });
  const add = mixed.trust('finding', '--agent', 'reviewer-claude', '--repo', 'demo', '--lang', 'ts', '--pr', '1', '--severity', 'low', '--title', 'x', '--model', 'claude-opus-5.6');
  assert.equal(add.status, 0, add.stderr);
  assert.equal(mixed.events().at(-1).model, 'claude-opus-5-6');
  const { stdout } = mixed.trust('report');
  assert.match(stdout, /claude-opus-5-6/);
  assert.doesNotMatch(stdout, /claude-opus-5\.6/);
});

test('security areas saved in Spanish are read with their current name', () => {
  const old = { entradas: 'inputs', permisos: 'permissions', inyeccion: 'injection', secretos: 'secrets', 'datos-privados': 'private-data', red: 'network', archivos: 'files', abuso: 'abuse', dependencias: 'dependencies', modelos: 'models' };
  mkdirSync(dirname(LEDGER), { recursive: true });
  writeFileSync(LEDGER, [...Object.keys(old), 'network', null].map((area) => JSON.stringify({ type: 'finding', area })).join('\n'));
  assert.deepEqual(readEvents().map((event) => event.area), [...Object.values(old), 'network', null]);
  assert.deepEqual(Object.values(old), POLICY.land.securityAreas);
  rmSync(LEDGER);
});
