#!/usr/bin/env node
/**
 * Encarga una tarea a un proveedor y dice si confirmó que la terminó, sin que Claude lea el log.
 * uso: agent.sh <proveedor> <etiqueta> <carpeta> <write|review|read> <low|medium|high> <archivo-encargo>
 *   write   implementa; se le añaden principles.md y contracts/write.md
 *   review  revisa un PR; se le añade el encargo completo de agents/reviewer.md
 *   read    solo lectura, con el encargo tal cual
 * Deja el informe en .harness-out/<etiqueta>.json y el estado en .harness-out/<etiqueta>.delivery.json.
 * Sale con 0 solo si terminó; 4 no disponible (imprime SIN CUOTA y a quién pasar), 5 sin confirmar, 6 a medias, 7 si falló.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { UsageError, fail, oneOf } from './lib/args.mjs';
import { EXIT_CODES, deliveryText, fileLabel, finishDelivery, forgetDelivery, recordAbsence, reportPath, startDelivery } from './lib/delivery.mjs';
import { runCommand } from './lib/exec.mjs';
import { CACHE_DIR, HARNESS_DIR } from './lib/paths.mjs';
import { PROVIDERS, providerOf } from './lib/providers.mjs';
import { availableProviders, externalProviders, providerStatus } from './lib/quota.mjs';
import { createDisposableCopy } from './lib/disposable-copy.mjs';

const USAGE = 'uso: agent.sh <proveedor> <etiqueta> <carpeta> <write|review|read> <low|medium|high> <archivo-encargo>';

const harnessFile = (...path) => readFileSync(join(HARNESS_DIR, ...path), 'utf8');
const withoutFrontmatter = (text) => text.replace(/^---\n[\s\S]*?\n---\n/, '');
const ADDED = {
  write: () => [harnessFile('principles.md'), harnessFile('contracts', 'write.md')],
  review: () => [withoutFrontmatter(harnessFile('..', 'agents', 'reviewer.md')), harnessFile('security.md'), harnessFile('rubric.md'), harnessFile('contracts', 'review-readonly.md')],
  read: () => [],
};

function parseCall(argv) {
  if (argv.length !== 6) fail(USAGE);
  const [id, label, dir, mode, effort, prompt] = argv;
  const provider = providerOf(id) ?? fail(`no hay ningún proveedor «${id}»: ${PROVIDERS.map((p) => p.id).join(', ')}`);
  if (provider.required) fail(`${provider.name} trabaja con sus propios agentes (implementer, reviewer), no con agent.sh`);
  if (!existsSync(dir)) fail(`no existe la carpeta ${dir}`);
  return { provider, label, dir: resolve(dir), mode: oneOf('modo', mode, ['write', 'review', 'read']), effort: oneOf('esfuerzo', effort, ['low', 'medium', 'high']), prompt: resolve(prompt) };
}

/** Sin encargo no se lanza nada: lo entregado antes con esa etiqueta deja de valer. */
function readPrompt({ prompt, dir, label }) {
  try {
    return readFileSync(prompt, 'utf8');
  } catch {
    forgetDelivery(dir, label);
    return fail(`no se puede leer ${prompt}`);
  }
}

/** Los informes son del harness, no del repo: git no debe verlos. */
function ignoreReports(dir) {
  mkdirSync(join(dir, '.harness-out'), { recursive: true });
  let exclude;
  try { exclude = resolve(dir, runCommand('git', ['rev-parse', '--git-path', 'info/exclude'], dir).trim()); } catch { return; }
  mkdirSync(join(exclude, '..'), { recursive: true });
  const text = existsSync(exclude) ? readFileSync(exclude, 'utf8') : '';
  if (!text.split('\n').includes('.harness-out/')) appendFileSync(exclude, `${text && !text.endsWith('\n') ? '\n' : ''}.harness-out/\n`);
}

/** Lo que dice el programa va al log según llega, y a la vez se guarda para leer su respuesta. */
function run({ cmd, args, stdin, env }, { cwd, log }) {
  return new Promise((done) => {
    const input = stdin ? openSync(stdin, 'r') : 'ignore';
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: [input, 'pipe', 'pipe'] });
    if (stdin) closeSync(input);
    const chunks = [];
    const keep = (chunk) => { chunks.push(chunk); appendFileSync(log, chunk); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => { child.kill(signal); process.exitCode = 128 + constants.signals[signal]; });
    const end = (status) => done({ status, output: Buffer.concat(chunks).toString('utf8') });
    child.on('error', (error) => { keep(Buffer.from(`${error.message}\n`)); end(127); });
    child.on('close', (code) => end(code ?? 1));
  });
}

function nextText(provider) {
  const next = availableProviders().find(({ id }) => id !== provider.id);
  return next ? `Siguiente: ${next.id}` : 'Siguiente: claude (no queda otro proveedor)';
}

function unavailableReason(provider) {
  if (!externalProviders().includes(provider)) return `${provider.name} está excluido en su configuración (providers.exclude)`;
  // Con la cuota gastada se prueba igual: el límite puede haberse levantado antes de la hora anotada.
  return provider.installed() ? null : providerStatus(provider).reason;
}

async function main(argv) {
  const call = parseCall(argv);
  const { provider, label, dir, mode, effort } = call;
  const text = readPrompt(call);
  ignoreReports(dir);

  const missing = unavailableReason(provider);
  if (missing) {
    recordAbsence({ provider, dir, label, mode, reason: missing });
    console.log(`SIN CUOTA\n${missing}\n${nextText(provider)}`);
    return EXIT_CODES.quota;
  }

  const scratch = mkdtempSync(join(tmpdir(), 'harness-agent-'));
  const copy = mode === 'write' || provider.readOnly ? null : createDisposableCopy(dir, scratch);
  try {
    const requestFile = join(scratch, 'encargo.md');
    writeFileSync(requestFile, [`[${label}]\n${text}`, ...ADDED[mode]()].join('\n\n'), { mode: 0o600 });
    const model = process.env[`${provider.id.toUpperCase()}_MODEL`] || provider.models[mode];
    mkdirSync(CACHE_DIR, { recursive: true });
    const log = join(CACHE_DIR, `${provider.id}-${fileLabel(label)}.log`);
    writeFileSync(log, `=== ${provider.name} (${model}) · ${label} · ${new Date().toISOString()} ===\n`);
    console.log(log);

    startDelivery({ provider, dir, label, mode, pid: process.pid });
    const cwd = copy?.dir ?? dir;
    const { status, output } = await run(provider.command({ mode, model, effort, requestFile, dir: cwd }), { cwd, log });
    const delivery = finishDelivery({ provider, dir, label, status, output, tampered: copy?.changes() ?? [] });

    if (delivery.state === 'quota') console.log(`SIN CUOTA\n${nextText(provider)}`);
    console.log(`${delivery.state}: ${deliveryText(delivery)}`);
    if (existsSync(reportPath(dir, label))) console.log(reportPath(dir, label));
    return EXIT_CODES[delivery.state];
  } finally {
    copy?.remove();
    rmSync(scratch, { recursive: true, force: true });
  }
}

process.exitCode = await main(process.argv.slice(2)).catch((error) => { console.error(`agent: ${error.message}`); return error instanceof UsageError ? 1 : EXIT_CODES.failed; });
