import { readFileSync } from 'node:fs';

import { isMain } from './is-main.mjs';

const NOISE = /^\s*(```.*|=== GPT terminó ===)?\s*$/;

/**
 * Objeto JSON con el que termina un log. GPT en modo `read` no puede escribir archivos, así que
 * entrega su informe como respuesta final. Si detrás hay más texto no es su informe, sino un ejemplo
 * o un intento anterior: se devuelve null en vez de darlo por bueno.
 */
export function finalJson(text) {
  const lines = text.split('\n');
  while (lines.length && NOISE.test(lines.at(-1))) lines.pop();
  let longest = null;
  for (let start = lines.length - 1; start >= 0; start--) {
    if (!lines[start].trimStart().startsWith('{')) continue;
    try { longest = JSON.parse(lines.slice(start).join('\n')); } catch { /* aún no es un objeto completo */ }
  }
  return longest;
}

if (isMain(import.meta.url)) {
  const report = finalJson(readFileSync(process.argv[2], 'utf8'));
  if (!report) process.exit(1);
  console.log(JSON.stringify(report, null, 2));
}
