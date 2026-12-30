const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

const ESCAPES = { a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r' };

/** Git quotes a name with quotes, backslashes or control characters, whatever `core.quotePath` says. */
const unquoted = (path) => (/^".*"$/.test(path)
  ? path.slice(1, -1).replace(/\\(?:([0-7]{3})|(.))/g, (_, octal, char) => (octal ? String.fromCharCode(parseInt(octal, 8)) : ESCAPES[char] ?? char))
  : path);

const pathOf = (header) => { const path = unquoted(header.slice(4).replace(/\t$/, '')); return path === '/dev/null' ? null : path.replace(/^[ab]\//, ''); };

/** Lines added and removed in a `git diff -U0`, with file and number, and the notices of files whose lines git does not show. */
export function changedLines(diff) {
  const added = [];
  const removed = [];
  const unread = [];
  let file = null;
  let before = null;
  let line = 0;
  let inHunk = false;
  for (const raw of diff.split('\n')) {
    const hunk = HUNK.exec(raw);
    if (raw.startsWith('diff --git ')) { inHunk = false; file = null; continue; }
    if (!inHunk && raw.startsWith('--- ')) { before = pathOf(raw); continue; }
    if (!inHunk && raw.startsWith('+++ ')) { file = pathOf(raw); continue; }
    if (!inHunk && raw.startsWith('Binary files ')) { unread.push(raw.slice('Binary files '.length)); continue; }
    if (hunk) { inHunk = true; line = Number(hunk[1]); continue; }
    if (!inHunk) continue;
    if (raw[0] === '+') added.push({ file, line: line++, text: raw.slice(1) });
    if (raw[0] === '-') removed.push({ file: before, text: raw.slice(1) });
  }
  return { added, removed, unread };
}

export const PATCH = ['-U0', '--inter-hunk-context=0', '--no-relative', '--no-textconv', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/'];

/**
 * Everything a push of the branch would publish: also what one commit added and another removed, because the first is still
 * in the history, and files that were only renamed.
 */
export function publishedBy({ dir, base, exec }) {
  const range = `${base}..HEAD`;
  const git = (...args) => exec('git', ['-c', 'core.quotePath=false', ...args], dir);
  const commits = git('log', '-p', '--remerge-diff', '--format=%x00%H', ...PATCH, range).split('\0').slice(1);
  const changes = commits.map((text) => ({ ...changedLines(text), commit: text.slice(0, 8) }));
  const added = changes.flatMap(({ added: rows, commit }) => rows.map((row) => ({ ...row, commit })));
  const files = git('log', '-m', '--name-only', '--diff-filter=d', '--format=', '-z', range).split('\0').map((file) => file.replace(/^\n+/, '')).filter(Boolean);
  return { added, files: [...new Set(files)], unread: [...new Set(changes.flatMap(({ unread }) => unread))] };
}

export function diffAgainst({ dir, base, exec, paths = [] }) {
  return changedLines(exec('git', ['-c', 'core.quotePath=false', 'diff', ...PATCH, `${base}...HEAD`, ...(paths.length ? ['--', ...paths] : [])], dir));
}
