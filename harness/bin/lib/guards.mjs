import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { csv, fail } from './args.mjs';
import { DATA_DIR } from './paths.mjs';
import { readJson, writeJson } from './run-record.mjs';
import { readSettings, saveSettings } from './user-settings.mjs';

export const GROUPS = {
  merge: ['gh pr merge *', 'gh api */merge*', 'gh api *mergePullRequest*', 'gh api *enablePullRequestAutoMerge*'].map((rule) => `Bash(${rule})`),
  secrets: ['.env', '.env.local', '.env.*.local', '.env.development', '.env.production', '.env.staging', '.env.test']
    .map((name) => `Read(//**/${name})`).concat(['Read(~/.ssh/**)', 'Read(~/.aws/**)', 'Read(~/.gnupg/**)']),
  discard: ['git * --hard*', 'git checkout -- *', 'git checkout .', 'git restore *', 'git clean *', 'git stash drop *', 'git stash clear *'].map((rule) => `Bash(${rule})`),
};
const GUARDS = join(DATA_DIR, 'guards.json');

/** The rules the harness added to each settings file: the ones the user already had are not ours to take out. */
const history = () => readJson(GUARDS, {});
function remember(files) {
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  writeJson(GUARDS, files);
}

function open(path) {
  const { file, settings } = readSettings(path);
  const deny = settings.permissions?.deny ?? [];
  if (!Array.isArray(deny)) fail(`permissions.deny must be a list: ${file}`);
  const save = (rules) => {
    if (rules.length) (settings.permissions ??= {}).deny = rules;
    else {
      delete settings.permissions.deny;
      if (!Object.keys(settings.permissions).length) delete settings.permissions;
    }
    saveSettings(file, settings);
  };
  return { file, deny, save };
}

export const activeGroups = ({ permissions }) => Object.keys(GROUPS).filter((group) => GROUPS[group].every((rule) => Array.isArray(permissions?.deny) && permissions.deny.includes(rule)));

export function addGuards(path, choice) {
  const groups = csv(choice);
  if (!groups.length) fail('say which groups, separated by commas: merge,secrets,discard');
  for (const group of groups) if (!Object.hasOwn(GROUPS, group)) fail(`unknown guard group: ${group} (there are ${Object.keys(GROUPS).join(', ')})`);
  const { file, deny, save } = open(path);
  const added = [...new Set(groups.flatMap((group) => GROUPS[group]))].filter((rule) => !deny.includes(rule));
  if (added.length) {
    const files = history();
    // Noted first: a rule in the settings that nobody noted could not be taken out later.
    remember({ ...files, [file]: [...new Set([...(files[file] ?? []), ...added])] });
    try { save([...deny, ...added]); } catch (error) { remember(files); throw error; }
  }
  return { file, added };
}

/** In every file they were added to: the folder of the settings can have changed since then. One that fails stays noted, to try again. */
export function removeGuards() {
  const files = history();
  const done = [];
  const failed = [];
  for (const [path, owned] of Object.entries(files)) {
    try {
      const { file, deny, save } = open(path);
      const removed = deny.filter((rule) => owned.includes(rule));
      if (removed.length) save(deny.filter((rule) => !owned.includes(rule)));
      done.push({ path, file, removed });
    } catch (error) { failed.push(error.message); }
  }
  if (done.length) remember(Object.fromEntries(Object.entries(files).filter(([path]) => !done.some((one) => one.path === path))));
  return { done, failed };
}
