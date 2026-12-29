import { copyFileSync, existsSync, lstatSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';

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

function hooks(file, settings) {
  const entries = [['PreToolUse', 'protect-tests', 'Edit|Write|MultiEdit|NotebookEdit'], ['Stop', 'stop-check']];
  const changed = entries.map(([event, name, matcher]) => {
    const command = `bash ~/.claude/harness/bin/${name}.sh`;
    const hooks = ((settings.hooks ??= {})[event] ??= []);
    if (hooks.some((group) => group.hooks?.some((hook) => hook.command === command))) {
      ok(`${name} hook already registered`);
      return false;
    }
    hooks.push({ ...(matcher && { matcher }), hooks: [{ type: 'command', command }] });
    ok(`${name} hook registered in settings.json`);
    return true;
  });
  if (changed.includes(true)) saveSettings(file, settings);
}

function guards(file, settings, choice) {
  if (choice === undefined) {
    for (const [group, rules] of Object.entries(GROUPS)) console.log(`${group}\n${rules.map((rule) => `  ${rule}`).join('\n')}`);
    console.log('Choose groups with install.sh --guards merge,secrets,discard (omit any group you do not want).');
    return;
  }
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
  writeJson(GUARDS, history);
}

function main([action, path, choice, ...extra]) {
  if (!path || !['hooks', 'guards'].includes(action)) fail('Usage: setup.mjs <hooks|guards> <settings.json> [groups|--remove]');
  if (extra.length) fail('Guard groups must be separated by commas');
  // Whoever keeps their settings in another folder has a link here: replacing it would cut it off from the original.
  const file = lstatSync(path, { throwIfNoEntry: false }) ? realpathSync(path) : resolve(path);
  const settings = readJson(file, {});
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) fail(`Invalid settings: ${file}`);
  if (action === 'hooks') hooks(file, settings); else guards(file, settings, choice);
}

if (isMain(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) {
    console.error(`setup: ${process.argv[3] ?? 'settings.json'}: ${error.message}`);
    process.exitCode = 1;
  }
}
