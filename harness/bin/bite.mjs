#!/usr/bin/env node
// ¿Las pruebas notan que el código se rompe? Rompe líneas nuevas de una en una y ejecuta las pruebas.
// uso: bite.mjs --dir <worktree> --base <base> --test "<orden>" [--max N] [--paths a,b]
// Sale con 2 si alguna rotura pasa desapercibida.
import { loadProfile } from './profile.mjs';
import { UsageError, csv, fail, numberOf, parseArgs, requiredText } from './lib/args.mjs';
import { diffAgainst } from './lib/added-lines.mjs';
import { backupPath, bite, pickBreaks, recover, runTests } from './lib/bite.mjs';
import { runCommand } from './lib/exec.mjs';
import { POLICY } from './lib/ledger.mjs';

function main({ flags }) {
  requiredText(flags, 'dir', 'base', 'test');
  const { dir, base, test } = flags;
  const gitDir = runCommand('git', ['rev-parse', '--absolute-git-dir'], dir).trim();
  const backup = backupPath(gitDir);
  const interrupted = recover(backup);
  if (interrupted?.restored) console.log(`Una ejecución anterior se cortó: ${interrupted.path} vuelve a estar como antes.`);
  if (interrupted?.stillBroken) fail(`una ejecución anterior se cortó y ${interrupted.path} se editó después: sigue dentro la línea rota «${interrupted.mutant.trim()}». Corrígela (el original está en ${backup}) y borra esa copia`);
  // Con cambios sin guardar no se sabría si el archivo quedó como estaba.
  if (runCommand('git', ['status', '--porcelain', '--untracked-files=no'], dir).trim()) fail('hay cambios sin commitear: haz el commit antes de probar las pruebas');
  const root = runCommand('git', ['rev-parse', '--show-toplevel'], dir).trim();
  const testFiles = (loadProfile(dir).testPatterns ?? []).map((p) => new RegExp(p));
  const { added } = diffAgainst({ dir, base, exec: runCommand, paths: csv(flags.paths) });
  const changes = pickBreaks(added, { isTest: (file) => testFiles.some((re) => re.test(file)), max: numberOf('--max', flags.max ?? POLICY.bite.max) });
  if (!changes.length) return console.log('No hay lógica nueva que romper en los lenguajes que sabe leer (TS, JS, Python, Rust, Go, Java, Kotlin, C#, Ruby y PHP).');

  const run = () => runTests({ dir, command: test, timeoutSeconds: POLICY.bite.timeoutSeconds });
  if (run() !== 'pass') fail('las pruebas ya fallan, o no acaban a tiempo, sin romper nada');
  const tried = changes.map((change) => ({ ...change, result: bite({ dir: root, change, run, backup }) })).filter(({ result }) => result !== 'invalid');
  if (!tried.length) fail(`ninguna de las ${changes.length} roturas deja código que compile: no se ha comprobado nada`);
  const having = (result) => tried.filter((change) => change.result === result);
  const list = (rows, text) => rows.forEach((s) => console.log(`  - ${s.file}:${s.line} ${s.kind}, ${text}: ${s.text.trim().slice(0, 100)}`));
  const skipped = changes.length - tried.length;
  console.log(`Las pruebas notan ${having('noticed').length} de ${tried.length} roturas.${skipped ? ` Otras ${skipped} no compilan y no cuentan.` : ''}`);
  list(having('missed'), 'y todo sigue en verde');
  list(having('inconclusive'), 'y no se sabe: las pruebas no acabaron a tiempo');
  if (having('noticed').length < tried.length) process.exitCode = 2;
}

try {
  main(parseArgs(process.argv.slice(2)));
} catch (error) {
  console.error(`bite: ${error instanceof UsageError ? error.message : String(error.stderr || error.message).trim().split('\n')[0]}`);
  process.exitCode = 1;
}
