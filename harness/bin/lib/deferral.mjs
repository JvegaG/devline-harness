import { samePr } from './ledger.mjs';
import { visible } from './visible.mjs';
import { SEVERITIES } from './vocabulary.mjs';

const PR_IN_SUBJECT = /\(#(\d+)\)$/;
const TARGET = /^(?:([\w.-]+)#)?(\d+)$/;

/** "218" is in the finding's repo; "shop-web#12", in another one. */
export function parseTarget(value, repo) {
  const match = TARGET.exec(String(value));
  return match ? { repo: match[1] ?? repo, number: match[2] } : null;
}

export const findingsById = (events) => new Map(events.filter((e) => e.type === 'finding').map((e) => [e.id, e]));

const isTarget = (target, repo, number) => target.repo === repo && target.number === String(number);
const bySeverity = (a, b) => SEVERITIES.indexOf(a.finding.severity) - SEVERITIES.indexOf(b.finding.severity);

/** The owner's last label for each finding. */
export function humanLabels(events) {
  return new Map(events.filter((e) => e.type === 'label' && e.by === 'human').map((e) => [e.id, e.label]));
}

/** False according to the owner's last label, or dismissed: a label does not undo a dismissal, same as in stats. */
export function rejectedFindings(events) {
  const falses = [...humanLabels(events)].filter(([, label]) => label === 'false').map(([id]) => id);
  return new Set([...falses, ...events.filter((e) => e.type === 'dismiss').map((e) => e.id)]);
}

/**
 * Last state of each deferred finding. Deferring it after resolving it opens it again, and if the owner calls it false
 * or dismisses it there is nothing left to fix.
 */
export function deferrals(events) {
  const findings = findingsById(events);
  const rejected = rejectedFindings(events);
  const states = new Map();
  for (const e of events) {
    const finding = findings.get(e.id);
    if (e.type === 'defer' && finding) states.set(e.id, { finding, to: parseTarget(e.to, finding.repo), resolvedBy: null });
    if (e.type === 'resolve' && states.has(e.id)) states.set(e.id, { ...states.get(e.id), resolvedBy: parseTarget(e.by, states.get(e.id).to.repo) });
    if (e.type === 'reopen' && states.has(e.id)) states.set(e.id, { ...states.get(e.id), resolvedBy: null });
  }
  return new Map([...states].filter(([id]) => !rejected.has(id)));
}

export function openDeferrals(events) {
  return [...deferrals(events).values()].filter((d) => !d.resolvedBy).sort(bySeverity);
}

/** What this PR was said to fix, confirmed or not. */
export function inheritedBy(events, repo, pr) {
  return [...deferrals(events).values()].filter((d) => !samePr(d.finding, repo, pr) && isTarget(d.to, repo, pr)).sort(bySeverity);
}

/** Is this the PR where a failure of the other one was going to be fixed? Then the reviewers had already seen it. */
export function isPlannedFix(states, { repo, pr, subject }) {
  const fix = PR_IN_SUBJECT.exec(subject)?.[1];
  return [...states.values()]
    .filter(({ finding }) => samePr(finding, repo, pr))
    .some((d) => isTarget(d.resolvedBy ?? d.to, repo, fix));
}

const place = (file, line) => `${file ?? ''}${line ? `:${line}` : ''}`;
const describe = ({ finding: f }) => `${f.id} ${f.severity} ${visible(place(f.file, f.line))} ${visible(f.title)}`;
const targetText = ({ finding, to, resolvedBy }, target = resolvedBy ?? to) => `${target.repo === finding.repo ? '' : target.repo}#${target.number}`;
export const deferralStatus = (d) => `${d.resolvedBy ? 'fixed in' : 'deferred to'} ${targetText(d)}`;
const originText = ({ finding }) => `${finding.repo}#${finding.pr}`;

/**
 * The known failures of the verdict. The PR's own appear even if the other PR already fixes them: that fix is not in what is
 * merged here. Inherited ones, only until they are confirmed.
 */
export function knownFailuresText(events, repo, pr) {
  const all = [...deferrals(events).values()].sort(bySeverity);
  const fixedHere = (d) => d.resolvedBy && isTarget(d.resolvedBy, repo, pr);
  const own = all.filter((d) => samePr(d.finding, repo, pr) && !fixedHere(d));
  const inherited = inheritedBy(events, repo, pr).filter((d) => !d.resolvedBy);
  const discarded = discardedFindings(events, repo, pr);
  return [
    ...(own.length ? [`⚠ If merged, ${own.length} known failure(s) remain:`] : []),
    ...own.map((d) => `  - ${describe(d)} → fixed by ${targetText(d)}${d.resolvedBy ? ' (fix confirmed there)' : ''}`),
    ...(inherited.length ? [`⚠ This PR must fix ${inherited.length} deferred failure(s), not confirmed yet:`] : []),
    ...inherited.map((d) => `  - ${describe(d)} (from ${originText(d)})`),
    ...(discarded.length ? [`⚠ ${discarded.length} high or medium finding(s) dismissed without a fix; if you did not dismiss them, check them:`] : []),
    ...discarded.map((finding) => `  - ${describe({ finding })}`),
  ].join('\n');
}

/** Dismissing needs no reason and an agent can write it: the owner has to see it before merging. */
function discardedFindings(events, repo, pr) {
  const labels = humanLabels(events);
  const fixed = fixedInOwnPr(events);
  const dismissed = new Set(events.filter((e) => e.type === 'dismiss').map((e) => e.id));
  const kept = events.filter((e) => e.type !== 'dismiss');
  const inherited = inheritedBy(kept, repo, pr).filter((d) => !d.resolvedBy).map((d) => d.finding);
  const own = events.filter((e) => e.type === 'finding' && samePr(e, repo, pr) && !fixed.has(e.id));
  return [...own, ...inherited].filter(({ id, severity }) => MATTERS.has(severity) && dismissed.has(id) && !['false', 'style'].includes(labels.get(id)));
}

/** Fixed in the PR itself, according to the reviewer that read the fix. Deferring it later opens it again. */
export function fixedInOwnPr(events) {
  const findings = findingsById(events);
  const fixed = new Set();
  for (const e of events) {
    const finding = findings.get(e.id);
    if (!finding) continue;
    if (e.type === 'defer' || e.type === 'reopen') fixed.delete(e.id);
    if (e.type !== 'resolve') continue;
    const by = parseTarget(e.by, finding.repo);
    if (isTarget(by, finding.repo, finding.pr)) fixed.add(e.id);
  }
  return fixed;
}

const MATTERS = new Set(['high', 'medium']);

/** The serious findings of this PR that nobody fixed, deferred or dismissed, and what another PR left to it and is still unconfirmed. */
export function openFindings(events, repo, pr) {
  const fixed = fixedInOwnPr(events);
  const deferred = deferrals(events);
  const rejected = rejectedFindings(events);
  const style = new Set([...humanLabels(events)].filter(([, label]) => label === 'style').map(([id]) => id));
  const own = events.filter((e) => e.type === 'finding' && samePr(e, repo, pr) && ![fixed, deferred, rejected].some((closed) => closed.has(e.id)));
  const inherited = inheritedBy(events, repo, pr).filter((d) => !d.resolvedBy).map((d) => d.finding);
  return [...own, ...inherited]
    .filter(({ id, severity }) => MATTERS.has(severity) && !style.has(id))
    .sort((a, b) => bySeverity({ finding: a }, { finding: b }));
}

export function openFindingsReason(findings) {
  if (!findings.length) return null;
  return `${findings.length} high or medium finding(s) neither fixed nor deferred:\n${findings.map((f) => `    ${describe({ finding: f })} (${f.repo}#${f.pr})`).join('\n')}`;
}

const OVERDUE = {
  closed: (d) => `⚠ ${targetText(d)} is already closed and nobody confirmed that it fixes ${describe(d)} (from ${originText(d)}).`,
  open: (d) => `Deferred to ${targetText(d)}: ${describe(d)} (from ${originText(d)}).`,
  unknown: (d) => `⚠ Could not check on GitHub whether ${targetText(d)} is still open; it had to fix ${describe(d)} (from ${originText(d)}).`,
};

/** `stateOf` asks for the PR or the ticket: the target may never have gone through /land. */
export function overdueText(events, repo, stateOf) {
  return openDeferrals(events)
    .filter((d) => d.finding.repo === repo || d.to.repo === repo)
    .map((d) => OVERDUE[stateOf(d.to)](d))
    .join('\n');
}
