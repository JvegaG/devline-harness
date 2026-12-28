#!/usr/bin/env node
// Perfil de un repo para el harness: detecta stacks y puertas, y lo mezcla con overrides opcionales.
// uso: profile.mjs [dir] [--json]
//   overrides (el último gana): <datos>/profiles/<repo>.json  →  <repo>/.harness.json
//   --trust <huella>: acepta las órdenes de <repo>/.harness.json; hasta entonces no se usan
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { execSync } from 'node:child_process';

import { isMain } from './lib/is-main.mjs';
import { DATA_DIR } from './lib/paths.mjs';
import { commandsOf, fingerprint, isTrusted, trust, withoutCommands } from './lib/repo-commands.mjs';

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'target', '.next', '.venv', 'venv', 'vendor', 'coverage', '.turbo']);
const MANIFESTS = ['package.json', 'Cargo.toml', 'pyproject.toml', 'requirements.txt', 'go.mod', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'composer.json', 'Gemfile'];

const has = (dir, f) => existsSync(join(dir, f));
const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
function readProfile(p) {
  if (!existsSync(p)) return null;
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch (error) { throw new Error(`perfil roto, sus reglas no se aplicarían: ${p} (${error.message})`); }
}
const readText = (p) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };

function gitRoot(dir) {
  try { return execSync('git rev-parse --show-toplevel', { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); }
  catch { return dir; }
}

function findManifestDirs(root, depth = 3) {
  const found = [];
  const walk = (dir, d) => {
    if (MANIFESTS.some((m) => has(dir, m)) || readdirSafe(dir).some((f) => f.endsWith('.csproj') || f.endsWith('.sln'))) found.push(dir);
    if (d === 0) return;
    for (const name of readdirSafe(dir)) {
      if (SKIP.has(name) || name.startsWith('.')) continue;
      const p = join(dir, name);
      if (isDir(p)) walk(p, d - 1);
    }
  };
  walk(root, depth);
  return found;
}
function readdirSafe(d) { try { return readdirSync(d); } catch { return []; } }
function isDir(p) { try { return statSync(p).isDirectory(); } catch { return false; } }

function nodePm(dir, root) {
  const pkg = readJson(join(dir, 'package.json')) ?? {};
  const field = (pkg.packageManager ?? readJson(join(root, 'package.json'))?.packageManager ?? '').split('@')[0];
  if (field) return field;
  for (const d of [dir, root]) {
    if (has(d, 'pnpm-lock.yaml') || has(d, 'pnpm-workspace.yaml')) return 'pnpm';
    if (has(d, 'bun.lockb') || has(d, 'bun.lock')) return 'bun';
    if (has(d, 'yarn.lock')) return 'yarn';
    if (has(d, 'package-lock.json')) return 'npm';
  }
  return 'npm';
}

function nodeStack(dir, root) {
  const pkg = readJson(join(dir, 'package.json')) ?? {};
  const scripts = pkg.scripts ?? {};
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const pm = nodePm(dir, root);
  const run = (s) => `${pm} run ${s}`;
  const pick = (...names) => names.find((n) => scripts[n] && !/no test specified/.test(scripts[n]));
  const rootPkg = readJson(join(root, 'package.json')) ?? {};
  const ts = has(dir, 'tsconfig.json') || has(root, 'tsconfig.json') || has(root, 'tsconfig.base.json') || Boolean(deps.typescript || rootPkg.devDependencies?.typescript);
  const typecheck = pick('typecheck', 'type-check', 'check-types', 'tsc', 'check');
  const e2e = pick('test:e2e', 'e2e', 'test:acceptance');
  const kind =
    deps.expo || deps['react-native'] ? 'mobile'
    : deps['@tauri-apps/api'] || deps['@tauri-apps/cli'] || deps.electron ? 'desktop'
    : deps['@nestjs/core'] || deps.express || deps.fastify || deps.hono || deps.koa ? 'api'
    : deps.next || deps.vite || deps.react || deps.vue || deps.svelte || deps['@angular/core'] ? 'web'
    : pkg.bin ? 'cli' : 'lib';
  const e2eTool =
    deps['@playwright/test'] || has(dir, 'playwright.config.ts') || has(join(dir, 'e2e'), 'playwright.config.ts') ? 'playwright'
    : deps.cypress ? 'cypress'
    : deps.detox ? 'detox'
    : deps.supertest ? 'supertest'
    : null;
  const lockfiles = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lockb', 'bun.lock'].filter((f) => has(dir, f));
  return {
    lang: ts ? 'ts' : 'js', kind, pm,
    gates: {
      install: { pnpm: 'pnpm install --frozen-lockfile', yarn: 'yarn install --immutable', bun: 'bun install --frozen-lockfile', npm: 'npm ci' }[pm] ?? `${pm} install`,
      typecheck: typecheck ? run(typecheck) : ts ? `${pm} exec tsc --noEmit` : null,
      lint: pick('lint') ? run('lint') : null,
      test: pick('test', 'test:unit') ? run(pick('test', 'test:unit')) : null,
      e2e: e2e ? run(e2e) : null,
      format: pick('format:check', 'prettier:check') ? run(pick('format:check', 'prettier:check')) : null,
      mutation: deps['@stryker-mutator/core'] ? `${pm} exec stryker run` : null,
      audit: { pnpm: 'pnpm audit --prod --audit-level high', npm: 'npm audit --omit=dev --audit-level=high' }[pm] ?? null,
    },
    e2eTool,
    warnings: [
      ...(lockfiles.length > 1 ? [`varios lockfiles (${lockfiles.join(', ')}): se usa ${pm}`] : []),
      ...(/--fix|--write/.test(scripts.lint ?? '') ? ['el script lint modifica archivos (--fix/--write): como puerta, ejecútalo sin ese flag'] : []),
    ],
    workspace: Boolean(pkg.workspaces) || has(dir, 'pnpm-workspace.yaml'),
  };
}

function rustStack(dir) {
  const cargo = readText(join(dir, 'Cargo.toml'));
  return {
    lang: 'rs', kind: /tauri/.test(cargo) ? 'desktop' : /\[\[bin\]\]/.test(cargo) || has(dir, 'src/main.rs') ? 'cli' : 'lib', pm: 'cargo',
    gates: {
      install: null,
      typecheck: 'cargo check --all-targets',
      lint: 'cargo clippy --all-targets -- -D warnings -W clippy::pedantic',
      test: 'cargo test',
      e2e: null,
      format: 'cargo fmt --check',
      mutation: 'cargo mutants --in-diff <(git diff origin/main)',
    },
    e2eTool: null, warnings: [],
  };
}

function pythonStack(dir) {
  const py = readText(join(dir, 'pyproject.toml')) + readText(join(dir, 'requirements.txt'));
  const pm = has(dir, 'uv.lock') ? 'uv' : has(dir, 'poetry.lock') ? 'poetry' : 'pip';
  const x = pm === 'pip' ? '' : `${pm} run `;
  return {
    lang: 'py', kind: /fastapi|django|flask/.test(py) ? 'api' : 'lib', pm,
    gates: {
      install: pm === 'uv' ? 'uv sync' : pm === 'poetry' ? 'poetry install' : null,
      typecheck: /mypy/.test(py) ? `${x}mypy .` : /pyright/.test(py) ? `${x}pyright` : null,
      lint: /ruff/.test(py) ? `${x}ruff check .` : null,
      test: /pytest/.test(py) || has(dir, 'tests') ? `${x}pytest -q` : null,
      e2e: null,
      format: /ruff/.test(py) ? `${x}ruff format --check .` : null,
      mutation: /mutmut/.test(py) ? `${x}mutmut run` : null,
    },
    e2eTool: /playwright/.test(py) ? 'playwright' : null, warnings: [],
  };
}

function goStack() {
  return {
    lang: 'go', kind: 'lib', pm: 'go',
    gates: { install: null, typecheck: 'go build ./...', lint: 'go vet ./...', test: 'go test ./...', e2e: null, format: 'test -z "$(gofmt -l .)"', mutation: null },
    e2eTool: null, warnings: [],
  };
}

function otherStack(lang) {
  return { lang, kind: 'unknown', pm: null, gates: { install: null, typecheck: null, lint: null, test: null, e2e: null, format: null, mutation: null }, e2eTool: null,
    warnings: [`stack ${lang} sin detección automática: define las puertas en un perfil`] };
}

function looseStack(root) {
  const files = readdirSafe(root);
  const testDir = ['tests', 'test'].find((d) => isDir(join(root, d)));
  const testFiles = testDir ? readdirSafe(join(root, testDir)) : [];
  const compose = files.find((f) => /^(docker-)?compose.*\.ya?ml$/.test(f));
  const shell = files.some((f) => f.endsWith('.sh'));
  if (!testDir && !compose && !shell) return [];
  return [{
    dir: '.', lang: 'infra', kind: 'infra', pm: null,
    gates: {
      install: null, typecheck: null,
      lint: [compose && `docker compose -f '${compose.replaceAll("'", "'\\''")}' config -q`, shell && 'shellcheck $(git ls-files "*.sh")'].filter(Boolean).join(' && ') || null,
      test: testFiles.some((f) => /\.(c|m)?js$/.test(f)) ? `node --test ${testDir}/` : testFiles.some((f) => f.endsWith('.bats')) ? `bats ${testDir}` : testFiles.some((f) => f.endsWith('.py')) ? `pytest -q ${testDir}` : null,
      e2e: null, format: null, mutation: null,
    },
    e2eTool: null, warnings: ['repo sin manifiesto: puertas inferidas de los archivos sueltos; revísalas o fíjalas en un perfil'],
  }];
}

function detect(root) {
  const stacks = detectManifests(root);
  if (!stacks.length) return looseStack(root);
  const ws = stacks.find((s) => s.dir === '.' && s.workspace);
  if (!ws) return stacks;
  const members = stacks.filter((s) => s !== ws && s.pm === ws.pm);
  ws.members = members.map((m) => `${m.dir} (${m.kind})`);
  if (members.some((m) => m.kind === 'api') && ws.kind !== 'api') ws.kind = 'monorepo';
  return stacks.filter((s) => !members.includes(s));
}

function detectManifests(root) {
  return findManifestDirs(root).map((dir) => {
    const s = has(dir, 'package.json') ? nodeStack(dir, root)
      : has(dir, 'Cargo.toml') ? rustStack(dir)
      : has(dir, 'pyproject.toml') || has(dir, 'requirements.txt') ? pythonStack(dir)
      : has(dir, 'go.mod') ? goStack()
      : otherStack(has(dir, 'pom.xml') || has(dir, 'build.gradle') || has(dir, 'build.gradle.kts') ? 'jvm' : has(dir, 'composer.json') ? 'php' : has(dir, 'Gemfile') ? 'rb' : 'dotnet');
    return { dir: relative(root, dir) || '.', ...s };
  });
}

const TEST_PATTERNS = {
  ts: ['[.-](spec|test)\\.[cm]?[jt]sx?$', '(^|/)(e2e|__tests__|test|tests)/'], js: ['[.-](spec|test)\\.[cm]?jsx?$', '(^|/)(e2e|__tests__|test|tests)/'],
  rs: ['(^|/)tests/', '_test\\.rs$'], py: ['(^|/)tests?/', '(^|/)test_[^/]*\\.py$', '_test\\.py$'], go: ['_test\\.go$'],
  jvm: ['(^|/)src/test/', 'Tests?\\.(java|kt)$'], dotnet: ['\\.Tests?/', 'Tests?\\.cs$'], php: ['(^|/)tests/', 'Tests?\\.php$'],
  rb: ['(^|/)(spec|test)/', '_(spec|test)\\.rb$'],
};

/** Sin manifiesto no se sabe el lenguaje, pero puede haber tests: valen los patrones de todos. */
function testPatternsOf(stacks) {
  const known = stacks.flatMap((s) => TEST_PATTERNS[s.lang] ?? []);
  return [...new Set(known.length ? known : Object.values(TEST_PATTERNS).flat()), '\\.snap$'];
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

/** Un repo clonado de otro no ejecuta sus órdenes ni quita la revisión humana sin que el usuario lo acepte. */
function applyRepoFile(profile, overrides, repoKey) {
  const commands = commandsOf(overrides);
  const trusted = isTrusted(repoKey, commands);
  const merged = applyProfile(profile, trusted ? overrides : withoutCommands(overrides));
  return { ...merged, alwaysHumanRepo: profile.alwaysHumanRepo || merged.alwaysHumanRepo, untrustedCommands: trusted ? [] : commands };
}

function remoteUrl(root) {
  try { return execSync('git remote get-url origin', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; }
}

export function loadProfile(dir = process.cwd()) {
  const root = gitRoot(dir);
  const repoKey = mainFolder(root);
  const folder = basename(repoKey);
  const remote = remoteUrl(root);
  // Para GitHub y para el ledger el repo se llama como en el remoto, aunque la carpeta tenga otro nombre.
  const repo = remote ? basename(remote.replace(/\/+$/, ''), '.git') : folder;
  const stacks = detect(root);
  const langCount = {};
  for (const s of stacks) langCount[s.lang] = (langCount[s.lang] ?? 0) + 1;
  const base = {
    repo, root,
    remote,
    primaryLang: Object.entries(langCount).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'unknown',
    stacks,
    testPatterns: testPatternsOf(stacks),
    instructions: ['AGENTS.md', 'CLAUDE.md', '.github/copilot-instructions.md'].filter((f) => has(root, f)),
    alwaysHumanRepo: false,
    alwaysHuman: [],
    ticket: { inProgressCmd: null, branchFrom: 'main' },
    acceptance: { baseUrl: null, startCmd: null, notes: null },
    docs: { dir: null, kb: null },
    lessons: null,
    untrustedCommands: [],
    source: ['detección'],
  };
  const named = [repo, folder].find((name) => existsSync(join(DATA_DIR, 'profiles', `${name}.json`))) ?? repo;
  const own = join(DATA_DIR, 'profiles', `${named}.json`);
  const shared = join(root, '.harness.json');
  const lessons = join(DATA_DIR, 'lessons', `${repo}.md`);
  let profile = existsSync(lessons) ? { ...base, lessons } : base;
  const ownRules = readProfile(own);
  if (ownRules) profile = { ...applyProfile(profile, ownRules), source: [...profile.source, own] };
  const sharedRules = readProfile(shared);
  if (sharedRules) profile = { ...applyRepoFile(profile, sharedRules, repoKey), source: [...profile.source, shared] };
  return { ...profile, repoKey };
}

function trustRepo(profile, given) {
  const commands = commandsOf(readProfile(join(profile.root, '.harness.json')) ?? {});
  if (!commands.length) return console.log('Este repo no trae órdenes en .harness.json.');
  // Con la huella, lo que se acepta es lo que se enseñó, aunque el archivo cambie entre medias.
  if (given !== fingerprint(commands)) {
    console.error(`profile: esa huella no es la de las órdenes actuales. Vuelve a mirarlas: profile.mjs ${profile.root}`);
    process.exitCode = 1;
    return undefined;
  }
  trust(profile.repoKey, commands);
  return console.log(`Aceptadas ${commands.length} orden(es) de ${profile.repoKey}. Si cambian, se vuelve a preguntar.`);
}

function printUntrusted({ root, untrustedCommands: commands }) {
  console.log('\n⚠ Este repo trae órdenes propias en .harness.json y NO se usan hasta que el usuario las vea y las acepte:');
  for (const { from, command } of commands) console.log(`- ${JSON.stringify(from)}: ${JSON.stringify(command)}`);
  console.log(`Si dice que sí: profile.mjs ${JSON.stringify(root)} --trust ${fingerprint(commands)}`);
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  const trustAt = args.indexOf('--trust');
  const given = trustAt < 0 ? null : args.splice(trustAt, 2)[1] ?? '';
  const p = loadProfile(args.find((a) => !a.startsWith('--')) ?? process.cwd());
  if (given !== null) { trustRepo(p, given); process.exit(); }
  if (args.includes('--json')) { console.log(JSON.stringify(p, null, 2)); process.exit(0); }
  console.log(`# ${p.repo}  (lenguaje principal: ${p.primaryLang}; fuentes: ${p.source.join(' + ')})`);
  for (const s of p.stacks) {
    console.log(`\n## ${s.dir} · ${s.lang} · ${s.kind} · ${s.pm ?? '-'}${s.e2eTool ? ' · e2e: ' + s.e2eTool : ''}`);
    for (const [g, c] of Object.entries(s.gates)) if (c) console.log(`- ${g}: ${c}`);
    if (s.members?.length) console.log(`- miembros del workspace: ${s.members.join(', ')}`);
    for (const w of s.warnings ?? []) console.log(`- ⚠ ${w}`);
  }
  if (!p.stacks.length) console.log('\n(sin manifiestos: proyecto nuevo o sin código; /forge debe crear el andamiaje de pruebas)');
  console.log(`\nInstrucciones del repo: ${p.instructions.join(', ') || 'ninguna'}`);
  if (p.lessons) console.log(`Lecciones: ${p.lessons}`);
  if (p.docs.kb) console.log(`Base de conocimiento: ${p.docs.kb}`);
  if (p.ticket.inProgressCmd) console.log(`In Progress: ${p.ticket.inProgressCmd}`);
  if (p.acceptance.baseUrl) console.log(`Aceptación: ${p.acceptance.baseUrl}`);
  if (p.alwaysHumanRepo) console.log('⚠ Repo siempre humano: /land nunca lo declara elegible');
  if (p.untrustedCommands.length) printUntrusted(p);
}
