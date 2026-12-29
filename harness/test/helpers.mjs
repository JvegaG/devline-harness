import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin');

const temporary = [];
export const newDir = () => { const path = mkdtempSync(join(realpathSync(tmpdir()), 'harness-test-')); temporary.push(path); return path; };
export const clean = () => temporary.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true }));

/** Repo git de verdad, con su remoto, para no simular lo que git hace. */
export function createRepo({ name = 'demo', main = 'main' } = {}) {
  const root = newDir();
  const dir = join(root, 'trabajo');
  const origin = join(root, `${name}.git`);
  mkdirSync(dir);
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (file, text) => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), text); };
  const commit = (file, text = `${file}\n`, message = file) => { write(file, text); git('add', '-A'); git('commit', '-qm', message); return git('rev-parse', 'HEAD'); };
  execFileSync('git', ['init', '-q', '--bare', origin]);
  git('init', '-q', '-b', main);
  for (const [key, value] of [['user.email', 'test@example.com'], ['user.name', 'test'], ['core.hooksPath', '/dev/null'], ['commit.gpgsign', 'false']]) git('config', key, value);
  git('remote', 'add', 'origin', origin);
  commit('base.ts');
  git('push', '-q', 'origin', main);
  return { dir, git, write, commit, sha: (ref = 'HEAD') => git('rev-parse', ref), read: (file) => readFileSync(join(dir, file), 'utf8') };
}

/** `trust.mjs` tal como se usa, con su ledger propio y un `gh` y un Codex de mentira. */
export function createCli({ events = [], gh = {} } = {}) {
  const home = newDir();
  const ledger = join(home, 'events.jsonl');
  const bin = join(home, 'bin');
  const scripts = join(home, 'codex', '1.0.0', 'scripts');
  mkdirSync(bin); mkdirSync(scripts, { recursive: true });
  writeFileSync(join(scripts, 'codex-companion.mjs'), '');
  if (events.length) writeFileSync(ledger, `${events.map((e) => JSON.stringify(e)).join('\n')}\n`);
  writeFileSync(join(home, 'gh.json'), JSON.stringify(gh));
  // Responde con la primera clave contenida en la orden; sin respuesta falla, como un `gh` sin red.
  writeFileSync(join(bin, 'gh'), `#!/usr/bin/env node
const { readFileSync, appendFileSync } = require('node:fs');
const call = process.argv.slice(2).join(' ');
appendFileSync(${JSON.stringify(join(home, 'gh.log'))}, call + '\\n');
const answers = JSON.parse(readFileSync(${JSON.stringify(join(home, 'gh.json'))}, 'utf8'));
const key = Object.keys(answers).find((k) => call.includes(k));
if (key === undefined) { console.error('gh: sin respuesta para ' + call); process.exit(1); }
process.stdout.write(typeof answers[key] === 'string' ? answers[key] : JSON.stringify(answers[key]));
`);
  chmodSync(join(bin, 'gh'), 0o755);
  // El CI y quien contribuye no tienen por qué tener Claude Code: aquí solo hace falta que esté.
  writeFileSync(join(bin, 'claude'), '#!/bin/sh\n', { mode: 0o755 });
  // Quien lanza las pruebas puede tener otros proveedores instalados: aquí solo cuentan los que cada prueba monta.
  const data = join(home, '.local', 'share', 'devline-harness');
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, 'policy.json'), JSON.stringify({ providers: { exclude: ['gemini', 'grok'] } }));
  const env = { ...process.env, HOME: home, NVM_DIR: join(home, 'sin-nvm'), PATH: `${bin}:${process.env.PATH}`, HARNESS_LEDGER: ledger, HARNESS_CODEX_DIR: join(home, 'codex') };
  delete env.HARNESS_DATA_DIR;
  const call = (cmd, args, options) => spawnSync(cmd, args, { env, encoding: 'utf8', ...options });
  return {
    home, env,
    trust: (...args) => call(process.execPath, [join(BIN, 'trust.mjs'), ...args]),
    run: (script, ...args) => call(script.endsWith('.sh') ? 'bash' : process.execPath, [join(BIN, script), ...args]),
    quota: (id, until) => { const dir = join(home, '.cache', 'devline-harness'); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `quota-${id}.json`), JSON.stringify({ until })); },
    codex: (source) => writeFileSync(join(scripts, 'codex-companion.mjs'), source),
    events: () => (existsSync(ledger) ? readFileSync(ledger, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []),
    ghCalls: () => (existsSync(join(home, 'gh.log')) ? readFileSync(join(home, 'gh.log'), 'utf8').trim().split('\n') : []),
    file: (name, content) => { const path = join(home, name); writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content)); return path; },
  };
}

/** Lo que `gh` contestaría de un PR abierto desde `head`. */
export function openPr(repo, { head, base = 'main', number = 7, createdAt = '2026-12-20T10:00:00Z', headOid }) {
  return {
    [`pr view ${number}`]: { number, headRefName: head, headRefOid: headOid ?? repo.sha(head), baseRefName: base, baseRefOid: repo.sha(`origin/${base}`), headRepository: { name: 'demo' }, headRepositoryOwner: { login: 'ana' }, isCrossRepository: false, changedFiles: 1, createdAt },
    [`git/ref/heads/${base}`]: repo.sha(`origin/${base}`),
    'pr list --head': [],
  };
}

const AREAS = ['entradas', 'permisos', 'inyeccion', 'secretos', 'datos-privados', 'red', 'archivos', 'abuso', 'dependencias', 'modelos'];

export function reviewReport(extra = {}) {
  return { findings: [], security: AREAS.map((area) => ({ area, applies: false, ok: true, evidence: 'solo cambia texto' })), failurePaths: [], reuse: [], tests: [], ticketCoverage: [], quality: [], ...extra };
}

/** Git y GitHub simulados para `sweep`, con un PR mergeado con squash en el commit «own». */
export function sweepExec({ log = '', author = 'own', corrected = 3, commitParents = 1, prInfo, commits = [], prs = ['7', '8'], parents = 'base', patch = '@@ -10,3 +10,3 @@\n a\n-b\n+c\n d', calls = [] } = {}) {
  return (cmd, args) => {
    const call = `${cmd} ${args.join(' ')}`;
    calls.push(call);
    if (call.startsWith('gh repo')) return 'main\n';
    if (call.includes('git/ref/heads/main')) return 'punta\n';
    if (args[0] === 'cat-file') return '';
    if (call.startsWith('gh pr list')) return JSON.stringify(prs.map((number) => ({ number: Number(number), state: 'MERGED', mergedAt: '2026-12-02T00:00:00Z', mergeCommit: { oid: 'own' } })));
    if (call.startsWith('gh pr view')) return JSON.stringify(prInfo && call.includes('mergeCommit') ? prInfo : { commits });
    if (cmd === 'gh') return JSON.stringify({ files: [{ filename: 'a.ts', patch }], parents: Array(commitParents).fill({}) });
    if (args[0] === 'diff') return 'a.ts\0';
    if (args[0] === 'rev-list') return args[1] === '--parents' ? `own ${parents}\n` : 'own\nrama1\nrama2\n';
    if (args[0] === 'log') return log;
    if (args[0] === 'blame') return args.filter((a) => a.startsWith('-L')).map(() => `${author} 1) code`).join('\n');
    if (args[0] === 'show' && args[1] === '-U0') return `diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,${corrected} +1 @@\n${['-a();', '-b();', '-c();'].slice(0, corrected).join('\n')}\n+d();\n`;
    return 'a();\nb();\nc();\nend();\n';
  };
}
