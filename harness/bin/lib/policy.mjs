import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { jsonProblem } from './json-problem.mjs';
import { deepMerge } from './merge.mjs';
import { DATA_DIR, HARNESS_DIR } from './paths.mjs';

const kindOf = (value) => (Array.isArray(value) ? 'list' : value === null ? 'null' : typeof value);

/** What the user changes must exist in the policy and have the same type: a misspelled threshold would stop being enforced. */
function problemsOf(base, own, path = '') {
  if (kindOf(base) !== kindOf(own)) return [`"${path || 'policy.json'}" must be ${kindOf(base)}`];
  if (own < 0) return [`"${path}" cannot be negative`];
  // Lists in the policy hold texts: an item of another type is reported with its position.
  if (kindOf(base) === 'list') return own.flatMap((item, index) => problemsOf('', item, `${path}[${index}]`));
  if (kindOf(base) !== 'object') return [];
  return Object.keys(own).flatMap((key) => {
    const at = path ? `${path}.${key}` : key;
    return Object.hasOwn(base, key) ? problemsOf(base[key], own[key], at) : [`"${at}" does not exist`];
  });
}

function parse(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch (error) { throw new Error(`broken policy: ${path} (${jsonProblem(error)})`); }
}

/** The user's `policy.json`, or the one named by `HARNESS_POLICY`, holds only what it changes; the rest still comes from the harness. */
function readPolicy() {
  const base = parse(join(HARNESS_DIR, 'policy.json'));
  const path = process.env.HARNESS_POLICY || join(DATA_DIR, 'policy.json');
  // Without a file of its own the base is enough; if someone asks for one with the variable and it is missing, so are its protections.
  if (!process.env.HARNESS_POLICY && !existsSync(path)) return base;
  const own = parse(path);
  const problems = [
    ...problemsOf(base, own),
    ...(own?.land?.maxStyleFindings > base.land.maxStyleFindings ? [`"land.maxStyleFindings" can only be lowered from ${base.land.maxStyleFindings}`] : []),
  ];
  if (problems.length) throw new Error(`broken policy: ${path} (${problems.join('; ')})`);
  return deepMerge(base, own);
}

/** With a broken policy nothing is measured or decided: say which one it is and stop, whatever tool is calling. */
export function loadPolicy({ exitOnError = true } = {}) {
  try {
    return readPolicy();
  } catch (error) {
    if (!exitOnError) throw error;
    console.error(error.message);
    return process.exit(1);
  }
}
