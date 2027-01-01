import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { fail, parseArgs } from './lib/args.mjs';
import { findClashes } from './lib/clashes.mjs';
import { GROUPS, activeGroups, addGuards, removeGuards } from './lib/guards.mjs';
import { isMain } from './lib/is-main.mjs';
import { providersReport } from './lib/provider-choice.mjs';
import { claudeDir, readSettings } from './lib/user-settings.mjs';

const GUIDE = 'https://github.com/JvegaG/devline-harness/blob/main/docs/en/migrating.md';
const USAGE = `usage: devline setup                      checks this machine and changes nothing
       devline setup --guards             shows the optional guards
       devline setup --guards <groups>    adds them, separated by commas: merge,secrets,discard
       devline setup --remove-guards      takes out the ones it added`;
const TIMEOUT_MS = 10_000;

const ok = (text) => console.log(`  ✓ ${text}`);
const missing = (text) => console.log(`  ✗ ${text}`);
const warn = (text) => console.log(`  ⚠ ${text}`);
const note = (text) => console.log(`  · ${text}`);

/** What the program answers, or the error: here it only matters whether it is there and works. */
function ask(program, ...args) {
  try {
    return { text: execFileSync(program, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: TIMEOUT_MS }).trim() };
  } catch (error) { return { error }; }
}
const versionOf = (text) => /\d+(?:\.\d+)+/.exec(text)?.[0] ?? '';

function checkNeeded() {
  console.log('What it needs');
  ok(`Node ${process.versions.node}`);
  const git = ask('git', '--version');
  if (git.error) { missing('git is not installed: https://git-scm.com'); return false; }
  ok(`git ${versionOf(git.text)}`);
  // Without a name and an email git refuses the commit, and that would come up in the middle of the work.
  const identity = ask('git', '-c', 'user.useConfigOnly=true', 'var', 'GIT_AUTHOR_IDENT');
  if (!identity.error) return true;
  // Some people set it in each repository: outside one, its absence proves nothing.
  const inRepo = !ask('git', 'rev-parse', '--git-dir').error;
  (inRepo ? missing : warn)(`git has no name and email for you ${inRepo ? 'here' : 'outside your repositories'}, and without them it refuses to commit. In your terminal:
      git config --global user.name "Your name"
      git config --global user.email "you@example.com"`);
  return !inRepo;
}

function checkOptional() {
  console.log('\nOptional');
  const gh = ask('gh', '--version');
  if (gh.error) note('gh is not installed. It is only for pull requests and issues on GitHub: https://cli.github.com');
  else if (ask('gh', 'auth', 'status').error) warn('gh is installed, but it did not confirm your session. Look at it with: gh auth status');
  else ok(`gh ${versionOf(gh.text)}, logged in`);
  const gitleaks = ask('gitleaks', 'version');
  if (gitleaks.error) note('gitleaks is not installed. It looks for secrets a second time before publishing: https://github.com/gitleaks/gitleaks');
  else ok(`gitleaks ${versionOf(gitleaks.text)}`);
}

function checkProviders() {
  console.log('\nWho can work');
  providersReport().lines.forEach((line) => console.log(`  ${line}`));
}

function checkGuards() {
  console.log('\nOptional guards');
  let groups;
  try { groups = activeGroups(readSettings(join(claudeDir(), 'settings.json')).settings); } catch { return note('unknown: your settings cannot be read'); }
  if (groups.length) ok(`on: ${groups.join(', ')}`);
  else note('none. To see what they do: devline setup --guards');
}

/** Says nothing unless there is a clash: whoever is new has nothing to look at here. */
function reportClashes({ commands, hooks, unread, folder, old }) {
  if (!commands.length && !hooks.length && !unread.length) return;
  console.log('\nTo look at');
  for (const { name, path } of commands) warn(`/${name} runs yours and not the plugin's: ${path}\n      The plugin's is always /devline:${name}. To use the short one, rename or move yours`);
  for (const { path, commands: found } of hooks) warn(`${path} also runs the hooks of the harness from before the plugin. ${folder ? `They protect that installation: first take out ${folder}, and then` : 'Take out of that file, by hand,'} these hooks:\n${found.map((command) => `      ${command}`).join('\n')}`);
  for (const message of unread) warn(message);
  if (old) console.log(`    These come from before the plugin. Step by step: ${GUIDE}`);
  console.log('    Nothing was changed.');
}

function check() {
  const ready = checkNeeded();
  checkOptional();
  checkProviders();
  checkGuards();
  const clashes = findClashes();
  reportClashes(clashes);
  const forge = clashes.commands.some(({ name }) => name === 'forge') ? '/devline:forge' : '/forge';
  console.log(ready ? `\nReady. In your repository, write: ${forge} <what you need>` : '\nNot ready yet: fix what has a ✗ and run it again.');
  if (!ready) process.exitCode = 1;
}

function showGuards() {
  for (const [group, rules] of Object.entries(GROUPS)) console.log(`${group}\n${rules.map((rule) => `  ${rule}`).join('\n')}`);
  console.log('\nThey apply to every session of Claude Code on this machine. To add them: devline setup --guards merge,secrets,discard (leave out the ones you do not want).');
}

function add(choice) {
  const { file, added } = addGuards(join(claudeDir(), 'settings.json'), choice);
  added.forEach((rule) => ok(`Added ${rule}`));
  console.log(added.length ? `In ${file}. To take them out: devline setup --remove-guards` : `Nothing to add: ${file} already has them`);
}

function remove() {
  const { done: all, failed } = removeGuards();
  const done = all.filter(({ removed }) => removed.length);
  for (const { file, removed } of done) {
    removed.forEach((rule) => ok(`Removed ${rule}`));
    console.log(`From ${file}`);
  }
  if (failed.length) fail(`some guards are still there. Fix this and run it again:\n${failed.map((message) => `  ${message}`).join('\n')}`);
  if (!done.length) console.log('There are no guards added by the harness');
}

function main(argv) {
  const { positional, flags } = parseArgs(argv);
  const unknown = Object.keys(flags).filter((flag) => !['guards', 'remove-guards', 'help'].includes(flag));
  if (unknown.length) fail(`unknown option: --${unknown[0]}\n${USAGE}`);
  if (flags.guards && positional.length) fail('guard groups must be separated by commas, without spaces: merge,secrets');
  if (positional.length) fail(`unknown option: ${positional[0]}\n${USAGE}`);
  if (Object.keys(flags).length > 1 || (flags['remove-guards'] ?? true) !== true) fail(`those options do not go together\n${USAGE}`);
  if (flags.help) console.log(USAGE);
  else if (flags['remove-guards']) remove();
  else if (flags.guards === true) showGuards();
  else if (flags.guards !== undefined) add(flags.guards);
  else check();
}

if (isMain(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) {
    console.error(`setup: ${error.message}`);
    process.exitCode = 1;
  }
}
