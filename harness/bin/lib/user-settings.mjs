import { copyFileSync, existsSync, lstatSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import { fail } from './args.mjs';
import { readJson, writeJson } from './run-record.mjs';

/** The folder Claude Code reads the user's settings, skills and commands from. */
export const claudeDir = () => resolve(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'));

export function readSettings(path) {
  // Whoever keeps their settings in another folder has a link here: replacing it would cut it off from the original.
  const file = lstatSync(path, { throwIfNoEntry: false }) ? realpathSync(path) : resolve(path);
  const settings = readJson(file, {});
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) fail(`Invalid settings: ${file}`);
  return { file, settings };
}

export function saveSettings(file, settings) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  if (existsSync(file)) copyFileSync(file, `${file}.bak-${stamp}`);
  writeJson(file, settings);
}
