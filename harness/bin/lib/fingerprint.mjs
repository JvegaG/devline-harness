import { lstatSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { runCommand } from './exec.mjs';

/** Tamaño, fecha y permisos: leer el contenido de todo, con las dependencias dentro, tardaría demasiado. */
function describe(path) {
  try {
    const { size, mtimeMs, mode } = lstatSync(path);
    return `${size} ${mtimeMs} ${mode}`;
  } catch {
    return 'no se puede leer';
  }
}

/** Todo lo que hay debajo de `root`, menos su `.git` y los informes del harness. */
function addFiles(entries, root, prefix = '') {
  let children;
  try { children = readdirSync(join(root, prefix), { withFileTypes: true }); } catch { return; }
  for (const child of children) {
    const path = join(prefix, child.name);
    if (path === '.git' || child.name === '.harness-out') continue;
    if (child.isDirectory()) addFiles(entries, root, path);
    else entries.set(path, describe(join(root, path)));
  }
}

/**
 * Cómo está un repo por fuera de lo que git compara: también lo ignorado (`.env`), los submódulos, los hooks y la configuración.
 * No mira las ramas ni su seguimiento: cambian con normalidad si alguien trabaja en otro worktree mientras se revisa.
 */
export function fingerprint(root) {
  const git = (...args) => { try { return runCommand('git', args, root).trim(); } catch { return 'no se puede leer'; } };
  const entries = new Map();
  addFiles(entries, root);
  const hooks = new Map();
  const shared = resolve(root, git('rev-parse', '--git-common-dir'));
  addFiles(hooks, join(shared, 'hooks'));
  for (const [path, value] of hooks) entries.set(`(hook) ${path}`, value);
  // Los comparten todos los worktrees; `config.worktree` es aquí el de la carpeta principal.
  for (const path of ['config.worktree', 'info/exclude', 'info/attributes']) entries.set(`(git) ${path}`, describe(join(shared, path)));
  entries.set('(HEAD de git)', `${git('rev-parse', 'HEAD')} ${git('symbolic-ref', '-q', 'HEAD')}`);
  entries.set('(configuración de git)', [git('config', '--local', '--list'), git('config', '--worktree', '--list')].join('\n').split('\n').filter((line) => !line.startsWith('branch.')).join('\n'));
  return entries;
}

export const changedFingerprint = (before, after) => [...new Set([...before.keys(), ...after.keys()])].filter((key) => before.get(key) !== after.get(key));
