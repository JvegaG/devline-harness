import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import { DATA_DIR } from './paths.mjs';

function git(command, cwd) {
  try { return execSync(`git ${command}`, { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; }
}

// Un worktree puede llamarse de cualquier forma: el repo es la carpeta que guarda el .git común.
function mainFolder(root) {
  const common = git('rev-parse --path-format=absolute --git-common-dir', root);
  return common && basename(common) === '.git' ? dirname(common) : root;
}

/** Sin usuario, clave ni parámetros: hay quien guarda el token en la URL. */
const withoutCredentials = (url) => (/^[\w+.-]+:\/\//.test(url) ? url.replace(/^([\w+.-]+:\/\/)[^/]*@/, '$1').replace(/[?#].*$/s, '') : url);

const HOSTED = /^(?:(?:https?|(?:git\+)?ssh|git):\/\/([\w.-]+)(?::\d+)?\/|(?:[\w.-]+@)?([\w.-]+):(?!\/))((?:[\w.-]+\/)+[\w.-]+?)(?:\.git)?\/*$/i;

/** `github.com/ana/demo`, en minúsculas porque los servidores no las distinguen; null si la URL no es de un servidor. */
export function hostedAddress(url) {
  const [, web, ssh, path] = HOSTED.exec(url ?? '') ?? [];
  const parts = path ? [web ?? ssh, ...path.split('/')].map((part) => part.toLowerCase()) : [];
  return parts.length && !parts.some((part) => /^\.+$/.test(part)) ? join(...parts) : null;
}

/** Un repo sin servidor se distingue por su carpeta y una marca de la ruta. */
function localAddress(remote, repoKey, repo) {
  // `../demo.git` es un repo distinto según desde dónde se mire.
  const place = remote ? resolve(repoKey, remote) : repoKey;
  return join('_local', `${repo}-${createHash('sha256').update(place).digest('hex').slice(0, 12)}`);
}

// Sin remoto, otro repo puede ocupar la misma carpeta con el mismo nombre: los distingue cuándo nació.
function birthOf(repoKey) {
  const dir = join(repoKey, '.git');
  const { ino, birthtimeMs } = statSync(existsSync(dir) ? dir : repoKey);
  return `${ino}-${birthtimeMs}`;
}

export function repoIdentity(dir) {
  const root = git('rev-parse --show-toplevel', dir) || resolve(dir);
  const repoKey = mainFolder(root);
  const url = git('remote get-url origin', root);
  const remote = url ? withoutCredentials(url) : null;
  // Para GitHub y para el ledger el repo se llama como en el remoto, aunque la carpeta tenga otro nombre.
  const repo = basename((remote ?? repoKey).replace(/\/+$/, ''), remote ? '.git' : '');
  return { root, repoKey, remote, repo, address: hostedAddress(remote) ?? localAddress(remote, repoKey, repo), origin: remote ?? birthOf(repoKey) };
}

/** Perfil o lecciones del usuario para este repo. Dos repos que se llaman igual no comparten los suyos. */
export function personalFile(kind, extension, { address, repo, repoKey }) {
  const file = join(DATA_DIR, kind, `${address}${extension}`);
  const old = [repo, basename(repoKey)].map((name) => join(DATA_DIR, kind, `${name}${extension}`)).find((path) => existsSync(path));
  if (old && !existsSync(file)) throw new Error(`${old} ya no se usa, porque valdría para cualquier repo con ese nombre. Si es de este repo, muévelo a ${file}`);
  return file;
}
