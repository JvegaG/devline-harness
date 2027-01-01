import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { runCommand } from './exec.mjs';
import { SKILLS, harnessHooks } from './old-install.mjs';
import { claudeDir, readSettings } from './user-settings.mjs';

/** From the current folder up to the top of the repository, which is where Claude Code looks for the project's own. */
function projectDirs(cwd) {
  let top = cwd;
  try { top = runCommand('git', ['rev-parse', '--show-toplevel'], cwd).trim(); } catch { /* not a repository: only this folder */ }
  const dirs = [cwd];
  while (dirs.at(-1) !== top && dirname(dirs.at(-1)) !== dirs.at(-1)) dirs.push(dirname(dirs.at(-1)));
  return dirs.map((dir) => join(dir, '.claude'));
}

/** What the user has that takes the place of the plugin, or runs as well as it. */
export function findClashes(cwd = process.cwd()) {
  const dirs = [...new Set([claudeDir(), ...projectDirs(cwd)])];
  const commands = SKILLS.flatMap((name) => dirs
    .flatMap((dir) => [join(dir, 'skills', name, 'SKILL.md'), join(dir, 'commands', `${name}.md`)])
    .filter(existsSync)
    .map((path) => ({ name, path })));
  const files = [join(claudeDir(), 'settings.json'), ...dirs.slice(1).flatMap((dir) => ['settings.json', 'settings.local.json'].map((name) => join(dir, name)))];
  const hooks = [];
  const unread = [];
  for (const path of new Set(files)) {
    try {
      const found = harnessHooks(readSettings(path).settings);
      if (found.length) hooks.push({ path, commands: found });
    } catch (error) { unread.push(error.message); }
  }
  const folder = [join(claudeDir(), 'harness')].find(existsSync);
  return { commands, hooks, unread, folder, old: hooks.length > 0 || Boolean(folder) };
}
