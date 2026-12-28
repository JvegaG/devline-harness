import { deferrals, fixedInOwnPr, isPlannedFix } from './deferral.mjs';
import { fail } from './args.mjs';
import { linesOf, runCommand } from './exec.mjs';
import { fixOrigins } from './fix-origin.mjs';
import { DAY, POLICY, append, readEvents, samePr } from './ledger.mjs';
import { touchesLine } from './patch.mjs';

const FIX_SUBJECT = /^(fix|revert|hotfix)\b|^Revert "/i;
const LISTED_PRS = '1000';

const SHORTEST_SHA = 7;

// Los escapes anotados a mano pueden llevar el hash corto: vale si es el principio del otro.
function sameEscape(a, b) {
  const [short, long] = [String(a.sha ?? ''), String(b.sha ?? '')].sort((x, y) => x.length - y.length);
  return samePr(a, b.repo, b.pr) && short.length >= SHORTEST_SHA && long.startsWith(short);
}

export function isAddressed(finding, commitsFiles, tolerance = POLICY.autoLabel.lineTolerance) {
  return commitsFiles.some((files) => files
    .filter((f) => f.filename === finding.file)
    .some((f) => touchesLine(f.patch, finding.line, tolerance)));
}

function memoize(compute) {
  const known = new Map();
  return (key) => {
    if (!known.has(key)) known.set(key, compute(key));
    return known.get(key);
  };
}

/** Un squash deja un commit; un merge normal, los de la rama, y es a esos a los que apunta `git blame`. */
function mergedCommits({ mergeCommit, exec, dir }) {
  const [merge, ...parents] = exec('git', ['rev-list', '--parents', '-n', '1', mergeCommit], dir).trim().split(' ');
  return parents.length < 2 ? [merge] : linesOf(exec('git', ['rev-list', `${merge}^1..${merge}`], dir));
}

function mergedFiles({ mergeCommit, exec, dir }) {
  return exec('git', ['diff', '--name-only', '-z', `${mergeCommit}^1`, mergeCommit], dir).split('\0').filter(Boolean);
}

function fixesAfter({ info, pr, base, exec, dir }) {
  const files = mergedFiles({ mergeCommit: info.mergeCommit, exec, dir });
  if (!files.length) return [];
  const until = new Date(Date.parse(info.mergedAt) + POLICY.escapeWindowDays * DAY).toISOString();
  const log = exec('git', ['log', base, `--since=${info.mergedAt}`, `--until=${until}`, '--format=%H%x09%s', '--', ...files], dir);
  return linesOf(log)
    .map((line) => { const [sha, subject] = line.split('\t'); return { sha, subject }; })
    .filter(({ subject }) => FIX_SUBJECT.test(subject) && !subject.includes(`(#${pr})`));
}

// Compartir archivo no basta: es candidato si el arreglo corrige líneas que escribió este PR.
function escapeCandidates({ info, pr, base, originsOf, exec, dir }) {
  const fixes = fixesAfter({ info, pr, base, exec, dir });
  if (!fixes.length) return [];
  const own = mergedCommits({ mergeCommit: info.mergeCommit, exec, dir });
  return fixes
    .map((fix) => ({ ...fix, lines: own.reduce((sum, commit) => sum + (originsOf(fix.sha).get(commit) ?? 0), 0) }))
    .filter(({ lines: corrected }) => corrected >= POLICY.escapeMinLines);
}

function labelState(events, rescan) {
  const isDone = (e) => (e.type === 'autolabel' && !rescan) || e.type === 'dismiss';
  const closed = (e) => e.mergedAt && Date.parse(e.mergedAt) + POLICY.escapeWindowDays * DAY < Date.parse(e.ts);
  return {
    done: new Set(events.filter(isDone).map((e) => e.id)),
    swept: new Set(events.filter((e) => e.type === 'sweep' && closed(e)).map((e) => `${e.repo}#${e.pr}`)),
    // Un candidato antiguo sin `lines` no se enseña, así que tampoco puede impedir que se vuelva a medir.
    knownEscapes: events.filter((e) => ['escape', 'escape-rejected'].includes(e.type) || (e.type === 'escape-candidate' && e.lines)),
    deferred: deferrals(events),
    confirmed: fixedInOwnPr(events),
  };
}

const PR_FIELDS = 'number,state,mergedAt,mergeCommit';
const withMergeSha = (row) => ({ ...row, mergeCommit: row.mergeCommit?.oid ?? null });
const onePullRequest = ({ number, exec, dir }) => withMergeSha(JSON.parse(exec('gh', ['pr', 'view', number, '--json', PR_FIELDS], dir)));

/** La punta de la rama principal según GitHub: con una copia local atrasada se cerraría la ventana sin ver un arreglo. */
function publishedMain({ exec, dir }) {
  const name = exec('gh', ['repo', 'view', '--json', 'defaultBranchRef', '--jq', '.defaultBranchRef.name'], dir).trim();
  const tip = exec('gh', ['api', `repos/{owner}/{repo}/git/ref/heads/${name}`, '--jq', '.object.sha'], dir).trim();
  try { exec('git', ['cat-file', '-e', `${tip}^{commit}`], dir); } catch { fail(`falta en local lo último de ${name}: git fetch origin ${name}`); }
  return tip;
}

/** Lo que GitHub sabe de todos los PRs, de una vez: preguntar uno a uno tardaba minutos. */
function pullRequests({ exec, dir }) {
  const rows = JSON.parse(exec('gh', ['pr', 'list', '--state', 'all', '--limit', LISTED_PRS, '--json', PR_FIELDS], dir));
  const listed = new Map(rows.map((row) => [String(row.number), withMergeSha(row)]));
  // Los más antiguos no caben en la lista: se preguntan de uno en uno.
  return (number) => listed.get(number) ?? (rows.length < Number(LISTED_PRS) ? undefined : onePullRequest({ number, exec, dir }));
}

/** Los archivos que cambió cada commit del PR posterior al hallazgo: el arreglo no puede ser anterior a quien lo pidió. */
function laterFiles({ pr, exec, dir, filesOf }) {
  const commits = memoize(() => JSON.parse(exec('gh', ['pr', 'view', String(pr), '--json', 'commits'], dir)).commits);
  return (finding) => commits('all').filter((c) => Date.parse(c.committedDate) > Date.parse(finding.ts)).map((c) => filesOf(c.oid));
}

function sweepPr({ repo, pr, info, base, findings, reviewed, state, originsOf, filesOf, exec, dir, dryRun }) {
  if (!info) return { row: { pr, status: 'error (GitHub no lo conoce)' }, events: [] };
  if (info.state !== 'MERGED') return { row: { pr, status: info.state.toLowerCase() }, events: [] };

  const row = { pr, status: 'merged', addressed: [], unaddressed: [], deferred: [], skipped: 0, escapes: [], planned: [] };
  const events = [];
  const filesAfter = laterFiles({ pr, exec, dir, filesOf });
  for (const f of findings) {
    if (state.deferred.has(f.id)) { row.deferred.push(f.id); continue; }
    if (state.done.has(f.id) || !f.file || !f.line) { row.skipped++; continue; }
    const result = state.confirmed.has(f.id) || isAddressed(f, filesAfter(f)) ? 'addressed' : 'unaddressed';
    row[result].push(f.id);
    events.push({ type: 'autolabel', id: f.id, result });
  }

  const reviewers = [...new Set([...reviewed, ...findings.map((f) => f.agent)])];
  for (const c of escapeCandidates({ info, pr, base, originsOf, exec, dir })) {
    if (state.knownEscapes.some((e) => sameEscape(e, { repo, pr, sha: c.sha }))) continue;
    if (isPlannedFix(state.deferred, { repo, pr, subject: c.subject })) { row.planned.push(c); continue; }
    row.escapes.push({ ...c, repo, pr, reviewers });
    events.push({ type: 'escape-candidate', repo, pr, sha: c.sha, subject: c.subject, lines: c.lines, reviewers });
  }
  events.push({ type: 'sweep', repo, pr, mergedAt: info.mergedAt, addressed: row.addressed.length, unaddressed: row.unaddressed.length });
  return { row, events: dryRun ? [] : events };
}

/**
 * Candidatos que el dueño aún no ha respondido, con los revisores que faltan por anotar: cada uno lleva su propio
 * escape. Los anteriores a la v3.1 no traen `lines`: solo compartían archivo.
 */
export function unansweredEscapes(events, repo) {
  const rejected = events.filter((e) => e.type === 'escape-rejected');
  const charged = events.filter((e) => e.type === 'escape');
  return events
    .filter((e) => e.type === 'escape-candidate' && e.repo === repo && e.lines && !rejected.some((r) => sameEscape(r, e)))
    .map((e) => ({ ...e, reviewers: e.reviewers.filter((agent) => !charged.some((c) => c.agent === agent && sameEscape(c, e))) }))
    .filter(({ reviewers }) => reviewers.length);
}

/** GitHub numera juntos PRs y tickets, y esta ruta responde por los dos. El otro repo se busca en la misma cuenta. */
export function targetStates({ dir, exec = runCommand }) {
  const states = memoize((path) => {
    try { return exec('gh', ['api', path, '--jq', '.state'], dir).trim() === 'closed' ? 'closed' : 'open'; } catch { return 'unknown'; }
  });
  return ({ repo, number }) => states(`repos/{owner}/${repo}/issues/${number}`);
}

function reviewedPrs({ events, repo, pr, rescan, swept }) {
  const byPr = new Map();
  for (const e of events.filter((x) => (x.type === 'finding' || x.type === 'reviewed') && x.repo === repo && x.pr !== null)) {
    const key = String(e.pr);
    if (pr ? key !== String(pr) : !rescan && swept.has(`${repo}#${key}`)) continue;
    if (!byPr.has(key)) byPr.set(key, { findings: [], reviewed: [] });
    if (e.type === 'reviewed') byPr.get(key).reviewed.push(...e.agents);
    else byPr.get(key).findings.push(e);
  }
  return byPr;
}

/** Entrega cada PR al terminarlo: si se corta a medias, lo ya hecho quedó guardado y a la vista. */
export function* sweep({ dir, repo, pr, testPatterns = [], dryRun = false, rescan = false, exec = runCommand, events = readEvents(), write = append }) {
  const state = labelState(events, rescan);
  const byPr = reviewedPrs({ events, repo, pr, rescan, swept: state.swept });
  if (!byPr.size) return;
  const base = publishedMain({ exec, dir });
  const infoOf = pullRequests({ exec, dir });
  const originsOf = memoize((sha) => fixOrigins({ sha, testPatterns, exec, dir }));
  // Un merge trae lo que hicieron otros PRs: que toque la línea no dice que este la arreglara.
  const filesOf = memoize((oid) => {
    const { files = [], parents = [] } = JSON.parse(exec('gh', ['api', `repos/{owner}/{repo}/commits/${oid}`], dir));
    return parents.length > 1 ? [] : files;
  });
  for (const [number, { findings, reviewed }] of byPr) {
    try {
      const result = sweepPr({ repo, pr: number, info: infoOf(number), base, findings, reviewed, state, originsOf, filesOf, exec, dir, dryRun });
      write(...result.events);
      yield result.row;
    } catch (error) {
      yield { pr: number, status: `error (${String(error.stderr || error.message).trim().split('\n')[0]})` };
    }
  }
}
