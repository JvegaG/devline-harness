import { parseNumstat } from './gate.mjs';
import { linesOf, runCommand } from './exec.mjs';

const PUSHES = new Set(['push', 'force_push', 'branch_creation']);
const FIELDS = ['number', 'headRefName', 'headRefOid', 'baseRefName', 'baseRefOid', 'headRepository', 'headRepositoryOwner', 'isCrossRepository', 'changedFiles', 'createdAt'];

/** Solo el hash completo: `HEAD`, una rama o un hash corto pueden acabar apuntando a otro commit. */
export const isCommitHash = (value) => /^[0-9a-f]{40}$/.test(value ?? '');

function gitIn({ dir, exec }) {
  const run = (...args) => exec('git', args, dir);
  const succeeds = (...args) => { try { run(...args); return true; } catch { return false; } };
  return {
    run,
    exists: (commit) => succeeds('rev-parse', '--verify', '--quiet', `${commit}^{commit}`),
    contains: (branch, commit) => succeeds('merge-base', '--is-ancestor', commit, branch),
  };
}

/**
 * Entre el primer push y el último, el PR de GitHub se queda atrás a propósito: manda la rama local.
 * Solo vale si contiene el commit que GitHub declara como cabeza; las referencias `origin/*` no
 * sirven de prueba, porque pueden llevar días sin actualizarse.
 */
export function readPullRequest({ dir, pr, exec = runCommand }) {
  const info = JSON.parse(exec('gh', ['pr', 'view', String(pr), '--json', FIELDS.join(',')], dir));
  const git = gitIn({ dir, exec });
  const branch = `refs/heads/${info.headRefName}`;
  // La rama de un fork puede llamarse igual que una de aquí sin ser la misma.
  const hasBranch = !info.isCrossRepository && git.exists(branch);
  const local = hasBranch && git.contains(branch, info.headRefOid);
  return {
    ...info,
    local,
    diverged: hasBranch && !local,
    head: local ? branch : info.headRefOid,
    ahead: local ? Number(git.run('rev-list', '--count', `${info.headRefOid}..${branch}`)) : 0,
  };
}

/** Archivos del PR: en local, del diff contra la base; si no, los de GitHub (`gh pr view` solo da los 100 primeros). */
export function changedFiles({ dir, source, exec = runCommand }) {
  if (!source.local) return githubFiles({ dir, source, exec });
  const git = gitIn({ dir, exec });
  const from = baseCommits({ dir, source, exec })
    .map((commit) => git.run('merge-base', commit, source.head).trim())
    .reduce((newest, commit) => (git.contains(commit, newest) ? commit : newest));
  return parseNumstat(git.run('diff', '--numstat', '-z', from, source.head));
}

function githubFiles({ dir, source, exec }) {
  const fields = '.[] | {path: .filename, from: .previous_filename, additions, deletions} | tojson';
  const rows = linesOf(exec('gh', ['api', '--paginate', `repos/{owner}/{repo}/pulls/${source.number}/files?per_page=100`, '--jq', fields], dir));
  if (rows.length < source.changedFiles) throw new Error(`GitHub solo da ${rows.length} de ${source.changedFiles} archivos: trae la rama para medirla en local`);
  return rows.map((row) => JSON.parse(row));
}

/**
 * Lo que ya es de la base, según GitHub y no según `origin/*`. Un commit local de la base sin subir
 * viajaría dentro de este PR, así que cuenta como suyo; salvo en una pila, donde es del PR de abajo.
 */
function baseCommits({ dir, source, exec }) {
  const { baseRefName: base, baseRefOid } = source;
  const git = gitIn({ dir, exec });
  const tip = publishedTip({ dir, base, exec }) ?? baseRefOid;
  if (!git.exists(tip)) throw new Error(`falta en local lo último de ${base}: git fetch origin ${base}`);
  const local = `refs/heads/${base}`;
  const stacked = git.exists(local) && git.contains(local, tip) && hasOpenPullRequest({ dir, branch: base, exec });
  return stacked ? [tip, local] : [tip];
}

function publishedTip({ dir, base, exec }) {
  try {
    return exec('gh', ['api', `repos/{owner}/{repo}/git/ref/heads/${base}`, '--jq', '.object.sha'], dir).trim();
  } catch (error) {
    // La rama de abajo de una pila se borra al mergear: queda el commit que recuerda el PR.
    if (String(error.stderr || error.message).includes('404')) return null;
    throw error;
  }
}

function hasOpenPullRequest({ dir, branch, exec }) {
  return JSON.parse(exec('gh', ['pr', 'list', '--head', branch, '--state', 'open', '--json', 'number'], dir)).length > 0;
}

/** Por qué la última revisión no cubre lo que se va a mergear, o null si lo cubre. */
export function reviewGap({ dir, source, sha, exec = runCommand }) {
  if (source.diverged) return `la rama local ${source.headRefName} no contiene lo publicado en GitHub: tráelo y repite la medida`;
  if (!isCommitHash(sha)) return 'la última revisión no anotó qué commit leyó (trust.mjs record --sha)';
  const git = gitIn({ dir, exec });
  if (!git.exists(source.head)) return `falta en local el commit del PR: git fetch origin pull/<n>/head`;
  if (!git.contains(source.head, sha)) return 'la última revisión leyó un commit que ya no está en la rama: repetir /land';

  const base = baseCommits({ dir, source, exec });
  const pending = ownCommits(git, { head: source.head, since: sha, base }) + handResolved(git, { head: source.head, since: sha, base });
  return pending ? `${pending} commit(s) posteriores a la última revisión: falta la pasada sobre las correcciones` : null;
}

const rangeOf = ({ head, since, base }) => [head, `^${since}`, ...base.map((commit) => `^${commit}`)];
const ownCommits = (git, range) => Number(git.run('rev-list', '--count', '--no-merges', ...rangeOf(range)));
const mergesIn = (git, range) => linesOf(git.run('rev-list', '--merges', ...rangeOf(range)));
const handResolved = (git, range) => mergesIn(git, range).filter((merge) => resolvedByHand(git, merge)).length;

// Compara el merge con el que git habría hecho solo: así se ve también un conflicto resuelto quedándose con un lado.
function resolvedByHand(git, merge) {
  if (!git.run('show', '--format=', '--remerge-diff', merge).trim()) return false;
  // Tras un squash, la base trae un árbol que la rama ya contenía: quedarse con lo propio no pierde nada.
  const tree = (commit) => git.run('rev-parse', `${commit}^{tree}`).trim();
  const keptOwn = tree(merge) === tree(`${merge}^1`);
  return !(keptOwn && linesOf(git.run('log', '--format=%T', `${merge}^1`)).includes(tree(`${merge}^2`)));
}

export function branchActivity({ dir, source, exec = runCommand }) {
  const { headRepository, headRepositoryOwner, headRefName } = source;
  if (!headRepository || !headRepositoryOwner) throw new Error('el repo de la rama ya no existe: no se pueden contar los push');
  const ref = encodeURIComponent(`refs/heads/${headRefName}`);
  const path = `repos/${headRepositoryOwner.login}/${headRepository.name}/activity?per_page=100&ref=${ref}`;
  const rows = exec('gh', ['api', '--paginate', path, '--jq', '.[] | "\\(.activity_type) \\(.timestamp) \\(.before) \\(.after)"'], dir);
  return linesOf(rows).map((row) => { const [type, at, before, after] = row.split(' '); return { type, at, before, after }; });
}

// ¿Cambia algo fuera de los trozos en conflicto? Lo que sigue pegado al cierre del conflicto es su solución.
function changesOutsideConflicts(fileDiff) {
  if (/^remerge CONFLICT/m.test(fileDiff) && !/^-<{7} /m.test(fileDiff)) return /^\+(?!\+\+ )/m.test(fileDiff);
  let conflict = 'none';
  for (const line of fileDiff.slice(fileDiff.indexOf('\n@@')).split('\n').slice(2)) {
    if (/^[ -]<{7} /.test(line)) conflict = 'open';
    else if (/^[ -]>{7} /.test(line)) conflict = 'closing';
    else if (conflict === 'closing' && !line.startsWith('+')) conflict = 'none';
    if (conflict === 'none' && /^[+-]/.test(line)) return true;
  }
  return !fileDiff.includes('\n@@');
}

// Lo que un merge cambia sin que hubiera conflicto no se resolvió: se aprovechó el merge para cambiarlo.
function smugglesChanges(git, merge) {
  const files = git.run('show', '--format=', '--remerge-diff', '-U1000000', merge).split(/^(?=diff --git )/m).filter((text) => text.trim());
  return files.some(changesOutsideConflicts);
}

/**
 * ¿Entre esos dos commits solo hay merges de la base? Es lo que necesita una rama para seguir siendo mergeable cuando
 * otro PR entra antes. Un conflicto resuelto a mano también vale: eso lo vigila `reviewGap`, no el tope de push.
 */
function onlyBringsBase(git, { from, to, base }) {
  // Falla también si alguno no está en local: sin verlo, el push cuenta.
  if (!git.contains(to, from)) return false;
  const range = { head: to, since: from, base };
  const merges = mergesIn(git, range);
  return ownCommits(git, range) === 0 && merges.length > 0 && !merges.some((merge) => smugglesChanges(git, merge));
}

/** Los push de la rama desde que se abrió el PR, y cuáles solo trajeron la base. */
export function pushHistory({ dir, source, exec = runCommand }) {
  const git = gitIn({ dir, exec });
  const later = branchActivity({ dir, source, exec }).filter(({ type, at }) => PUSHES.has(type) && Date.parse(at) >= Date.parse(source.createdAt));
  const base = later.length ? baseCommits({ dir, source, exec }) : [];
  return later.map((push) => ({ ...push, onlyBase: onlyBringsBase(git, { from: push.before, to: push.after, base }) }));
}

/** Lo que subiría un push ahora: nada, solo la base o cambios propios. */
export function pendingPush({ dir, source, exec = runCommand }) {
  if (!source.local) return 'unknown';
  if (!source.ahead) return 'none';
  const base = baseCommits({ dir, source, exec });
  return onlyBringsBase(gitIn({ dir, exec }), { from: source.headRefOid, to: source.head, base }) ? 'base' : 'changes';
}

/**
 * El que abre el PR es el primero: lo que se subió antes no lanzó su CI. Un push en el mismo segundo
 * que la apertura se cuenta, porque es peor permitir uno de más que pedir un permiso que sobraba.
 */
export function countPushes(history) {
  const basePushes = history.filter(({ onlyBase }) => onlyBase).length;
  return { pushes: 1 + history.length - basePushes, basePushes };
}

export function pushBudget({ pushes, basePushes = 0, pending, source, max }) {
  const state = {
    none: 'lo local ya está publicado',
    base: `${source.ahead} commit(s) locales sin subir que solo traen ${source.baseRefName}`,
    changes: `${source.ahead} commit(s) locales sin subir`,
    unknown: 'sin rama local al día para saber qué falta por subir',
  }[pending];
  const extra = basePushes ? ` (y ${basePushes} que solo trajeron la base, que no cuentan)` : '';
  const head = `push ${pushes} de ${max}${extra} · ${state}`;
  if (pending === 'base') return { exhausted: false, text: `${head}. No gasta push: hazlo solo si es el siguiente PR que se va a mergear y lo necesita.` };
  if (pushes >= max) return { exhausted: true, text: `${head}. Tope alcanzado: otro push con cambios se pide antes al dueño con el motivo.` };
  if (pushes === max - 1) return { exhausted: false, text: `${head}. Queda uno: solo cuando el PR esté listo para mergear.` };
  return { exhausted: false, text: `${head}. Quedan ${max - pushes}.` };
}
