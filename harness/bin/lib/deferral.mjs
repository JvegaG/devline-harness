import { samePr } from './ledger.mjs';
import { SEVERITIES } from './vocabulary.mjs';

const PR_IN_SUBJECT = /\(#(\d+)\)$/;
const TARGET = /^(?:([\w.-]+)#)?(\d+)$/;

/** «218» es del repo del hallazgo; «tienda-web#12», de otro. */
export function parseTarget(value, repo) {
  const match = TARGET.exec(String(value));
  return match ? { repo: match[1] ?? repo, number: match[2] } : null;
}

export const findingsById = (events) => new Map(events.filter((e) => e.type === 'finding').map((e) => [e.id, e]));

const isTarget = (target, repo, number) => target.repo === repo && target.number === String(number);
const bySeverity = (a, b) => SEVERITIES.indexOf(a.finding.severity) - SEVERITIES.indexOf(b.finding.severity);

/** La última etiqueta del dueño para cada hallazgo. */
export function humanLabels(events) {
  return new Map(events.filter((e) => e.type === 'label' && e.by === 'human').map((e) => [e.id, e.label]));
}

/** Falsos según la última etiqueta del dueño, o descartados: un descarte no lo deshace una etiqueta, igual que en stats. */
export function rejectedFindings(events) {
  const falses = [...humanLabels(events)].filter(([, label]) => label === 'false').map(([id]) => id);
  return new Set([...falses, ...events.filter((e) => e.type === 'dismiss').map((e) => e.id)]);
}

/**
 * Último estado de cada hallazgo aplazado. Aplazarlo tras resolverlo lo abre de nuevo, y si el dueño lo da por falso
 * o lo descarta deja de haber nada que arreglar.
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

/** Lo que se dijo que arreglaría este PR, esté ya confirmado o no. */
export function inheritedBy(events, repo, pr) {
  return [...deferrals(events).values()].filter((d) => !samePr(d.finding, repo, pr) && isTarget(d.to, repo, pr)).sort(bySeverity);
}

/** ¿Es el PR donde se dijo que se arreglaría un fallo de este? Entonces los revisores ya lo habían visto. */
export function isPlannedFix(states, { repo, pr, subject }) {
  const fix = PR_IN_SUBJECT.exec(subject)?.[1];
  return [...states.values()]
    .filter(({ finding }) => samePr(finding, repo, pr))
    .some((d) => isTarget(d.resolvedBy ?? d.to, repo, fix));
}

const place = (file, line) => `${file ?? ''}${line ? `:${line}` : ''}`;
const describe = ({ finding: f }) => `${f.id} ${f.severity} ${place(f.file, f.line)} ${f.title}`;
const targetText = ({ finding, to, resolvedBy }, target = resolvedBy ?? to) => `${target.repo === finding.repo ? '' : target.repo}#${target.number}`;
export const deferralStatus = (d) => `${d.resolvedBy ? 'arreglado en' : 'aplazado a'} ${targetText(d)}`;
const originText = ({ finding }) => `${finding.repo}#${finding.pr}`;

/**
 * Lo primero del veredicto. Los propios salen aunque el otro PR ya los arregle: ese arreglo no está en lo que se mergea
 * aquí. Los heredados, solo hasta que se confirman.
 */
export function knownFailuresText(events, repo, pr) {
  const all = [...deferrals(events).values()].sort(bySeverity);
  const fixedHere = (d) => d.resolvedBy && isTarget(d.resolvedBy, repo, pr);
  const own = all.filter((d) => samePr(d.finding, repo, pr) && !fixedHere(d));
  const inherited = inheritedBy(events, repo, pr).filter((d) => !d.resolvedBy);
  const discarded = discardedFindings(events, repo, pr);
  return [
    ...(own.length ? [`⚠ Si se mergea, quedan ${own.length} fallo(s) conocido(s):`] : []),
    ...own.map((d) => `  - ${describe(d)} → lo arregla ${targetText(d)}${d.resolvedBy ? ' (arreglo confirmado allí)' : ''}`),
    ...(inherited.length ? [`⚠ Este PR debe arreglar ${inherited.length} fallo(s) aplazado(s), sin confirmar:`] : []),
    ...inherited.map((d) => `  - ${describe(d)} (de ${originText(d)})`),
    ...(discarded.length ? [`⚠ ${discarded.length} hallazgo(s) graves o medios descartados sin arreglar; si no los descartó usted, revíselos:`] : []),
    ...discarded.map((finding) => `  - ${describe({ finding })}`),
  ].join('\n');
}

/** Descartar no exige razón y lo puede escribir un agente: el dueño tiene que verlo antes de mergear. */
function discardedFindings(events, repo, pr) {
  const labels = humanLabels(events);
  const fixed = fixedInOwnPr(events);
  const dismissed = new Set(events.filter((e) => e.type === 'dismiss').map((e) => e.id));
  const kept = events.filter((e) => e.type !== 'dismiss');
  const inherited = inheritedBy(kept, repo, pr).filter((d) => !d.resolvedBy).map((d) => d.finding);
  const own = events.filter((e) => e.type === 'finding' && samePr(e, repo, pr) && !fixed.has(e.id));
  return [...own, ...inherited].filter(({ id, severity }) => MATTERS.has(severity) && dismissed.has(id) && !['false', 'style'].includes(labels.get(id)));
}

/** Arreglados en el propio PR, según el revisor que releyó el arreglo. Aplazarlo después lo abre de nuevo. */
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

/** Lo grave de este PR que nadie arregló, aplazó ni descartó, y lo que otro PR le dejó y sigue sin confirmar. */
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
  return `${findings.length} hallazgo(s) graves o medios sin arreglar ni aplazar:\n${findings.map((f) => `    ${describe({ finding: f })} (${f.repo}#${f.pr})`).join('\n')}`;
}

const OVERDUE = {
  closed: (d) => `⚠ ${targetText(d)} ya está cerrado y nadie confirmó que arregle ${describe(d)} (de ${originText(d)}).`,
  open: (d) => `Aplazado a ${targetText(d)}: ${describe(d)} (de ${originText(d)}).`,
  unknown: (d) => `⚠ No se pudo comprobar en GitHub si ${targetText(d)} sigue abierto; tenía que arreglar ${describe(d)} (de ${originText(d)}).`,
};

/** `stateOf` pregunta por el PR o el ticket: el destino puede no haber pasado nunca por /land. */
export function overdueText(events, repo, stateOf) {
  return openDeferrals(events)
    .filter((d) => d.finding.repo === repo || d.to.repo === repo)
    .map((d) => OVERDUE[stateOf(d.to)](d))
    .join('\n');
}
