import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import { DATA_DIR } from './paths.mjs';

function git(command, cwd) {
  try { return execSync(`git ${command}`, { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; }
}

// A worktree can have any name: the repo is the folder that holds the common .git.
function mainFolder(root) {
  const common = git('rev-parse --path-format=absolute --git-common-dir', root);
  return common && basename(common) === '.git' ? dirname(common) : root;
}

/** Without user, password or parameters: some people keep the token in the URL. */
const withoutCredentials = (url) => (/^[\w+.-]+:\/\//.test(url) ? url.replace(/^([\w+.-]+:\/\/)[^/]*@/, '$1').replace(/[?#].*$/s, '') : url);

const HOSTED = /^(?:(?:https?|(?:git\+)?ssh|git):\/\/([\w.-]+)(?::\d+)?\/|(?:[\w.-]+@)?([\w.-]+):(?!\/))((?:[\w.-]+\/)+[\w.-]+?)(?:\.git)?\/*$/i;

/** `github.com/ana/demo`, in lowercase because servers do not tell them apart; null if the URL is not from a server. */
export function hostedAddress(url) {
  const [, web, ssh, path] = HOSTED.exec(url ?? '') ?? [];
  const parts = path ? [web ?? ssh, ...path.split('/')].map((part) => part.toLowerCase()) : [];
  return parts.length && !parts.some((part) => /^\.+$/.test(part)) ? join(...parts) : null;
}

/** A repo without a server is told apart by its folder and a mark made from the path. */
function localAddress(remote, repoKey, repo) {
  // `../demo.git` is a different repo depending on where you look from.
  const place = remote ? resolve(repoKey, remote) : repoKey;
  return join('_local', `${repo}-${createHash('sha256').update(place).digest('hex').slice(0, 12)}`);
}

// Without a remote, another repo can take the same folder with the same name: its creation time tells them apart.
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
  // For GitHub and for the ledger the repo has the name of its remote, even if the folder is called something else.
  const repo = basename((remote ?? repoKey).replace(/\/+$/, ''), remote ? '.git' : '');
  return { root, repoKey, remote, repo, address: hostedAddress(remote) ?? localAddress(remote, repoKey, repo), origin: remote ?? birthOf(repoKey) };
}

/** The user's profile or lessons for this repo. Two repos with the same name do not share theirs. */
export function personalFile(kind, extension, { address, repo, repoKey }) {
  const file = join(DATA_DIR, kind, `${address}${extension}`);
  const old = [repo, basename(repoKey)].map((name) => join(DATA_DIR, kind, `${name}${extension}`)).find((path) => existsSync(path));
  if (old && !existsSync(file)) throw new Error(`${old} is no longer used, because it would apply to any repo with that name. If it belongs to this repo, move it to ${file}`);
  return file;
}
