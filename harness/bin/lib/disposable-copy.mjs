import { appendFileSync, copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { fail } from './args.mjs';
import { runCommand } from './exec.mjs';
import { changedFingerprint, fingerprint } from './fingerprint.mjs';
import { changedSince, snapshot } from './snapshot.mjs';

/**
 * Copia para quien revisa sin garantizar que solo lee, con lo mismo que hay en `dir` aunque no esté en un commit.
 * Tiene su propio `.git`: un worktree comparte ramas, configuración y hooks, y desde él se podrían cambiar los del original.
 */
export function createDisposableCopy(dir, scratch, { repoConfig } = {}) {
  const tree = snapshot(dir) ?? fail(`git no puede leer ${dir}: quien no garantiza solo lectura no puede revisar ahí`);
  const git = (...args) => runCommand('git', args, dir).trim();
  const root = git('rev-parse', '--show-toplevel');
  const author = ['-c', 'user.name=harness', '-c', 'user.email=harness@example.invalid', '-c', 'commit.gpgsign=false'];
  const commit = git(...author, 'commit-tree', tree, ...headOf(git), '-m', 'copia para revisar');

  const copy = createIsolatedRepo({ dir, root, scratch, git });
  runCommand('git', ['checkout', '-q', '--detach', commit], copy);
  if (repoConfig) removeTracked(copy, repoConfig);
  const start = snapshot(copy);

  const before = fingerprint(root);
  return {
    dir: join(copy, git('rev-parse', '--show-prefix')),
    changes: () => [...new Set([...(changedSince(copy, start) ?? ['(git ya no puede leer la copia)']), ...changedFingerprint(before, fingerprint(root))])],
  };
}

/** Lo que el programa cargaría como configuración suya lo pudo escribir cualquiera. Sigue en el commit, para leerlo. */
function removeTracked(copy, pattern) {
  const tracked = runCommand('git', ['ls-files', '-z'], copy).split('\0').filter((path) => pattern.test(path));
  for (const path of tracked) rmSync(join(copy, path), { force: true });
}

function createIsolatedRepo({ dir, root, scratch, git }) {
  const copy = join(scratch, 'copia');
  mkdirSync(copy);
  const inCopy = (...args) => runCommand('git', args, copy);
  const ofOriginal = (path) => resolve(dir, git('rev-parse', '--git-path', path));
  inCopy('init', '-q', '--template=', '-b', 'copia-para-revisar', `--object-format=${git('rev-parse', '--show-object-format')}`);
  // Los objetos se leen del original sin copiarlos; lo nuevo se escribe solo en la copia.
  for (const folder of ['objects/info', 'info']) mkdirSync(join(copy, '.git', folder), { recursive: true });
  writeFileSync(join(copy, '.git', 'objects', 'info', 'alternates'), `${ofOriginal('objects')}\n`);
  // Sin `shallow`, un clon superficial no puede comparar con la base; sin `info/exclude`, lo ignorado ahí contaría como cambio.
  for (const path of ['shallow', 'info/exclude']) if (existsSync(ofOriginal(path))) copyFileSync(ofOriginal(path), join(copy, '.git', path));
  inCopy('fetch', '-q', root, '+refs/*:refs/*');
  appendFileSync(join(copy, '.git', 'info', 'exclude'), '\n.harness-out/\n');
  return copy;
}

function headOf(git) {
  try { return ['-p', git('rev-parse', '--verify', '-q', 'HEAD')]; } catch { return []; }
}
