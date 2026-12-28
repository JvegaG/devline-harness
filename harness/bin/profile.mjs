#!/usr/bin/env node
// Perfil de un repo para el harness: detecta stacks y puertas, y lo mezcla con overrides opcionales.
// uso: profile.mjs [dir] [--json]
//   overrides (el último gana): <datos>/profiles/<dueño>/<repo>.json  →  <repo>/.harness.json
//   --trust <huella>: acepta <repo>/.harness.json; hasta entonces solo vale lo que añade revisión humana
import { existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { execSync } from 'node:child_process';

import { isMain } from './lib/is-main.mjs';
import { DATA_DIR } from './lib/paths.mjs';
import { readRules } from './lib/profile-rules.mjs';
import { fingerprint, isTrusted, needsConsent, protectionsIn, trust } from './lib/repo-consent.mjs';
import { detectStacks, otherStack, testPatternsOf } from './lib/stacks.mjs';
import { shellQuote, visible } from './lib/visible.mjs';

const REPO_FILE = '.harness.json';

function gitRoot(dir) {
  try { return execSync('git rev-parse --show-toplevel', { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); }
  catch { return resolve(dir); }
}

function deepMerge(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) return [...new Set([...a, ...b])];
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) out[k] = k in a ? deepMerge(a[k], v) : v;
    return out;
  }
  return b ?? a;
}

/** Un stack del perfil corrige al detectado en la misma carpeta; uno de otra carpeta se añade. */
function mergeStacks(detected, overrides) {
  const byDir = new Map(detected.map((s) => [s.dir, s]));
  for (const o of overrides) byDir.set(o.dir, deepMerge(byDir.get(o.dir) ?? { ...otherStack(o.lang ?? 'unknown'), warnings: [] }, o));
  return [...byDir.values()];
}

function applyProfile(profile, { stacks, ...rest }) {
  return { ...deepMerge(profile, rest), stacks: stacks ? mergeStacks(profile.stacks, stacks) : profile.stacks };
}

// Un worktree puede llamarse de cualquier forma: el repo es la carpeta que guarda el .git común.
function mainFolder(root) {
  try {
    const common = execSync('git rev-parse --path-format=absolute --git-common-dir', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return basename(common) === '.git' ? dirname(common) : root;
  } catch {
    return root;
  }
}

/** `.harness.json` viene con el repo y lo pudo escribir cualquiera: hasta que el usuario lo acepta, solo puede proteger más. */
function applyRepoRules(profile, rules) {
  const trusted = isTrusted({ ...profile, rules });
  const merged = applyProfile(profile, trusted ? rules : protectionsIn(rules));
  return { ...merged, alwaysHumanRepo: profile.alwaysHumanRepo || merged.alwaysHumanRepo, pendingRules: trusted ? null : rules };
}

/** Sin usuario ni clave: hay quien guarda el token en la URL. */
function remoteUrl(root) {
  try { return execSync('git remote get-url origin', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().replace(/^(\w+:\/\/)[^/@]*@/, '$1'); } catch { return null; }
}

const REMOTE_NAME = /(?:^|[/:])([\w.-]+)\/([\w.-]+?)(?:\.git)?\/*$/;

/** Dos repos que se llaman igual no comparten perfil ni lecciones: van por dueño. */
function personalFile(kind, name, remote) {
  const owner = REMOTE_NAME.exec(remote ?? '')?.[1];
  return join(DATA_DIR, kind, ...(owner && !/^\.+$/.test(owner) ? [owner] : []), name);
}

export function loadProfile(dir = process.cwd()) {
  const root = gitRoot(dir);
  const repoKey = mainFolder(root);
  const folder = basename(repoKey);
  const remote = remoteUrl(root);
  // Para GitHub y para el ledger el repo se llama como en el remoto, aunque la carpeta tenga otro nombre.
  const repo = remote ? basename(remote.replace(/\/+$/, ''), '.git') : folder;
  const stacks = detectStacks(root);
  const langCount = {};
  for (const s of stacks) langCount[s.lang] = (langCount[s.lang] ?? 0) + 1;
  const base = {
    repo, root, repoKey, remote,
    primaryLang: Object.entries(langCount).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'unknown',
    stacks,
    testPatterns: testPatternsOf(stacks),
    instructions: ['AGENTS.md', 'CLAUDE.md', '.github/copilot-instructions.md'].filter((f) => existsSync(join(root, f))),
    alwaysHumanRepo: false,
    alwaysHuman: [],
    ticket: { inProgressCmd: null, branchFrom: 'main' },
    acceptance: { baseUrl: null, startCmd: null, notes: null },
    docs: { dir: null, kb: null },
    lessons: personalFile('lessons', `${repo}.md`, remote),
    pendingRules: null,
    source: ['detección'],
  };
  const own = personalFile('profiles', `${repo}.json`, remote);
  const ownRules = readRules(own);
  const personal = ownRules ? { ...applyProfile(base, ownRules), source: [...base.source, own] } : base;
  const shared = join(root, REPO_FILE);
  const sharedRules = readRules(shared, { ownedByRepo: true });
  return sharedRules ? { ...applyRepoRules(personal, sharedRules), source: [...personal.source, shared] } : personal;
}

const say = (text = '') => console.log(visible(text));

function trustRepo(profile, given) {
  const rules = readRules(join(profile.root, REPO_FILE), { ownedByRepo: true }) ?? {};
  if (!needsConsent(rules)) return say(`Este repo no trae nada que aceptar en ${REPO_FILE}.`);
  // Con la huella, lo que se acepta es lo que se enseñó, aunque el archivo cambie entre medias.
  if (given !== fingerprint({ ...profile, rules })) throw new Error(`esa huella no es la del ${REPO_FILE} actual. Vuelve a mirarlo: profile.mjs ${shellQuote(profile.root)}`);
  trust({ ...profile, rules });
  return say(`Aceptado el ${REPO_FILE} de ${profile.repoKey}. Si cambia, se vuelve a preguntar.`);
}

function printPending({ root, remote, pendingRules: rules }) {
  console.log(`\n⚠ Este repo trae reglas propias en ${REPO_FILE} y NO se usan hasta que el usuario las vea y las acepte:`);
  JSON.stringify(rules, null, 2).split('\n').forEach((line) => say(`  | ${line}`));
  say(`Si dice que sí: profile.mjs ${shellQuote(root)} --trust ${fingerprint({ remote, rules })}`);
}

function printProfile(p) {
  say(`# ${p.repo}  (lenguaje principal: ${p.primaryLang}; fuentes: ${p.source.join(' + ')})`);
  for (const s of p.stacks) {
    say();
    say(`## ${s.dir} · ${s.lang} · ${s.kind} · ${s.pm ?? '-'}${s.e2eTool ? ' · e2e: ' + s.e2eTool : ''}`);
    for (const [g, c] of Object.entries(s.gates)) if (c) say(`- ${g}: ${c}`);
    if (s.members?.length) say(`- miembros del workspace: ${s.members.join(', ')}`);
    for (const w of s.warnings ?? []) say(`- ⚠ ${w}`);
  }
  if (!p.stacks.length) say('(sin manifiestos: proyecto nuevo o sin código; /forge debe crear el andamiaje de pruebas)');
  say();
  say(`Instrucciones del repo: ${p.instructions.join(', ') || 'ninguna'}`);
  say(`Lecciones: ${p.lessons}${existsSync(p.lessons) ? '' : ' (aún no hay)'}`);
  if (p.docs.kb) say(`Base de conocimiento: ${p.docs.kb}`);
  if (p.ticket.inProgressCmd) say(`In Progress: ${p.ticket.inProgressCmd}`);
  if (p.acceptance.baseUrl) say(`Aceptación: ${p.acceptance.baseUrl}`);
  if (p.alwaysHumanRepo) say('⚠ Repo siempre humano: /land nunca lo declara elegible');
  if (p.pendingRules) printPending(p);
}

function main(args) {
  const trustAt = args.indexOf('--trust');
  const given = trustAt < 0 ? null : args.splice(trustAt, 2)[1] ?? '';
  const profile = loadProfile(args.find((a) => !a.startsWith('--')) ?? process.cwd());
  if (given !== null) return trustRepo(profile, given);
  return args.includes('--json') ? console.log(JSON.stringify(profile, null, 2)) : printProfile(profile);
}

if (isMain(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(`profile: ${visible(error.message)}`); process.exitCode = 1; }
}
