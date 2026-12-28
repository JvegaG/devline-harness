import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { deepMerge } from './merge.mjs';
import { DATA_DIR, HARNESS_DIR } from './paths.mjs';

const kindOf = (value) => (Array.isArray(value) ? 'lista' : value === null ? 'null' : typeof value);

/** Lo que el usuario cambia tiene que existir en la política y ser del mismo tipo: un umbral mal escrito dejaría de exigirse. */
function problemsOf(base, own, path = '') {
  if (kindOf(base) !== kindOf(own)) return [`«${path || 'policy.json'}» debe ser ${kindOf(base)}`];
  // Las listas de la política son de textos: un elemento de otro tipo se dice con su posición.
  if (kindOf(base) === 'lista') return own.flatMap((item, index) => problemsOf('', item, `${path}[${index}]`));
  if (kindOf(base) !== 'object') return [];
  return Object.keys(own).flatMap((key) => {
    const at = path ? `${path}.${key}` : key;
    return Object.hasOwn(base, key) ? problemsOf(base[key], own[key], at) : [`«${at}» no existe`];
  });
}

function parse(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch (error) { throw new Error(`política rota: ${path} (${error.message})`); }
}

/** El `policy.json` del usuario, o el que diga `HARNESS_POLICY`, solo lleva lo que cambia; el resto sigue viniendo del harness. */
function readPolicy() {
  const base = parse(join(HARNESS_DIR, 'policy.json'));
  const path = process.env.HARNESS_POLICY || join(DATA_DIR, 'policy.json');
  if (!existsSync(path)) return base;
  const own = parse(path);
  const problems = problemsOf(base, own);
  if (problems.length) throw new Error(`política rota: ${path} (${problems.join('; ')})`);
  // `HARNESS_POLICY` sustituye claves enteras, para poder quitar elementos de una lista; el archivo del usuario suma.
  return process.env.HARNESS_POLICY ? { ...base, ...own } : deepMerge(base, own);
}

/** Con la política rota no se mide ni se decide nada: se dice cuál es y se para, venga de la herramienta que venga. */
export function loadPolicy() {
  try {
    return readPolicy();
  } catch (error) {
    console.error(error.message);
    return process.exit(1);
  }
}
