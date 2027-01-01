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
  const save = (rules) => { (settings.permissions ??= {}).deny = rules; saveSettings(file, settings); };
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
    save([...deny, ...added]);
    remember({ ...files, [file]: [...new Set([...(files[file] ?? []), ...added])] });
  }
  return { file, added };
}

/** In every file they were added to: the folder of the settings can have changed since then. */
export function removeGuards() {
  const files = history();
  const opened = Object.entries(files).map(([path, owned]) => ({ owned, ...open(path) }));
  const done = opened.map(({ file, deny, owned, save }) => {
    const removed = deny.filter((rule) => owned.includes(rule));
    if (removed.length) save(deny.filter((rule) => !owned.includes(rule)));
    return { file, removed };
  });
  if (opened.length) remember({});
  return done;
}
