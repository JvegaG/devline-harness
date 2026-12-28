import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { DATA_DIR } from './paths.mjs';

const TRUST_DIR = join(DATA_DIR, 'trusted');
/** These can only add human review, so they apply without asking. */
const PROTECTIONS = ['alwaysHumanRepo', 'alwaysHuman'];

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
// One file per repo: two approvals at the same time do not overwrite each other.
const consentFile = (repoKey) => join(TRUST_DIR, sha256(repoKey));

export const needsConsent = (rules) => Object.keys(rules).some((key) => !PROTECTIONS.includes(key));

export const protectionsIn = (rules) => Object.fromEntries(PROTECTIONS.filter((key) => rules[key]).map((key) => [key, rules[key]]));

/** Changes with any rule, and also if the same folder now holds another repo. */
export const fingerprint = ({ origin, rules }) => sha256(JSON.stringify({ origin, rules }));

export function isTrusted({ repoKey, origin, rules }) {
  const file = consentFile(repoKey);
  return !needsConsent(rules) || (existsSync(file) && readFileSync(file, 'utf8').trim() === fingerprint({ origin, rules }));
}

export function trust({ repoKey, origin, rules }) {
  mkdirSync(TRUST_DIR, { recursive: true, mode: 0o700 });
  const draft = `${consentFile(repoKey)}.${process.pid}`;
  writeFileSync(draft, `${fingerprint({ origin, rules })}\n`, { mode: 0o600 });
  renameSync(draft, consentFile(repoKey));
}
