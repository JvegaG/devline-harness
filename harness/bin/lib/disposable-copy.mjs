import { appendFileSync, copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { fail } from './args.mjs';
import { runCommand } from './exec.mjs';
import { changedFingerprint, fingerprint } from './fingerprint.mjs';
import { changedSince, snapshot } from './snapshot.mjs';

/**
 * What an agent loads on its own when it opens a repo: configuration, skills, plugins, hooks, servers and variables.
 * In the code under review anyone could have written it, and it would give orders to the reviewer.
 */
const AGENT_CONFIG = /(?:^|\/)(?:\.(?:agents|claude|codex|cursor|gemini|grok)|\.mcp\.json|\.env(?:\.(?!(?:example|sample|template)$)[^/]*)?)(?:\/|$)/i;

/**
 * A copy for a reviewer that cannot guarantee it only reads, with the same content as `dir` even if it is not in a commit.
 * It has its own `.git`: a worktree shares branches, configuration and hooks, so the original's could be changed from it.
 */
export function createDisposableCopy(dir, scratch, { repoConfig } = {}) {
  const tree = snapshot(dir) ?? fail(`git cannot read ${dir}: a provider without guaranteed read-only access cannot review there`);
  const git = (...args) => runCommand('git', args, dir).trim();
  const root = git('rev-parse', '--show-toplevel');
  const author = ['-c', 'user.name=harness', '-c', 'user.email=harness@example.invalid', '-c', 'commit.gpgsign=false'];
  const commit = git(...author, 'commit-tree', tree, ...headOf(git), '-m', 'copy to review');

  const copy = createIsolatedRepo({ dir, root, scratch, git });
  runCommand('git', ['checkout', '-q', '--detach', commit], copy);
  const removed = removeTracked(copy, (path) => AGENT_CONFIG.test(path) || repoConfig?.test(path));
  const start = snapshot(copy);

  const before = fingerprint(root);
  return {
    dir: join(copy, git('rev-parse', '--show-prefix')),
    removed,
    changes: () => [...new Set([...(changedSince(copy, start) ?? ['(git can no longer read the copy)']), ...changedFingerprint(before, fingerprint(root))])],
  };
}

/** The removed files are still in the commit, so they can be read. A submodule is a folder: hence `recursive`. */
function removeTracked(copy, matches) {
  const paths = runCommand('git', ['ls-files', '-z'], copy).split('\0').filter((path) => path && matches(path));
  for (const path of paths) rmSync(join(copy, path), { recursive: true, force: true });
  return paths;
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
