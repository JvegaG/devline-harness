import { copyFileSync, existsSync, lstatSync, mkdirSync, readlinkSync, realpathSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';

import { csv, fail } from './lib/args.mjs';
import { isMain } from './lib/is-main.mjs';
import { DATA_DIR } from './lib/paths.mjs';
import { readJson, writeJson } from './lib/run-record.mjs';

const GROUPS = {
  merge: ['gh pr merge *', 'gh api */merge*', 'gh api *mergePullRequest*', 'gh api *enablePullRequestAutoMerge*'].map((rule) => `Bash(${rule})`),
  secrets: ['.env', '.env.local', '.env.*.local', '.env.development', '.env.production', '.env.staging', '.env.test']
    .map((name) => `Read(//**/${name})`).concat(['Read(~/.ssh/**)', 'Read(~/.aws/**)', 'Read(~/.gnupg/**)']),
  discard: ['git * --hard*', 'git checkout -- *', 'git checkout .', 'git restore *', 'git clean *', 'git stash drop *', 'git stash clear *'].map((rule) => `Bash(${rule})`),
};
const GUARDS = join(DATA_DIR, 'guards.json');
const ok = (message) => console.log(`  ✓ ${message}`);

function saveSettings(file, settings) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  if (existsSync(file)) copyFileSync(file, `${file}.bak-${stamp}`);
  writeJson(file, settings);
}

const SKILLS = ['forge', 'land', 'polish', 'calibrate'];
const AGENTS = ['implementer', 'e2e-tester', 'reviewer', 'scout', 'refactorer', 'judge'];
const LINKS = ['harness', ...SKILLS.map((name) => join('skills', name)), ...AGENTS.map((name) => join('agents', `${name}.md`))];
const OLD_HOOKS = ['protect-tests', 'stop-check'].map((name) => `bash ~/.claude/harness/bin/${name}.sh`);

/** The clone a link of the old installation points to, or null if it is something else. */
function cloneOf(path, name) {
  if (!lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) return null;
  const target = resolve(dirname(path), readlinkSync(path));
  return target.endsWith(sep + name) ? target.slice(0, -name.length - 1) : null;
}

/** Whoever deleted the clone first is left with links to nowhere: several to the same missing folder are ours too. */
function oldLinks(claudeDir) {
  const found = LINKS.map((name) => ({ path: join(claudeDir, name), root: cloneOf(join(claudeDir, name), name) })).filter(({ root }) => root);
  const together = (root) => found.filter((link) => link.root === root).length;
  return found.filter(({ root }) => existsSync(join(root, 'harness', 'bin', 'trust.mjs')) || (!existsSync(root) && together(root) > 1)).map(({ path }) => path);
}

/** Someone can have written the same hook in their own way: it is not ours to delete, but it runs the old harness too. */
function handWrittenHooks(settings) {
  const commands = Object.values(settings.hooks ?? {}).flat().flatMap((group) => group?.hooks ?? []).map((hook) => String(hook?.command ?? ''));
  return commands.filter((command) => !OLD_HOOKS.includes(command) && /harness\/bin\/(?:protect-tests|stop-check)\.sh/.test(command));
}

function withoutOldHooks(settings) {
  let removed = 0;
  for (const [event, groups] of Object.entries(settings.hooks ?? {})) {
    if (!Array.isArray(groups)) continue;
    const kept = groups.flatMap((group) => {
      if (!Array.isArray(group?.hooks)) return [group];
      const rest = group.hooks.filter((hook) => !OLD_HOOKS.includes(hook?.command));
      if (rest.length === group.hooks.length) return [group];
      removed += group.hooks.length - rest.length;
      return rest.length ? [{ ...group, hooks: rest }] : [];
    });
    if (kept.length) settings.hooks[event] = kept;
    else if (groups.length) delete settings.hooks[event];
  }
  if (removed && !Object.keys(settings.hooks).length) delete settings.hooks;
  return removed;
}

const NOT_FINISHED = 2;
const there = (path) => Boolean(lstatSync(path, { throwIfNoEntry: false }));

/** Takes out only what install.sh put. Real files and folders are never touched: they may be in use, or be the user's own. */
function uninstall(file, settings, path) {
  const claudeDir = dirname(path);
  const links = oldLinks(claudeDir);
  // The hooks run from this folder: if it is not our link, they protect an installation that stays.
  const harness = join(homedir(), '.claude', 'harness');
  const inUse = there(harness) && !links.includes(harness);
  const handWritten = handWrittenHooks(settings);
  const hooks = withoutOldHooks(settings);
  if (hooks && !inUse) {
    saveSettings(file, settings);
    ok(`${hooks} hook(s) taken out of ${file}`);
  }
  for (const link of links) {
    rmSync(link);
    ok(`Link removed: ${link}`);
  }
  const left = LINKS.filter((name) => there(join(claudeDir, name)));
  if (!hooks && !links.length && !left.length && !handWritten.length) ok(`Nothing of the old installation in ${claudeDir}`);
  if (left.length) console.log(`  ⚠ Left as they are, because install.sh did not create them:\n${left.map((name) => `      ${join(claudeDir, name)}`).join('\n')}`);
  if (hooks && inUse) console.log(`  ⚠ ${hooks} hook(s) left in ${file}: they run from ${harness}, which stays`);
  if (handWritten.length) console.log(`  ⚠ Hook(s) left in ${file}, because install.sh did not write them like this. They run the harness from before the plugin, so take them out by hand:\n${handWritten.map((command) => `      ${command}`).join('\n')}`);
  const skills = SKILLS.filter((name) => left.includes(join('skills', name)));
  if (skills.length) console.log(`  ⚠ With the plugin installed, ${skills.map((name) => `/${name}`).join(', ')} would still run those and not the plugin's: ${skills.map((name) => `/devline:${name}`).join(', ')}`);
  if (left.length || handWritten.length || (hooks && inUse)) process.exitCode = NOT_FINISHED;
}

function guards(file, settings, choice) {
  const groups = csv(choice);
  for (const group of groups) if (choice !== '--remove' && !Object.hasOwn(GROUPS, group)) fail(`Unknown guard group: ${group}`);
  const history = readJson(GUARDS, {});
  const owned = history[file] ?? [];
  const deny = settings.permissions?.deny ?? [];
  if (!Array.isArray(deny)) fail('permissions.deny must be an array');
  const remove = choice === '--remove';
  const affected = remove ? deny.filter((rule) => owned.includes(rule)) : [...new Set(groups.flatMap((group) => GROUPS[group]))].filter((rule) => !deny.includes(rule));
  if (affected.length) {
    (settings.permissions ??= {}).deny = remove ? deny.filter((rule) => !owned.includes(rule)) : [...deny, ...affected];
    saveSettings(file, settings);
    affected.forEach((rule) => ok(`${remove ? 'Removed' : 'Added'} ${rule}`));
  }
  if (remove && owned.length) delete history[file];
  else if (affected.length) history[file] = [...new Set([...owned, ...affected])];
  else return;
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  writeJson(GUARDS, history);
}

function main([action, path, choice, ...extra]) {
  if (!path || !['uninstall', 'guards'].includes(action)) fail('Usage: setup.mjs <uninstall|guards> <settings.json> [groups|--remove]');
  if (extra.length) fail('Guard groups must be separated by commas');
  // Whoever keeps their settings in another folder has a link here: replacing it would cut it off from the original.
  const file = lstatSync(path, { throwIfNoEntry: false }) ? realpathSync(path) : resolve(path);
  const settings = readJson(file, {});
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) fail(`Invalid settings: ${file}`);
  if (action === 'uninstall') uninstall(file, settings, path);
  else if (choice !== undefined) guards(file, settings, choice);
  else {
    for (const [group, rules] of Object.entries(GROUPS)) console.log(`${group}\n${rules.map((rule) => `  ${rule}`).join('\n')}`);
    console.log('Choose groups with install.sh --guards merge,secrets,discard (omit any group you do not want).');
  }
}

if (isMain(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) {
    console.error(`setup: ${process.argv[3] ?? 'settings.json'}: ${error.message}`);
    process.exitCode = 1;
  }
}
