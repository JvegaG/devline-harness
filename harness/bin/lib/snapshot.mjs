import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** Foto del árbol, con lo que aún no está en git, sin tocar el índice del repo. `null` si no se puede hacer. */
export function snapshot(dir) {
  const scratch = mkdtempSync(join(tmpdir(), 'harness-index-'));
  try {
    const run = (args, env) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const index = resolve(dir, run(['rev-parse', '--git-path', 'index']));
    const copy = join(scratch, 'index');
    if (existsSync(index)) copyFileSync(index, copy);
    const env = { GIT_INDEX_FILE: copy };
    run(['add', '-A', ':/'], env);
    return run(['write-tree'], env);
  } catch {
    return null;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Archivos que han cambiado desde la foto; `null` si no hay con qué comparar. */
export function changedSince(dir, tree) {
  const now = tree && snapshot(dir);
  if (!now) return null;
  return execFileSync('git', ['diff', '--name-only', '-z', tree, now], { cwd: dir, encoding: 'utf8' }).split('\0').filter(Boolean);
}
