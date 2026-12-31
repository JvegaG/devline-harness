#!/usr/bin/env node
// Do the tests notice when the code breaks? Breaks new lines one at a time and runs the tests.
// usage: devline bite --dir <worktree> --base <base> --test "<command>" [--max N] [--paths a,b]
// Exits with 2 if any break goes unnoticed.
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
  if (interrupted?.restored) console.log(`An earlier run was cut: ${interrupted.path} is back as it was.`);
  if (interrupted?.stillBroken) fail(`an earlier run was cut and ${interrupted.path} was edited afterwards: the broken line "${interrupted.mutant.trim()}" is still inside. Fix it (the original is in ${backup}) and delete that copy`);
  // With unsaved changes there would be no telling whether the file was left as it was.
  if (runCommand('git', ['status', '--porcelain', '--untracked-files=no'], dir).trim()) fail('there are uncommitted changes: commit before testing the tests');
  const root = runCommand('git', ['rev-parse', '--show-toplevel'], dir).trim();
  const testFiles = (loadProfile(dir).testPatterns ?? []).map((p) => new RegExp(p));
  const { added } = diffAgainst({ dir, base, exec: runCommand, paths: csv(flags.paths) });
  const changes = pickBreaks(added, { isTest: (file) => testFiles.some((re) => re.test(file)), max: numberOf('--max', flags.max ?? POLICY.bite.max) });
  if (!changes.length) return console.log('There is no new logic to break in the languages it can read (TS, JS, Python, Rust, Go, Java, Kotlin, C#, Ruby and PHP).');

  const run = () => runTests({ dir, command: test, timeoutSeconds: POLICY.bite.timeoutSeconds });
  if (run() !== 'pass') fail('the tests already fail, or do not finish in time, without breaking anything');
  const tried = changes.map((change) => ({ ...change, result: bite({ dir: root, change, run, backup }) })).filter(({ result }) => result !== 'invalid');
  if (!tried.length) fail(`none of the ${changes.length} breaks leaves code that compiles: nothing was checked`);
  const having = (result) => tried.filter((change) => change.result === result);
  const list = (rows, text) => rows.forEach((s) => console.log(`  - ${s.file}:${s.line} ${s.kind}, ${text}: ${s.text.trim().slice(0, 100)}`));
  const skipped = changes.length - tried.length;
  console.log(`The tests notice ${having('noticed').length} of ${tried.length} breaks.${skipped ? ` Another ${skipped} do not compile and do not count.` : ''}`);
  list(having('missed'), 'and everything stays green');
  list(having('inconclusive'), 'and it is unknown: the tests did not finish in time');
  if (having('noticed').length < tried.length) process.exitCode = 2;
}

try {
  main(parseArgs(process.argv.slice(2)));
} catch (error) {
  console.error(`bite: ${error instanceof UsageError ? error.message : String(error.stderr || error.message).trim().split('\n')[0]}`);
  process.exitCode = 1;
}
