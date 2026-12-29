import { DAY, POLICY } from './ledger.mjs';
import { STYLE, isJudge } from './vocabulary.mjs';

const POOLED = '*';
const LEVELS = ['N1', 'N2'];
const GROUPS = ['addressed', 'unaddressed', 'unswept'];

export function wilsonLower(found, total, z = POLICY.recallConfidenceZ) {
  if (!total) return null;
  const p = found / total;
  const z2 = z * z;
  const centre = p + z2 / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total));
  return (centre - margin) / (1 + z2 / total);
}

function currentModels(events) {
  const models = new Map();
  for (const e of events.filter((x) => x.model)) {
    if (e.type === 'finding' || e.type === 'seed') models.set(e.agent, e.model);
    if (e.type === 'reviewed') for (const agent of e.agents) models.set(agent, e.model);
  }
  return models;
}

export function resolveLabels(events) {
  const human = new Map();
  const auto = new Map();
  for (const e of events) {
    if (e.type === 'label' && e.by === 'human') human.set(e.id, e.label);
    if (e.type === 'autolabel') auto.set(e.id, e.result);
    if (e.type === 'defer') auto.delete(e.id);
  }
  return { human, auto };
}

function emptyStats({ agent, model, repo, lang, current }) {
  return {
    agent, model, repo, lang, current, role: isJudge(agent) ? 'judge' : 'reviewer',
    findings: 0, humanLabeled: 0, valid: 0, false: 0, style: 0, sameFamilyFindings: 0,
    groups: Object.fromEntries(GROUPS.map((name) => [name, { findings: 0, judged: 0, valid: 0 }])),
    seeded: 0, found: 0, seededHigh: 0, foundHigh: 0, escapes: [], judgePairs: [],
  };
}

/** One row per agent, model, language and repo, plus the one for all its repos. */
function createTable(models) {
  const rows = new Map();
  const touch = (agent, model, repo, lang) => [POOLED, repo].map((scope) => {
    const key = [agent, model, scope, lang].join('|');
    if (!rows.has(key)) rows.set(key, emptyStats({ agent, model, repo: scope, lang, current: model === (models.get(agent) ?? null) }));
    return rows.get(key);
  });
  return { rows, touch };
}

function addFinding(s, { event, label, result }) {
  const group = s.groups[result ?? 'unswept'];
  s.findings++;
  group.findings++;
  if (event.sameFamily) s.sameFamilyFindings++;
  if (!label) return;
  s.humanLabeled++;
  s[label]++;
  group.judged++;
  if (label === 'valid') group.valid++;
}

function addSeed(s, e) {
  s.seeded += e.seeded; s.found += e.found;
  s.seededHigh += e.seededHigh; s.foundHigh += e.foundHigh;
}

/** One vote per candidate and judge, the last one: comparing in both orders is not two opinions. */
function judgeVotes(events) {
  const votes = new Map();
  for (const e of events.filter((x) => x.type === 'pref')) votes.set(`${e.rater}|${e.repo}|${e.item}`, e);
  return [...votes.values()]
    .filter((e) => e.rater !== 'human')
    .map((e) => ({ judge: e, human: votes.get(`human|${e.repo}|${e.item}`) }))
    .filter(({ human }) => human);
}

function collect(events, now) {
  const inWindow = (e) => Date.parse(e.ts) >= now - POLICY.dataWindowDays * DAY;
  const models = currentModels(events);
  const { rows, touch } = createTable(models);
  const labels = resolveLabels(events);

  for (const e of events.filter(inWindow)) {
    // Dismissed without judging still counts as a finding: removing it would raise precision just by clearing the queue.
    if (e.type === 'finding' && e.category !== STYLE) {
      const entry = { event: e, label: labels.human.get(e.id), result: labels.auto.get(e.id) };
      touch(e.agent, e.model ?? null, e.repo, e.lang).forEach((s) => addFinding(s, entry));
    }
    // A review without findings also says which model is in use: without its row, the previous one would look current.
    if (e.type === 'reviewed' && e.model && e.lang) for (const agent of e.agents) touch(agent, e.model, e.repo, e.lang);
    if (e.type === 'seed') touch(e.agent, e.model ?? null, e.repo, e.lang).forEach((s) => addSeed(s, e));
  }
  for (const { judge, human } of judgeVotes(events).filter(({ judge: e }) => inWindow(e))) {
    touch(judge.rater, null, judge.repo, judge.lang).forEach((s) => s.judgePairs.push([judge.choice, human.choice]));
  }
  // An escape does not say which model reviewed: it counts against all of the agent's, which is the cautious choice.
  for (const e of events.filter((x) => x.type === 'escape')) {
    touch(e.agent, models.get(e.agent) ?? null, e.repo, e.lang);
    for (const s of rows.values()) if (s.agent === e.agent && s.lang === e.lang && [POOLED, e.repo].includes(s.repo)) s.escapes.push(e);
  }
  return [...rows.values()];
}

const missingJudgements = ({ findings, judged }) => Math.max(0, Math.min(findings, POLICY.precision.minPerGroup) - judged);

/**
 * The owner judges almost all the unaddressed findings and only a sample of the addressed ones: adding up their labels measures
 * nothing. The precision of each group is estimated from what they judged and weighted by its size. If a group still needs
 * judging, there is no figure. What the sweep has not seen does not count: what they chose to judge does not represent the rest.
 */
export function precisionOf(groups) {
  const measured = [groups.addressed, groups.unaddressed].filter(({ findings }) => findings);
  const missing = measured.reduce((sum, group) => sum + missingJudgements(group), 0);
  if (missing || !measured.length) return { precision: null, missing };
  const total = measured.reduce((sum, { findings }) => sum + findings, 0);
  return { precision: measured.reduce((sum, { findings, judged, valid }) => sum + findings * (valid / judged), 0) / total, missing: 0 };
}

const BLOCKING_ESCAPES = new Set(POLICY.blockingEscapeSeverities ?? ['medium', 'high']);

/** Low-severity escapes (style or design misses) are reported but do not block a level. */
export function isBlockingEscape(e) {
  return !e.severity || BLOCKING_ESCAPES.has(e.severity);
}

const recentEscapes = (s, days, now) => s.escapes.filter((e) => now - Date.parse(e.ts) <= days * DAY && isBlockingEscape(e)).length;

function missingForJudge(s, rule) {
  if (s.judgePairs.length < rule.minJudgeVotes) return [`${rule.minJudgeVotes - s.judgePairs.length} more votes from you`];
  return s.agreement < rule.minJudgeAgreement ? [`agrees with you ${Math.round(s.agreement * 100)}% < ${rule.minJudgeAgreement * 100}%`] : [];
}

function missingForReviewer(s, rule, now) {
  const missing = [];
  if (s.labeled < rule.minLabeled) missing.push(`${rule.minLabeled - s.labeled} more measured findings`);
  if (s.humanLabeled < rule.minHumanLabeled) missing.push(`${rule.minHumanLabeled - s.humanLabeled} more judged by you`);
  if (s.precision === null) missing.push(`precision not measured${s.precisionMissing ? ` (${s.precisionMissing} to judge)` : ''}`);
  else if (s.precision < rule.minPrecision) missing.push(`precision ${Math.round(s.precision * 100)}% < ${rule.minPrecision * 100}%`);
  if (s.seededHigh < rule.minSeededHigh) missing.push(`${rule.minSeededHigh - s.seededHigh} more seeded severe bugs`);
  else if (s.severeRecallLower < rule.minSevereRecall) missing.push(`severe recall (lower bound) ${Math.round(s.severeRecallLower * 100)}% < ${rule.minSevereRecall * 100}%`);
  const escapes = recentEscapes(s, rule.windowDays, now);
  if (escapes > rule.maxEscapes) missing.push(`${escapes} escape(s) in ${rule.windowDays} days`);
  return missing;
}

function rate(s, now) {
  for (const [level, name] of LEVELS.entries()) {
    const rule = POLICY.levels[name];
    const missing = s.role === 'judge' ? missingForJudge(s, rule) : missingForReviewer(s, rule, now);
    if (missing.length) return { levelNum: level, nextLevel: name, missing };
  }
  return { levelNum: LEVELS.length, nextLevel: null, missing: [] };
}

function rateInRepo(s, pooled) {
  const parent = pooled.get([s.agent, s.model, s.lang].join('|'));
  const short = POLICY.minRepoLabeled - s.labeled;
  if (s.role === 'judge' || short <= 0) return { levelNum: parent.levelNum, nextLevel: parent.nextLevel, missing: parent.missing };
  return { levelNum: 0, nextLevel: parent.nextLevel ?? LEVELS[0], missing: [`${short} more measured findings in ${s.repo}`, ...parent.missing] };
}

function derive(s) {
  const { precision, missing } = precisionOf(s.groups);
  const swept = s.groups.addressed.findings + s.groups.unaddressed.findings;
  s.labeled = swept;
  s.addressedShare = swept ? s.groups.addressed.findings / swept : null;
  s.unjudged = s.groups.unaddressed.findings - s.groups.unaddressed.judged;
  s.precision = precision;
  s.precisionMissing = missing;
  s.severeRecallLower = wilsonLower(s.foundHigh, s.seededHigh);
  s.agreement = s.judgePairs.length ? s.judgePairs.filter(([a, b]) => a === b).length / s.judgePairs.length : null;
}

export function computeStats(events, now = Date.now()) {
  const stats = collect(events, now);
  stats.forEach(derive);
  const pooled = new Map(stats.filter((s) => s.repo === POOLED).map((s) => [[s.agent, s.model, s.lang].join('|'), s]));
  for (const s of pooled.values()) Object.assign(s, rate(s, now));
  for (const s of stats.filter((x) => x.repo !== POOLED)) Object.assign(s, rateInRepo(s, pooled));
  for (const s of stats) s.level = `N${s.levelNum}`;
  return { stats };
}

/** Without a model, the last one that agent used. */
export function levelOf(stats, agent, repo, lang, model) {
  return stats.find((s) => s.agent === agent && s.repo === repo && s.lang === lang && (model ? s.model === model : s.current))?.levelNum ?? 0;
}
