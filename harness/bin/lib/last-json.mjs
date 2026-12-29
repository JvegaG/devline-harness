const NOISE = /^\s*(```.*)?\s*$/;

/**
 * The JSON object a log ends with. A provider that can only read does not write files, so it
 * delivers its report as its final answer. If more text follows, it is not its report but an example
 * or an earlier attempt: null is returned instead of accepting it.
 */
export function finalJson(text) {
  const lines = text.split('\n');
  while (lines.length && NOISE.test(lines.at(-1))) lines.pop();
  let longest = null;
  for (let start = lines.length - 1; start >= 0; start--) {
    if (!lines[start].trimStart().startsWith('{')) continue;
    try { longest = JSON.parse(lines.slice(start).join('\n')); } catch { /* not a complete object yet */ }
  }
  return longest;
}
