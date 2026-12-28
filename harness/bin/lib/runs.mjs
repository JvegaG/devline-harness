import { POLICY } from './ledger.mjs';

export function iterationBudget(events, { run, round, task }) {
  const { maxIterations, switchStrategyAfter } = POLICY.forge;
  const rounds = events.filter((e) => e.type === 'iter' && e.run === run && e.task === task).map((e) => e.round);
  const streak = countTrailingStreak([...new Set(rounds)].sort((a, b) => a - b));
  return {
    round,
    max: maxIterations,
    exhausted: round >= maxIterations,
    switchStrategy: Boolean(task) && streak >= switchStrategyAfter,
    streak,
  };
}

function countTrailingStreak(sortedRounds) {
  let streak = 0;
  for (let i = sortedRounds.length - 1; i >= 0; i--) {
    if (i < sortedRounds.length - 1 && sortedRounds[i] !== sortedRounds[i + 1] - 1) break;
    streak++;
  }
  return streak;
}

export function budgetText(budget) {
  const head = `vuelta ${budget.round} de ${budget.max}`;
  if (budget.exhausted) return `${head}: tope alcanzado. Para y avisa al dueño con el bloqueo y la estrategia propuesta.`;
  if (budget.switchStrategy) return `${head}: ${budget.streak} correcciones seguidas en la misma tarea. Cambia de estrategia (otro escritor, partir la tarea o resolver tú la parte difícil).`;
  return `${head}.`;
}

export function latestQuality(events, repo, module) {
  return events.filter((e) => e.type === 'quality' && e.repo === repo && (!module || e.module === module)).at(-1) ?? null;
}

const moduleOf = (file) => (file?.includes('/') ? file.slice(0, file.lastIndexOf('/')) : file ?? null);

export function polishCandidates(events, repo) {
  const triggerBelow = POLICY.polish.triggerBelow;
  const inRepo = (e) => !repo || e.repo === repo;
  const modules = new Map();
  const touch = (r, m) => {
    const key = `${r}|${m}`;
    if (!modules.has(key)) modules.set(key, { repo: r, module: m, score: null, rater: null, iterations: 0, style: 0 });
    return modules.get(key);
  };

  for (const e of events.filter((x) => x.type === 'quality' && inRepo(x))) Object.assign(touch(e.repo, e.module), { score: e.score, rater: e.rater ?? null });
  for (const e of events.filter((x) => x.type === 'iter' && x.harness === 'forge' && x.cause !== 'quota' && x.task && inRepo(x))) touch(e.repo, e.task).iterations++;
  const styleLabels = new Set(events.filter((e) => e.type === 'label' && e.label === 'style').map((e) => e.id));
  for (const e of events.filter((x) => x.type === 'finding' && inRepo(x) && x.file && (x.severity === 'low' || styleLabels.has(x.id)))) {
    touch(e.repo, moduleOf(e.file)).style++;
  }

  return [...modules.values()]
    .filter((m) => m.score !== null && m.score < triggerBelow)
    .sort((a, b) => a.score - b.score || b.iterations + b.style - (a.iterations + a.style));
}
