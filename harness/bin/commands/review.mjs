import { loadProfile } from '../profile.mjs';
import { csv, fail, numberOf, required, requiredText } from '../lib/args.mjs';
import { knownFailuresText, openFindings, openFindingsReason } from '../lib/deferral.mjs';
import { authorLinesByFamily, evaluateGate, hasStaleAuthors, independenceReason, parseNumstat, reviewPasses, reviewerPlan, verdictText, openCriteria } from '../lib/gate.mjs';
import { runCommand } from '../lib/exec.mjs';
import { POLICY, append, readEvents, samePr } from '../lib/ledger.mjs';
import { countPushes, isCommitHash, pendingPush, pushBudget, pushHistory, readPullRequest, reviewGap } from '../lib/pull-request.mjs';
import { availableProviders, externalProviders } from '../lib/provider-choice.mjs';
import { providerStatus } from '../lib/quota.mjs';
import { reviewRules, reviewRulesText } from '../lib/review-rules.mjs';
import { latestQuality } from '../lib/runs.mjs';
import { computeStats } from '../lib/stats.mjs';
import { FAMILIES, modelOf, reviewerOf } from '../lib/vocabulary.mjs';
import { changeContext, parseAuthorLines, sourceText } from './context.mjs';

function commitAuthorLines({ dir, by }) {
  required({ dir }, 'dir');
  const numstat = Object.fromEntries(String(by).split(';').filter(Boolean).map((pair) => {
    const [family, shas] = pair.split('=');
    if (!FAMILIES.includes(family)) fail(`unknown family "${family}": use ${FAMILIES.join(', ')} (Sonnet and Opus are claude)`);
    return [family, csv(shas).flatMap((sha) => parseNumstat(runCommand('git', ['show', '--numstat', '-z', '--format=', sha], dir)))];
  }));
  return authorLinesByFamily(numstat, loadProfile(dir).testPatterns ?? []);
}

function gapOf({ flags, size, passes }) {
  if (!flags.pr || !passes.length) return null;
  if (!size) return 'with --files there is no check of which commit was reviewed: use only --pr';
  return reviewGap({ dir: flags.dir, source: size.source, sha: passes.at(-1).sha });
}

/** With a PR the ledger rules: whoever asks for the verdict cannot credit the review to someone who did not do it. */
function gateInput(flags) {
  requiredText(flags, 'dir', 'lang', 'kind');
  const { profile, events, size, authorLines, files } = changeContext(flags);
  if (!size) required(flags, 'lines');
  if (!flags.pr) required(flags, 'reviewers');
  const passes = flags.pr ? reviewPasses(events, profile.repo, flags.pr) : [];
  const reviewers = flags.pr ? [...new Set(passes.flatMap((pass) => pass.agents))] : csv(flags.reviewers).map(reviewerOf);
  const models = new Map(passes.flatMap((pass) => [...pass.modelOf]));
  return {
    size,
    known: flags.pr ? knownFailuresText(events, profile.repo, flags.pr) : '',
    old: flags.pr ? preExistingText(events, profile.repo, flags.pr) : '',
    input: {
      profile, lang: flags.lang, kind: flags.kind, files, reviewers, authorLines, stats: computeStats(events).stats,
      reviewed: passes.length > 0,
      unmet: openCriteria(passes),
      staleAuthors: Boolean(flags.pr) && !flags['author-lines'] && hasStaleAuthors(events, profile.repo, flags.pr),
      securityReviewed: !flags.pr || Boolean(passes.at(-1)?.security),
      independence: independenceReason(passes, authorLines),
      openReason: flags.pr ? openFindingsReason(openFindings(events, profile.repo, flags.pr)) : null,
      reviewGap: gapOf({ flags, size, passes }),
      modelOfReviewer: (agent) => models.get(agent),
      lines: size?.lines ?? numberOf('--lines', flags.lines), countedFiles: size?.files ?? files.length,
    },
  };
}

function experimentalText(reviewer) {
  const provider = externalProviders().find(({ id, experimental }) => experimental && reviewer === `reviewer-${id}`);
  return provider ? `⚠ ${reviewer} is experimental: nobody has tried it here with a real account` : null;
}

/** Why there is no reviewer from another family, provider by provider, and what happens then. */
function missingText(plan) {
  const why = externalProviders().map((provider) => ({ provider, status: providerStatus(provider) }))
    .filter(({ status }) => !status.available)
    .map(({ provider, status }) => `${provider.name}: ${status.reason}`);
  const same = plan.sameFamily ? ' Claude will review what Claude wrote: Opus with a clean context, and record --same-family. The verdict will say so.' : '';
  return `${why.join('; ') || 'No other providers are configured'}. ${plan.sameFamily ? 'A reviewer from another family is missing.' : 'The second reviewer is missing.'}${same}`;
}

/** Failures that were there before the PR: they do not count against it, but the owner should not find out from someone else. */
function preExistingText(events, repo, pr) {
  const rows = new Map(events.filter((e) => e.type === 'pre-existing' && samePr(e, repo, pr) && e.severity !== 'low').map((e) => [`${e.file} ${e.title}`, e]));
  if (!rows.size) return '';
  return ['Already there before this PR, so they do not count against it:', ...[...rows.values()].map((e) => `- ${e.severity} ${e.file}:${e.line} ${e.title}`)].join('\n');
}

export const reviewCommands = {
  authors({ flags }) {
    requiredText(flags, 'repo', 'pr');
    if (!flags.lines && !flags.by) fail('usage: authors --repo R --pr N (--by "gpt=<sha,…>;claude=<sha,…>" --dir D | --lines gpt=N,claude=N)');
    const lines = flags.by ? commitAuthorLines(flags) : parseAuthorLines(flags.lines);
    append({ type: 'authors', repo: flags.repo, pr: String(flags.pr), run: flags.run ?? null, lines });
    console.log(`authorship recorded: ${Object.entries(lines).map(([k, v]) => `${k}=${v}`).join(', ')} lines`);
  },

  reviewers({ flags }) {
    const { profile, events, size, authorLines, files } = changeContext(flags);
    const plan = reviewerPlan({ profile, files, authorLines, external: availableProviders().map(({ id }) => id) });
    const why = plan.reasons.length ? `second reviewer because of: ${plan.reasons.join(', ')}` : 'one reviewer is enough (no sensitive paths or mixed authors)';
    console.log([
      plan.reviewers.join(','),
      `${why}${plan.author ? '' : authorLines ? '' : '; unknown authorship: record it with trust.mjs authors before reviewing'}`,
      ...plan.reviewers.map(experimentalText),
      plan.incomplete ? missingText(plan) : null,
      size ? sourceText(size.source) : null,
      flags.pr ? knownFailuresText(events, profile.repo, flags.pr) : null,
    ].filter(Boolean).join('\n'));
  },

  /** For a review that gave no recordable report; the normal way is `record`, which also saves the security part. */
  reviewed({ flags }) {
    requiredText(flags, 'repo', 'pr', 'agents', 'sha');
    if (!isCommitHash(flags.sha)) fail('--sha must be the full hash of the reviewed commit (git rev-parse <branch>)');
    append({ type: 'reviewed', repo: flags.repo, pr: String(flags.pr), agents: csv(flags.agents).map(reviewerOf), model: flags.model === undefined ? null : modelOf(flags.model),
      sha: flags.sha, sameFamily: Boolean(flags['same-family']), security: false });
    console.log('reviewers recorded, without the security part: the verdict will say so');
  },

  quality({ flags }) {
    requiredText(flags, 'repo');
    if (flags.get) {
      const q = latestQuality(readEvents(), flags.repo, flags.module === true ? undefined : flags.module);
      return console.log(q ? JSON.stringify(q) : 'no score');
    }
    requiredText(flags, 'module', 'score', 'rater');
    const score = numberOf('--score', flags.score);
    append({ type: 'quality', repo: flags.repo, pr: flags.pr ?? null, module: flags.module, score, rater: flags.rater, deductions: flags.deductions ?? null });
    console.log(score < POLICY.polish.triggerBelow ? `score ${score} (${flags.rater}) < ${POLICY.polish.triggerBelow}: recommend /polish <branch> ${flags.module}` : 'score recorded');
  },

  /** The repo's own review rules, always from its main branch. */
  'review-rules'({ flags }) {
    requiredText(flags, 'dir');
    console.log(reviewRulesText(reviewRules({ dir: flags.dir, exec: runCommand, fallback: loadProfile(flags.dir).ticket.branchFrom })));
  },

  verdict({ flags }) {
    const { input, size, known, old } = gateInput(flags);
    const result = evaluateGate(input);
    if (flags.json) return console.log(JSON.stringify({ ...result, knownFailures: known ? known.split('\n') : [] }, null, 2));
    console.log(verdictText(result, { pr: flags.pr, kind: flags.kind }));
    if (old) console.log(old);
    if (known) console.log(known);
    if (size) console.log(`Size: ${size.lines} real lines in ${size.files} files (raw: ${size.rawLines} in ${size.rawFiles}; tests, lockfiles, generated code, data and docs do not count).\n${sourceText(size.source)}`);
  },

  pushes({ flags }) {
    requiredText(flags, 'dir', 'pr');
    const source = readPullRequest({ dir: flags.dir, pr: flags.pr });
    const history = pushHistory({ dir: flags.dir, source });
    const budget = pushBudget({ ...countPushes(history), pending: pendingPush({ dir: flags.dir, source }), source, max: POLICY.push.maxPerPr });
    console.log(`#${flags.pr}: ${budget.text}`);
    if (source.diverged) console.log(sourceText(source));
    if (budget.exhausted) process.exitCode = 3;
  },
};
