import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, normalize, resolve } from 'node:path';

import { isMain } from './is-main.mjs';
import { finalJson } from './last-json.mjs';
import { quotaClear, quotaErrorLine, quotaHit } from './quota.mjs';

const LONGEST_RUN = 6 * 3_600_000;

/** Solo `done` cuenta como terminado: que el proceso acabe no dice que la implementación acabara. */
export const EXIT_CODES = { done: 0, quota: 4, unconfirmed: 5, incomplete: 6, failed: 7 };

const fileLabel = (label) => label.replace(/[^A-Za-z0-9_-]/g, '_');
export const reportPath = (dir, label) => join(dir, '.harness-out', `${fileLabel(label)}.json`);
export const deliveryPath = (dir, label) => join(dir, '.harness-out', `${fileLabel(label)}.delivery.json`);

// Un pendiente mal escrito sigue siendo un pendiente: descartarlo daría el bloque por terminado.
const listed = (value) => [value ?? []].flat().map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).filter((item) => item.trim());

const FAILED_TESTS = /\b[1-9]\d*\s+(?:tests?\s+)?(?:failed|failing|failures?|fallan|fallid[ao]s?|en rojo)\b|\bfail(?:ed|ures)?:?\s+[1-9]/i;
// «src/a.ts:12» o la ruta absoluta nombran el mismo archivo que git llama «src/a.ts».
const namesFile = (listedPath, file) => { const path = normalize(listedPath).replace(/:\d+(?::\d+)?$/, ''); return path === normalize(file) || (isAbsolute(path) && path.endsWith(`/${normalize(file)}`)); };

function missingProof({ files, done, tests }, changed) {
  if (!listed(done).length) return 'no dice qué criterios cumple';
  if (!tests?.result) return 'no dice qué pasó con las pruebas';
  if (FAILED_TESTS.test(String(tests.result))) return `sus pruebas fallan («${String(tests.result).slice(0, 80)}»)`;
  if (!changed) return null;
  if (!changed.length) return 'no cambió ningún archivo';
  // Otro bloque puede estar escribiendo en el mismo árbol: sus cambios no prueban los de este.
  return changed.some((file) => listed(files).some((path) => namesFile(path, file))) ? null : 'ninguno de los archivos que dice haber cambiado ha cambiado';
}

function judgeWriting(report, changed) {
  if (!report?.status) return { state: 'unconfirmed', reason: 'GPT acabó sin decir si terminó la implementación' };
  const pending = listed(report.pending);
  if (report.status !== 'done' || pending.length) return { state: 'incomplete', reason: report.reason || 'GPT dice que no terminó', pending };
  const missing = missingProof(report, changed);
  return missing ? { state: 'unconfirmed', reason: `GPT dice que terminó, pero ${missing}` } : { state: 'done', reason: null };
}

/** `changed` es null cuando no se puede medir (carpeta sin git): entonces no se usa como prueba. */
export function judgeDelivery({ mode, status, quotaError, report, changed = null }) {
  if (quotaError) return { state: 'quota', reason: 'GPT se quedó sin cuota' };
  if (status !== 0) return { state: 'failed', reason: `Codex falló (código ${status})` };
  if (mode === 'write') return judgeWriting(report, changed);
  return report ? { state: 'done', reason: null } : { state: 'unconfirmed', reason: 'la respuesta de GPT no termina en JSON: no hubo informe' };
}

/** Foto del árbol, con lo que aún no está en git, sin tocar el índice del repo. */
export function snapshot(dir) {
  const scratch = mkdtempSync(join(tmpdir(), 'harness-index-'));
  try {
    const run = (args, env) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const index = resolve(dir, run(['rev-parse', '--git-path', 'index']));
    const copy = join(scratch, 'index');
    if (existsSync(index)) copyFileSync(index, copy);
    const env = { GIT_INDEX_FILE: copy };
    run(['add', '-A', ':/'], env);
    return run(['write-tree'], env);
  } catch {
    return null;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function changedSince(dir, tree) {
  const now = tree && snapshot(dir);
  if (!now) return null;
  return execFileSync('git', ['diff', '--name-only', '-z', tree, now], { cwd: dir, encoding: 'utf8' }).split('\0').filter(Boolean);
}

export function readDelivery(dir, label) {
  const file = deliveryPath(dir, label);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

function writeDelivery(dir, label, delivery) {
  mkdirSync(dirname(deliveryPath(dir, label)), { recursive: true });
  writeFileSync(deliveryPath(dir, label), `${JSON.stringify(delivery, null, 2)}\n`);
  return delivery;
}

export function startDelivery({ dir, label, mode, pid, now = Date.now() }) {
  rmSync(reportPath(dir, label), { force: true });
  return writeDelivery(dir, label, { label, mode, state: 'running', pid, startedAt: new Date(now).toISOString(), before: mode === 'write' ? snapshot(dir) : null });
}

export function finishDelivery({ dir, label, status, answer }) {
  const started = readDelivery(dir, label);
  const quotaError = quotaErrorLine(answer);
  if (quotaError) quotaHit(quotaError);
  else if (status === 0) quotaClear();
  const report = finalJson(answer);
  const changed = started.mode === 'write' ? changedSince(dir, started.before) : null;
  if (report) writeFileSync(reportPath(dir, label), `${JSON.stringify(report, null, 2)}\n`);
  const outcome = judgeDelivery({ mode: started.mode, status, quotaError, report, changed });
  return writeDelivery(dir, label, { ...started, ...outcome, changed, endedAt: new Date().toISOString() });
}

function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}

/** Una marca `running` cuyo proceso ya no existe es una llamada que se cortó, no una que sigue. */
export function currentDelivery(dir, label, now = Date.now()) {
  const delivery = readDelivery(dir, label);
  if (delivery?.state !== 'running') return delivery;
  const running = isAlive(delivery.pid) && now - Date.parse(delivery.startedAt) < LONGEST_RUN;
  return running ? delivery : { ...delivery, state: 'failed', reason: 'la llamada a GPT se cortó', changed: changedSince(dir, delivery.before) };
}

const changedText = (changed) => (changed.length
  ? `dejó cambios en ${changed.length} archivo(s): ${changed.slice(0, 8).join(', ')}${changed.length > 8 ? '…' : ''}`
  : 'no dejó cambios');

export function deliveryText({ state, reason, changed, pending }) {
  if (state === 'done') return 'GPT confirma que terminó';
  return [
    reason,
    changed ? changedText(changed) : null,
    pending?.length ? `falta: ${pending.join('; ')}` : null,
  ].filter(Boolean).join(' · ');
}
/** Sin el plugin no hubo llamada: se anota para que no valga la entrega de un intento anterior. */
function recordAbsence({ dir, label, mode }) {
  return writeDelivery(dir, label, { ...startDelivery({ dir, label, mode, pid: 0 }), state: 'quota', reason: 'aquí no está Codex: lo escribe Claude' });
}

/** Sin encargo no se lanzó nada: lo entregado antes con esa etiqueta deja de valer. */
function forgetDelivery(dir, label) {
  for (const file of [deliveryPath(dir, label), reportPath(dir, label)]) rmSync(file, { force: true });
}

function main([action, dir, label, ...rest]) {
  if (action === 'absent') { recordAbsence({ dir, label, mode: rest[0] }); return; }
  if (action === 'forget') return forgetDelivery(dir, label);
  if (action === 'start') { startDelivery({ dir, label, mode: rest[0], pid: Number(rest[1]) }); return; }
  const delivery = finishDelivery({ dir, label, status: Number(rest[0]), answer: readFileSync(rest[1], 'utf8') });
  if (delivery.state === 'quota') console.log('CUOTA');
  console.log(`${delivery.state}: ${deliveryText(delivery)}`);
  if (existsSync(reportPath(dir, label))) console.log(reportPath(dir, label));
  process.exitCode = EXIT_CODES[delivery.state];
}

if (isMain(import.meta.url)) main(process.argv.slice(2));
