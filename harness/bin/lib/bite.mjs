import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { MAX_OUTPUT } from './exec.mjs';

const CODE = /\.([cm]?[jt]sx?|py|rs|go|java|kt|cs|rb|php)$/;
const NOT_LOGIC = /^\s*(?:\/\/|\/?\*|#|import\b|from\b|export\s+(?:\*|\{)|use\b|package\b|(?:export\s+)?(?:type|interface)\b|@)/;

// Los paréntesis de un texto no cuentan: se tapan sin mover las posiciones.
const withoutStrings = (text) => text.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, (literal) => '_'.repeat(literal.length));

/** Niega la condición entera de un `if (…)`, contando paréntesis: cortar por el último rompería también lo que sigue. */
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

// De la que más daño hace a la que menos: se rompe la primera que encaje en cada línea.
const BREAKS = [
  ['código de salida', /(?<=\bexitCode = |\bexit\()\d+/, (code) => (code === '0' ? '1' : '0')],
  ['condición invertida', invertCondition],
  ['igualdad invertida', /===|!==/, (op) => (op === '===' ? '!==' : '===')],
  ['igualdad invertida', /(?<![=!<>])(?:==|!=)(?!=)/, (op) => (op === '==' ? '!=' : '==')],
  ['y por o', /&&|\|\|/, (op) => (op === '&&' ? '||' : '&&')],
  ['límite corrido', /(?<=[\w)\]] )(?:<=|>=|<|>)(?= [\w(])/, (op) => ({ '<=': '<', '>=': '>', '<': '<=', '>': '>=' })[op]],
  ['valor contrario', /\b(?:true|false)\b/, (value) => (value === 'true' ? 'false' : 'true')],
  ['sin efecto', /^(\s*)(?:await\s+)?[\w.]+\([^{]*\);\s*$/, (_, indent) => `${indent};`],
];

/** Una rotura por línea nueva de producción. */
export function breakLine(text, file) {
  if (NOT_LOGIC.test(text)) return null;
  for (const [kind, pattern, replace] of BREAKS) {
    const broken = typeof pattern === 'function' ? pattern(text, file) : text.replace(pattern, replace);
    if (broken !== text) return { kind, broken };
  }
  return null;
}

/** Reparte el tope entre los archivos para no gastarlo todo en el primero. */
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

// Primera, última, mitad…: las líneas seguidas suelen probar lo mismo.
function spread(rows) {
  if (rows.length < 3) return rows;
  const middle = rows.length >> 1;
  return [rows[middle], ...spread(rows.slice(0, middle)), ...spread(rows.slice(middle + 1))];
}

// No llegar a ejecutarse no es que una prueba lo note: ts-jest, cargo o javac fallan antes por los tipos.
const NOT_COMPILED = /\bTS\d{4,5}:|\berror\[E\d{4}\]|could not compile|\[build failed\]|cannot find symbol|COMPILATION ERROR|\berror CS\d{4}|SyntaxError: \S+\.[cm]?[jt]sx?:|TransformError|PHP Parse error/;

/** `inconclusive`: se agotó el tiempo o no arrancó. No dice que una prueba fallara. */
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

/** ¿Se puede leer? `null` si no hay con qué comprobarlo: los demás lenguajes se fían de que la rotura conserva la forma. */
function parses(path) {
  const [, command, args] = PARSERS.find(([files]) => files.test(path)) ?? [];
  return command ? spawnSync(command, [...args, path], { stdio: 'ignore' }).status === 0 : null;
}

/**
 * Si una ejecución anterior se cortó con un archivo roto, lo devuelve a como estaba. Va antes de mirar si hay cambios.
 * Si alguien lo editó después y la rotura sigue dentro, no lo toca y conserva la copia: hay que quitarla a mano.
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

/** Rompe, prueba y deja el archivo como estaba. `result`: noticed, missed, inconclusive o invalid (ni siquiera compila). */
export function bite({ dir, change, run, backup }) {
  const path = join(dir, change.file);
  const original = readFileSync(path, 'utf8');
  const lines = original.split('\n');
  if (lines[change.line - 1] !== change.text) throw new Error(`${change.file}:${change.line} no es lo que hay en el commit`);
  lines[change.line - 1] = change.broken;
  const broken = lines.join('\n');
  writeFileSync(backup, JSON.stringify({ path, original, broken, mutant: change.broken }));
  const readable = parses(path);
  try {
    writeFileSync(path, broken);
    // Si el original tampoco se puede leer (JSX en un .js), la comprobación no dice nada.
    if (readable && !parses(path)) return 'invalid';
    return { pass: 'missed', fail: 'noticed', inconclusive: 'inconclusive', uncompiled: 'invalid' }[run()];
  } finally {
    const { restored } = recover(backup);
    // Alguien guardó en ese archivo mientras corrían las pruebas: pisarlo perdería su trabajo.
    if (!restored) throw new Error(`${change.file} cambió mientras se probaba y se ha dejado como está. Revisa la línea ${change.line}: puede seguir rota («${change.broken.trim().slice(0, 80)}»)`);
  }
}
