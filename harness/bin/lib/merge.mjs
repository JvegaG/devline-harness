/** Merges `b` over `a`: objects merge all the way down, lists are added together, and what `b` does not say stays. */
export function deepMerge(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) return [...new Set([...a, ...b])];
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const out = { ...a };
    for (const [key, value] of Object.entries(b)) out[key] = Object.hasOwn(a, key) ? deepMerge(a[key], value) : value;
    return out;
  }
  return b ?? a;
}
