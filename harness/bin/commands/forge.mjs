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
import { baseRef } from '../lib/refs.mjs';
import { findReuse } from '../lib/reuse.mjs';
import { changedAcceptance, currentBranch, currentSession, readJson, registerRun, runLocation, saveRun } from '../lib/run-record.mjs';
import { budgetText, iterationBudget } from '../lib/runs.mjs';
import { findSecrets, safePath } from '../lib/secrets.mjs';

const CAUSES = ['gate', 'acceptance', 'review', 'judge', 'conflict', 'quota', 'skip'];

function sizeReport({ dir, base }) {
  const size = measureSize(parseNumstat(runCommand('git', ['diff', '--numstat', '-z', `${base}...HEAD`], dir)));
  const { maxDiffLines, maxFiles } = POLICY.levels.N2;
  const over = size.lines > maxDiffLines || size.files > maxFiles;
  const verdict = over ? `Over the ceiling (${maxDiffLines}/${maxFiles}): split it into a stack before the PR.` : `Within the ceiling (${maxDiffLines}/${maxFiles}).`;
  return { over, text: `${size.lines} real lines in ${size.files} files (raw: ${size.rawLines} in ${size.rawFiles}).\n${verdict}` };
}

/** Our own findings plus gitleaks', without repeating the same line. */
function leaksOf(target) {
  const published = publishedBy({ ...target, exec: runCommand });
  const own = findSecrets(published);
  const other = gitleaksFindings({ ...target, exec: runCommand });
  const seen = new Set(own.secrets.map(({ file, line }) => `${file}:${line}`));
  return { ...own, secrets: [...own.secrets, ...(other ?? []).filter(({ file, line }) => !seen.has(`${file}:${line}`))], onlyOwn: !other, unread: published.unread };
}

const comparison = ({ dir, base = 'main' }) => ({ dir, base: baseRef(base, { dir, exec: runCommand }) });

/** `bite` was cut and left a broken line in the code: publishing it would publish the failure. */
function interruptedBite(dir) {
  const backup = backupPath(runCommand('git', ['rev-parse', '--absolute-git-dir'], dir).trim());
  return existsSync(backup) ? `⚠ devline bite was cut and may have left a broken line in ${JSON.parse(readFileSync(backup, 'utf8')).path}. Run it again before publishing: it restores the file or says which line to fix.` : null;
}

function secretsReport({ secrets, toConfirm, onlyOwn, unread }) {
  const place = ({ file, line, kind, commit }) => `  - ${safePath(file)}:${line} ${kind}${commit ? ` (commit ${commit})` : ''}`;
  return [
    secrets.length ? `⚠ ${secrets.length} possible secret(s). Nothing is pushed until they are also out of the branch history:` : 'No secrets in what will be published, nor in the commits in between.',
    ...secrets.map(place),
    ...(onlyOwn ? ['gitleaks is not installed: only our own patterns were used, and they see less.'] : []),
    ...(unread.length ? [`⚠ Git treats these as binary, so nobody searched them for secrets. If one is text, look at it and at .gitattributes:`, ...unread.map((notice) => `  - ${safePath(notice)}`)] : []),
    ...(toConfirm.length ? [`⚠ ${toConfirm.length} item(s) to confirm: that they are examples and not real addresses or passwords:`, ...toConfirm.map(place)] : []),
  ].join('\n');
}

function reuseReport({ created, repeated }) {
  return [
    `${created.length} new declaration(s)${repeated.length ? `; ⚠ ${repeated.length} already exist elsewhere, reuse them or explain why not:` : ', none with the name or the value of another one.'}`,
    ...repeated.map(({ own, other, why }) => `  - ${own.name} (${safePath(own.file)}:${own.line}) ↔ ${safePath(other.file)}:${other.line} · ${why}`),
  ].join('\n');
}

export const forgeCommands = {
  size({ flags }) {
    requiredText(flags, 'dir');
    const { over, text } = sizeReport(comparison(flags));
    console.log(text);
    if (over) process.exitCode = 2;
  },

  /** What is checked before publishing, without spending a model: size, secrets and duplicates. */
  preflight({ flags }) {
    requiredText(flags, 'dir');
    const { dir, file, history } = runLocation(flags.dir);
    const record = readJson(file);
    const changed = changedAcceptance(dir, record);
    if (changed.length) {
      console.log(`⚠ Acceptance tests changed: ${changed.join(', ')}`);
      process.exitCode = 2;
    }
    const entries = readJson(history, []);
    const branch = entries.length && currentBranch(dir);
    for (const entry of entries.filter((entry) => entry.branch === branch)) {
      const event = entry.abandoned ? 'A run with frozen acceptance tests was abandoned' : 'The acceptance tests were unfrozen';
      console.log(`⚠ ${event} (run ${entry.run}, ${entry.at.slice(0, 10)}), say it in the PR: ${entry.reason}`);
    }
    const target = comparison(flags);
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
    console.log('cost recorded');
  },

  iter({ flags }) {
    requiredText(flags, 'harness', 'run', 'repo', 'round', 'agent', 'cause', 'reason');
    const round = numberOf('--round', flags.round);
    append({ type: 'iter', harness: flags.harness, run: flags.run, repo: flags.repo, lang: flags.lang ?? null,
      round, agent: flags.agent, task: flags.task ?? null, cause: oneOf('--cause', flags.cause, CAUSES),
      reason: flags.reason, fix: flags.fix ?? null });
    if (flags.harness !== 'forge') return console.log('iteration recorded');
    const budget = iterationBudget(readEvents(), { run: flags.run, round, task: flags.task });
    console.log(`iteration recorded · ${budgetText(budget)}`);
    if (budget.exhausted) process.exitCode = 3;
  },

  iterations({ flags }) {
    requiredText(flags, 'run');
    const rows = readEvents().filter((e) => e.type === 'iter' && e.run === flags.run);
    if (!rows.length) return console.log(`Run ${flags.run}: no iterations (everything worked the first time).`);
    const rounds = new Set(rows.map((e) => e.round));
    const count = (key) => Object.entries(rows.reduce((acc, e) => ({ ...acc, [e[key]]: (acc[e[key]] ?? 0) + 1 }), {}))
      .map(([k, n]) => `${k} ${n}`).join(' · ');
    console.log(`**${rows[0].harness} · ${flags.run}**: ${rounds.size} iteration(s), ${rows.length} fix(es).`);
    console.log(`By cause: ${count('cause')}. By agent: ${count('agent')}.\n`);
    console.log('| Round | Agent | Task | Cause | Reason | Fix |');
    console.log('|---|---|---|---|---|---|');
    for (const e of rows) console.log(`| ${e.round} | ${e.agent} | ${e.task ?? '-'} | ${e.cause} | ${e.reason} | ${e.fix ?? '-'} |`);
  },

  /** Who can be given work now, in order. Exits with 4 if only Claude is left. */
  quota({ flags }) {
    const external = externalProviders();
    if (flags.clear) {
      const chosen = flags.clear === true ? external : [providerOf(flags.clear) ?? fail(`there is no provider "${flags.clear}"`)];
      chosen.forEach(quotaClear);
      return console.log(`quota: state cleared (${chosen.map(({ name }) => name).join(', ')})`);
    }
    const rows = external.map((provider) => ({ provider, status: providerStatus(provider) }));
    for (const { provider, status } of rows) console.log(`${provider.id}: ${status.reason ?? 'available'}${provider.experimental ? ' (experimental)' : ''}`);
    for (const { id } of PROVIDERS.filter((provider) => isOff(provider) && provider.installed())) console.log(`${id}: experimental, off (to use it, add it to providers.order in policy.json)`);
    const ready = rows.filter(({ status }) => status.available).map(({ provider }) => provider.id);
    console.log(ready.length ? `Writes first: ${ready[0]}. Then: ${[...ready.slice(1), 'claude'].join(', ')}` : 'Only Claude: Claude writes and reviews');
    if (!ready.length) process.exitCode = 4;
  },

  /** Did its author finish this block? Exits with 0 only if it confirmed so. */
  delivery({ flags }) {
    requiredText(flags, 'dir', 'label');
    const delivery = currentDelivery(flags.dir, flags.label);
    if (!delivery) fail(`there is no work order with the label ${flags.label} in ${flags.dir}`);
    console.log(delivery.state === 'running' ? `running: ${delivery.name} is still working` : `${delivery.state}: ${deliveryText(delivery)}`);
    if (delivery.state !== 'done') process.exitCode = 6;
  },

  resume({ flags }) {
    requiredText(flags, 'dir', 'run');
    let location;
    try { location = runLocation(flags.dir); } catch (error) {
      if (error.status !== 128) throw error;
    }
    const record = location && readJson(location.file);
    const registered = record?.run === flags.run;
    if (registered) {
      saveRun(location.file, record, { session: currentSession() });
      registerRun(location.dir);
    }
    const state = loadForgeState(flags.dir, flags.run);
    if (!state && registered) return console.log(`Run ${flags.run} resumed`);
    if (!state) fail(`there is no /forge state for ${flags.run} in ${flags.dir}/.harness-out`);
    const plan = resumePlan(state, (label) => currentDelivery(flags.dir, label));
    const list = (ids) => (ids.length ? ids.join(', ') : '—');
    console.log([
      `Run ${flags.run} · phase ${plan.phase} · round ${plan.round} of ${plan.maxIterations ?? '?'} · last green ${plan.greenSha ?? '—'}`,
      `Done: ${list(plan.done)}`,
      `Delivered and confirmed (to the final check): ${list(plan.delivered)}`,
      `Their author is still on them (do not relaunch): ${list(plan.stillRunning)}`,
      `Half done, Claude finishes them from what is there: ${plan.toFinish.length ? '' : '—'}`,
      ...plan.toFinish.map(({ id, delivery }) => `  - ${id}: ${deliveryText(delivery)}`),
      `To relaunch: ${list(plan.toRelaunch)}`,
      `Pending: ${list(plan.pending)}`,
    ].join('\n'));
  },
};
