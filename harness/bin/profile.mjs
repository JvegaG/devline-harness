#!/usr/bin/env node
// Profile of a repo for the harness: detects stacks and gates, and merges them with optional overrides.
// usage: devline profile [dir] [--json]
//   overrides (the last one wins): <data>/profiles/<server>/<owner>/<repo>.json  →  <repo>/.harness.json
//   --trust <fingerprint>: accepts <repo>/.harness.json; until then only what adds human review applies
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { isMain } from './lib/is-main.mjs';
import { deepMerge } from './lib/merge.mjs';
import { readRules } from './lib/profile-rules.mjs';
import { fingerprint, isTrusted, needsConsent, protectionsIn, trust } from './lib/repo-consent.mjs';
import { personalFile, repoIdentity } from './lib/repo-identity.mjs';
import { detectStacks, otherStack, testPatternsOf } from './lib/stacks.mjs';
import { safeJson, shellQuote, visible } from './lib/visible.mjs';

const REPO_FILE = '.harness.json';

/** A stack in the profile corrects the one detected in the same folder; one from another folder is added. */
function mergeStacks(detected, overrides) {
  const byDir = new Map(detected.map((s) => [s.dir, s]));
  for (const o of overrides) byDir.set(o.dir, deepMerge(byDir.get(o.dir) ?? { ...otherStack(o.lang ?? 'unknown'), warnings: [] }, o));
  return [...byDir.values()];
}

function applyProfile(profile, { stacks, ...rest }) {
  return { ...deepMerge(profile, rest), stacks: stacks ? mergeStacks(profile.stacks, stacks) : profile.stacks };
}

/** `.harness.json` comes with the repo and anyone could have written it: until the user accepts it, it can only protect more. */
function applyRepoRules(profile, rules) {
  const trusted = isTrusted({ ...profile, rules });
  const merged = applyProfile(profile, trusted ? rules : protectionsIn(rules));
  return { ...merged, alwaysHumanRepo: profile.alwaysHumanRepo || merged.alwaysHumanRepo, pendingRules: trusted ? null : rules };
}

export function loadProfile(dir = process.cwd()) {
  const identity = repoIdentity(dir);
  const { root } = identity;
  const stacks = detectStacks(root);
  const langCount = {};
  for (const s of stacks) langCount[s.lang] = (langCount[s.lang] ?? 0) + 1;
  const base = {
    ...identity,
    primaryLang: Object.entries(langCount).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'unknown',
    stacks,
    testPatterns: testPatternsOf(stacks),
    instructions: ['AGENTS.md', 'CLAUDE.md', '.github/copilot-instructions.md'].filter((f) => existsSync(join(root, f))),
    alwaysHumanRepo: false,
    alwaysHuman: [],
    ticket: { inProgressCmd: null, branchFrom: 'main' },
    acceptance: { baseUrl: null, startCmd: null, notes: null },
    docs: { dir: null, kb: null },
    lessons: personalFile('lessons', '.md', identity),
    pendingRules: null,
    source: ['detection'],
  };
  const own = personalFile('profiles', '.json', identity);
  const ownRules = readRules(own);
  const personal = ownRules ? { ...applyProfile(base, ownRules), source: [...base.source, own] } : base;
  const shared = join(root, REPO_FILE);
  const sharedRules = readRules(shared, { ownedByRepo: true });
  return sharedRules ? { ...applyRepoRules(personal, sharedRules), source: [...personal.source, shared] } : personal;
}

const say = (text = '') => console.log(visible(text));

function trustRepo(profile, given) {
  const rules = readRules(join(profile.root, REPO_FILE), { ownedByRepo: true }) ?? {};
  if (!needsConsent(rules)) return say(`This repo has nothing to accept in ${REPO_FILE}.`);
  // With the fingerprint, what is accepted is what was shown, even if the file changes in between.
  if (given !== fingerprint({ ...profile, rules })) throw new Error(`that fingerprint is not the one of the current ${REPO_FILE}. Look at it again: devline profile ${shellQuote(profile.root)}`);
  trust({ ...profile, rules });
  return say(`Accepted the ${REPO_FILE} of ${profile.repoKey}. If it changes, you will be asked again.`);
}

function printPending({ root, origin, pendingRules: rules }) {
  console.log(`\n⚠ This repo brings its own rules in ${REPO_FILE} and they are NOT used until the user sees and accepts them:`);
  safeJson(rules).split('\n').forEach((line) => say(`  | ${line}`));
  say(`If they say yes: devline profile ${shellQuote(root)} --trust ${fingerprint({ origin, rules })}`);
}

function printProfile(p) {
  say(`# ${p.repo}  (main language: ${p.primaryLang}; sources: ${p.source.join(' + ')})`);
  for (const s of p.stacks) {
    say();
    say(`## ${s.dir} · ${s.lang} · ${s.kind} · ${s.pm ?? '-'}${s.e2eTool ? ' · e2e: ' + s.e2eTool : ''}`);
    for (const [g, c] of Object.entries(s.gates)) if (c) say(`- ${g}: ${c}`);
    if (s.members?.length) say(`- workspace members: ${s.members.join(', ')}`);
    for (const w of s.warnings ?? []) say(`- ⚠ ${w}`);
  }
  if (!p.stacks.length) say('(no manifests: a new project or one without code; /forge must set up the test scaffolding)');
  say();
  say(`Repo instructions: ${p.instructions.join(', ') || 'none'}`);
  say(`Lessons: ${p.lessons}${existsSync(p.lessons) ? '' : ' (none yet)'}`);
  if (p.docs.kb) say(`Knowledge base: ${p.docs.kb}`);
  if (p.ticket.inProgressCmd) say(`In Progress: ${p.ticket.inProgressCmd}`);
  if (p.acceptance.baseUrl) say(`Acceptance: ${p.acceptance.baseUrl}`);
  if (p.alwaysHumanRepo) say('⚠ Always-human repo: /land never declares it eligible');
  if (p.pendingRules) printPending(p);
}

function main(args) {
  const trustAt = args.indexOf('--trust');
  const given = trustAt < 0 ? null : args.splice(trustAt, 2)[1] ?? '';
  const profile = loadProfile(args.find((a) => !a.startsWith('--')) ?? process.cwd());
  if (given !== null) return trustRepo(profile, given);
  return args.includes('--json') ? console.log(safeJson(profile)) : printProfile(profile);
}

if (isMain(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(`profile: ${visible(error.message)}`); process.exitCode = 1; }
}
