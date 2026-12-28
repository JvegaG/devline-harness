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

/** The commit the reviewer read. Old findings did not save it: for them, the last one before the finding. */
function reviewedAt(commits, { sha, pr, ts }) {
  if (!sha) return commits.findLastIndex((c) => Date.parse(c.committedDate) <= Date.parse(ts));
  const at = commits.findIndex(({ oid }) => oid === sha);
  if (at < 0) fail(`PR #${pr} in this folder does not have the reviewed commit (${sha.slice(0, 8)}): it has not been pushed yet, or the folder belongs to another repo with the same name`);
  return at;
}

const ownerAndName = (address) => address.split('/').slice(-2).join('/');

/**
 * `gh` can look at a repo other than the folder's (`GH_REPO`, a fork): what counts is the PR that answered.
 * Returns what could not be checked, so it is shown next to the evidence.
 */
function checkSource({ id, address, repo }, folder, url) {
  const answered = hostedAddress(url.replace(/\/pull\/\d+.*$/, ''));
  const expected = address ?? folder;
  if (!expected || !answered || expected.startsWith('_local')) return `there is no telling whether this PR is the finding's: the folder of ${repo} has no remote with a server`;
  if (ownerAndName(answered) !== ownerAndName(expected)) fail(`finding ${id} is from ${expected} and GitHub answered with ${url}: check GH_REPO and \`gh repo set-default\``);
  if (!address) return `the finding does not record whose ${repo} is: check that this PR is the right one`;
  // An SSH alias (`github.com-work`) also gives another server name: warn, do not stop.
  return answered === expected ? null : `the server does not match the finding's (${expected})`;
}

export function showFinding({ finding, dir, folder = null, tolerance, exec = runCommand }) {
  const info = JSON.parse(exec('gh', ['pr', 'view', String(finding.pr), '--json', 'commits,url'], dir));
  const doubt = checkSource(finding, folder, info.url);
  const at = reviewedAt(info.commits, finding);
  const reviewed = info.commits[at];
  const later = info.commits.slice(at + 1);

  const out = [`${finding.id} · ${finding.severity} · ${finding.agent} · ${finding.repo}#${finding.pr}`, `PR queried: ${info.url}${doubt ? `  ⚠ ${doubt}` : ''}`, `${finding.file}:${finding.line} — ${finding.title}`, ''];
  const lines = finding.file && reviewed ? fileAt(exec, dir, finding.file, reviewed.oid) : null;
  out.push(`Code when it was reviewed (${reviewed?.oid.slice(0, 7) ?? '?'}):`, lines ? excerpt(lines, finding.line) : '  (the file did not exist or the finding has no file)', '');

  const fixes = finding.file ? relevantFixes(exec, dir, later, finding, tolerance) : [];
  if (!fixes.length) out.push('No later commit touched this file: the finding stayed as it was.');
  for (const fix of fixes) {
    out.push(`Later commit ${fix.oid.slice(0, 7)} "${fix.title}"${fix.near ? ' — touches the area of the finding' : ' — touches the file, far from the line'}:`, fix.patch, '');
  }
  return out.join('\n');
}
