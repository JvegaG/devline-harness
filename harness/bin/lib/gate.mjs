import { matchesGlob } from './glob.mjs';
import { POLICY, samePr } from './ledger.mjs';
import { levelOf } from './stats.mjs';
import { JUDGES, MAIN_JUDGE, familyOf } from './vocabulary.mjs';

export function sensitiveFiles(files, extraGlobs = []) {
  const include = [...POLICY.alwaysHuman, ...extraGlobs];
  const except = POLICY.alwaysHumanExcept ?? [];
  return files.filter((file) => include.some((glob) => matchesGlob(glob, file)) && !except.some((glob) => matchesGlob(glob, file)));
}

export function measureSize(files) {
  const exclude = POLICY.sizeExclude ?? [];
  const counted = files.filter((f) => !exclude.some((glob) => matchesGlob(glob, f.path)));
  const lines = (list) => list.reduce((sum, f) => sum + f.additions + f.deletions, 0);
  return { lines: lines(counted), files: counted.length, rawLines: lines(files), rawFiles: files.length };
}

const total = (byFamily) => Object.values(byFamily).reduce((sum, lines) => sum + lines, 0);
const mapValues = (object, compute) => Object.fromEntries(Object.entries(object).map(([key, value]) => [key, compute(value)]));

/** A PR with only docs, data or tests has no production code, but it has an author: then all its lines count. */
export function authorLinesByFamily(numstatByFamily, testPatterns = []) {
  const tests = testPatterns.map((p) => new RegExp(p));
  const production = mapValues(numstatByFamily, (files) => measureSize(files.filter((f) => !tests.some((re) => re.test(f.path)))).lines);
  return total(production) ? production : mapValues(numstatByFamily, (files) => measureSize(files).rawLines);
}

export function recordedAuthorLines(events, repo, pr) {
  return events.filter((e) => e.type === 'authors' && samePr(e, repo, pr)).at(-1)?.lines ?? null;
}

/** After a second pass there are fixes that the authorship recorded earlier cannot include. */
export function hasStaleAuthors(events, repo, pr) {
  const own = events.filter((e) => ['authors', 'reviewed'].includes(e.type) && samePr(e, repo, pr));
  const last = own.findLast((e) => e.type === 'reviewed' && e.sha);
  const before = own.findLastIndex((e) => e.type === 'reviewed' && e.sha && e.sha !== last.sha);
  return before >= 0 && own.findLastIndex((e) => e.type === 'authors') < before;
}

// Output of `git diff --numstat -z`: without -z, a rename and a name with "=>" or quotes look the same.
export function parseNumstat(text) {
  const fields = text.replace(/^\n/, '').split('\0');
  const files = [];
  const count = (value) => (value === '-' ? 0 : Number(value));
  for (let i = 0; i < fields.length; i++) {
    const [additions, deletions, ...path] = fields[i].split('\t');
    if (deletions === undefined) continue;
    const renamed = path.join('\t') === '';
    const size = { additions: count(additions), deletions: count(deletions) };
    files.push(renamed ? { path: fields[i + 2], from: fields[i + 1], ...size } : { path: path.join('\t'), ...size });
    if (renamed) i += 2;
  }
  return files;
}

function requiredLevelFor(kind) {
  return Object.entries(POLICY.levels).find(([, rule]) => rule.kinds.includes(kind))?.[0] ?? null;
}

export function writingFamilies(authorLines) {
  const all = total(authorLines ?? {});
  if (!all) return null;
  return Object.entries(authorLines)
    .filter(([, lines]) => lines / all >= POLICY.mixedAuthorShare)
    .map(([family]) => family);
}

/** If someone delivered the full report, only they count: whoever did not deliver it adds neither independence nor level. */
function summarizePass(sha, reviews) {
  const complete = reviews.filter((e) => e.security);
  const counted = complete.length ? complete : reviews;
  return {
    sha,
    agents: [...new Set(counted.flatMap((e) => e.agents))],
    models: [...new Set(counted.map((e) => e.model).filter(Boolean))],
    modelOf: new Map(counted.filter((e) => e.model).flatMap((e) => e.agents.map((agent) => [agent, e.model]))),
    security: complete.length > 0,
    unmet: counted.flatMap((e) => e.unmet ?? []),
    met: counted.flatMap((e) => e.met ?? []),
    declaredSameFamily: counted.every((e) => e.sameFamily),
  };
}

/** Who reviewed each commit: with two reviewers, or if one repeats, several records form a single pass. */
export function reviewPasses(events, repo, pr) {
  const passes = [];
  for (const e of events.filter((x) => x.type === 'reviewed' && samePr(x, repo, pr))) {
    if (passes.at(-1)?.sha !== e.sha || !e.sha) passes.push({ sha: e.sha, reviews: [] });
    passes.at(-1).reviews.push(e);
  }
  return passes.map(({ sha, reviews }) => summarizePass(sha, reviews));
}

function withoutOutsider(pass, families) {
  return pass.declaredSameFamily || families.some((family) => pass.agents.every((agent) => familyOf(agent) === family));
}

/** Claude reviewing Claude is accepted when there is no other provider, but the owner has to know it before merging. */
export function independenceReason(passes, authorLines) {
  if (!passes.length) return null;
  const main = writingFamilies(authorLines) ?? [];
  // A fix is usually a few lines: in later passes, anyone who wrote something counts.
  const anyone = Object.entries(authorLines ?? {}).filter(([, lines]) => lines).map(([family]) => family);
  const same = passes.map((pass, index) => withoutOutsider(pass, index ? anyone : main));
  if (!same.at(-1)) return null;
  const who = passes.at(-1).models.join(' and ') || passes.at(-1).agents.join(' and ');
  return same.every(Boolean)
    ? `same-family review: the code and its review (${who}) come from the same company`
    : `the first review was independent, but the fixes were read by a family that also wrote in the PR (${who})`;
}

function reviewerReasons({ stats, repo, lang, reviewers, authorLines, needed, modelOfReviewer }) {
  const levelOfAgent = (agent) => levelOf(stats, agent, repo, lang, modelOfReviewer?.(agent));
  const families = writingFamilies(authorLines);
  if (!families) return ['unknown authorship: there is no telling whether the reviewer is someone other than the writer (devline trust authors)'];
  return families.flatMap((family) => {
    const others = reviewers.filter((agent) => familyOf(agent) !== family);
    if (!others.length) return [`no reviewer from a family other than ${family} (which wrote part of the PR)`];
    if (others.some((agent) => levelOfAgent(agent) >= needed)) return [];
    return [`what ${family} wrote has no reviewer at N${needed}: ${others.map((a) => `${a} N${levelOfAgent(a)}`).join(', ')}`];
  });
}

const criterionKey = (text) => (/^\s*(c\d+)\b/i.exec(text)?.[1] ?? text.trim()).toLowerCase();

/** An unmet criterion stays open until a later pass says it is met; not mentioning it does not close it. */
export function openCriteria(passes) {
  const open = new Map();
  for (const { met = [], unmet = [] } of passes) {
    met.forEach((text) => open.delete(criterionKey(text)));
    unmet.forEach((text) => open.set(criterionKey(text), text));
  }
  return [...open.values()];
}

function reviewReasons({ reviewed, reviewGap, independence, securityReviewed, openReason, unmet, staleAuthors }) {
  if (!reviewed) return ['no recorded review: /land is still to be run (devline trust record)', openReason].filter(Boolean);
  return [
    openReason,
    unmet.length ? `unmet acceptance criteria, according to /land: ${unmet.join('; ')}` : null,
    staleAuthors ? 'there were fixes after the first review and the authorship is older: there is no telling who wrote them (run devline trust authors again)' : null,
    independence,
    securityReviewed ? null : 'the last review did not go through the security areas (devline trust record requires them)',
    reviewGap,
  ].filter(Boolean);
}

/** Claude's judge decides and one from another family confirms: it is enough for one of the others to be calibrated. */
function judgeReasons(stats, lang) {
  const isCalibrated = (judge) => levelOf(stats, judge, '*', lang) >= 1;
  const others = JUDGES.filter((judge) => judge !== MAIN_JUDGE);
  return [
    isCalibrated(MAIN_JUDGE) ? null : `${MAIN_JUDGE} is below N1 in ${lang}: the refactor score is not calibrated`,
    others.some(isCalibrated) ? null : `no judge from another family reaches N1 in ${lang} (${others.join(', ')}): nobody calibrated confirms the refactor`,
  ].filter(Boolean);
}

export function evaluateGate({
  profile, lang, kind, files, lines, countedFiles = files.length, reviewers, authorLines, stats,
  reviewed = true, reviewGap = null, independence = null, securityReviewed = true, openReason = null, unmet = [], staleAuthors = false, modelOfReviewer,
}) {
  const repo = profile.repo;
  const reasons = [];
  reasons.push(...reviewReasons({ reviewed, reviewGap, independence, securityReviewed, openReason, unmet, staleAuthors }));
  if (profile.alwaysHumanRepo) reasons.push(`repo ${repo} is always human (profile)`);

  const sensitive = sensitiveFiles(files, profile.alwaysHuman ?? []);
  if (sensitive.length) reasons.push(`sensitive paths: ${sensitive.join(', ')}`);

  const required = requiredLevelFor(kind);
  if (!required) reasons.push(`no level accepts the kind "${kind}"`);
  const rule = POLICY.levels[required ?? 'N1'];
  const ceiling = POLICY.levels.N2;
  if (lines > ceiling.maxDiffLines || countedFiles > ceiling.maxFiles) {
    reasons.push(`over the hard ceiling (${lines} real lines, ${countedFiles} files; at most ${ceiling.maxDiffLines}/${ceiling.maxFiles}): split it into a logical stack of PRs`);
  } else {
    if (lines > rule.maxDiffLines) reasons.push(`diff of ${lines} real lines > ${rule.maxDiffLines} (${required ?? 'N1'})`);
    if (countedFiles > rule.maxFiles) reasons.push(`${countedFiles} files > ${rule.maxFiles} (${required ?? 'N1'})`);
  }

  const needed = Number((required ?? 'N1').slice(1));
  if (!reviewers.length) reasons.push('no reviewer from a family other than the author');
  else reasons.push(...reviewerReasons({ stats, repo, lang, reviewers, authorLines, needed, modelOfReviewer }));

  if (kind === 'polish-refactor-tests-intact') {
    reasons.push(...judgeReasons(stats, lang));
  }

  const eligible = reasons.length === 0;
  return {
    eligible,
    requiredLevel: required,
    autoMergeEnabled: POLICY.autoMergeEnabled,
    decision: eligible && POLICY.autoMergeEnabled ? 'auto-merge' : 'human',
    reasons,
  };
}

export function verdictText(result, { pr, kind }) {
  const head = result.eligible
    ? `PR ${pr ?? ''} ELIGIBLE to merge without human review (${result.requiredLevel}, kind ${kind}).`
    : `PR ${pr ?? ''} NOT eligible: human review required.`;
  const tail = result.eligible && !result.autoMergeEnabled ? 'autoMergeEnabled=false: for information only, the owner merges.' : '';
  return [head, ...result.reasons.map((r) => `- ${r}`), tail].filter(Boolean).join('\n');
}

/**
 * Who reviews. `external` are the providers available besides Claude, in order of preference.
 * Whoever wrote nothing goes first: with three families, the second reviewer comes from the third.
 */
export function reviewerPlan({ profile, files, authorLines, external = ['gpt'] }) {
  const when = POLICY.land.secondReviewerWhen;
  const families = writingFamilies(authorLines) ?? [];
  const reasons = [];
  if (when.includes('sensitive') && (profile.alwaysHumanRepo || sensitiveFiles(files, profile.alwaysHuman ?? []).length)) reasons.push('sensitive paths');
  if (when.includes('mixedAuthors') && families.length > 1) reasons.push(`mixed authors (${families.join(' + ')})`);

  const wrote = (family) => families.includes(family);
  const candidates = ['claude', ...external].sort((a, b) => wrote(a) - wrote(b));
  const wanted = reasons.length ? 2 : 1;
  const chosen = candidates.slice(0, wanted);
  // Someone from another family has to look at what each author wrote.
  const sameFamily = families.some((author) => chosen.every((family) => family === author));
  return {
    reviewers: chosen.map((family) => `reviewer-${family}`),
    author: families.length === 1 ? families[0] : null,
    reasons,
    sameFamily,
    incomplete: sameFamily || chosen.length < wanted,
  };
}
