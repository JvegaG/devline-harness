import { join } from 'node:path';

import { fail } from './args.mjs';
import { runCommand } from './exec.mjs';
import { changedSince, snapshot } from './snapshot.mjs';

/**
 * Copia para quien revisa sin garantizar que solo lee: trabaja en un worktree aparte, con lo mismo que hay en `dir`
 * aunque no esté en un commit. Así, lo que cambie se tira; y si cambia algo, aquí o en el original, se sabe.
 */
export function createDisposableCopy(dir, scratch) {
  const tree = snapshot(dir) ?? fail(`${dir} no es un repo de git: quien no garantiza solo lectura no puede revisar ahí`);
  const git = (...args) => runCommand('git', args, dir).trim();
  const author = ['-c', 'user.name=harness', '-c', 'user.email=harness@example.invalid', '-c', 'commit.gpgsign=false'];
  const commit = git(...author, 'commit-tree', tree, '-p', 'HEAD', '-m', 'copia para revisar');
  const copy = join(scratch, 'copia');
  git('-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '-q', '--detach', copy, commit);
  return {
    dir: copy,
    changes: () => [...new Set([...(changedSince(copy, tree) ?? ['(la copia ya no se puede leer)']), ...(changedSince(dir, tree) ?? [])])],
    remove: () => git('worktree', 'remove', '--force', copy),
  };
}
