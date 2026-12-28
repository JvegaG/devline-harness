import { lstatSync, readFileSync } from 'node:fs';

import { visible } from './visible.mjs';

const MAX_BYTES = 64 * 1024;
const MAX_ITEMS = 100;

function isPattern(value) {
  try { return typeof value === 'string' && value !== '' && Boolean(new RegExp(value)); } catch { return false; }
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const TEXT = { ok: isText, is: 'un texto' };
const GLOB = { ok: (value) => isText(value) && value.length <= 200, is: 'una ruta de 200 caracteres como mucho' };
const FLAG = { ok: (value) => typeof value === 'boolean', is: 'true o false' };
const PATTERN = { ok: isPattern, is: 'una expresión regular válida' };

/** Lo único que un perfil puede decir. La identidad del repo, sus instrucciones y sus lecciones no salen de aquí. */
const SHAPE = {
  testPatterns: [PATTERN],
  alwaysHumanRepo: FLAG,
  alwaysHuman: [GLOB],
  ticket: { inProgressCmd: TEXT, branchFrom: TEXT },
  acceptance: { baseUrl: TEXT, startCmd: TEXT, notes: TEXT },
  docs: { dir: TEXT, kb: TEXT },
  stacks: [{
    dir: TEXT, lang: TEXT, kind: TEXT, pm: TEXT, e2eTool: TEXT,
    gates: { install: TEXT, typecheck: TEXT, lint: TEXT, test: TEXT, e2e: TEXT, format: TEXT, mutation: TEXT, audit: TEXT },
  }],
};

function problemsOf(value, shape, path) {
  if (shape.ok) return shape.ok(value) ? [] : [`«${path}» debe ser ${shape.is}`];
  if (Array.isArray(shape)) {
    if (!Array.isArray(value) || value.length > MAX_ITEMS) return [`«${path}» debe ser una lista de ${MAX_ITEMS} elementos como mucho`];
    return value.flatMap((item, index) => problemsOf(item, shape[0], `${path}[${index}]`));
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [`«${path}» debe ser un objeto`];
  return Object.keys(value).flatMap((key) => {
    const at = path ? `${path}.${key}` : key;
    return Object.hasOwn(shape, key) ? problemsOf(value[key], shape[key], at) : [`«${at}» no se admite`];
  });
}

function parse(text) {
  try { return JSON.parse(text); } catch { return undefined; }
}

function brokenReason(rules) {
  if (rules === undefined) return 'no es JSON válido';
  const withoutDir = (Array.isArray(rules?.stacks) ? rules.stacks : []).some((stack) => stack && !stack.dir);
  return [...problemsOf(rules, SHAPE, ''), ...(withoutDir ? ['a un stack le falta «dir»'] : [])].join('; ');
}

/** Las reglas de un perfil, o null si no existe. Uno mal escrito se dice: ignorarlo quitaría sus protecciones en silencio. */
export function readRules(path, { ownedByRepo = false } = {}) {
  const broken = (reason) => new Error(`perfil roto, sus reglas no se aplicarían: ${visible(path)} (${visible(reason)})`);
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) return null;
  if (ownedByRepo && !entry.isFile()) throw broken('tiene que ser un archivo del repo, no un enlace');
  if (entry.size > MAX_BYTES) throw broken('pasa de 64 KB');
  const rules = parse(readFileSync(path, 'utf8'));
  const reason = brokenReason(rules);
  if (reason) throw broken(reason);
  return rules;
}
