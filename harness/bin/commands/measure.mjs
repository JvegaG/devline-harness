import { loadProfile } from '../profile.mjs';
import { requiredText } from '../lib/args.mjs';
import { overdueText } from '../lib/deferral.mjs';
import { POLICY, readEvents } from '../lib/ledger.mjs';
import { polishCandidates } from '../lib/runs.mjs';
import { computeStats, isBlockingEscape } from '../lib/stats.mjs';
import { sweep, targetStates, unansweredEscapes } from '../lib/sweep.mjs';

const pct = (value) => (value === null ? '—' : `${Math.round(value * 100)}%`);
const row = (cells) => `| ${cells.join(' | ')} |`;

function escapesCell(s) {
  const blocking = s.escapes.filter(isBlockingEscape).length;
  const low = s.escapes.length - blocking;
  return `${blocking}${low ? ` (+${low} low)` : ''}`;
}

const missingCell = (s) => (s.nextLevel ? `${s.nextLevel}: ${s.missing.join('; ')}` : 'top level');

const REVIEWER_COLUMNS = {
  Agent: (s) => s.agent,
  Model: (s) => `${s.model ?? '—'}${s.current ? ' ◂' : ''}`,
  Repo: (s) => s.repo,
  Lang: (s) => s.lang,
  Findings: (s) => (s.sameFamilyFindings ? `${s.findings} (${s.sameFamilyFindings} same family)` : s.findings),
  Addressed: (s) => pct(s.addressedShare),
  'Unaddressed, not judged': (s) => s.unjudged,
  'Judged by you': (s) => (s.humanLabeled ? `${s.valid} valid of ${s.humanLabeled}` : 0),
  Precision: (s) => (s.precision === null ? 'not measured' : pct(s.precision)),
  'Severe recall (lower bound)': (s) => (s.seededHigh ? `${s.foundHigh}/${s.seededHigh} (${pct(s.severeRecallLower)})` : '—'),
  Escapes: escapesCell,
  Level: (s) => s.level,
  'What is missing': missingCell,
};

const JUDGE_COLUMNS = {
  Judge: (s) => s.agent, Repo: (s) => s.repo, Lang: (s) => s.lang,
  'Agrees with you': (s) => `${pct(s.agreement)} of ${s.judgePairs.length}`, Level: (s) => s.level, 'What is missing': missingCell,
};

function table(columns, rows) {
  const names = Object.keys(columns);
  return [row(names), row(names.map(() => '---')), ...rows.map((s) => row(names.map((name) => columns[name](s))))].join('\n');
}

function polishText(events, repo) {
  const costs = events.filter((e) => e.type === 'cost' && e.harness === 'polish');
  const average = (valueOf) => Math.round(costs.reduce((sum, e) => sum + valueOf(e), 0) / costs.length);
  // `gptCalls` is how it was saved when there was only one more provider.
  const calls = ({ externalCalls, gptCalls = 0 }) => externalCalls ?? gptCalls;
  const candidates = polishCandidates(events, repo).slice(0, 10);
  return [
    ...(costs.length ? [`\n/polish: ${costs.length} run(s), ${costs.filter((e) => e.outcome === 'skip').length} without candidates (the base was good enough); on average ${average((e) => e.claudeTokens)} Claude tokens and ${average(calls)} calls to other providers per run.`] : []),
    ...(candidates.length ? [`\nModules that could use /polish (score < ${POLICY.polish.triggerBelow}):`] : []),
    ...candidates.map((c) => `- ${c.repo} ${c.module}: score ${c.score}${c.rater ? ` (from ${c.rater}; scores from different raters are not on the same scale)` : ''}, ${c.iterations} fixes in /forge, ${c.style} style findings`),
  ].join('\n');
}

const sortKey = (s) => [s.agent, s.lang, s.model, s.repo === '*' ? '' : s.repo].join('|');

function sweptText(r) {
  if (r.status.startsWith('error')) return `#${r.pr}: ${r.status}; nothing was written, the next sweep will try again.`;
  if (r.status !== 'merged') return r.status === 'open' ? `#${r.pr}: open, it will be checked once merged.` : null;
  const labelled = r.addressed.length + r.unaddressed.length;
  const planned = r.planned.map((c) => `  ${c.sha.slice(0, 8)} "${c.subject}" is the PR a failure of this one was deferred to: it is not proposed as an escape. If it also fixes something nobody saw, record it with devline trust escape.`);
  if (!labelled && !r.escapes.length && !planned.length) return null;
  return [`#${r.pr}: ${r.addressed.length} addressed, ${r.unaddressed.length} unaddressed (the owner's queue), ${r.deferred.length} deferred, ${r.escapes.length} candidate escape(s).`, ...planned].join('\n');
}

function escapesText(candidates) {
  if (!candidates.length) return null;
  // A fix often touches lines from several PRs: it is one question for the owner, not one per PR.
  const byFix = new Map();
  for (const c of candidates) byFix.set(c.sha, [...(byFix.get(c.sha) ?? []), c]);
  return [
    `⚠ ${byFix.size} fix(es) to confirm with the owner: did the failure come from those PRs and nobody saw it? They keep appearing until answered (yes: devline trust escape per PR and reviewer; no: devline trust escape --reject <sha> --repo <r> --pr <n,n>):`,
    ...[...byFix.values()].map((rows) => `  - ${rows[0].sha.slice(0, 8)} "${rows[0].subject}" corrects lines from ${rows.map((c) => `#${c.pr} (${c.lines}; ${c.reviewers.join(', ')})`).join(', ')}`),
  ].join('\n');
}

export const measureCommands = {
  report({ flags }) {
    const events = readEvents();
    const rows = computeStats(events).stats
      .filter((s) => (!flags.repo || s.repo === flags.repo || s.repo === '*') && (!flags.lang || s.lang === flags.lang))
      .sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    if (flags.json) return console.log(JSON.stringify({ rows }, null, 2));
    if (!rows.length) return console.log('Empty ledger: there are no measurements yet.');
    const judges = rows.filter((s) => s.role === 'judge');
    console.log(`Data window: ${POLICY.dataWindowDays} days. Repo "*" = all repos. "◂" = the model in use now.`);
    console.log(table(REVIEWER_COLUMNS, rows.filter((s) => s.role === 'reviewer')));
    console.log('\nAddressed = the code changed where the finding pointed; it does not prove the finding was right. Precision comes only from what you judged, weighted by group; without enough judgements on addressed and unaddressed findings, "not measured".');
    if (judges.length) console.log(`\n${table(JUDGE_COLUMNS, judges)}`);
    const polish = polishText(events, flags.repo);
    if (polish) console.log(polish);
  },

  sweep({ flags }) {
    requiredText(flags, 'dir');
    const { repo, testPatterns } = loadProfile(flags.dir);
    const fresh = [];
    let count = 0;
    for (const r of sweep({ dir: flags.dir, repo, testPatterns, pr: flags.pr, dryRun: Boolean(flags['dry-run']), rescan: Boolean(flags.rescan) })) {
      count++;
      fresh.push(...(r.escapes ?? []));
      const text = sweptText(r);
      if (text) console.log(text);
    }
    console.log(count ? `${repo}: ${count} PR(s) swept.` : `${repo}: there are no reviewed PRs waiting for a sweep.`);
    const closing = [
      escapesText([...unansweredEscapes(readEvents(), repo), ...(flags['dry-run'] ? fresh : [])]),
      overdueText(readEvents(), repo, targetStates({ dir: flags.dir })),
      flags['dry-run'] ? '(dry run: nothing was written to the ledger)' : null,
    ].filter(Boolean);
    if (closing.length) console.log(closing.join('\n'));
  },
};
