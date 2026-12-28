import { DAY, POLICY } from './ledger.mjs';
import { JUDGES } from './vocabulary.mjs';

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
    agent, model, repo, lang, current, role: JUDGES.includes(agent) ? 'judge' : 'reviewer',
    findings: 0, humanLabeled: 0, valid: 0, false: 0, style: 0, sameFamilyFindings: 0,
    groups: Object.fromEntries(GROUPS.map((name) => [name, { findings: 0, judged: 0, valid: 0 }])),
    seeded: 0, found: 0, seededHigh: 0, foundHigh: 0, escapes: [], judgePairs: [],
  };
}

/** Una fila por agente, modelo, lenguaje y repo, más la de todos sus repos. */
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

/** Un voto por candidato y juez, el último: comparar en los dos órdenes no son dos opiniones. */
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
    // Descartado sin juzgar sigue contando como hallazgo: quitarlo subiría la precisión solo por limpiar la cola.
    if (e.type === 'finding') {
      const entry = { event: e, label: labels.human.get(e.id), result: labels.auto.get(e.id) };
      touch(e.agent, e.model ?? null, e.repo, e.lang).forEach((s) => addFinding(s, entry));
    }
    // Una revisión sin hallazgos también dice qué modelo se usa: sin su fila parecería que sigue el anterior.
    if (e.type === 'reviewed' && e.model && e.lang) for (const agent of e.agents) touch(agent, e.model, e.repo, e.lang);
    if (e.type === 'seed') touch(e.agent, e.model ?? null, e.repo, e.lang).forEach((s) => addSeed(s, e));
  }
  for (const { judge, human } of judgeVotes(events).filter(({ judge: e }) => inWindow(e))) {
    touch(judge.rater, null, judge.repo, judge.lang).forEach((s) => s.judgePairs.push([judge.choice, human.choice]));
  }
  // Un escape no dice qué modelo revisó: cuenta contra todos los del agente, que es lo prudente.
  for (const e of events.filter((x) => x.type === 'escape')) {
    touch(e.agent, models.get(e.agent) ?? null, e.repo, e.lang);
    for (const s of rows.values()) if (s.agent === e.agent && s.lang === e.lang && [POOLED, e.repo].includes(s.repo)) s.escapes.push(e);
  }
  return [...rows.values()];
}

const missingJudgements = ({ findings, judged }) => Math.max(0, Math.min(findings, POLICY.precision.minPerGroup) - judged);

/**
 * El dueño juzga casi todos los no atendidos y solo una muestra de los atendidos: sumar sus etiquetas sin más no mide
 * nada. Se estima la precisión de cada grupo con lo que él juzgó y se pondera por su tamaño. Si falta juzgar un grupo,
 * no hay cifra. Lo que aún no pasó por el sweep no cuenta: lo que él eligió juzgar no representa al resto.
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
  if (s.judgePairs.length < rule.minJudgeVotes) return [`${rule.minJudgeVotes - s.judgePairs.length} votos suyos más`];
  return s.agreement < rule.minJudgeAgreement ? [`coincide con usted un ${Math.round(s.agreement * 100)}% < ${rule.minJudgeAgreement * 100}%`] : [];
}

function missingForReviewer(s, rule, now) {
  const missing = [];
  if (s.labeled < rule.minLabeled) missing.push(`${rule.minLabeled - s.labeled} hallazgos medidos más`);
  if (s.humanLabeled < rule.minHumanLabeled) missing.push(`${rule.minHumanLabeled - s.humanLabeled} juzgados por usted más`);
  if (s.precision === null) missing.push(`precisión sin medir${s.precisionMissing ? ` (${s.precisionMissing} por juzgar)` : ''}`);
  else if (s.precision < rule.minPrecision) missing.push(`precisión ${Math.round(s.precision * 100)}% < ${rule.minPrecision * 100}%`);
  if (s.seededHigh < rule.minSeededHigh) missing.push(`${rule.minSeededHigh - s.seededHigh} bugs graves sembrados más`);
  else if (s.severeRecallLower < rule.minSevereRecall) missing.push(`recall graves (cota) ${Math.round(s.severeRecallLower * 100)}% < ${rule.minSevereRecall * 100}%`);
  const escapes = recentEscapes(s, rule.windowDays, now);
  if (escapes > rule.maxEscapes) missing.push(`${escapes} escape(s) en ${rule.windowDays} días`);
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
  return { levelNum: 0, nextLevel: parent.nextLevel ?? LEVELS[0], missing: [`${short} hallazgos medidos más en ${s.repo}`, ...parent.missing] };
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

/** Sin modelo, el último que usó ese agente. */
export function levelOf(stats, agent, repo, lang, model) {
  return stats.find((s) => s.agent === agent && s.repo === repo && s.lang === lang && (model ? s.model === model : s.current))?.levelNum ?? 0;
}
