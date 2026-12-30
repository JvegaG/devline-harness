import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** With its date: git compares it with each file's to know which ones may have changed without their size or date showing it. */
function copyIndex(index, copy) {
  const { atime, mtime } = statSync(index);
  copyFileSync(index, copy);
  utimesSync(copy, atime, mtime);
}

/** Snapshot of the tree, including what is not in git yet, without touching the repo's index. `null` if it cannot be taken. */
export function snapshot(dir) {
  const scratch = mkdtempSync(join(tmpdir(), 'harness-index-'));
  try {
    const run = (args, env) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const index = resolve(dir, run(['rev-parse', '--git-path', 'index']));
    const copy = join(scratch, 'index');
    if (existsSync(index)) copyIndex(index, copy);
    const env = { GIT_INDEX_FILE: copy };
    run(['add', '-A', ':/'], env);
    return run(['write-tree'], env);
  } catch {
    return null;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Files that changed since the snapshot; `null` if there is nothing to compare with. */
export function changedSince(dir, tree, now = tree && snapshot(dir)) {
  if (!tree || !now) return null;
  return execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', tree, now], { cwd: dir, encoding: 'utf8' }).split('\0').filter(Boolean);
}
