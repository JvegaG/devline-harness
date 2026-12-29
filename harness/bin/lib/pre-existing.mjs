import { fail } from './args.mjs';
import { samePr } from './ledger.mjs';
import { visible } from './visible.mjs';

const at = ({ file, line }) => `${visible(file)}:${line}`;

/** A place that does not exist would not appear in the diff either, and would pass for old. */
function requireRealPlace({ file, line }, { git, sha }) {
  if (git('ls-tree', '-r', '--full-tree', '--name-only', '-z', sha, '--', file) !== `${file}\0`) fail(`preExisting: ${visible(file)} is not a file of ${sha.slice(0, 8)}. Use its path from the root of the repo`);
  const lines = git('show', `${sha}:${file}`).split('\n');
  const count = lines.at(-1) === '' ? lines.length - 1 : lines.length;
  if (line < 1 || line > count) fail(`preExisting: ${at({ file, line })} does not exist, the file has ${count} lines`);
}

/**
 * `blame` names the commit of each line. The text of a diff would not do: a `.gitattributes` of the PR itself can hide a file from it.
 * A line only moved or indented counts as written by the PR.
 */
function writtenByPr({ file, line }, { git, base, sha }) {
  const commit = git('-c', 'blame.ignoreRevsFile=', 'blame', '--porcelain', '--no-textconv', '-L', `${line},${line}`, sha, '--', file).slice(0, sha.length);
  return git('rev-list', '--max-count=1', commit, `^${base}`).trim() !== '';
}

/**
 * Git says whose line it is, not the reviewer: a failure of this PR told as old would not be fixed by anyone.
 * What git cannot say is whether the PR makes it worse, so the rows in files it touches come back marked.
 */
export function checkPreExisting(rows, { dir, base, sha, exec }) {
  if (!rows.length) return [];
  const root = exec('git', ['rev-parse', '--show-toplevel'], dir).trimEnd();
  const git = (...args) => exec('git', args, root);
  if (git('merge-base', base, sha).trim() === sha) fail(`--base ${base} already contains ${sha.slice(0, 8)}, so nothing would be from this PR: use the base of the PR`);
  for (const row of rows) requireRealPlace(row, { git, sha });
  const own = rows.filter((row) => writtenByPr(row, { git, base, sha }));
  if (own.length) fail(`preExisting has lines this PR wrote, they go in findings: ${own.map(at).join(', ')}`);
  const touched = new Set(git('diff', '--no-relative', '--name-only', '-z', `${base}...${sha}`).split('\0'));
  return rows.map(({ severity, file, line, title, why, category = null, area = null }) => ({ severity, file, line, title, why, category, area, touched: touched.has(file) }));
}

const securityTag = ({ category }) => (category === 'security' ? '[security] ' : '');

export const preExistingRow = (row) => `${row.severity.padEnd(6)} ${securityTag(row)}${at(row)}  ${visible(row.title)}. Why it is not from this PR: ${visible(row.why)}${row.touched ? ' (⚠ this PR changes that file: check it)' : ''}`;

/** The serious ones of the last commit reviewed: that list replaces the earlier ones, whoever made them, so what was fixed goes away. */
export function preExistingText(events, repo, pr) {
  const lists = events.filter((e) => e.type === 'reviewed' && e.preExisting && samePr(e, repo, pr));
  const rows = lists.filter(({ sha }) => sha === lists.at(-1).sha).flatMap((e) => e.preExisting).filter(({ severity }) => severity !== 'low');
  return rows.length ? ['Already there before this PR, so they do not count against it:', ...new Set(rows.map(preExistingRow))].join('\n') : '';
}
