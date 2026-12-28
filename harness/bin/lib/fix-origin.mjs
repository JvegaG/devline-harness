import { changedPositions } from './patch.mjs';

const FILE_HEADER = /^diff --git /m;

function patchesByFile(diff) {
  return diff.split(FILE_HEADER).slice(1).map((section) => ({
    path: /^--- a\/(.+)$/m.exec(section)?.[1],
    patch: section.slice(Math.max(section.search(/^@@ /m), 0)),
  })).filter(({ path }) => path);
}

function blamedCommits({ sha, path, lines, exec, dir }) {
  const ranges = lines.map((line) => `-L${line},${line}`);
  const blame = exec('git', ['blame', '-s', '-w', '-l', '--root', ...ranges, `${sha}^`, '--', path], dir);
  return blame.split('\n').filter(Boolean).map((line) => line.split(' ')[0].replace(/^\^/, ''));
}

// Un arreglo que solo añade también cuenta: se mira la línea junto a la que se añadió.
export function fixOrigins({ sha, testPatterns = [], exec, dir }) {
  const tests = testPatterns.map((pattern) => new RegExp(pattern));
  const origins = new Map();
  const diff = exec('git', ['show', '-U0', '--format=', '--no-ext-diff', '-M', sha], dir);
  for (const { path, patch } of patchesByFile(diff)) {
    if (tests.some((re) => re.test(path)) || /\.(md|lock|json|ya?ml)$/.test(path)) continue;
    const lines = [...new Set(changedPositions(patch).filter((p) => !p.trivial && p.line > 0).map((p) => p.line))];
    const length = exec('git', ['show', `${sha}^:${path}`], dir).split('\n').length - 1;
    const existing = lines.filter((line) => line <= length);
    if (!existing.length) continue;
    for (const commit of blamedCommits({ sha, path, lines: existing, exec, dir })) origins.set(commit, (origins.get(commit) ?? 0) + 1);
  }
  return origins;
}
