import { appendFileSync, copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { fail } from './args.mjs';
import { runCommand } from './exec.mjs';
import { changedFingerprint, fingerprint } from './fingerprint.mjs';
import { changedSince, snapshot } from './snapshot.mjs';

/**
 * A copy for a reviewer that cannot guarantee it only reads, with the same content as `dir` even if it is not in a commit.
 * It has its own `.git`: a worktree shares branches, configuration and hooks, so the original's could be changed from it.
 */
export function createDisposableCopy(dir, scratch) {
  const tree = snapshot(dir) ?? fail(`git cannot read ${dir}: a provider without guaranteed read-only access cannot review there`);
  const git = (...args) => runCommand('git', args, dir).trim();
  const root = git('rev-parse', '--show-toplevel');
  const author = ['-c', 'user.name=harness', '-c', 'user.email=harness@example.invalid', '-c', 'commit.gpgsign=false'];
  const commit = git(...author, 'commit-tree', tree, ...headOf(git), '-m', 'copy to review');

  const copy = createIsolatedRepo({ dir, root, scratch, git });
  runCommand('git', ['checkout', '-q', '--detach', commit], copy);

  const before = fingerprint(root);
  return {
    dir: join(copy, git('rev-parse', '--show-prefix')),
    changes: () => [...new Set([...(changedSince(copy, tree) ?? ['(git can no longer read the copy)']), ...changedFingerprint(before, fingerprint(root))])],
  };
}

function createIsolatedRepo({ dir, root, scratch, git }) {
  const copy = join(scratch, 'copy');
  mkdirSync(copy);
  const inCopy = (...args) => runCommand('git', args, copy);
  const ofOriginal = (path) => resolve(dir, git('rev-parse', '--git-path', path));
  inCopy('init', '-q', '--template=', '-b', 'copy-to-review', `--object-format=${git('rev-parse', '--show-object-format')}`);
  // Objects are read from the original without copying them; new ones are written only in the copy.
  for (const folder of ['objects/info', 'info']) mkdirSync(join(copy, '.git', folder), { recursive: true });
  writeFileSync(join(copy, '.git', 'objects', 'info', 'alternates'), `${ofOriginal('objects')}\n`);
  // Without `shallow`, a shallow clone cannot compare with the base; without `info/exclude`, what is ignored there would count as a change.
  for (const path of ['shallow', 'info/exclude']) if (existsSync(ofOriginal(path))) copyFileSync(ofOriginal(path), join(copy, '.git', path));
  inCopy('fetch', '-q', root, '+refs/*:refs/*');
  appendFileSync(join(copy, '.git', 'info', 'exclude'), '\n.harness-out/\n');
  return copy;
}

function headOf(git) {
  try { return ['-p', git('rev-parse', '--verify', '-q', 'HEAD')]; } catch { return []; }
}
