const NAME = '([A-Za-z_$][\\w$]*)';
const DECLARATIONS = [
  { files: /\.[cm]?[jt]sx?$/, pattern: new RegExp(`^(?:export\\s+)?(?:default\\s+)?(?:declare\\s+)?(?:abstract\\s+)?(?:async\\s+)?(?:function\\*?|const|let|class|interface|type|enum)\\s+${NAME}`) },
  { files: /\.py$/, pattern: new RegExp(`^(?:async\\s+)?(?:def|class)\\s+${NAME}|^([A-Z][A-Z0-9_]+)\\s*=`) },
  { files: /\.rs$/, pattern: new RegExp(`^(?:pub(?:\\([^)]*\\))?\\s+)?(?:async\\s+)?(?:fn|struct|enum|trait|const|static|type)\\s+${NAME}`) },
  { files: /\.go$/, pattern: new RegExp(`^(?:func|type|const|var)\\s+${NAME}`) },
];
const CONSTANT_VALUE = /\b([A-Z][A-Z0-9_]{2,})\b(?:\s*:\s*[^=]+)?\s*=\s*(['"`][^'"`]{4,}['"`]|\d[\d_.]{2,})\s*;?\s*$/;

// Something already in many files (`useStyles`, `Props`), or a value like `1000`, is the repo's habit, not a copy.
const CONVENTION_FILES = 3;
const areConvention = (places) => new Set(places.map(({ file }) => file)).size > CONVENTION_FILES;

const declaredName = ({ file, text }) => {
  const match = DECLARATIONS.find(({ files }) => files.test(file ?? ''))?.pattern.exec(text);
  return match ? match.slice(1).find(Boolean) : null;
};

function search({ exec, dir, pattern, fixed = false }) {
  // There is always something to find: what we search for was just added in HEAD.
  return exec('git', ['-c', 'core.quotePath=false', 'grep', '--full-name', '-nI', fixed ? '-F' : '-E', '-e', pattern, 'HEAD', '--', ':/'], dir).split('\n')
    .map((row) => /^HEAD:(.+?):(\d+):(.*)$/s.exec(row)).filter(Boolean)
    .map(([, file, line, text]) => ({ file, line: Number(line), text }));
}

const isElsewhere = (own) => (other) => !(other.file === own.file && other.line === own.line);

// Two new declarations that repeat each other would appear twice, once from each side.
function withoutMirrors(pairs) {
  const seen = new Set();
  return pairs.filter(({ own, other }) => {
    const key = [`${own.file}:${own.line}`, `${other.file}:${other.line}`].sort().join('|');
    return !seen.has(key) && seen.add(key);
  });
}

/** Each removed declaration explains a single added one, first the one in its own file: the other is already a copy. */
function withoutMoved(declared, removed) {
  const gone = removed.map((row) => ({ file: row.file, name: declaredName(row) })).filter(({ name }) => name);
  const take = (matches) => { const index = gone.findIndex(matches); return index >= 0 && gone.splice(index, 1); };
  const elsewhere = declared.filter((own) => !take((old) => old.name === own.name && old.file === own.file));
  return elsewhere.filter((own) => !take((old) => old.name === own.name));
}

/**
 * The new top-level declarations of the change and, among them, those that already exist with the same name or value
 * elsewhere. It finds obvious copies; the reviewer looks for two functions that do the same under different names.
 */
export function findReuse({ added, removed, exec, dir, isTest }) {
  const declared = added.filter(({ file }) => file && !isTest(file))
    .map((row) => ({ ...row, name: declaredName(row) }))
    .filter(({ name }) => name && name !== 'main');
  const created = withoutMoved(declared, removed);
  if (!created.length) return { created, repeated: [] };

  const names = [...new Set(created.map(({ name }) => name))];
  const known = search({ exec, dir, pattern: `(^|[^[:alnum:]_$])(${names.map((name) => name.replaceAll('$', '\\$')).join('|')})([^[:alnum:]_$]|$)` })
    .filter(({ file }) => !isTest(file));
  const placesOf = new Map(names.map((name) => [name, known.filter((other) => declaredName(other) === name)]));
  const repeated = created.flatMap((own) => {
    const sameName = areConvention(placesOf.get(own.name)) ? [] : placesOf.get(own.name).filter(isElsewhere(own));
    const value = CONSTANT_VALUE.exec(own.text)?.[2];
    const sameValue = value ? search({ exec, dir, pattern: value, fixed: true }).filter((other) => !isTest(other.file) && isElsewhere(own)(other) && CONSTANT_VALUE.exec(other.text)?.[2] === value) : [];
    const byValue = areConvention(sameValue) ? [] : sameValue.filter((v) => !sameName.some((n) => !isElsewhere(n)(v)));
    return [...sameName.map((other) => ({ own, other, why: 'same name' })), ...byValue.map((other) => ({ own, other, why: 'same value' }))];
  });
  return { created, repeated: withoutMirrors(repeated) };
}
