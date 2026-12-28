import { closeSync, existsSync, fsyncSync, ftruncateSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { DATA_DIR, HARNESS_DIR } from './paths.mjs';
import { canonicalModel } from './vocabulary.mjs';

export const DAY = 86_400_000;
export const LEDGER = process.env.HARNESS_LEDGER ?? join(DATA_DIR, 'ledger', 'events.jsonl');

const readPolicy = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** El `policy.json` del usuario solo lleva lo que cambia; el resto sigue viniendo del harness. */
function loadPolicy() {
  const base = readPolicy(process.env.HARNESS_POLICY ?? join(HARNESS_DIR, 'policy.json'));
  const path = join(DATA_DIR, 'policy.json');
  const own = !process.env.HARNESS_POLICY && existsSync(path) ? readPolicy(path) : {};
  const isGroup = (value) => value && typeof value === 'object' && !Array.isArray(value);
  return { ...base, ...Object.fromEntries(Object.entries(own).map(([key, value]) => [key, isGroup(value) && isGroup(base[key]) ? { ...base[key], ...value } : value])) };
}

export const POLICY = loadPolicy();

const LOCK = `${LEDGER}.lock`;
const LOCK_WAIT = 10_000;
// Nadie retiene el candado más de un instante: si sigue ahí, el proceso que lo tenía murió.
const LOCK_EXPIRES = 30_000;
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
let locked = false;

function takeLock() {
  const deadline = Date.now() + LOCK_WAIT;
  for (;;) {
    try { return closeSync(openSync(LOCK, 'wx')); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    const age = Date.now() - (statSync(LOCK, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    if (age > LOCK_EXPIRES) rmSync(LOCK, { force: true });
    else if (Date.now() > deadline) throw new Error(`otro proceso está escribiendo en el ledger: ${LOCK}`);
    else pause(20);
  }
}

/** Leer, decidir y escribir sin que otro proceso se cuele en medio. */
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

/** El ledger sin el final que dejaría una escritura cortada: una última línea sin salto y que no se puede leer. */
function readLedger() {
  if (!existsSync(LEDGER)) return '';
  const text = readFileSync(LEDGER, 'utf8');
  const tail = text.slice(completeLines(text).length);
  return !tail || isJson(tail) ? text : completeLines(text);
}

/** Varios eventos de una misma acción se escriben de una vez; si el disco falla a medias, se deja como estaba. */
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
  try { return JSON.parse(line); } catch { throw new Error(`el ledger tiene rota la línea ${index + 1}: ${LEDGER}`); }
}

export function readEvents() {
  return readLedger().split('\n')
    .map((line, index) => (line ? parseLine(line, index) : null))
    .filter(Boolean)
    .map((event) => (event.model ? { ...event, model: canonicalModel(event.model) } : event));
}

export const samePr = (event, repo, pr) => event.repo === repo && String(event.pr) === String(pr);

export function globToRegex(glob) {
  const re = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '\u0000')
    .replace(/\*\*/g, '\u0001')
    .replace(/\*/g, '[^/]*')
    .replace(/\u0000/g, '(?:.*/)?')
    .replace(/\u0001/g, '.*');
  return new RegExp(`^${re}$`);
}

export function stableFraction(id) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (hash % 1000) / 1000;
}
