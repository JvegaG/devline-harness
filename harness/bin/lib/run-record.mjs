import { chmodSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { fail } from './args.mjs';
import { runCommand } from './exec.mjs';
import { CACHE_DIR } from './paths.mjs';
import { snapshot } from './snapshot.mjs';

export const git = (dir, ...args) => runCommand('git', args, dir);
export const gitPaths = (output) => output.split('\0').filter(Boolean);

export function readJson(file, fallback = null) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw new Error(`Cannot read ${file}: ${error.message.split('\n')[0]}`);
  }
}

export function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const draft = `${file}.${process.pid}.tmp`;
  writeFileSync(draft, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  const previous = statSync(file, { throwIfNoEntry: false });
  if (previous) chmodSync(draft, previous.mode);
  renameSync(draft, file);
}

export function runLocation(dir) {
  const [root, gitDir] = git(dir, 'rev-parse', '--show-toplevel', '--absolute-git-dir').trimEnd().split('\n');
  return { dir: root, file: join(gitDir, 'harness-forge.json') };
}

export function sessionFile(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]+$/.test(id) ? join(CACHE_DIR, 'sessions', `${id}.json`) : null;
}

export function registerRun(dir, add = true) {
  const file = sessionFile(process.env.CLAUDE_CODE_SESSION_ID);
  if (!file) return false;
  const dirs = new Set(readJson(file)?.dirs ?? []);
  if (add) dirs.add(dir); else dirs.delete(dir);
  if (dirs.size) writeJson(file, { dirs: [...dirs] }); else rmSync(file, { force: true });
  return true;
}

export function inside(dir, path) {
  const name = relative(dir, path);
  return !isAbsolute(name) && name !== '..' && !name.startsWith(`..${sep}`);
}

function blob(dir, path) {
  try {
    const file = resolve(dir, path);
    if (inside(dir, realpathSync(file)) && statSync(file).isFile()) return git(dir, 'hash-object', '--no-filters', '--', path).trim();
  } catch (error) {
    if (!['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) throw error;
  }
  return null;
}

export function freezeFiles(dir, commit, paths) {
  const files = new Map();
  for (const path of paths) {
    const absolute = resolve(dir, path);
    if (!inside(dir, absolute)) fail(`Outside the repo: ${path}`);
    const spec = absolute === dir ? '.' : `:(top,literal)${relative(dir, absolute)}`;
    const names = gitPaths(git(dir, 'ls-tree', '-r', '--name-only', '-z', commit, '--', spec));
    if (!names.length || git(dir, 'status', '--porcelain', '--untracked-files=all', '--', spec)) {
      fail(`Acceptance path must be committed and clean: ${path}`);
    }
    for (const name of names) {
      const sha = blob(dir, name);
      if (!sha) fail(`Acceptance path must be a file inside the repo: ${name}`);
      files.set(name, sha);
    }
  }
  return Object.fromEntries(files);
}

export function changedAcceptance(dir, record) {
  return Object.entries(record?.acceptance?.files ?? {}).filter(([path, sha]) => blob(dir, path) !== sha).map(([path]) => path);
}

export function missingChecks(dir, record, tree = snapshot(dir)) {
  const changed = changedAcceptance(dir, record);
  if (changed.length) return `Acceptance tests changed: ${changed.join(', ')}`;
  if (!record.checks) return 'The checks have never passed, or the last time they failed';
  if (record.checks.tree !== tree || !tree) return 'The code changed since the last green checks';
  return null;
}
