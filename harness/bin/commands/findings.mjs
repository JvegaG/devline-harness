import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { csv, fail, numberOf, oneOf, required, requiredText } from '../lib/args.mjs';
import { deferralStatus, deferrals, findingsById, fixedInOwnPr, inheritedBy, parseTarget, rejectedFindings } from '../lib/deferral.mjs';
import { POLICY, append, readEvents, samePr, stableFraction, withLedger } from '../lib/ledger.mjs';
import { isCommitHash } from '../lib/pull-request.mjs';
import { diffAgainst } from '../lib/added-lines.mjs';
import { runCommand } from '../lib/exec.mjs';
import { reportProblems, withCurrentAreas } from '../lib/review-report.mjs';
import { repoIdentity } from '../lib/repo-identity.mjs';
import { finalScore } from '../lib/rubric-score.mjs';
import { showFinding } from '../lib/show.mjs';
import { JUDGES, STYLE, modelOf, reviewerOf, severityOf } from '../lib/vocabulary.mjs';

const newId = () => randomUUID().slice(0, 8);

function requireFindings(ids, usage) {
  if (!ids.length) fail(`usage: ${usage}`);
  const known = findingsById(readEvents());
  const missing = ids.filter((id) => !known.has(id));
  if (missing.length) fail(`finding ${missing.join(', ')} does not exist`);
}

/** What is already known about each finding: what the owner decided, what the sweep saw and which PR it was deferred to. */
function triage(events) {
  return {
    decided: new Set(events.filter((e) => (e.type === 'label' && e.by === 'human') || e.type === 'dismiss').map((e) => e.id)),
    auto: new Map(events.filter((e) => e.type === 'autolabel').map((e) => [e.id, e.result])),
    deferred: deferrals(events),
  };
}

function pendingQueue(events, repo) {
  const { decided, auto, deferred } = triage(events);
  const rank = (e) => {
    if (deferred.has(e.id)) return [2, deferralStatus(deferred.get(e.id))];
    const result = auto.get(e.id);
    if (result === 'unaddressed') return [0, 'unaddressed'];
    if (result === 'addressed') return stableFraction(e.id) < POLICY.autoLabel.sampleRate ? [1, 'sample'] : [3, 'auto ✓'];
    return [2, 'not swept'];
  };
  return events
    .filter((e) => e.type === 'finding' && !decided.has(e.id) && (!repo || e.repo === repo))
    .map((e) => ({ e, rank: rank(e) }))
    .sort((a, b) => a.rank[0] - b.rank[0]);
}

/** The full commit a prefix refers to; if it fits two, answering for one would close the other. */
function candidateSha({ repo, pr, sha }) {
  const matches = [...new Set(readEvents().filter((e) => e.type === 'escape-candidate' && samePr(e, repo, pr) && e.sha.startsWith(sha)).map((e) => e.sha))];
  if (matches.length > 1) fail(`${sha} matches ${matches.length} commits of ${repo}#${pr}: write it in full (${matches.join(', ')})`);
  return matches[0] ?? sha;
}

function readReport(path) {
  let report;
  try { report = withCurrentAreas(JSON.parse(readFileSync(path, 'utf8'))); } catch (error) { fail(`cannot read the report ${path}: ${error.message}`); }
  const problems = reportProblems(report);
  if (problems.length) fail(`incomplete report, nothing is recorded:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  return report;
}

/** What the reviewer says about earlier findings: closes the fixed ones and reopens those that were not. */
function previousEvents(previous, events, { repo, pr, sha }) {
  const known = findingsById(events);
  const inherited = new Map(inheritedBy(events, repo, pr).map((d) => [d.finding.id, d]));
  const fixed = fixedInOwnPr(events);
  const foreign = previous.filter(({ id }) => !known.has(id) || !(samePr(known.get(id), repo, pr) || inherited.has(id) || fixed.has(id)));
  if (foreign.length) fail(`previous names findings that are neither from this PR nor deferred to it: ${foreign.map((p) => p.id).join(', ')}`);
  const untouched = previous.filter(({ id, fixed: isFixed }) => isFixed && samePr(known.get(id), repo, pr) && known.get(id).sha === sha);
  if (untouched.length) fail(`previous says something is fixed that was found in this same commit: ${untouched.map((p) => p.id).join(', ')}`);
  return previous.flatMap(({ id, fixed: isFixed }) => {
    if (isFixed) return [{ type: 'resolve', id, by: `${repo}#${pr}` }];
    return fixed.has(id) || inherited.get(id)?.resolvedBy ? [{ type: 'reopen', id }] : [];
  });
}

const criteria = ({ ticketCoverage = [] }, met) => ticketCoverage.filter((row) => row.met === met).map((row) => String(row.criterion ?? 'unnamed'));

/** Git says whose line it is, not the reviewer: a failure of this PR told as old would not be fixed by anyone. */
function checkPreExisting(rows, { dir, base, sha }) {
  if (!rows.length) return;
  requiredText({ dir, base }, 'dir', 'base');
  const { added } = diffAgainst({ dir, base, head: sha, exec: runCommand, paths: [...new Set(rows.map(({ file }) => `:(top,literal)${file}`))] });
  const own = rows.filter(({ file, line }) => added.some((row) => row.file === file && row.line === line));
  if (own.length) fail(`preExisting has lines this PR wrote, they go in findings: ${own.map(({ file, line }) => `${file}:${line}`).join(', ')}`);
}

/** Checks and saves the whole report. It runs inside the lock: two records at once do not duplicate the review. */
function saveReport({ report, base, lang }) {
  const events = readEvents();
  if (events.some((e) => e.type === 'reviewed' && samePr(e, base.repo, base.pr) && e.sha === base.sha && e.model === base.model && e.agents.includes(base.agent) && e.security)) {
    fail(`${base.model} already has a recorded review of ${base.repo}#${base.pr} at ${base.sha.slice(0, 8)}`);
  }

  const findings = report.findings.map((f) => ({
    type: 'finding', id: newId(), ...base, lang, severity: f.severity, file: f.file, line: f.line, title: f.title,
    category: f.category ?? null, area: f.area ?? null, witness: Boolean(f.witness),
  }));
  const old = (report.preExisting ?? []).map((f) => ({ type: 'pre-existing', repo: base.repo, pr: base.pr, sha: base.sha, agent: base.agent, severity: f.severity, file: f.file, line: f.line, title: f.title }));
  const quality = report.quality.map((q) => ({ type: 'quality', repo: base.repo, pr: base.pr, module: q.module, score: finalScore(q), rater: base.agent, deductions: q.deductions ?? null }));
  const previous = previousEvents(report.previous ?? [], events, base);
  const { agent, ...review } = base;
  append(...findings, ...old, ...previous, ...quality, { type: 'reviewed', ...review, lang, agents: [agent], security: true, unmet: criteria(report, false), met: criteria(report, true) });
  return { findings, old, quality };
}

/** Where the finding's repo lives: two can have the same name. If it is recorded from another folder, it is unknown and not made up. */
function addressOf(repo, dir = process.cwd()) {
  const identity = repoIdentity(dir);
  return identity.repo === repo ? identity.address : null;
}

function requireSameRepo(finding, dir) {
  const { repo, address } = repoIdentity(dir);
  const same = finding.address ? address === finding.address : repo === finding.repo;
  if (!same) fail(`the finding is from ${finding.address ?? finding.repo} and this folder is from another repo: show ${finding.id} --dir <folder of ${finding.repo}>`);
  return address;
}

export const findingCommands = {
  /** Records the reviewer's report in one go: findings, scores, security and what happened to the earlier ones. */
  record({ flags }) {
    requiredText(flags, 'report', 'agent', 'repo', 'pr', 'lang', 'model', 'sha');
    const base = { agent: reviewerOf(flags.agent), repo: flags.repo, pr: flags.pr, sha: flags.sha, model: modelOf(flags.model), sameFamily: Boolean(flags['same-family']), address: addressOf(flags.repo, flags.dir) };
    if (!isCommitHash(base.sha)) fail('--sha must be the full hash of the reviewed commit (git rev-parse <branch>)');
    const report = readReport(flags.report);
    checkPreExisting(report.preExisting ?? [], { dir: flags.dir, base: flags.base, sha: base.sha });
    const { findings, old, quality } = withLedger(() => saveReport({ report, base, lang: flags.lang }));

    for (const f of findings) console.log(`${f.id}  ${f.severity.padEnd(6)} ${f.category === 'security' ? '[security] ' : ''}${f.file}:${f.line}  ${f.title}${f.severity === 'high' && !f.witness ? '  ← write its witness' : ''}`);
    for (const f of old) console.log(`already there  ${f.severity.padEnd(6)} ${f.file}:${f.line}  ${f.title}`);
    const style = report.findings.filter(({ category }) => category === STYLE).length;
    if (style) console.log(`${style} of them are only style: tell the owner, do not fix them on their own unless the owner asks, and do not ask for another review because of them.`);
    const badPaths = report.failurePaths.filter((row) => row.ok === false).length;
    const looseTests = report.tests.filter((row) => row.bites === false).length;
    console.log(`${findings.length} finding(s), ${report.security.filter((row) => row.applies !== false).length} security area(s) that apply, ${badPaths} failure path(s) handled badly, ${looseTests} criteria without a test that fails.`);
    if (!report.ticketCoverage.length) console.log('⚠ The report does not check any acceptance criterion: say so in the verdict.');
    const low = quality.filter((q) => q.score < POLICY.polish.triggerBelow);
    if (low.length) console.log(`Score < ${POLICY.polish.triggerBelow}: recommend /polish for ${low.map((q) => `${q.module} (${q.score})`).join(', ')}.`);
  },

  finding({ flags }) {
    requiredText(flags, 'agent', 'repo', 'lang', 'severity', 'title');
    const id = newId();
    append({ type: 'finding', id, agent: reviewerOf(flags.agent), repo: flags.repo, lang: flags.lang, pr: flags.pr ?? null,
      model: flags.model === undefined ? null : modelOf(flags.model), sha: flags.sha ?? null,
      severity: severityOf(flags.severity), file: flags.file ?? null, line: flags.line ? numberOf('--line', flags.line) : null,
      title: flags.title, category: flags.category ?? null, witness: Boolean(flags.witness), sameFamily: Boolean(flags['same-family']), address: addressOf(flags.repo, flags.dir) });
    console.log(id);
  },

  label({ positional }) {
    const [id, label] = positional;
    if (!id || !['valid', 'false', 'style'].includes(label)) fail('usage: label <id> valid|false|style');
    requireFindings([id]);
    append({ type: 'label', id, label, by: 'human' });
    console.log(`${id} → ${label}`);
  },

  pending({ flags }) {
    const queue = pendingQueue(readEvents(), flags.repo);
    const shown = flags.all ? queue : queue.filter(({ rank }) => rank[0] < 3);
    if (!shown.length) return console.log('No findings waiting for a label.');
    const limit = flags.limit ? numberOf('--limit', flags.limit) : shown.length;
    for (const { e, rank } of shown.slice(0, limit)) {
      console.log(`${e.id}  [${rank[1]}] ${e.severity.padEnd(6)} ${e.agent.padEnd(16)} ${e.repo}#${e.pr ?? '-'}  ${e.file ?? ''}${e.line ? ':' + e.line : ''}  ${e.title}`);
    }
    if (shown.length > limit) console.log(`… and ${shown.length - limit} more.`);
  },

  show({ positional, flags }) {
    const finding = findingsById(readEvents()).get(positional[0]);
    if (!finding) fail('usage: show <id> [--dir <repo>] (an existing finding)');
    const dir = flags.dir ?? process.cwd();
    const folder = requireSameRepo(finding, dir);
    console.log(showFinding({ finding, dir, folder, tolerance: POLICY.autoLabel.lineTolerance }));
  },

  dismiss({ positional, flags }) {
    const events = readEvents();
    const { decided, auto, deferred } = triage(events);
    const before = flags.before ? Date.parse(flags.before) : null;
    if (Number.isNaN(before)) fail(`--before must be a date (got "${flags.before}")`);
    const ids = positional.length ? positional : events
      .filter((e) => e.type === 'finding' && !decided.has(e.id) && !deferred.has(e.id) && before !== null && Date.parse(e.ts) < before)
      .filter((e) => !flags.unaddressed || auto.get(e.id) === 'unaddressed')
      .map((e) => e.id);
    requireFindings(ids, 'dismiss <id…> | dismiss --before <date> [--unaddressed]');
    append(...ids.map((id) => ({ type: 'dismiss', id, reason: flags.reason ?? 'dismissed by the owner without a label' })));
    console.log(`${ids.length} finding(s) dismissed: they do not count and do not return to the queue.`);
  },

  defer({ positional, flags }) {
    requiredText(flags, 'to', 'reason');
    if (!parseTarget(flags.to)) fail('--to is the GitHub PR that fixes it (218, or repo#218 if it is in another repo), or the ticket while there is no PR');
    requireFindings(positional, 'defer <id…> --to <PR|ticket> --reason "<why not here>"');
    const events = readEvents();
    const known = findingsById(events);
    const toItself = positional.filter((id) => { const to = parseTarget(flags.to, known.get(id).repo); return samePr(known.get(id), to.repo, to.number); });
    if (toItself.length) fail(`${toItself.join(', ')} is from that same PR: fix it here or defer it to another one`);
    const falses = rejectedFindings(events);
    const rejected = positional.filter((id) => falses.has(id));
    if (rejected.length) fail(`the owner called it false or dismissed it, there is nothing to defer: ${rejected.join(', ')}`);
    append(...positional.map((id) => ({ type: 'defer', id, to: flags.to, reason: flags.reason })));
    console.log(`${positional.length} finding(s) deferred to #${flags.to}.`);
  },

  resolve({ positional, flags }) {
    requiredText(flags, 'pr');
    if (!parseTarget(flags.pr)) fail('--pr is the GitHub PR that fixes it (218 in the repo it was deferred to, or repo#218)');
    requireFindings(positional, 'resolve <id…> --pr <PR that fixes it>');
    const events = readEvents();
    const deferred = deferrals(events);
    const known = findingsById(events);
    const isOwn = (id) => { const by = parseTarget(flags.pr, known.get(id).repo); return samePr(known.get(id), by.repo, by.number); };
    const own = positional.filter(isOwn);
    if (own.length) fail(`${own.join(', ')} is from that same PR: whoever reads the fix closes it (record, with "previous" in the report)`);
    const loose = positional.filter((id) => !deferred.has(id));
    if (loose.length) fail(`not deferred: ${loose.join(', ')}`);
    append(...positional.map((id) => ({ type: 'resolve', id, by: String(flags.pr) })));
    console.log(`${positional.length} finding(s) are now fixed in #${flags.pr}.`);
  },

  escape({ flags }) {
    if (flags.reject !== undefined) {
      requiredText(flags, 'reject', 'repo', 'pr');
      const rejected = csv(flags.pr).map((pr) => ({ type: 'escape-rejected', repo: flags.repo, pr, sha: candidateSha({ repo: flags.repo, pr, sha: flags.reject }), reason: typeof flags.reason === 'string' ? flags.reason : null }));
      append(...rejected);
      return console.log(`${flags.reject.slice(0, 8)} is not an escape of ${flags.repo}#${flags.pr}: it will not be proposed again.`);
    }
    requiredText(flags, 'agent', 'repo', 'lang', 'severity', 'desc');
    append({ type: 'escape', agent: reviewerOf(flags.agent), repo: flags.repo, lang: flags.lang, pr: flags.pr ?? null,
      severity: severityOf(flags.severity), desc: flags.desc, sha: flags.sha && flags.pr ? candidateSha(flags) : flags.sha ?? null, category: flags.category ?? null });
    console.log('escape recorded');
  },

  seed({ flags }) {
    requiredText(flags, 'agent', 'repo', 'lang');
    required(flags, 'seeded', 'found', 'seeded-high', 'found-high');
    const count = (key) => numberOf(`--${key}`, flags[key]);
    if (count('found') > count('seeded') || count('found-high') > count('seeded-high')) fail('you cannot find more bugs than were seeded');
    append({ type: 'seed', agent: reviewerOf(flags.agent), repo: flags.repo, lang: flags.lang, run: flags.run ?? null,
      model: flags.model === undefined ? null : modelOf(flags.model), seeded: count('seeded'), found: count('found'), seededHigh: count('seeded-high'), foundHigh: count('found-high') });
    console.log('seed recorded');
  },

  pref({ flags }) {
    requiredText(flags, 'repo', 'lang', 'item', 'rater', 'choice');
    oneOf('--rater', flags.rater, ['human', ...JUDGES]);
    append({ type: 'pref', repo: flags.repo, lang: flags.lang, item: flags.item, rater: flags.rater, choice: oneOf('--choice', flags.choice, ['cand', 'base', 'tie']) });
    console.log('preference recorded');
  },
};
