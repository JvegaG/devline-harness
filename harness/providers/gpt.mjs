import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const pluginDir = () => process.env.HARNESS_CODEX_DIR ?? join(homedir(), '.claude', 'plugins', 'cache', 'openai-codex', 'codex');

/** The plugin keeps one folder per version: the newest one counts. */
function companion() {
  const dir = pluginDir();
  if (!existsSync(dir)) return null;
  return readdirSync(dir)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((version) => join(dir, version, 'scripts', 'codex-companion.mjs'))
    .findLast((script) => existsSync(script)) ?? null;
}

export default {
  id: 'gpt',
  name: 'GPT',
  tool: 'Codex',
  rank: 1,
  modelPattern: /^gpt-\d[\w.-]*$/,
  // Reviews and judges with the most capable model; writes with the fast one.
  models: { write: 'gpt-6.2-sol', review: 'gpt-6.2-astra', read: 'gpt-6.2-astra' },
  /** Without `--write`, Codex works in a read-only sandbox. */
  readOnly: true,
  install: '/plugin marketplace add openai/codex-plugin-cc and then /plugin install codex@openai-codex',
  installed: () => companion() !== null,
  command: ({ mode, model, effort, requestFile }) => ({
    cmd: process.execPath,
    args: [companion(), 'task', ...(mode === 'write' ? ['--write'] : []), '--fresh', '--model', model, '--effort', effort, '--prompt-file', requestFile],
  }),
  quotaExitsWithZero: true,
  quotaError: /^\[codex\] Codex error:[^\n]*\b(?:usage limit|rate limit|quota)\b[^\n]*/im,
};
