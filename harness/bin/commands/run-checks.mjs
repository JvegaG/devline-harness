import { rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import { loadProfile } from '../profile.mjs';
import { UsageError, csv, fail, requiredText } from '../lib/args.mjs';
import { runCommand } from '../lib/exec.mjs';
import { baseRef } from '../lib/refs.mjs';
import { ignoreReports } from '../lib/report-ignore.mjs';
import { changedAcceptance, currentBranch, currentSession, freezeFiles, git, gitPaths, inside, missingChecks, readJson, registerRun, runLocation, saveRun, writeJson } from '../lib/run-record.mjs';
import { changedSince, snapshot } from '../lib/snapshot.mjs';

const NO_RUN = 'There is no open run here. Start it with open --run <run>; if its code already exists, add --manual "<how each criterion is checked>"';
const now = () => new Date().toISOString();
const head = (dir) => git(dir, 'rev-parse', 'HEAD').trim();
const treeOf = (dir) => snapshot(dir) ?? fail(`Cannot snapshot ${dir}`);

function reject(message) {
  console.error(message);
  process.exitCode = 2;
}

function changedFromBase(dir, base) {
  let mergeBase;
  try { mergeBase = git(dir, 'merge-base', '--', base, 'HEAD').trim(); } catch { return null; }
  return [
    ...gitPaths(git(dir, 'diff', '--no-renames', '--name-only', '-z', mergeBase, 'HEAD', '--')),
    ...gitPaths(git(dir, 'diff', '--cached', '--no-renames', '--name-only', '-z', 'HEAD', '--')),
    ...gitPaths(git(dir, 'diff', '--no-renames', '--name-only', '-z', '--')),
    ...gitPaths(git(dir, 'ls-files', '--others', '--exclude-standard', '-z')),
  ];
}

function gatesFor(dir, base, acceptance) {
  const changed = changedFromBase(dir, base)?.map((file) => resolve(dir, file));
  const stacks = loadProfile(dir).stacks.map((stack) => ({ ...stack, cwd: resolve(dir, stack.dir) }));
  const scoped = changed?.length && changed.every((file) =>
    stacks.some(({ cwd }) => (cwd !== dir || stacks.length === 1) && inside(cwd, file)));
  const gates = new Map();
  function add(cwd, command) {
    if (command) gates.set(JSON.stringify([cwd, command]), { cwd, command });
  }
  for (const { cwd, gates: commands } of stacks) {
    if (scoped && !changed.some((file) => inside(cwd, file))) continue;
    for (const name of ['typecheck', 'lint', 'test']) add(cwd, commands[name]);
  }
  add(dir, acceptance?.command);
  return gates.values();
}

function shell(dir, command) {
  try {
    runCommand('sh', ['-c', `exec 2>&1\n${command}`], dir);
    return null;
  } catch (error) {
    return error;
  }
}

function runGate({ cwd, command }) {
  const start = performance.now();
  const error = shell(cwd, command);
  console.log(`${error ? '✗' : '✓'} ${command} (${((performance.now() - start) / 1000).toFixed(2)}s)`);
  if (error) console.log((error.stdout?.trimEnd() || error.message).split('\n').slice(-40).join('\n'));
  return !error;
}

function stopHookRegistered(settings) {
  try {
    return readJson(settings)?.hooks?.Stop?.some((group) => group.hooks?.some((hook) => hook.command?.includes('stop-check.sh')));
  } catch {
    return false;
  }
}

function rememberUnfreeze({ dir, history, record }, reason, abandoned = false) {
  const entry = { branch: currentBranch(dir), run: record.run, reason, at: now(), ...(abandoned && { abandoned }) };
  writeJson(history, [...readJson(history, []), entry]);
}

function runChecks(dir, base, record) {
  const before = treeOf(dir);
  const gates = [...gatesFor(dir, base, record.acceptance)];
  if (!gates.length) console.log('No commands to run');
  const results = gates.map(runGate);
  const tree = snapshot(dir);
  if (!tree) return { error: 'Cannot snapshot the code after checks' };
  const edited = changedSince(dir, before, tree);
  if (edited.length) return { error: `Files changed while checks ran: ${edited.join(', ')}. Run checks again; if the checks themselves write them, add them to .gitignore` };
  const broken = changedAcceptance(dir, record);
  if (broken.length) return { error: `Acceptance tests changed: ${broken.join(', ')}` };
  if (results.includes(false)) return { error: 'Checks failed' };
  return { checks: { tree, sha: head(dir), at: now() } };
}

const actions = {
  open({ dir, file, record, flags, save }) {
    requiredText(flags, 'run');
    if (flags.manual !== undefined) requiredText(flags, 'manual');
    if (record && record.run !== flags.run) fail(`Run ${record.run} is already open in ${dir}: finish it, or drop it with close --abandon "<why>"`);
    ignoreReports(dir);
    const session = currentSession();
    if (record) {
      save({ session, ...(flags.manual !== undefined && { manual: flags.manual }) });
      if (flags.manual !== undefined) console.log('Updated the manual criteria');
    } else writeJson(file, {
      run: flags.run, session, manual: flags.manual ?? null, acceptance: null,
      checks: null, pause: null, blocks: 0, opened: treeOf(dir),
    });
    if (!registerRun(dir)) console.warn('⚠ No valid Claude session id. The Stop hook will not watch this run.');
    const settings = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json');
    const [plugin, old] = [Boolean(process.env.DEVLINE_PLUGIN), stopHookRegistered(settings)];
    if (!plugin && !old) console.warn(`⚠ The Stop hook is not registered in ${settings}: install the devline plugin, which brings it`);
    if (plugin && old) console.warn(`⚠ ${settings} also has the hooks from before the plugin, so each one runs twice. How to take them out: https://github.com/JvegaG/devline-harness/blob/main/docs/en/migrating.md`);
    console.log(`Run ${flags.run} is open`);
  },

  freeze({ dir, flags, record, save }) {
    requiredText(flags, 'tests', 'command');
    if (record.acceptance) fail('Acceptance tests are already frozen. Use unfreeze with the owner’s approval.');
    const paths = csv(flags.tests).map((path) => path.trim()).filter(Boolean);
    if (!paths.length) fail('--tests must name at least one path');
    const commit = head(dir);
    const files = freezeFiles(dir, commit, paths);
    const error = shell(dir, flags.command);
    if (!error) fail('Acceptance tests pass before the code exists, so they check nothing');
    if (!Number.isInteger(error.status) || [126, 127].includes(error.status)) fail('The acceptance command does not run');
    const acceptance = { commit, command: flags.command, files };
    const changed = changedAcceptance(dir, { acceptance });
    if (changed.length) fail(`Acceptance tests changed while the command ran: ${changed.join(', ')}`);
    save({ acceptance, checks: null });
    console.log(`Froze ${Object.keys(files).length} acceptance file(s)`);
  },

  unfreeze(context) {
    const { flags, save } = context;
    requiredText(flags, 'reason');
    rememberUnfreeze(context, flags.reason);
    save({ acceptance: null, checks: null });
    console.log('Put the reason in the body of the PR. Only the owner can allow unfreezing.');
  },

  checks({ dir, flags, record, save, validate }) {
    if (flags.base !== undefined) requiredText(flags, 'base');
    if (!record.acceptance && !record.manual) return reject('Freeze acceptance tests or open with manual criteria before running checks');
    const broken = changedAcceptance(dir, record);
    if (broken.length) return reject(`Acceptance tests changed: ${broken.join(', ')}`);
    let checks;
    try {
      save({ checks: null });
      const result = runChecks(dir, baseRef(flags.base ?? 'main', { dir, exec: runCommand }), record);
      ({ checks } = result);
      if (result.error) {
        validate();
        return reject(result.error);
      }
      save({ checks, pause: null, blocks: 0 });
    } catch (error) {
      if (error instanceof UsageError) return reject(error.message);
      throw error;
    }
    const { sha } = checks;
    console.log(`Checks green on ${sha.slice(0, 7)}${git(dir, 'status', '--porcelain') ? ' (with uncommitted changes)' : ''}`);
  },

  pause({ dir, flags, save }) {
    requiredText(flags, 'reason');
    save({ pause: { tree: treeOf(dir), reason: flags.reason } });
    console.log(`Paused: ${flags.reason}`);
  },

  close(context) {
    const { dir, file, flags, record } = context;
    if (flags.abandon !== undefined) {
      requiredText(flags, 'abandon');
      if (record.acceptance) rememberUnfreeze(context, flags.abandon, true);
    } else {
      const missing = missingChecks(dir, record);
      if (missing) return reject(missing);
    }
    rmSync(file);
    registerRun(dir, false, record.session);
    console.log(flags.abandon ? `Abandoned ${record.run}: ${flags.abandon}` : `Closed ${record.run}`);
  },
};

export const runCheckCommands = Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, ({ flags }) => {
  requiredText(flags, 'dir');
  const location = runLocation(flags.dir);
  const record = readJson(location.file);
  if (!record && name !== 'open') {
    if (name === 'close' || name === 'checks') return reject(NO_RUN);
    fail(NO_RUN);
  }
  const save = (fields) => saveRun(location.file, record, fields, { checkAcceptance: name === 'checks' });
  action({ ...location, flags, record, save, validate: () => save() });
}]));
