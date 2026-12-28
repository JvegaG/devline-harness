import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize } from 'node:path';

import { finalJson } from './last-json.mjs';
import { quotaClear, quotaErrorLine, quotaHit } from './quota.mjs';
import { changedSince, snapshot } from './snapshot.mjs';

const LONGEST_RUN = 6 * 3_600_000;

/** Solo `done` cuenta como terminado: que el proceso acabe no dice que la implementación acabara. */
export const EXIT_CODES = { done: 0, quota: 4, unconfirmed: 5, incomplete: 6, failed: 7 };

export const fileLabel = (label) => label.replace(/[^A-Za-z0-9_-]/g, '_');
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

function judgeWriting({ name, report, changed }) {
  if (!report?.status) return { state: 'unconfirmed', reason: `${name} acabó sin decir si terminó la implementación` };
  const pending = listed(report.pending);
  if (report.status !== 'done' || pending.length) return { state: 'incomplete', reason: report.reason || `${name} dice que no terminó`, pending };
  const missing = missingProof(report, changed);
  return missing ? { state: 'unconfirmed', reason: `${name} dice que terminó, pero ${missing}` } : { state: 'done', reason: null };
}

/**
 * `changed` es null cuando no se puede medir (carpeta sin git): entonces no se usa como prueba.
 * `tampered` es lo que cambió quien solo tenía que leer: su informe no vale, porque ya no se sabe sobre qué código habla.
 */
export function judgeDelivery({ provider: { name, tool }, mode, status, quotaError, report, changed = null, tampered = [] }) {
  // También si falla o se queda sin cuota: repetir la llamada tomaría lo cambiado por el estado de partida.
  const touched = tampered.length ? `${name} solo tenía que leer y cambió ${tampered.slice(0, 8).join(', ')}` : null;
  const because = (reason) => [reason, touched].filter(Boolean).join(' · ');
  if (quotaError) return { state: 'quota', reason: because(`${name} se quedó sin cuota`) };
  if (status !== 0) return { state: 'failed', reason: because(`${tool} falló (código ${status})`) };
  if (mode === 'write') return judgeWriting({ name, report, changed });
  if (touched) return { state: 'unconfirmed', reason: touched };
  return report ? { state: 'done', reason: null } : { state: 'unconfirmed', reason: `la respuesta de ${name} no termina en JSON: no hubo informe` };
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

export function startDelivery({ provider, dir, label, mode, pid, now = Date.now() }) {
  rmSync(reportPath(dir, label), { force: true });
  return writeDelivery(dir, label, { provider: provider.id, name: provider.name, label, mode, state: 'running', pid, startedAt: new Date(now).toISOString(), before: mode === 'write' ? snapshot(dir) : null });
}

/** Si matan a quien lo lanzó, el proveedor puede seguir escribiendo: con su grupo de procesos se sabe. */
export const recordProviderPid = (dir, label, providerPid) => writeDelivery(dir, label, { ...readDelivery(dir, label), providerPid });

export function finishDelivery({ provider, dir, label, status, output, tampered }) {
  const started = readDelivery(dir, label);
  // Un trabajo que sale bien puede hablar de cuotas o de un error 429: solo cuenta si falló, o si el programa avisa sin fallar.
  const quotaError = status !== 0 || provider.quotaExitsWithZero ? quotaErrorLine(provider, output) : null;
  if (quotaError) quotaHit(provider, quotaError);
  else if (status === 0) quotaClear(provider);
  const report = finalJson(output);
  const changed = started.mode === 'write' ? changedSince(dir, started.before) : null;
  const outcome = judgeDelivery({ provider, mode: started.mode, status, quotaError, report, changed, tampered });
  // Un informe que no vale no se deja donde otro lo pueda registrar.
  if (report && !tampered.length) writeFileSync(reportPath(dir, label), `${JSON.stringify(report, null, 2)}\n`);
  return writeDelivery(dir, label, { ...started, ...outcome, changed, endedAt: new Date().toISOString() });
}

function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}

/** Una marca `running` cuyo proceso ya no existe es una llamada que se cortó, no una que sigue. */
export function currentDelivery(dir, label, now = Date.now()) {
  const delivery = readDelivery(dir, label);
  if (delivery?.state !== 'running') return delivery;
  const working = isAlive(delivery.pid) || (delivery.providerPid && isAlive(-delivery.providerPid));
  const running = working && now - Date.parse(delivery.startedAt) < LONGEST_RUN;
  return running ? delivery : { ...delivery, state: 'failed', reason: `la llamada a ${delivery.name} se cortó${delivery.mode === 'write' ? '' : '; solo tenía que leer y no se pudo comprobar si cambió algo'}`, changed: changedSince(dir, delivery.before) };
}

const changedText = (changed) => (changed.length
  ? `dejó cambios en ${changed.length} archivo(s): ${changed.slice(0, 8).join(', ')}${changed.length > 8 ? '…' : ''}`
  : 'no dejó cambios');

export function deliveryText({ name, state, reason, changed, pending }) {
  if (state === 'done') return `${name} confirma que terminó`;
  return [
    reason,
    changed ? changedText(changed) : null,
    pending?.length ? `falta: ${pending.join('; ')}` : null,
  ].filter(Boolean).join(' · ');
}

/** No hubo llamada: se anota para que no valga la entrega de un intento anterior. */
export function recordAbsence({ reason, ...call }) {
  return writeDelivery(call.dir, call.label, { ...startDelivery({ ...call, pid: 0 }), state: 'quota', reason });
}

/** Lo entregado antes con esa etiqueta deja de valer. */
export function forgetDelivery(dir, label) {
  for (const file of [deliveryPath(dir, label), reportPath(dir, label)]) rmSync(file, { force: true });
}
