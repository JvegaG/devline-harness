/** Usage error: the message reaches the caller as it is, without a stack trace. */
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
  if (missing.length) fail(`missing flags: ${missing.map((k) => `--${k}`).join(' ')}`);
}

/** A flag without a value arrives as `true`, and saving it would leave an empty record in the ledger. */
export function requiredText(flags, ...keys) {
  required(flags, ...keys);
  const empty = keys.filter((k) => typeof flags[k] !== 'string' || !flags[k].trim());
  if (empty.length) fail(`no value for: ${empty.map((k) => `--${k}`).join(' ')} (if the text starts with "--", write it as --${empty[0]}=…)`);
}

export function oneOf(name, value, allowed) {
  if (!allowed.includes(value)) fail(`${name} must be one of: ${allowed.join(', ')} (got "${value}")`);
  return value;
}

export function numberOf(name, value) {
  const number = value === '' || value === true ? NaN : Number(value);
  if (!Number.isFinite(number)) fail(`${name} must be a number (got "${value}")`);
  return number;
}

export const csv = (value) => String(value ?? '').split(',').filter(Boolean);
