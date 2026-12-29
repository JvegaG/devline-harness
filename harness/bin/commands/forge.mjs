import { existsSync, readFileSync } from 'node:fs';

import { loadProfile } from '../profile.mjs';
import { fail, numberOf, oneOf, requiredText } from '../lib/args.mjs';
import { diffAgainst, publishedBy } from '../lib/added-lines.mjs';
import { backupPath } from '../lib/bite.mjs';
import { runCommand } from '../lib/exec.mjs';
import { gitleaksFindings } from '../lib/gitleaks.mjs';
import { loadForgeState, resumePlan } from '../lib/forge-state.mjs';
import { measureSize, parseNumstat } from '../lib/gate.mjs';
import { currentDelivery, deliveryText } from '../lib/delivery.mjs';
import { POLICY, append, readEvents } from '../lib/ledger.mjs';
import { PROVIDERS, providerOf } from '../lib/providers.mjs';
import { externalProviders, isOff } from '../lib/provider-choice.mjs';
import { providerStatus, quotaClear } from '../lib/quota.mjs';
import { findReuse } from '../lib/reuse.mjs';
import { budgetText, iterationBudget } from '../lib/runs.mjs';
import { findSecrets, safePath } from '../lib/secrets.mjs';

const CAUSES = ['gate', 'acceptance', 'review', 'judge', 'conflict', 'quota', 'skip'];

function sizeReport({ dir, base }) {
  const size = measureSize(parseNumstat(runCommand('git', ['diff', '--numstat', '-z', `${base}...HEAD`], dir)));
  const { maxDiffLines, maxFiles } = POLICY.levels.N2;
  const over = size.lines > maxDiffLines || size.files > maxFiles;
  const verdict = over ? `Supera el techo (${maxDiffLines}/${maxFiles}): partir en un stack antes del PR.` : `Dentro del techo (${maxDiffLines}/${maxFiles}).`;
  return { over, text: `${size.lines} líneas reales en ${size.files} archivos (brutas: ${size.rawLines} en ${size.rawFiles}).\n${verdict}` };
}

/** Lo propio más lo de gitleaks, sin repetir la misma línea. */
function leaksOf(target) {
  const own = findSecrets(publishedBy({ ...target, exec: runCommand }));
  const other = gitleaksFindings({ ...target, exec: runCommand });
  const seen = new Set(own.secrets.map(({ file, line }) => `${file}:${line}`));
  return { ...own, secrets: [...own.secrets, ...(other ?? []).filter(({ file, line }) => !seen.has(`${file}:${line}`))], onlyOwn: !other };
}

/** `bite` se cortó y dejó una línea rota en el código: publicarla sería publicar el fallo. */
function interruptedBite(dir) {
  const backup = backupPath(runCommand('git', ['rev-parse', '--absolute-git-dir'], dir).trim());
  return existsSync(backup) ? `⚠ bite.mjs se cortó y pudo dejar una línea rota en ${JSON.parse(readFileSync(backup, 'utf8')).path}. Ejecútalo otra vez antes de publicar: restaura el archivo o dice qué línea corregir.` : null;
}

function secretsReport({ secrets, toConfirm, onlyOwn }) {
  const place = ({ file, line, kind, commit }) => `  - ${safePath(file)}:${line} ${kind}${commit ? ` (commit ${commit})` : ''}`;
  return [
    secrets.length ? `⚠ ${secrets.length} posible(s) secreto(s). No se sube nada hasta quitarlos también del historial de la rama:` : 'Sin secretos en lo que se va a publicar, ni en los commits intermedios.',
    ...secrets.map(place),
    ...(onlyOwn ? ['gitleaks no está instalado: solo se ha mirado con los patrones propios, que ven menos.'] : []),
    ...(toConfirm.length ? [`⚠ ${toConfirm.length} dato(s) por confirmar: que sean ejemplos y no direcciones o contraseñas reales:`, ...toConfirm.map(place)] : []),
  ].join('\n');
}

function reuseReport({ created, repeated }) {
  return [
    `${created.length} declaración(es) nueva(s)${repeated.length ? `; ⚠ ${repeated.length} ya existe(n) en otro sitio, reutiliza o explica por qué no:` : ', ninguna con el nombre o el valor de otra.'}`,
    ...repeated.map(({ own, other, why }) => `  - ${own.name} (${safePath(own.file)}:${own.line}) ↔ ${safePath(other.file)}:${other.line} · ${why}`),
  ].join('\n');
}

export const forgeCommands = {
  size({ flags }) {
    requiredText(flags, 'dir');
    const { over, text } = sizeReport({ dir: flags.dir, base: flags.base ?? 'main' });
    console.log(text);
    if (over) process.exitCode = 2;
  },

  /** Lo que se comprueba antes de publicar, sin gastar un modelo: tamaño, secretos y duplicados. */
  preflight({ flags }) {
    requiredText(flags, 'dir');
    const target = { dir: flags.dir, base: flags.base ?? 'main' };
    const tests = (loadProfile(flags.dir).testPatterns ?? []).map((p) => new RegExp(p));
    const { added, removed } = diffAgainst({ ...target, exec: runCommand });
    const size = sizeReport(target);
    const leaks = leaksOf(target);
    const interrupted = interruptedBite(flags.dir);
    console.log([interrupted, size.text, secretsReport(leaks), reuseReport(findReuse({ added, removed, exec: runCommand, dir: flags.dir, isTest: (file) => tests.some((re) => re.test(file)) }))].filter(Boolean).join('\n'));
    if (interrupted || size.over || leaks.secrets.length) process.exitCode = 2;
  },

  cost({ flags }) {
    requiredText(flags, 'harness', 'run', 'repo');
    append({ type: 'cost', harness: flags.harness, run: flags.run, repo: flags.repo,
      claudeTokens: numberOf('--claude-tokens', flags['claude-tokens'] ?? 0), externalCalls: numberOf('--external-calls', flags['external-calls'] ?? 0),
      outcome: flags.outcome ?? null });
    console.log('coste registrado');
  },

  iter({ flags }) {
    requiredText(flags, 'harness', 'run', 'repo', 'round', 'agent', 'cause', 'reason');
    const round = numberOf('--round', flags.round);
    append({ type: 'iter', harness: flags.harness, run: flags.run, repo: flags.repo, lang: flags.lang ?? null,
      round, agent: flags.agent, task: flags.task ?? null, cause: oneOf('--cause', flags.cause, CAUSES),
      reason: flags.reason, fix: flags.fix ?? null });
    if (flags.harness !== 'forge') return console.log('iteración registrada');
    const budget = iterationBudget(readEvents(), { run: flags.run, round, task: flags.task });
    console.log(`iteración registrada · ${budgetText(budget)}`);
    if (budget.exhausted) process.exitCode = 3;
  },

  iterations({ flags }) {
    requiredText(flags, 'run');
    const rows = readEvents().filter((e) => e.type === 'iter' && e.run === flags.run);
    if (!rows.length) return console.log(`Run ${flags.run}: sin iteraciones (todo salió a la primera).`);
    const rounds = new Set(rows.map((e) => e.round));
    const count = (key) => Object.entries(rows.reduce((acc, e) => ({ ...acc, [e[key]]: (acc[e[key]] ?? 0) + 1 }), {}))
      .map(([k, n]) => `${k} ${n}`).join(' · ');
    console.log(`**${rows[0].harness} · ${flags.run}**: ${rounds.size} iteración(es), ${rows.length} corrección(es).`);
    console.log(`Por causa: ${count('cause')}. Por agente: ${count('agent')}.\n`);
    console.log('| Vuelta | Agente | Tarea | Causa | Razón | Arreglo |');
    console.log('|---|---|---|---|---|---|');
    for (const e of rows) console.log(`| ${e.round} | ${e.agent} | ${e.task ?? '-'} | ${e.cause} | ${e.reason} | ${e.fix ?? '-'} |`);
  },

  /** A quién se le puede encargar trabajo ahora, en orden. Sale con 4 si solo queda Claude. */
  quota({ flags }) {
    const external = externalProviders();
    if (flags.clear) {
      const chosen = flags.clear === true ? external : [providerOf(flags.clear) ?? fail(`no hay ningún proveedor «${flags.clear}»`)];
      chosen.forEach(quotaClear);
      return console.log(`cuota: estado borrado (${chosen.map(({ name }) => name).join(', ')})`);
    }
    const rows = external.map((provider) => ({ provider, status: providerStatus(provider) }));
    for (const { provider, status } of rows) console.log(`${provider.id}: ${status.reason ?? 'disponible'}${provider.experimental ? ' (experimental)' : ''}`);
    for (const { id } of PROVIDERS.filter((provider) => isOff(provider) && provider.installed())) console.log(`${id}: experimental, apagado (para usarlo, añádalo a providers.order en policy.json)`);
    const ready = rows.filter(({ status }) => status.available).map(({ provider }) => provider.id);
    console.log(ready.length ? `Escribe primero: ${ready[0]}. Después: ${[...ready.slice(1), 'claude'].join(', ')}` : 'Solo Claude: escribe y revisa Claude');
    if (!ready.length) process.exitCode = 4;
  },

  /** ¿Terminó su autor este bloque? Sale con 0 solo si lo confirmó. */
  delivery({ flags }) {
    requiredText(flags, 'dir', 'label');
    const delivery = currentDelivery(flags.dir, flags.label);
    if (!delivery) fail(`no hay ningún encargo con la etiqueta ${flags.label} en ${flags.dir}`);
    console.log(delivery.state === 'running' ? `running: ${delivery.name} sigue trabajando` : `${delivery.state}: ${deliveryText(delivery)}`);
    if (delivery.state !== 'done') process.exitCode = 6;
  },

  resume({ flags }) {
    requiredText(flags, 'dir', 'run');
    const state = loadForgeState(flags.dir, flags.run);
    if (!state) fail(`no hay estado de /forge para ${flags.run} en ${flags.dir}/.harness-out`);
    const plan = resumePlan(state, (label) => currentDelivery(flags.dir, label));
    const list = (ids) => (ids.length ? ids.join(', ') : '—');
    console.log([
      `Run ${flags.run} · fase ${plan.phase} · vuelta ${plan.round} de ${plan.maxIterations ?? '?'} · último verde ${plan.greenSha ?? '—'}`,
      `Hechos: ${list(plan.done)}`,
      `Entregados y confirmados (a la verificación final): ${list(plan.delivered)}`,
      `Su autor sigue con ellos (no relanzar): ${list(plan.stillRunning)}`,
      `A medias, los termina Claude sobre lo que haya: ${plan.toFinish.length ? '' : '—'}`,
      ...plan.toFinish.map(({ id, delivery }) => `  - ${id}: ${deliveryText(delivery)}`),
      `A relanzar: ${list(plan.toRelaunch)}`,
      `Pendientes: ${list(plan.pending)}`,
    ].join('\n'));
  },
};
