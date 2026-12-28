import { closeSync, existsSync, fsyncSync, ftruncateSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { DATA_DIR } from './paths.mjs';
import { loadPolicy } from './policy.mjs';
import { canonicalModel } from './vocabulary.mjs';

export const DAY = 86_400_000;
export const LEDGER = process.env.HARNESS_LEDGER ?? join(DATA_DIR, 'ledger', 'events.jsonl');
export const POLICY = loadPolicy();

const LOCK = `${LEDGER}.lock`;
const LOCK_WAIT = 10_000;
// Nobody holds the lock for more than an instant: if it is still there, the process that had it died.
const LOCK_EXPIRES = 30_000;
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
let locked = false;

function takeLock() {
  const deadline = Date.now() + LOCK_WAIT;
  for (;;) {
    try { return closeSync(openSync(LOCK, 'wx')); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    const age = Date.now() - (statSync(LOCK, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    if (age > LOCK_EXPIRES) rmSync(LOCK, { force: true });
    else if (Date.now() > deadline) throw new Error(`another process is writing to the ledger: ${LOCK}`);
    else pause(20);
  }
}

/** Read, decide and write without another process getting in between. */
export function withLedger(work) {
  if (locked) return work();
  mkdirSync(dirname(LEDGER), { recursive: true });
  takeLock();
  locked = true;
  try { return work(); } finally { locked = false; rmSync(LOCK, { force: true }); }
}

const completeLines = (text) => text.slice(0, text.lastIndexOf('\n') + 1);

function isJson(line) {
  try { JSON.parse(line); return true; } catch { return false; }
}

/** The ledger without the tail an interrupted write would leave: a last line with no line break that cannot be read. */
function readLedger() {
  if (!existsSync(LEDGER)) return '';
  const text = readFileSync(LEDGER, 'utf8');
  const tail = text.slice(completeLines(text).length);
  return !tail || isJson(tail) ? text : completeLines(text);
}

/** Several events of one action are written at once; if the disk fails halfway, everything stays as it was. */
export function append(...events) {
  if (!events.length) return;
  const ts = new Date().toISOString();
  withLedger(() => {
    const before = readLedger();
    const size = Buffer.byteLength(before);
    const rows = Buffer.from(`${before && !before.endsWith('\n') ? '\n' : ''}${events.map((event) => `${JSON.stringify({ ts, ...event })}\n`).join('')}`);
    const file = openSync(LEDGER, existsSync(LEDGER) ? 'r+' : 'w');
    try {
      ftruncateSync(file, size);
      for (let sent = 0; sent < rows.length;) sent += writeSync(file, rows, sent, rows.length - sent, size + sent);
      fsyncSync(file);
    } catch (error) {
      ftruncateSync(file, size);
      throw error;
    } finally {
      closeSync(file);
    }
  });
}

function parseLine(line, index) {
  try { return JSON.parse(line); } catch { throw new Error(`line ${index + 1} of the ledger is broken: ${LEDGER}`); }
}

/** Names the security areas had before the harness was in English. */
const FORMER_AREAS = {
  entradas: 'inputs', permisos: 'permissions', inyeccion: 'injection', secretos: 'secrets', 'datos-privados': 'private-data',
  red: 'network', archivos: 'files', abuso: 'abuse', dependencias: 'dependencies', modelos: 'models',
};

export function readEvents() {
  return readLedger().split('\n')
    .map((line, index) => (line ? parseLine(line, index) : null))
    .filter(Boolean)
    .map((event) => (event.model ? { ...event, model: canonicalModel(event.model) } : event))
    .map((event) => (Object.hasOwn(FORMER_AREAS, event.area ?? '') ? { ...event, area: FORMER_AREAS[event.area] } : event));
}

export const samePr = (event, repo, pr) => event.repo === repo && String(event.pr) === String(pr);

export function stableFraction(id) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (hash % 1000) / 1000;
}
