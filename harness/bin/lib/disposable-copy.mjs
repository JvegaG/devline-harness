import { appendFileSync, copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { fail } from './args.mjs';
import { runCommand } from './exec.mjs';
import { changedFingerprint, fingerprint } from './fingerprint.mjs';
import { changedSince, snapshot } from './snapshot.mjs';

/**
 * Lo que un agente carga por su cuenta al abrir un repo: configuración, skills, plugins, hooks, servidores y variables.
 * En el código que se revisa lo pudo escribir cualquiera, y daría órdenes a quien revisa.
 */
const AGENT_CONFIG = /(?:^|\/)(?:\.(?:agents|claude|codex|cursor|gemini|grok)|\.mcp\.json|\.env(?:\.(?!(?:example|sample|template)$)[^/]*)?)(?:\/|$)/i;

/**
 * Copia para quien revisa sin garantizar que solo lee, con lo mismo que hay en `dir` aunque no esté en un commit.
 * Tiene su propio `.git`: un worktree comparte ramas, configuración y hooks, y desde él se podrían cambiar los del original.
 */
export function createDisposableCopy(dir, scratch, { repoConfig } = {}) {
  const tree = snapshot(dir) ?? fail(`git no puede leer ${dir}: quien no garantiza solo lectura no puede revisar ahí`);
  const git = (...args) => runCommand('git', args, dir).trim();
  const root = git('rev-parse', '--show-toplevel');
  const author = ['-c', 'user.name=harness', '-c', 'user.email=harness@example.invalid', '-c', 'commit.gpgsign=false'];
  const commit = git(...author, 'commit-tree', tree, ...headOf(git), '-m', 'copia para revisar');

  const copy = createIsolatedRepo({ dir, root, scratch, git });
  runCommand('git', ['checkout', '-q', '--detach', commit], copy);
  const removed = removeTracked(copy, (path) => AGENT_CONFIG.test(path) || repoConfig?.test(path));
  const start = snapshot(copy);

  const before = fingerprint(root);
  return {
    dir: join(copy, git('rev-parse', '--show-prefix')),
    removed,
    changes: () => [...new Set([...(changedSince(copy, start) ?? ['(git ya no puede leer la copia)']), ...changedFingerprint(before, fingerprint(root))])],
  };
}

/** Los archivos quitados siguen en el commit, para poder leerlos. Un submódulo es una carpeta: de ahí `recursive`. */
function removeTracked(copy, matches) {
  const paths = runCommand('git', ['ls-files', '-z'], copy).split('\0').filter((path) => path && matches(path));
  for (const path of paths) rmSync(join(copy, path), { recursive: true, force: true });
  return paths;
}

function createIsolatedRepo({ dir, root, scratch, git }) {
  const copy = join(scratch, 'copia');
  mkdirSync(copy);
  const inCopy = (...args) => runCommand('git', args, copy);
  const ofOriginal = (path) => resolve(dir, git('rev-parse', '--git-path', path));
  inCopy('init', '-q', '--template=', '-b', 'copia-para-revisar', `--object-format=${git('rev-parse', '--show-object-format')}`);
  // Los objetos se leen del original sin copiarlos; lo nuevo se escribe solo en la copia.
  for (const folder of ['objects/info', 'info']) mkdirSync(join(copy, '.git', folder), { recursive: true });
  writeFileSync(join(copy, '.git', 'objects', 'info', 'alternates'), `${ofOriginal('objects')}\n`);
  // Sin `shallow`, un clon superficial no puede comparar con la base; sin `info/exclude`, lo ignorado ahí contaría como cambio.
  for (const path of ['shallow', 'info/exclude']) if (existsSync(ofOriginal(path))) copyFileSync(ofOriginal(path), join(copy, '.git', path));
  inCopy('fetch', '-q', root, '+refs/*:refs/*');
  appendFileSync(join(copy, '.git', 'info', 'exclude'), '\n.harness-out/\n');
  return copy;
}

function headOf(git) {
  try { return ['-p', git('rev-parse', '--verify', '-q', 'HEAD')]; } catch { return []; }
}
