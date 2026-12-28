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

const missingCell = (s) => (s.nextLevel ? `${s.nextLevel}: ${s.missing.join('; ')}` : 'nivel máximo');

const REVIEWER_COLUMNS = {
  Agente: (s) => s.agent,
  Modelo: (s) => `${s.model ?? '—'}${s.current ? ' ◂' : ''}`,
  Repo: (s) => s.repo,
  Lang: (s) => s.lang,
  Hallazgos: (s) => (s.sameFamilyFindings ? `${s.findings} (${s.sameFamilyFindings} misma familia)` : s.findings),
  Atendidos: (s) => pct(s.addressedShare),
  'No atendidos sin juzgar': (s) => s.unjudged,
  'Juzgados por usted': (s) => (s.humanLabeled ? `${s.valid} válidos de ${s.humanLabeled}` : 0),
  Precisión: (s) => (s.precision === null ? 'sin medir' : pct(s.precision)),
  'Recall graves (cota)': (s) => (s.seededHigh ? `${s.foundHigh}/${s.seededHigh} (${pct(s.severeRecallLower)})` : '—'),
  Escapes: escapesCell,
  Nivel: (s) => s.level,
  'Qué falta': missingCell,
};

const JUDGE_COLUMNS = {
  Juez: (s) => s.agent, Repo: (s) => s.repo, Lang: (s) => s.lang,
  'Coincide con usted': (s) => `${pct(s.agreement)} de ${s.judgePairs.length}`, Nivel: (s) => s.level, 'Qué falta': missingCell,
};

function table(columns, rows) {
  const names = Object.keys(columns);
  return [row(names), row(names.map(() => '---')), ...rows.map((s) => row(names.map((name) => columns[name](s))))].join('\n');
}

function polishText(events, repo) {
  const costs = events.filter((e) => e.type === 'cost' && e.harness === 'polish');
  const average = (valueOf) => Math.round(costs.reduce((sum, e) => sum + valueOf(e), 0) / costs.length);
  // `gptCalls` es como se guardaba cuando solo había un proveedor más.
  const calls = ({ externalCalls, gptCalls = 0 }) => externalCalls ?? gptCalls;
  const candidates = polishCandidates(events, repo).slice(0, 10);
  return [
    ...(costs.length ? [`\n/polish: ${costs.length} run(s), ${costs.filter((e) => e.outcome === 'skip').length} sin candidatos (base suficiente); media ${average((e) => e.claudeTokens)} tokens Claude y ${average(calls)} llamadas a otros proveedores por run.`] : []),
    ...(candidates.length ? [`\nMódulos candidatos a /polish (nota < ${POLICY.polish.triggerBelow}):`] : []),
    ...candidates.map((c) => `- ${c.repo} ${c.module}: nota ${c.score}${c.rater ? ` (de ${c.rater}; notas de raters distintos no son la misma escala)` : ''}, ${c.iterations} correcciones en /forge, ${c.style} hallazgos de estilo`),
  ].join('\n');
}

const sortKey = (s) => [s.agent, s.lang, s.model, s.repo === '*' ? '' : s.repo].join('|');

function sweptText(r) {
  if (r.status.startsWith('error')) return `#${r.pr}: ${r.status}; no se escribió nada, se reintenta en el próximo sweep.`;
  if (r.status !== 'merged') return r.status === 'open' ? `#${r.pr}: abierto, se revisará cuando se mergee.` : null;
  const labelled = r.addressed.length + r.unaddressed.length;
  const planned = r.planned.map((c) => `  ${c.sha.slice(0, 8)} «${c.subject}» es el PR al que se aplazó un fallo de este: no se propone como escape. Si además corrige algo que nadie vio, regístralo con trust.mjs escape.`);
  if (!labelled && !r.escapes.length && !planned.length) return null;
  return [`#${r.pr}: ${r.addressed.length} atendidos, ${r.unaddressed.length} no atendidos (cola del dueño), ${r.deferred.length} aplazados, ${r.escapes.length} escape(s) candidato(s).`, ...planned].join('\n');
}

function escapesText(candidates) {
  if (!candidates.length) return null;
  // Un arreglo suele tocar líneas de varios PRs: es una sola pregunta para el dueño, no una por PR.
  const byFix = new Map();
  for (const c of candidates) byFix.set(c.sha, [...(byFix.get(c.sha) ?? []), c]);
  return [
    `⚠ ${byFix.size} arreglo(s) por confirmar con el dueño: ¿el fallo venía de esos PRs y nadie lo vio? Siguen saliendo hasta que responda (sí: trust.mjs escape por PR y revisor; no: trust.mjs escape --reject <sha> --repo <r> --pr <n,n>):`,
    ...[...byFix.values()].map((rows) => `  - ${rows[0].sha.slice(0, 8)} «${rows[0].subject}» corrige líneas de ${rows.map((c) => `#${c.pr} (${c.lines}; ${c.reviewers.join(', ')})`).join(', ')}`),
  ].join('\n');
}

export const measureCommands = {
  report({ flags }) {
    const events = readEvents();
    const rows = computeStats(events).stats
      .filter((s) => (!flags.repo || s.repo === flags.repo || s.repo === '*') && (!flags.lang || s.lang === flags.lang))
      .sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    if (flags.json) return console.log(JSON.stringify({ rows }, null, 2));
    if (!rows.length) return console.log('Ledger vacío: aún no hay mediciones.');
    const judges = rows.filter((s) => s.role === 'judge');
    console.log(`Ventana de datos: ${POLICY.dataWindowDays} días. Repo «*» = todos los repos. «◂» = el modelo que se usa ahora.`);
    console.log(table(REVIEWER_COLUMNS, rows.filter((s) => s.role === 'reviewer')));
    console.log('\nAtendido = el código cambió donde señalaba el hallazgo; no demuestra que acertara. La precisión sale solo de lo que usted juzgó, ponderado por grupo; sin bastantes juicios en atendidos y no atendidos, «sin medir».');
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
    console.log(count ? `${repo}: ${count} PR(s) repasados.` : `${repo}: no hay PRs revisados pendientes de sweep.`);
    const closing = [
      escapesText([...unansweredEscapes(readEvents(), repo), ...(flags['dry-run'] ? fresh : [])]),
      overdueText(readEvents(), repo, targetStates({ dir: flags.dir })),
      flags['dry-run'] ? '(dry-run: no se escribió nada en el ledger)' : null,
    ].filter(Boolean);
    if (closing.length) console.log(closing.join('\n'));
  },
};
