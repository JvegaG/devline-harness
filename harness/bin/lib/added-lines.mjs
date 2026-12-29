const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

const pathOf = (header) => { const path = header.slice(4).replace(/\t$/, ''); return path === '/dev/null' ? null : path.replace(/^[ab]\//, ''); };

/** Lines added and removed in a `git diff -U0`, with file and number. */
export function changedLines(diff) {
  const added = [];
  const removed = [];
  let file = null;
  let before = null;
  let line = 0;
  let inHunk = false;
  for (const raw of diff.split('\n')) {
    const hunk = HUNK.exec(raw);
    if (raw.startsWith('diff --git ')) { inHunk = false; file = null; continue; }
    if (!inHunk && raw.startsWith('--- ')) { before = pathOf(raw); continue; }
    if (!inHunk && raw.startsWith('+++ ')) { file = pathOf(raw); continue; }
    if (hunk) { inHunk = true; line = Number(hunk[1]); continue; }
    if (!inHunk) continue;
    if (raw[0] === '+') added.push({ file, line: line++, text: raw.slice(1) });
    if (raw[0] === '-') removed.push({ file: before, text: raw.slice(1) });
  }
  return { added, removed };
}

const PATCH = ['-U0', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/'];

/**
 * Everything a push of the branch would publish: also what one commit added and another removed, because the first is still
 * in the history, and files that were only renamed.
 */
export function publishedBy({ dir, base, exec }) {
  const range = `${base}..HEAD`;
  const git = (...args) => exec('git', ['-c', 'core.quotePath=false', ...args], dir);
  const commits = git('log', '-p', '--remerge-diff', '--format=%x00%H', ...PATCH, range).split('\0').slice(1);
  const added = commits.flatMap((text) => changedLines(text).added.map((row) => ({ ...row, commit: text.slice(0, 8) })));
  const files = git('log', '-m', '--name-only', '--diff-filter=d', '--format=', '-z', range).split('\0').map((file) => file.trim()).filter(Boolean);
  return { added, files: [...new Set(files)] };
}

export function diffAgainst({ dir, base, exec, head = 'HEAD', paths = [] }) {
  return changedLines(exec('git', ['-c', 'core.quotePath=false', 'diff', '-M', ...PATCH, `${base}...${head}`, ...(paths.length ? ['--', ...paths] : [])], dir));
}
