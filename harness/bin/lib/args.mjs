/** Fallo de uso: el mensaje llega tal cual a quien llamó, sin traza. */
export class UsageError extends Error {}

export function fail(message) { throw new UsageError(message); }

export function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) { positional.push(arg); continue; }
    const [, key, inline] = /^--([^=]+)(?:=([\s\S]*))?$/.exec(arg) ?? [];
    const next = argv[i + 1];
    if (inline !== undefined) flags[key] = inline;
    else if (next === undefined || next.startsWith('--')) flags[key] = true;
    else { flags[key] = next; i++; }
  }
  return { positional, flags };
}

export function required(flags, ...keys) {
  const missing = keys.filter((k) => flags[k] === undefined);
  if (missing.length) fail(`faltan flags: ${missing.map((k) => `--${k}`).join(' ')}`);
}

/** Un flag sin valor llega como `true`, y guardarlo dejaría un dato vacío en el ledger. */
export function requiredText(flags, ...keys) {
  required(flags, ...keys);
  const empty = keys.filter((k) => typeof flags[k] !== 'string' || !flags[k].trim());
  if (empty.length) fail(`sin valor: ${empty.map((k) => `--${k}`).join(' ')} (si el texto empieza por «--», escríbelo como --${empty[0]}=…)`);
}

export function oneOf(name, value, allowed) {
  if (!allowed.includes(value)) fail(`${name} debe ser uno de: ${allowed.join(', ')} (llegó «${value}»)`);
  return value;
}

export function numberOf(name, value) {
  const number = value === '' || value === true ? NaN : Number(value);
  if (!Number.isFinite(number)) fail(`${name} debe ser un número (llegó «${value}»)`);
  return number;
}

export const csv = (value) => String(value ?? '').split(',').filter(Boolean);
