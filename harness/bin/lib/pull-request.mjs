import { parseNumstat } from './gate.mjs';
import { linesOf, runCommand } from './exec.mjs';

const PUSHES = new Set(['push', 'force_push', 'branch_creation']);
const FIELDS = ['number', 'headRefName', 'headRefOid', 'baseRefName', 'baseRefOid', 'headRepository', 'headRepositoryOwner', 'isCrossRepository', 'changedFiles', 'createdAt'];

/** Only the full hash: `HEAD`, a branch or a short hash can end up pointing to another commit. */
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
 * Between the first push and the last one, the PR on GitHub falls behind on purpose: the local branch rules.
 * It only counts if it contains the commit GitHub declares as head; `origin/*` references are not
 * proof, because they can be days out of date.
 */
export function readPullRequest({ dir, pr, exec = runCommand }) {
  const info = JSON.parse(exec('gh', ['pr', 'view', String(pr), '--json', FIELDS.join(',')], dir));
  const git = gitIn({ dir, exec });
  const branch = `refs/heads/${info.headRefName}`;
  // The branch of a fork can have the same name as one here without being the same.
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

/** Files of the PR: locally, from the diff against the base; otherwise, GitHub's (`gh pr view` only gives the first 100). */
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
  if (rows.length < source.changedFiles) throw new Error(`GitHub only gives ${rows.length} of ${source.changedFiles} files: fetch the branch to measure it locally`);
  return rows.map((row) => JSON.parse(row));
}

/**
 * What already belongs to the base, according to GitHub and not to `origin/*`. A local commit of the base that was not pushed
 * would travel inside this PR, so it counts as its own; except in a stack, where it belongs to the PR below.
 */
function baseCommits({ dir, source, exec }) {
  const { baseRefName: base, baseRefOid } = source;
  const git = gitIn({ dir, exec });
  const tip = publishedTip({ dir, base, exec }) ?? baseRefOid;
  if (!git.exists(tip)) throw new Error(`the latest ${base} is missing locally: git fetch origin ${base}`);
  const local = `refs/heads/${base}`;
  const stacked = git.exists(local) && git.contains(local, tip) && hasOpenPullRequest({ dir, branch: base, exec });
  return stacked ? [tip, local] : [tip];
}

function publishedTip({ dir, base, exec }) {
  try {
    return exec('gh', ['api', `repos/{owner}/{repo}/git/ref/heads/${base}`, '--jq', '.object.sha'], dir).trim();
  } catch (error) {
    // The lower branch of a stack is deleted when merged: what remains is the commit the PR remembers.
    if (String(error.stderr || error.message).includes('404')) return null;
    throw error;
  }
}

function hasOpenPullRequest({ dir, branch, exec }) {
  return JSON.parse(exec('gh', ['pr', 'list', '--head', branch, '--state', 'open', '--json', 'number'], dir)).length > 0;
}

/** Why the last review does not cover what is going to be merged, or null if it does. */
export function reviewGap({ dir, source, sha, exec = runCommand }) {
  if (source.diverged) return `the local branch ${source.headRefName} does not contain what is published on GitHub: merge that into it and measure again`;
  if (!isCommitHash(sha)) return 'the last review did not record which commit it read (devline trust record --sha)';
  const git = gitIn({ dir, exec });
  if (!git.exists(source.head)) return `the commit of the PR is missing locally: git fetch origin pull/<n>/head`;
  if (!git.contains(source.head, sha)) return 'the last review read a commit that is no longer in the branch: run /land again';

  const base = baseCommits({ dir, source, exec });
  const pending = ownCommits(git, { head: source.head, since: sha, base }) + handResolved(git, { head: source.head, since: sha, base });
  return pending ? `${pending} commit(s) after the last review: the pass over the fixes is missing` : null;
}

const rangeOf = ({ head, since, base }) => [head, `^${since}`, ...base.map((commit) => `^${commit}`)];
const ownCommits = (git, range) => Number(git.run('rev-list', '--count', '--no-merges', ...rangeOf(range)));
const mergesIn = (git, range) => linesOf(git.run('rev-list', '--merges', ...rangeOf(range)));
const handResolved = (git, range) => mergesIn(git, range).filter((merge) => resolvedByHand(git, merge)).length;

// Compares the merge with the one git would have made alone: that also shows a conflict resolved by keeping one side.
function resolvedByHand(git, merge) {
  if (!git.run('show', '--format=', '--remerge-diff', merge).trim()) return false;
  // After a squash, the base brings a tree the branch already contained: keeping its own side loses nothing.
  const tree = (commit) => git.run('rev-parse', `${commit}^{tree}`).trim();
  const keptOwn = tree(merge) === tree(`${merge}^1`);
  return !(keptOwn && linesOf(git.run('log', '--format=%T', `${merge}^1`)).includes(tree(`${merge}^2`)));
}

export function branchActivity({ dir, source, exec = runCommand }) {
  const { headRepository, headRepositoryOwner, headRefName } = source;
  if (!headRepository || !headRepositoryOwner) throw new Error('the repo of the branch no longer exists: pushes cannot be counted');
  const ref = encodeURIComponent(`refs/heads/${headRefName}`);
  const path = `repos/${headRepositoryOwner.login}/${headRepository.name}/activity?per_page=100&ref=${ref}`;
  const rows = exec('gh', ['api', '--paginate', path, '--jq', '.[] | "\\(.activity_type) \\(.timestamp) \\(.before) \\(.after)"'], dir);
  return linesOf(rows).map((row) => { const [type, at, before, after] = row.split(' '); return { type, at, before, after }; });
}

// Does anything change outside the conflicting hunks? What follows right after the end of a conflict is its solution.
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

// What a merge changes without a conflict was not resolved: someone used the merge to change it.
function smugglesChanges(git, merge) {
  const files = git.run('show', '--format=', '--remerge-diff', '-U1000000', merge).split(/^(?=diff --git )/m).filter((text) => text.trim());
  return files.some(changesOutsideConflicts);
}

/**
 * Are there only merges of the base between those two commits? That is what a branch needs to stay mergeable when
 * another PR goes in first. A conflict resolved by hand is fine too: `reviewGap` watches that, not the push limit.
 */
function onlyBringsBase(git, { from, to, base }) {
  // It also fails if one of them is not here: without seeing it, the push counts.
  if (!git.contains(to, from)) return false;
  const range = { head: to, since: from, base };
  const merges = mergesIn(git, range);
  return ownCommits(git, range) === 0 && merges.length > 0 && !merges.some((merge) => smugglesChanges(git, merge));
}

/** The pushes of the branch since the PR was opened, and which ones only brought the base. */
export function pushHistory({ dir, source, exec = runCommand }) {
  const git = gitIn({ dir, exec });
  const later = branchActivity({ dir, source, exec }).filter(({ type, at }) => PUSHES.has(type) && Date.parse(at) >= Date.parse(source.createdAt));
  const base = later.length ? baseCommits({ dir, source, exec }) : [];
  return later.map((push) => ({ ...push, onlyBase: onlyBringsBase(git, { from: push.before, to: push.after, base }) }));
}

/** What a push would upload now: nothing, only the base, or its own changes. */
export function pendingPush({ dir, source, exec = runCommand }) {
  if (!source.local) return 'unknown';
  if (!source.ahead) return 'none';
  const base = baseCommits({ dir, source, exec });
  return onlyBringsBase(gitIn({ dir, exec }), { from: source.headRefOid, to: source.head, base }) ? 'base' : 'changes';
}

/**
 * The one that opens the PR is the first: what was pushed before did not start its CI. A push in the same second
 * as the opening counts, because allowing one too many is worse than asking for a permission that was not needed.
 */
export function countPushes(history) {
  const basePushes = history.filter(({ onlyBase }) => onlyBase).length;
  return { pushes: 1 + history.length - basePushes, basePushes };
}

export function pushBudget({ pushes, basePushes = 0, pending, source, max }) {
  const state = {
    none: 'everything local is already published',
    base: `${source.ahead} local commit(s) not pushed that only bring ${source.baseRefName}`,
    changes: `${source.ahead} local commit(s) not pushed`,
    unknown: 'no up-to-date local branch to know what is left to push',
  }[pending];
  const extra = basePushes ? ` (and ${basePushes} that only brought the base, which do not count)` : '';
  const head = `push ${pushes} of ${max}${extra} · ${state}`;
  if (pending === 'base') return { exhausted: false, text: `${head}. It does not use up a push: do it only if this is the next PR to be merged and it needs it.` };
  if (pushes >= max) return { exhausted: true, text: `${head}. Limit reached: ask the owner before another push with changes, and say why.` };
  if (pushes === max - 1) return { exhausted: false, text: `${head}. One left: only when the PR is ready to merge.` };
  return { exhausted: false, text: `${head}. ${max - pushes} left.` };
}
