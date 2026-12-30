import { PATCH, changedLines } from './added-lines.mjs';
import { fail } from './args.mjs';
import { samePr } from './ledger.mjs';
import { baseRef } from './refs.mjs';
import { visible } from './visible.mjs';

const at = ({ file, line }) => `${visible(file)}:${line}`;

/** How many lines a file of the PR has. The exact name and type: a pattern or a submodule has no lines to point at. */
function countLines(file, { git, sha }) {
  const entry = git('--literal-pathspecs', 'ls-tree', '-r', '--full-tree', '-z', sha, '--', file);
  if (/^\d+ blob \w+\t([^\0]*)\0$/.exec(entry)?.[1] !== file) fail(`preExisting: ${visible(file)} is not a file of ${sha.slice(0, 8)}. Use its path from the root of the repo`);
  const lines = git('show', `${sha}:${file}`).split('\n');
  return lines.at(-1) === '' ? lines.length - 1 : lines.length;
}

/** A place that does not exist would not appear in the diff either, and would pass for old. */
function requireRealPlace({ file, line }, count) {
  if (line < 1 || line > count) fail(`preExisting: ${at({ file, line })} does not exist, the file has ${count} lines`);
}

/** Each file the PR changes, with the name it had in the base; `null` if it is new or was something else, such as a submodule. */
function namesInBase(git, before, sha) {
  const parts = git('diff', '-M', '--no-relative', '--name-status', '-z', before, sha).split('\0');
  const files = new Map();
  for (let i = 0; i < parts.length - 1;) {
    const status = parts[i++];
    const old = parts[i++];
    files.set(/^[RC]/.test(status) ? parts[i++] : old, /^[AT]/.test(status) ? null : old);
  }
  return files;
}

/**
 * The two versions of the file, one against the other. `blame` would say who wrote the line, which is not the question: after a
 * squash merge it names a commit that is no longer in the main branch. `--text`, because a `.gitattributes` of the PR can hide a file.
 */
function linesOfPr(file, { git, before, sha, changed }) {
  if (!changed.has(file)) return () => false;
  const old = changed.get(file);
  if (old === null) return () => true;
  const added = new Set(changedLines(git('diff', ...PATCH, '--text', `${before}:${old}`, `${sha}:${file}`)).added.map(({ line }) => line));
  return (line) => added.has(line);
}

/**
 * Git says whose line it is, not the reviewer: a failure of this PR told as old would not be fixed by anyone.
 * What git cannot say is whether the PR makes it worse, so the rows in files it touches come back marked.
 */
export function checkPreExisting(rows, { dir, base, sha, exec }) {
  if (!rows.length) return [];
  const root = exec('git', ['rev-parse', '--show-toplevel'], dir).trimEnd();
  const git = (...args) => exec('git', args, root);
  const before = git('merge-base', baseRef(base, { dir, exec }), sha).trim();
  if (before === sha) fail(`--base ${base} already contains ${sha.slice(0, 8)}, so nothing would be from this PR: use the base of the PR`);
  const changed = namesInBase(git, before, sha);
  const files = new Map([...new Set(rows.map(({ file }) => file))].map((file) => [file, { count: countLines(file, { git, sha }), isOfPr: linesOfPr(file, { git, before, sha, changed }) }]));
  for (const row of rows) requireRealPlace(row, files.get(row.file).count);
  const own = rows.filter(({ file, line }) => files.get(file).isOfPr(line));
  if (own.length) fail(`preExisting has lines this PR wrote, they go in findings: ${own.map(at).join(', ')}`);
  return rows.map(({ severity, file, line, title, why, category = null, area = null }) => ({ severity, file, line, title, why, category, area, touched: changed.has(file) }));
}

const securityTag = ({ category }) => (category === 'security' ? '[security] ' : '');

export const preExistingRow = (row) => `${row.severity.padEnd(6)} ${securityTag(row)}${at(row)}  ${visible(row.title)}. Why it is not from this PR: ${visible(row.why)}${row.touched ? ' (⚠ this PR changes that file: check it)' : ''}`;

/** The serious ones of the last commit reviewed: that list replaces the earlier ones, whoever made them, so what was fixed goes away. */
export function preExistingText(events, repo, pr) {
  const lists = events.filter((e) => e.type === 'reviewed' && e.preExisting && samePr(e, repo, pr));
  const rows = lists.filter(({ sha }) => sha === lists.at(-1).sha).flatMap((e) => e.preExisting).filter(({ severity }) => severity !== 'low');
  return rows.length ? ['Already there before this PR, so they do not count against it:', ...new Set(rows.map(preExistingRow))].join('\n') : '';
}
