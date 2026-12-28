import { changedPositions } from './patch.mjs';
import { fail } from './args.mjs';
import { runCommand } from './exec.mjs';
import { hostedAddress } from './repo-identity.mjs';

const CONTEXT_LINES = 3;
const MAX_PATCH_LINES = 30;

function fileAt(exec, dir, file, ref) {
  try {
    const content = exec('gh', ['api', `repos/{owner}/{repo}/contents/${file}?ref=${ref}`, '--jq', '.content'], dir);
    return Buffer.from(content, 'base64').toString('utf8').split('\n');
  } catch {
    return null;
  }
}

function excerpt(lines, line) {
  const from = Math.max(0, line - 1 - CONTEXT_LINES);
  const to = Math.min(lines.length, line + CONTEXT_LINES);
  return lines.slice(from, to).map((text, i) => `${String(from + i + 1).padStart(5)}${from + i + 1 === line ? ' ▶' : '  '} ${text}`).join('\n');
}

function relevantFixes(exec, dir, commits, finding, tolerance) {
  return commits.flatMap((c) => {
    const files = JSON.parse(exec('gh', ['api', `repos/{owner}/{repo}/commits/${c.oid}`], dir)).files ?? [];
    const patch = files.find((f) => f.filename === finding.file)?.patch;
    if (!patch) return [];
    const near = changedPositions(patch).some((p) => !p.trivial && Math.abs(p.line - finding.line) <= tolerance);
    return [{ oid: c.oid, title: c.messageHeadline, near, patch: patch.split('\n').slice(0, MAX_PATCH_LINES).join('\n') }];
  });
}

/** El commit que leyó el revisor. Los hallazgos antiguos no lo guardaban: para ellos, el último de antes del hallazgo. */
function reviewedAt(commits, { sha, pr, ts }) {
  if (!sha) return commits.findLastIndex((c) => Date.parse(c.committedDate) <= Date.parse(ts));
  const at = commits.findIndex(({ oid }) => oid === sha);
  if (at < 0) fail(`el PR #${pr} de esta carpeta no tiene el commit revisado (${sha.slice(0, 8)}): aún no se ha subido, o la carpeta es de otro repo que se llama igual`);
  return at;
}

const ownerAndName = (address) => address.split('/').slice(-2).join('/');

/**
 * `gh` puede mirar otro repo que el de la carpeta (`GH_REPO`, un fork): manda el PR que ha contestado.
 * Devuelve lo que no se ha podido comprobar, para decirlo junto a la evidencia.
 */
function checkSource({ id, address, repo }, folder, url) {
  const answered = hostedAddress(url.replace(/\/pull\/\d+.*$/, ''));
  const expected = address ?? folder;
  if (!expected || !answered || expected.startsWith('_local')) return `no se sabe si este PR es el del hallazgo: la carpeta de ${repo} no tiene un remoto con servidor`;
  if (ownerAndName(answered) !== ownerAndName(expected)) fail(`el hallazgo ${id} es de ${expected} y GitHub ha contestado con ${url}: mira GH_REPO y \`gh repo set-default\``);
  if (!address) return `el hallazgo no guarda de quién es ${repo}: comprueba que este PR es el suyo`;
  // Un alias de SSH (`github.com-trabajo`) también da otro nombre de servidor: se avisa y no se corta.
  return answered === expected ? null : `el servidor no coincide con el del hallazgo (${expected})`;
}

export function showFinding({ finding, dir, folder = null, tolerance, exec = runCommand }) {
  const info = JSON.parse(exec('gh', ['pr', 'view', String(finding.pr), '--json', 'commits,url'], dir));
  const doubt = checkSource(finding, folder, info.url);
  const at = reviewedAt(info.commits, finding);
  const reviewed = info.commits[at];
  const later = info.commits.slice(at + 1);

  const out = [`${finding.id} · ${finding.severity} · ${finding.agent} · ${finding.repo}#${finding.pr}`, `PR consultado: ${info.url}${doubt ? `  ⚠ ${doubt}` : ''}`, `${finding.file}:${finding.line} — ${finding.title}`, ''];
  const lines = finding.file && reviewed ? fileAt(exec, dir, finding.file, reviewed.oid) : null;
  out.push(`Código al revisar (${reviewed?.oid.slice(0, 7) ?? '?'}):`, lines ? excerpt(lines, finding.line) : '  (el archivo no existía o el hallazgo no tiene archivo)', '');

  const fixes = finding.file ? relevantFixes(exec, dir, later, finding, tolerance) : [];
  if (!fixes.length) out.push('Ningún commit posterior tocó este archivo: el hallazgo quedó como estaba.');
  for (const fix of fixes) {
    out.push(`Commit posterior ${fix.oid.slice(0, 7)} «${fix.title}»${fix.near ? ' — toca la zona del hallazgo' : ' — toca el archivo, lejos de la línea'}:`, fix.patch, '');
  }
  return out.join('\n');
}
