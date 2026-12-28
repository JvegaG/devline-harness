/** Mezcla `b` sobre `a`: los objetos se mezclan hasta el fondo, las listas se suman y lo que `b` no dice se queda. */
export function deepMerge(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) return [...new Set([...a, ...b])];
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const out = { ...a };
    for (const [key, value] of Object.entries(b)) out[key] = Object.hasOwn(a, key) ? deepMerge(a[key], value) : value;
    return out;
  }
  return b ?? a;
}
