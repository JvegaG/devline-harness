import { lstatSync, readFileSync } from 'node:fs';

import { visible } from './visible.mjs';

const MAX_BYTES = 64 * 1024;
const MAX_ITEMS = 100;

function isPattern(value) {
  try { return typeof value === 'string' && value !== '' && Boolean(new RegExp(value)); } catch { return false; }
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const TEXT = { ok: isText, is: 'a text' };
const GLOB = { ok: (value) => isText(value) && value.length <= 200, is: 'a path of at most 200 characters' };
const FLAG = { ok: (value) => typeof value === 'boolean', is: 'true or false' };
const PATTERN = { ok: isPattern, is: 'a valid regular expression' };

/** The only things a profile can say. The repo's identity, instructions and lessons do not come from here. */
const SHAPE = {
  testPatterns: [PATTERN],
  alwaysHumanRepo: FLAG,
  alwaysHuman: [GLOB],
  ticket: { inProgressCmd: TEXT, branchFrom: TEXT },
  acceptance: { baseUrl: TEXT, startCmd: TEXT, notes: TEXT },
  docs: { dir: TEXT, kb: TEXT },
  stacks: [{
    dir: TEXT, lang: TEXT, kind: TEXT, pm: TEXT, e2eTool: TEXT,
    gates: { install: TEXT, typecheck: TEXT, lint: TEXT, test: TEXT, e2e: TEXT, format: TEXT, mutation: TEXT, audit: TEXT },
  }],
};

function problemsOf(value, shape, path) {
  if (shape.ok) return shape.ok(value) ? [] : [`"${path}" must be ${shape.is}`];
  if (Array.isArray(shape)) {
    if (!Array.isArray(value) || value.length > MAX_ITEMS) return [`"${path}" must be a list of at most ${MAX_ITEMS} items`];
    return value.flatMap((item, index) => problemsOf(item, shape[0], `${path}[${index}]`));
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [`"${path}" must be an object`];
  return Object.keys(value).flatMap((key) => {
    const at = path ? `${path}.${key}` : key;
    return Object.hasOwn(shape, key) ? problemsOf(value[key], shape[key], at) : [`"${at}" is not allowed`];
  });
}

function parse(text) {
  try { return JSON.parse(text); } catch { return undefined; }
}

function brokenReason(rules) {
  if (rules === undefined) return 'not valid JSON';
  const withoutDir = (Array.isArray(rules?.stacks) ? rules.stacks : []).some((stack) => stack && !stack.dir);
  return [...problemsOf(rules, SHAPE, ''), ...(withoutDir ? ['a stack is missing "dir"'] : [])].join('; ');
}

/** The rules of a profile, or null if there is none. A malformed one is reported: ignoring it would silently remove its protections. */
export function readRules(path, { ownedByRepo = false } = {}) {
  const broken = (reason) => new Error(`broken profile, its rules would not apply: ${visible(path)} (${visible(reason)})`);
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) return null;
  if (ownedByRepo && !entry.isFile()) throw broken('it must be a file of the repo, not a link');
  if (entry.size > MAX_BYTES) throw broken('it is over 64 KB');
  const rules = parse(readFileSync(path, 'utf8'));
  const reason = brokenReason(rules);
  if (reason) throw broken(reason);
  return rules;
}
