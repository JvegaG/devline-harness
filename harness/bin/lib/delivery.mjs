import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize } from 'node:path';

import { finalJson } from './last-json.mjs';
import { quotaClear, quotaErrorLine, quotaHit } from './quota.mjs';
import { changedSince, snapshot } from './snapshot.mjs';

const LONGEST_RUN = 6 * 3_600_000;

/** Only `done` counts as finished: the process ending does not mean the implementation did. */
export const EXIT_CODES = { done: 0, quota: 4, unconfirmed: 5, incomplete: 6, failed: 7 };

export const fileLabel = (label) => label.replace(/[^A-Za-z0-9_-]/g, '_');
export const reportPath = (dir, label) => join(dir, '.harness-out', `${fileLabel(label)}.json`);
export const deliveryPath = (dir, label) => join(dir, '.harness-out', `${fileLabel(label)}.delivery.json`);

// A malformed pending item is still pending: dropping it would mark the block as finished.
const listed = (value) => [value ?? []].flat().map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).filter((item) => item.trim());

const FAILED_TESTS = /(?<!\bfixed\s+(?:the\s+)?)\b[1-9]\d*\s+(?:tests?\s+)?(?:failed|failing|failures?|fallan|fallid[ao]s?|en rojo)\b|\bfail(?:ed|ures)?:?\s+[1-9]/i;
// "src/a.ts:12" or the absolute path name the same file git calls "src/a.ts".
const namesFile = (listedPath, file) => { const path = normalize(listedPath).replace(/:\d+(?::\d+)?$/, ''); return path === normalize(file) || (isAbsolute(path) && path.endsWith(`/${normalize(file)}`)); };

function missingProof({ files, done, tests }, changed) {
  if (!listed(done).length) return 'it does not say which criteria it meets';
  if (!tests?.result) return 'it does not say what happened with the tests';
  if (FAILED_TESTS.test(String(tests.result))) return `its tests fail ("${String(tests.result).slice(0, 80)}")`;
  if (!changed) return null;
  if (!changed.length) return 'it did not change any file';
  // Another block may be writing in the same tree: its changes prove nothing about this one.
  return changed.some((file) => listed(files).some((path) => namesFile(path, file))) ? null : 'none of the files it says it changed have changed';
}

function judgeWriting({ name, report, changed }) {
  if (!report?.status) return { state: 'unconfirmed', reason: `${name} ended without saying whether it finished the implementation` };
  const pending = listed(report.pending);
  if (report.status !== 'done' || pending.length) return { state: 'incomplete', reason: report.reason || `${name} says it did not finish`, pending };
  const missing = missingProof(report, changed);
  return missing ? { state: 'unconfirmed', reason: `${name} says it finished, but ${missing}` } : { state: 'done', reason: null };
}

/**
 * `changed` is null when it cannot be measured (a folder without git): then it is not used as proof.
 * `tampered` is what someone who only had to read changed: its report is not valid, because there is no telling which code it describes.
 */
export function judgeDelivery({ provider: { name, tool }, mode, status, quotaError, report, changed = null, tampered = [] }) {
  // Also when it fails or runs out of quota: repeating the call would take what it changed as the starting point.
  const touched = tampered.length ? `${name} only had to read and changed ${tampered.slice(0, 8).join(', ')}` : null;
  const because = (reason) => [reason, touched].filter(Boolean).join(' · ');
  if (quotaError) return { state: 'quota', reason: because(`${name} ran out of quota`) };
  if (status !== 0) return { state: 'failed', reason: because(`${tool} failed (code ${status})`) };
  if (mode === 'write') return judgeWriting({ name, report, changed });
  if (touched) return { state: 'unconfirmed', reason: touched };
  return report ? { state: 'done', reason: null } : { state: 'unconfirmed', reason: `the answer from ${name} does not end in JSON: there was no report` };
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

/** If whoever launched it is killed, the provider may keep writing: its process group tells. */
export const recordProviderPid = (dir, label, providerPid) => writeDelivery(dir, label, { ...readDelivery(dir, label), providerPid });

export function finishDelivery({ provider, dir, label, status, output, tampered }) {
  const started = readDelivery(dir, label);
  // Work that goes well can mention quotas or a 429 error: it only counts if it failed, or if the program warns without failing.
  const quotaError = status !== 0 || provider.quotaExitsWithZero ? quotaErrorLine(provider, output) : null;
  if (quotaError) quotaHit(provider, quotaError);
  else if (status === 0) quotaClear(provider);
  const report = finalJson(output);
  const changed = started.mode === 'write' ? changedSince(dir, started.before) : null;
  const outcome = judgeDelivery({ provider, mode: started.mode, status, quotaError, report, changed, tampered });
  // An invalid report is not left where someone could record it.
  if (report && !tampered.length) writeFileSync(reportPath(dir, label), `${JSON.stringify(report, null, 2)}\n`);
  return writeDelivery(dir, label, { ...started, ...outcome, changed, endedAt: new Date().toISOString() });
}

function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}

/** A `running` mark whose process no longer exists is a call that was cut, not one still going. */
export function currentDelivery(dir, label, now = Date.now()) {
  const delivery = readDelivery(dir, label);
  if (delivery?.state !== 'running') return delivery;
  const working = isAlive(delivery.pid) || (delivery.providerPid && isAlive(-delivery.providerPid));
  const running = working && now - Date.parse(delivery.startedAt) < LONGEST_RUN;
  return running ? delivery : { ...delivery, state: 'failed', reason: `the call to ${delivery.name} was cut${delivery.mode === 'write' ? '' : '; it only had to read, and there is no telling whether it changed anything'}`, changed: changedSince(dir, delivery.before) };
}

const changedText = (changed) => (changed.length
  ? `left changes in ${changed.length} file(s): ${changed.slice(0, 8).join(', ')}${changed.length > 8 ? '…' : ''}`
  : 'left no changes');

export function deliveryText({ name, state, reason, changed, pending }) {
  if (state === 'done') return `${name} confirms it finished`;
  return [
    reason,
    changed ? changedText(changed) : null,
    pending?.length ? `missing: ${pending.join('; ')}` : null,
  ].filter(Boolean).join(' · ');
}

/** There was no call: it is recorded so that an earlier attempt's delivery does not count. */
export function recordAbsence({ reason, ...call }) {
  return writeDelivery(call.dir, call.label, { ...startDelivery({ ...call, pid: 0 }), state: 'quota', reason });
}

/** What was delivered before with this label no longer counts. */
export function forgetDelivery(dir, label) {
  for (const file of [deliveryPath(dir, label), reportPath(dir, label)]) rmSync(file, { force: true });
}
