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

/** Un PR de solo docs, datos o tests no tiene producción, pero sí autor: entonces cuentan todas sus líneas. */
export function authorLinesByFamily(numstatByFamily, testPatterns = []) {
  const tests = testPatterns.map((p) => new RegExp(p));
  const production = mapValues(numstatByFamily, (files) => measureSize(files.filter((f) => !tests.some((re) => re.test(f.path)))).lines);
  return total(production) ? production : mapValues(numstatByFamily, (files) => measureSize(files).rawLines);
}

export function recordedAuthorLines(events, repo, pr) {
  return events.filter((e) => e.type === 'authors' && samePr(e, repo, pr)).at(-1)?.lines ?? null;
}

/** Tras una segunda pasada hay correcciones que la autoría registrada antes no puede incluir. */
export function hasStaleAuthors(events, repo, pr) {
  const own = events.filter((e) => ['authors', 'reviewed'].includes(e.type) && samePr(e, repo, pr));
  const last = own.findLast((e) => e.type === 'reviewed' && e.sha);
  const before = own.findLastIndex((e) => e.type === 'reviewed' && e.sha && e.sha !== last.sha);
  return before >= 0 && own.findLastIndex((e) => e.type === 'authors') < before;
}

// Salida de `git diff --numstat -z`: sin -z, un renombre y un nombre con «=>» o comillas no se distinguen.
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

/** Si alguien entregó el informe completo, solo cuentan esos: quien no lo entregó no aporta independencia ni nivel. */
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

/** Quién revisó cada commit: con dos revisores, o si uno repite, varias anotaciones forman una sola pasada. */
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

/** Que Claude revise a Claude se admite si no hay otro proveedor, pero el dueño tiene que saberlo antes de mergear. */
export function independenceReason(passes, authorLines) {
  if (!passes.length) return null;
  const main = writingFamilies(authorLines) ?? [];
  // Una corrección suele ser de pocas líneas: en las pasadas siguientes cuenta cualquiera que haya escrito algo.
  const anyone = Object.entries(authorLines ?? {}).filter(([, lines]) => lines).map(([family]) => family);
  const same = passes.map((pass, index) => withoutOutsider(pass, index ? anyone : main));
  if (!same.at(-1)) return null;
  const who = passes.at(-1).models.join(' y ') || passes.at(-1).agents.join(' y ');
  return same.every(Boolean)
    ? `revisión de la misma familia: el código y su revisión (${who}) son de la misma casa`
    : `la primera revisión fue independiente, pero las correcciones las releyó una familia que también escribió en el PR (${who})`;
}

function reviewerReasons({ stats, repo, lang, reviewers, authorLines, needed, modelOfReviewer }) {
  const levelOfAgent = (agent) => levelOf(stats, agent, repo, lang, modelOfReviewer?.(agent));
  const families = writingFamilies(authorLines);
  if (!families) return ['autoría desconocida: no se sabe si quien revisó es otro que quien escribió (trust.mjs authors)'];
  return families.flatMap((family) => {
    const others = reviewers.filter((agent) => familyOf(agent) !== family);
    if (!others.length) return [`ningún revisor de otra familia que ${family} (escribió parte del PR)`];
    if (others.some((agent) => levelOfAgent(agent) >= needed)) return [];
    return [`lo escrito por ${family} no tiene revisor en N${needed}: ${others.map((a) => `${a} N${levelOfAgent(a)}`).join(', ')}`];
  });
}

const criterionKey = (text) => (/^\s*(c\d+)\b/i.exec(text)?.[1] ?? text.trim()).toLowerCase();

/** Un criterio sin cumplir sigue abierto hasta que una pasada posterior lo da por cumplido; no mencionarlo no lo cierra. */
export function openCriteria(passes) {
  const open = new Map();
  for (const { met = [], unmet = [] } of passes) {
    met.forEach((text) => open.delete(criterionKey(text)));
    unmet.forEach((text) => open.set(criterionKey(text), text));
  }
  return [...open.values()];
}

function reviewReasons({ reviewed, reviewGap, independence, securityReviewed, openReason, unmet, staleAuthors }) {
  if (!reviewed) return ['sin revisión registrada: falta pasar /land (trust.mjs record)', openReason].filter(Boolean);
  return [
    openReason,
    unmet.length ? `criterio(s) de aceptación sin cumplir, según /land: ${unmet.join('; ')}` : null,
    staleAuthors ? 'hubo correcciones después de la primera revisión y la autoría es anterior: no se sabe quién las escribió (repite trust.mjs authors)' : null,
    independence,
    securityReviewed ? null : 'la última revisión no recorrió las áreas de seguridad (trust.mjs record las exige)',
    reviewGap,
  ].filter(Boolean);
}

/** Decide el juez de Claude y lo confirma uno de otra familia: basta con que uno de los demás esté calibrado. */
function judgeReasons(stats, lang) {
  const isCalibrated = (judge) => levelOf(stats, judge, '*', lang) >= 1;
  const others = JUDGES.filter((judge) => judge !== MAIN_JUDGE);
  return [
    isCalibrated(MAIN_JUDGE) ? null : `${MAIN_JUDGE} no llega a N1 en ${lang}: la nota del refactor no está calibrada`,
    others.some(isCalibrated) ? null : `ningún juez de otra familia llega a N1 en ${lang} (${others.join(', ')}): nadie calibrado confirma el refactor`,
  ].filter(Boolean);
}

export function evaluateGate({
  profile, lang, kind, files, lines, countedFiles = files.length, reviewers, authorLines, stats,
  reviewed = true, reviewGap = null, independence = null, securityReviewed = true, openReason = null, unmet = [], staleAuthors = false, modelOfReviewer,
}) {
  const repo = profile.repo;
  const reasons = [];
  reasons.push(...reviewReasons({ reviewed, reviewGap, independence, securityReviewed, openReason, unmet, staleAuthors }));
  if (profile.alwaysHumanRepo) reasons.push(`repo ${repo} siempre humano (perfil)`);

  const sensitive = sensitiveFiles(files, profile.alwaysHuman ?? []);
  if (sensitive.length) reasons.push(`rutas sensibles: ${sensitive.join(', ')}`);

  const required = requiredLevelFor(kind);
  if (!required) reasons.push(`tipo "${kind}" no lo admite ningún nivel`);
  const rule = POLICY.levels[required ?? 'N1'];
  const ceiling = POLICY.levels.N2;
  if (lines > ceiling.maxDiffLines || countedFiles > ceiling.maxFiles) {
    reasons.push(`supera el techo duro (${lines} líneas reales, ${countedFiles} archivos; máximo ${ceiling.maxDiffLines}/${ceiling.maxFiles}): partirlo en un stack de PRs por coherencia lógica`);
  } else {
    if (lines > rule.maxDiffLines) reasons.push(`diff de ${lines} líneas reales > ${rule.maxDiffLines} (${required ?? 'N1'})`);
    if (countedFiles > rule.maxFiles) reasons.push(`${countedFiles} archivos > ${rule.maxFiles} (${required ?? 'N1'})`);
  }

  const needed = Number((required ?? 'N1').slice(1));
  if (!reviewers.length) reasons.push('sin revisor de otra familia que el autor');
  else reasons.push(...reviewerReasons({ stats, repo, lang, reviewers, authorLines, needed, modelOfReviewer }));

  if (kind === 'polish-refactor-tests-intact') {
    reasons.push(...judgeReasons(stats, lang));
  }

  const eligible = reasons.length === 0;
  return {
    eligible,
    requiredLevel: required,
    autoMergeEnabled: POLICY.autoMergeEnabled,
    decision: eligible && POLICY.autoMergeEnabled ? 'auto-merge' : 'humano',
    reasons,
  };
}

export function verdictText(result, { pr, kind }) {
  const head = result.eligible
    ? `PR ${pr ?? ''} ELEGIBLE para merge sin revisión humana (${result.requiredLevel}, tipo ${kind}).`
    : `PR ${pr ?? ''} NO elegible: revisión humana obligatoria.`;
  const tail = result.eligible && !result.autoMergeEnabled ? 'autoMergeEnabled=false: solo informativo, mergea el dueño.' : '';
  return [head, ...result.reasons.map((r) => `- ${r}`), tail].filter(Boolean).join('\n');
}

/**
 * Quién revisa. `external` son los proveedores disponibles además de Claude, en orden de preferencia.
 * Va primero quien no escribió nada: con tres familias, el segundo revisor sale de la tercera.
 */
export function reviewerPlan({ profile, files, authorLines, external = ['gpt'] }) {
  const when = POLICY.land.secondReviewerWhen;
  const families = writingFamilies(authorLines) ?? [];
  const reasons = [];
  if (when.includes('sensitive') && (profile.alwaysHumanRepo || sensitiveFiles(files, profile.alwaysHuman ?? []).length)) reasons.push('rutas sensibles');
  if (when.includes('mixedAuthors') && families.length > 1) reasons.push(`autores mezclados (${families.join(' + ')})`);

  const wrote = (family) => families.includes(family);
  const candidates = ['claude', ...external].sort((a, b) => wrote(a) - wrote(b));
  const wanted = reasons.length ? 2 : 1;
  const chosen = candidates.slice(0, wanted);
  // Lo de cada autor lo tiene que mirar alguien de otra familia.
  const sameFamily = families.some((author) => chosen.every((family) => family === author));
  return {
    reviewers: chosen.map((family) => `reviewer-${family}`),
    author: families.length === 1 ? families[0] : null,
    reasons,
    sameFamily,
    incomplete: sameFamily || chosen.length < wanted,
  };
}
