import { lstatSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { runCommand } from './exec.mjs';

/** Size, date and permissions: reading the content of everything, dependencies included, would take too long. */
function describe(path) {
  try {
    const { size, mtimeMs, mode } = lstatSync(path);
    return `${size} ${mtimeMs} ${mode}`;
  } catch {
    return 'unreadable';
  }
}

/** Everything under `root`, except its `.git` and the harness reports. */
function addFiles(entries, root, prefix = '') {
  let children;
  try { children = readdirSync(join(root, prefix), { withFileTypes: true }); } catch { return; }
  for (const child of children) {
    const path = join(prefix, child.name);
    if (path === '.git' || child.name === '.harness-out') continue;
    if (child.isDirectory()) addFiles(entries, root, path);
    else entries.set(path, describe(join(root, path)));
  }
}

/**
 * The state of a repo beyond what git compares: ignored files (`.env`), submodules, hooks and configuration too.
 * It leaves out branches and their tracking: they change normally when someone works in another worktree during the review.
 */
export function fingerprint(root) {
  const git = (...args) => { try { return runCommand('git', args, root).trim(); } catch { return 'unreadable'; } };
  const entries = new Map();
  addFiles(entries, root);
  const hooks = new Map();
  const shared = resolve(root, git('rev-parse', '--git-common-dir'));
  addFiles(hooks, join(shared, 'hooks'));
  for (const [path, value] of hooks) entries.set(`(hook) ${path}`, value);
  // All worktrees share these; `config.worktree` here is the one of the main folder.
  for (const path of ['config.worktree', 'info/exclude', 'info/attributes']) entries.set(`(git) ${path}`, describe(join(shared, path)));
  entries.set('(git HEAD)', `${git('rev-parse', 'HEAD')} ${git('symbolic-ref', '-q', 'HEAD')}`);
  entries.set('(git configuration)', [git('config', '--local', '--list'), git('config', '--worktree', '--list')].join('\n').split('\n').filter((line) => !line.startsWith('branch.')).join('\n'));
  return entries;
}

export const changedFingerprint = (before, after) => [...new Set([...before.keys(), ...after.keys()])].filter((key) => before.get(key) !== after.get(key));
