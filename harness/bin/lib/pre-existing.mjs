import { diffAgainst } from './added-lines.mjs';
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
 * Git says whose line it is, not the reviewer: a failure of this PR told as old would not be fixed by anyone.
 * What git cannot say is whether the PR makes it worse, so the rows in files it touches come back marked.
 */
export function checkPreExisting(rows, { dir, base, sha, exec }) {
  if (!rows.length) return [];
  const git = (...args) => exec('git', ['-c', 'core.quotePath=false', ...args], dir);
  if (git('merge-base', base, sha).trim() === sha) fail(`--base ${base} already contains ${sha.slice(0, 8)}, so nothing would be from this PR: use the base of the PR`);
  for (const row of rows) requireRealPlace(row, { git, sha });
  // The whole diff: asking only for the new name of a renamed file, git would take all of it as added.
  const { added } = diffAgainst({ dir, base, head: sha, exec });
  const own = rows.filter(({ file, line }) => added.some((row) => row.file === file && row.line === line));
  if (own.length) fail(`preExisting has lines this PR wrote, they go in findings: ${own.map(at).join(', ')}`);
  const touched = new Set(git('diff', '-M', '--name-only', '-z', `${base}...${sha}`).split('\0'));
  return rows.map(({ severity, file, line, title, why }) => ({ severity, file, line, title, why, touched: touched.has(file) }));
}

export const preExistingRow = (row) => `${row.severity.padEnd(6)} ${at(row)}  ${visible(row.title)}. Why it is not from this PR: ${visible(row.why)}${row.touched ? ' (⚠ this PR changes that file: check it)' : ''}`;

/** The serious ones of the last review of each reviewer: that list replaces the earlier one, so what was fixed goes away. */
export function preExistingText(events, repo, pr) {
  const latest = new Map(events.filter((e) => e.type === 'reviewed' && e.preExisting && samePr(e, repo, pr)).map((e) => [e.agents.join(), e.preExisting]));
  const rows = [...latest.values()].flat().filter(({ severity }) => severity !== 'low').map(preExistingRow);
  return rows.length ? ['Already there before this PR, so they do not count against it:', ...new Set(rows)].join('\n') : '';
}
