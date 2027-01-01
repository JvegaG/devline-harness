import { existsSync, lstatSync, readlinkSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';

import { fail } from './lib/args.mjs';
import { isMain } from './lib/is-main.mjs';
import { OLD_HOOKS, SKILLS, harnessHooks } from './lib/old-install.mjs';
import { readSettings, saveSettings } from './lib/user-settings.mjs';

const ok = (message) => console.log(`  ✓ ${message}`);

const AGENTS = ['implementer', 'e2e-tester', 'reviewer', 'scout', 'refactorer', 'judge'];
const LINKS = ['harness', ...SKILLS.map((name) => join('skills', name)), ...AGENTS.map((name) => join('agents', `${name}.md`))];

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
  // Someone can have written the same hook in their own way: it is not ours to delete, but it runs the old harness too.
  const handWritten = harnessHooks(settings).filter((command) => !OLD_HOOKS.includes(command));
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
  if (handWritten.length) console.log(`  ⚠ Hook(s) left in ${file}, because install.sh did not write them like this. They run the harness from before the plugin. ${inUse ? `First take out ${harness}, which they protect, and then these, by hand` : 'Take them out by hand'}:\n${handWritten.map((command) => `      ${command}`).join('\n')}`);
  const skills = SKILLS.filter((name) => left.includes(join('skills', name)));
  if (skills.length) console.log(`  ⚠ With the plugin installed, ${skills.map((name) => `/${name}`).join(', ')} would still run those and not the plugin's: ${skills.map((name) => `/devline:${name}`).join(', ')}`);
  if (left.length || handWritten.length || (hooks && inUse)) process.exitCode = NOT_FINISHED;
}

function main([path, ...extra]) {
  if (!path || extra.length) fail('Usage: uninstall.mjs <settings.json>');
  const { file, settings } = readSettings(path);
  uninstall(file, settings, path);
}

if (isMain(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) {
    console.error(`uninstall: ${process.argv[2] ?? 'settings.json'}: ${error.message}`);
    process.exitCode = 1;
  }
}
