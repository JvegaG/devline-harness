import { chmodSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { fail } from './args.mjs';
import { runCommand } from './exec.mjs';
import { jsonProblem } from './json-problem.mjs';
import { CACHE_DIR } from './paths.mjs';
import { snapshot } from './snapshot.mjs';

export const git = (dir, ...args) => runCommand('git', args, dir);
export const gitPaths = (output) => output.split('\0').filter(Boolean);

export function readJson(file, fallback = null) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw new Error(`Cannot read ${file}: ${jsonProblem(error)}`);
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
  return { dir: root, file: join(gitDir, 'harness-forge.json'), history: join(gitDir, 'harness-unfrozen.json') };
}

export function sessionFile(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]+$/.test(id) ? join(CACHE_DIR, 'sessions', `${id}.json`) : null;
}

export const currentSession = () => {
  const id = process.env.CLAUDE_CODE_SESSION_ID;
  return sessionFile(id) ? id : null;
};

export function saveRun(file, record, fields, { checkAcceptance = false } = {}) {
  const latest = readJson(file);
  if (!latest || latest.run !== record.run) fail('The run was closed while this ran');
  if (checkAcceptance && JSON.stringify(latest.acceptance) !== JSON.stringify(record.acceptance)) {
    fail('Acceptance changed while checks ran. Run checks again');
  }
  if (fields) writeJson(file, { ...latest, ...fields });
}

export const currentBranch = (dir) => git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').trim();

export function registerRun(dir, add = true, id = currentSession()) {
  const file = sessionFile(id);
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

function isLocalFile(dir, path) {
  try {
    const file = resolve(dir, path);
    return inside(dir, realpathSync(file)) && statSync(file).isFile();
  } catch (error) {
    if (!['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) throw error;
  }
  return false;
}

function treeBlobs(dir, ref, specs) {
  return new Map(gitPaths(git(dir, 'ls-tree', '-r', '-z', ref, '--', ...specs)).flatMap((entry) => {
    const tab = entry.indexOf('\t');
    const [, type, sha] = entry.slice(0, tab).split(' ');
    return type === 'blob' ? [[entry.slice(tab + 1), sha]] : [];
  }));
}

const literal = (path) => `:(top,literal)${path}`;

export function freezeFiles(dir, commit, paths) {
  const selections = paths.map((path) => {
    const absolute = resolve(dir, path);
    if (!inside(dir, absolute)) fail(`Outside the repo: ${path}`);
    return { path, absolute, spec: absolute === dir ? '.' : literal(relative(dir, absolute)) };
  });
  const files = treeBlobs(dir, commit, selections.map(({ spec }) => spec));
  for (const { path, absolute, spec } of selections) {
    const committed = [...files.keys()].some((name) => inside(absolute, resolve(dir, name)));
    if (!committed || git(dir, 'status', '--porcelain', '--untracked-files=all', '--', spec)) {
      fail(`Acceptance path must be committed and clean: ${path}`);
    }
  }
  for (const name of files.keys()) {
    if (!isLocalFile(dir, name)) fail(`Acceptance path must be a file inside the repo: ${name}`);
  }
  return Object.fromEntries(files);
}

export function changedAcceptance(dir, record) {
  const files = Object.entries(record?.acceptance?.files ?? {});
  if (!files.length) return [];
  const paths = files.map(([path]) => path);
  const published = treeBlobs(dir, 'HEAD', paths.map(literal));
  const existing = paths.filter((path) => isLocalFile(dir, path));
  const hashes = existing.length ? git(dir, 'hash-object', '--', ...existing).trim().split('\n') : [];
  const working = new Map(existing.map((path, index) => [path, hashes[index]]));
  const unmatched = files.filter(([path, sha]) => working.has(path) && working.get(path) !== sha).map(([path]) => path);
  if (unmatched.length) {
    const raw = git(dir, 'hash-object', '--no-filters', '--', ...unmatched).trim().split('\n');
    unmatched.forEach((path, index) => working.set(path, raw[index]));
  }
  return files.filter(([path, sha]) => published.get(path) !== sha || working.get(path) !== sha).map(([path]) => path);
}

export function missingChecks(dir, record, tree = snapshot(dir)) {
  const changed = changedAcceptance(dir, record);
  if (changed.length) return `Acceptance tests changed: ${changed.join(', ')}`;
  if (!record.checks) return 'The checks have never passed, or the last time they failed';
  if (record.checks.tree !== tree || !tree) return 'The code changed since the last green checks';
  return null;
}
