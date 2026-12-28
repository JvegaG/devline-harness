import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { MAX_OUTPUT } from './exec.mjs';

const CODE = /\.([cm]?[jt]sx?|py|rs|go|java|kt|cs|rb|php)$/;
const NOT_LOGIC = /^\s*(?:\/\/|\/?\*|#|import\b|from\b|export\s+(?:\*|\{)|use\b|package\b|(?:export\s+)?(?:type|interface)\b|@)/;

// Parentheses inside a text do not count: they are masked without moving positions.
const withoutStrings = (text) => text.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, (literal) => '_'.repeat(literal.length));

/** Negates the whole condition of an `if (…)`, counting parentheses: cutting at the last one would also break what follows. */
function invertCondition(text, file) {
  const start = /\bif \((?!!)/.exec(text);
  if (!start) return text;
  const from = start.index + start[0].length;
  const code = withoutStrings(text);
  let depth = 1;
  let to = from;
  while (to < code.length && depth) { if (code[to] === '(') depth++; if (code[to] === ')') depth--; to++; }
  const not = /\.py$/.test(file ?? '') ? 'not ' : '!';
  return depth ? text : `${text.slice(0, from)}${not}(${text.slice(from, to - 1)})${text.slice(to - 1)}`;
}

// From the most to the least harmful: the first one that fits each line is used.
const BREAKS = [
  ['exit code', /(?<=\bexitCode = |\bexit\()\d+/, (code) => (code === '0' ? '1' : '0')],
  ['inverted condition', invertCondition],
  ['igualdad invertida', /===|!==/, (op) => (op === '===' ? '!==' : '===')],
  ['igualdad invertida', /(?<![=!<>])(?:==|!=)(?!=)/, (op) => (op === '==' ? '!=' : '==')],
  ['and for or', /&&|\|\|/, (op) => (op === '&&' ? '||' : '&&')],
  ['shifted limit', /(?<=[\w)\]] )(?:<=|>=|<|>)(?= [\w(])/, (op) => ({ '<=': '<', '>=': '>', '<': '<=', '>': '>=' })[op]],
  ['opposite value', /\b(?:true|false)\b/, (value) => (value === 'true' ? 'false' : 'true')],
  ['no effect', /^(\s*)(?:await\s+)?[\w.]+\([^{]*\);\s*$/, (_, indent) => `${indent};`],
];

/** One break per new line of production code. */
export function breakLine(text, file) {
  if (NOT_LOGIC.test(text)) return null;
  for (const [kind, pattern, replace] of BREAKS) {
    const broken = typeof pattern === 'function' ? pattern(text, file) : text.replace(pattern, replace);
    if (broken !== text) return { kind, broken };
  }
  return null;
}

/** Shares the limit among the files, so the first one does not use it all. */
export function pickBreaks(added, { isTest, max }) {
  const byFile = new Map();
  for (const row of added.filter(({ file }) => file && CODE.test(file) && !isTest(file))) {
    const change = breakLine(row.text, row.file);
    if (change) byFile.set(row.file, [...(byFile.get(row.file) ?? []), { ...row, ...change }]);
  }
  const picked = [];
  const queues = [...byFile.values()].map((rows) => spread(rows));
  while (picked.length < max && queues.some((queue) => queue.length)) {
    for (const queue of queues) if (queue.length && picked.length < max) picked.push(queue.shift());
  }
  return picked;
}

// First, last, middle…: neighbouring lines usually test the same thing.
function spread(rows) {
  if (rows.length < 3) return rows;
  const middle = rows.length >> 1;
  return [rows[middle], ...spread(rows.slice(0, middle)), ...spread(rows.slice(middle + 1))];
}

// Not getting to run is not a test noticing: ts-jest, cargo or javac fail earlier because of types.
const NOT_COMPILED = /\bTS\d{4,5}:|\berror\[E\d{4}\]|could not compile|\[build failed\]|cannot find symbol|COMPILATION ERROR|\berror CS\d{4}|SyntaxError: \S+\.[cm]?[jt]sx?:|TransformError|PHP Parse error/;

/** `inconclusive`: it ran out of time or did not start. It does not say that a test failed. */
export function runTests({ dir, command, timeoutSeconds }) {
  const { status, stdout, stderr } = spawnSync('bash', ['-c', command], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: MAX_OUTPUT, timeout: timeoutSeconds * 1000 });
  if (status === null) return 'inconclusive';
  if (status === 0) return 'pass';
  return NOT_COMPILED.test(`${stdout}${stderr}`) ? 'uncompiled' : 'fail';
}

export const backupPath = (gitDir) => join(gitDir, 'harness-bite.json');

const PARSERS = [
  [/\.[cm]?js$/, process.execPath, ['--check']],
  [/\.[cm]?ts$/, process.execPath, ['-e', "require('node:module').stripTypeScriptTypes(require('node:fs').readFileSync(process.argv[1], 'utf8'), { mode: 'transform' })"]],
  [/\.py$/, 'python3', ['-I', '-c', "import ast, sys; ast.parse(open(sys.argv[1], encoding='utf8').read())"]],
];

/** Can it be parsed? `null` if there is nothing to check it with: other languages rely on the break keeping the shape. */
function parses(path) {
  const [, command, args] = PARSERS.find(([files]) => files.test(path)) ?? [];
  return command ? spawnSync(command, [...args, path], { stdio: 'ignore' }).status === 0 : null;
}

/**
 * If an earlier run was cut with a broken file, puts it back as it was. It goes before checking for changes.
 * If someone edited it afterwards and the break is still inside, it leaves the file alone and keeps the copy: remove it by hand.
 */
export function recover(backup) {
  if (!existsSync(backup)) return null;
  const { path, original, broken, mutant } = JSON.parse(readFileSync(backup, 'utf8'));
  const current = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const restored = current === broken;
  if (restored) writeFileSync(path, original);
  const stillBroken = !restored && current !== original && current.split('\n').includes(mutant);
  if (!stillBroken) rmSync(backup);
  return { path, restored, stillBroken, mutant };
}

/** Breaks, tests and leaves the file as it was. `result`: noticed, missed, inconclusive or invalid (it does not even compile). */
export function bite({ dir, change, run, backup }) {
  const path = join(dir, change.file);
  const original = readFileSync(path, 'utf8');
  const lines = original.split('\n');
  if (lines[change.line - 1] !== change.text) throw new Error(`${change.file}:${change.line} is not what the commit has`);
  lines[change.line - 1] = change.broken;
  const broken = lines.join('\n');
  writeFileSync(backup, JSON.stringify({ path, original, broken, mutant: change.broken }));
  const readable = parses(path);
  try {
    writeFileSync(path, broken);
    // If the original cannot be parsed either (JSX in a .js), the check says nothing.
    if (readable && !parses(path)) return 'invalid';
    return { pass: 'missed', fail: 'noticed', inconclusive: 'inconclusive', uncompiled: 'invalid' }[run()];
  } finally {
    const { restored } = recover(backup);
    // Someone saved that file while the tests were running: overwriting it would lose their work.
    if (!restored) throw new Error(`${change.file} changed while it was being tested and was left as it is. Check line ${change.line}: it may still be broken ("${change.broken.trim().slice(0, 80)}")`);
  }
}
