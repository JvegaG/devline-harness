const TOKENS = /\*\*\/|\*\*|\*|[^]/g;

/** Crossing folders takes two steps: enter some folder, or skip it, and continue inside up to a slash. */
const tokensOf = (glob) => glob.match(TOKENS)?.flatMap((token) => (token === '**/' ? ['folders', 'inside'] : token)) ?? [];

function reach(tokens, states, index) {
  if (states.has(index)) return;
  states.add(index);
  if (tokens[index] === '**' || tokens[index] === '*') reach(tokens, states, index + 1);
  if (tokens[index] === 'folders') reach(tokens, states, index + 2);
}

function nextOf(token, index, char) {
  if (token === '**') return [index];
  if (token === '*') return char === '/' ? [] : [index];
  if (token === 'folders') return char === '/' ? [index + 1, index + 2] : [index + 1];
  if (token === 'inside') return char === '/' ? [index, index + 1] : [index];
  return token === char ? [index + 1] : [];
}

/**
 * Matches a path against a glob (`*`, `**`) trying every way at once. It does not use regular expressions because
 * a third-party repo can bring its own globs, and a crafted one would hang the review.
 */
export function matchesGlob(glob, path) {
  const tokens = tokensOf(glob);
  let states = new Set();
  reach(tokens, states, 0);
  for (const char of path.match(/[^]/g) ?? []) {
    const next = new Set();
    for (const index of states) {
      if (index === tokens.length) continue;
      for (const to of nextOf(tokens[index], index, char)) reach(tokens, next, to);
    }
    states = next;
  }
  return states.has(tokens.length);
}
