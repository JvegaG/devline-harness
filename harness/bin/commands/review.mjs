import { loadProfile } from '../profile.mjs';
import { csv, fail, numberOf, required, requiredText } from '../lib/args.mjs';
import { knownFailuresText, openFindings, openFindingsReason } from '../lib/deferral.mjs';
import { authorLinesByFamily, evaluateGate, hasStaleAuthors, independenceReason, parseNumstat, reviewPasses, reviewerPlan, verdictText, openCriteria } from '../lib/gate.mjs';
import { runCommand } from '../lib/exec.mjs';
import { POLICY, append, readEvents } from '../lib/ledger.mjs';
import { countPushes, isCommitHash, pendingPush, pushBudget, pushHistory, readPullRequest, reviewGap } from '../lib/pull-request.mjs';
import { availableProviders, externalProviders } from '../lib/provider-choice.mjs';
import { providerStatus } from '../lib/quota.mjs';
import { latestQuality } from '../lib/runs.mjs';
import { computeStats } from '../lib/stats.mjs';
import { FAMILIES, modelOf, reviewerOf } from '../lib/vocabulary.mjs';
import { changeContext, parseAuthorLines, sourceText } from './context.mjs';

function commitAuthorLines({ dir, by }) {
  required({ dir }, 'dir');
  const numstat = Object.fromEntries(String(by).split(';').filter(Boolean).map((pair) => {
    const [family, shas] = pair.split('=');
    if (!FAMILIES.includes(family)) fail(`familia «${family}» desconocida: usa ${FAMILIES.join(', ')} (Sonnet y Opus son claude)`);
    return [family, csv(shas).flatMap((sha) => parseNumstat(runCommand('git', ['show', '--numstat', '-z', '--format=', sha], dir)))];
  }));
  return authorLinesByFamily(numstat, loadProfile(dir).testPatterns ?? []);
}

function gapOf({ flags, size, passes }) {
  if (!flags.pr || !passes.length) return null;
  if (!size) return 'con --files no se comprueba qué commit se revisó: usa solo --pr';
  return reviewGap({ dir: flags.dir, source: size.source, sha: passes.at(-1).sha });
}

/** Con PR manda el ledger: quien pide el veredicto no puede atribuir la revisión a quien no la hizo. */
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
  return provider ? `⚠ ${reviewer} es experimental: nadie lo ha probado aquí con una cuenta real` : null;
}

/** Por qué no hay un revisor de otra familia, proveedor a proveedor, y qué se hace entonces. */
function missingText(plan) {
  const why = externalProviders().map((provider) => ({ provider, status: providerStatus(provider) }))
    .filter(({ status }) => !status.available)
    .map(({ provider, status }) => `${provider.name}: ${status.reason}`);
  const same = plan.sameFamily ? ' Revisará Claude lo que escribió Claude: Opus con contexto limpio, y record --same-family. El veredicto lo dirá.' : '';
  return `${why.join('; ') || 'No hay más proveedores configurados'}. ${plan.sameFamily ? 'Falta un revisor de otra familia.' : 'Falta el segundo revisor.'}${same}`;
}

export const reviewCommands = {
  authors({ flags }) {
    requiredText(flags, 'repo', 'pr');
    if (!flags.lines && !flags.by) fail('uso: authors --repo R --pr N (--by "gpt=<sha,…>;claude=<sha,…>" --dir D | --lines gpt=N,claude=N)');
    const lines = flags.by ? commitAuthorLines(flags) : parseAuthorLines(flags.lines);
    append({ type: 'authors', repo: flags.repo, pr: String(flags.pr), run: flags.run ?? null, lines });
    console.log(`autoría registrada: ${Object.entries(lines).map(([k, v]) => `${k}=${v}`).join(', ')} líneas`);
  },

  reviewers({ flags }) {
    const { profile, events, size, authorLines, files } = changeContext(flags);
    const plan = reviewerPlan({ profile, files, authorLines, external: availableProviders().map(({ id }) => id) });
    const why = plan.reasons.length ? `segundo revisor por: ${plan.reasons.join(', ')}` : 'un revisor basta (sin rutas sensibles ni autores mezclados)';
    console.log([
      plan.reviewers.join(','),
      `${why}${plan.author ? '' : authorLines ? '' : '; autoría desconocida: regístrala con trust.mjs authors antes de revisar'}`,
      ...plan.reviewers.map(experimentalText),
      plan.incomplete ? missingText(plan) : null,
      size ? sourceText(size.source) : null,
      flags.pr ? knownFailuresText(events, profile.repo, flags.pr) : null,
    ].filter(Boolean).join('\n'));
  },

  /** Para una revisión que no dio informe registrable; lo normal es `record`, que anota también la seguridad. */
  reviewed({ flags }) {
    requiredText(flags, 'repo', 'pr', 'agents', 'sha');
    if (!isCommitHash(flags.sha)) fail('--sha debe ser el hash completo del commit revisado (git rev-parse <rama>)');
    append({ type: 'reviewed', repo: flags.repo, pr: String(flags.pr), agents: csv(flags.agents).map(reviewerOf), model: flags.model === undefined ? null : modelOf(flags.model),
      sha: flags.sha, sameFamily: Boolean(flags['same-family']), security: false });
    console.log('revisores registrados, sin apartado de seguridad: el veredicto lo dirá');
  },

  quality({ flags }) {
    requiredText(flags, 'repo');
    if (flags.get) {
      const q = latestQuality(readEvents(), flags.repo, flags.module === true ? undefined : flags.module);
      return console.log(q ? JSON.stringify(q) : 'sin nota');
    }
    requiredText(flags, 'module', 'score', 'rater');
    const score = numberOf('--score', flags.score);
    append({ type: 'quality', repo: flags.repo, pr: flags.pr ?? null, module: flags.module, score, rater: flags.rater, deductions: flags.deductions ?? null });
    console.log(score < POLICY.polish.triggerBelow ? `nota ${score} (${flags.rater}) < ${POLICY.polish.triggerBelow}: recomendar /polish <rama> ${flags.module}` : 'nota registrada');
  },

  verdict({ flags }) {
    const { input, size, known } = gateInput(flags);
    const result = evaluateGate(input);
    if (flags.json) return console.log(JSON.stringify({ ...result, knownFailures: known ? known.split('\n') : [] }, null, 2));
    console.log(verdictText(result, { pr: flags.pr, kind: flags.kind }));
    if (known) console.log(known);
    if (size) console.log(`Tamaño: ${size.lines} líneas reales en ${size.files} archivos (brutas: ${size.rawLines} en ${size.rawFiles}; tests, lockfiles, generado, datos y docs no cuentan).\n${sourceText(size.source)}`);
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
