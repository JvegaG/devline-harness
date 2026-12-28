import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const pluginDir = () => process.env.HARNESS_CODEX_DIR ?? join(homedir(), '.claude', 'plugins', 'cache', 'openai-codex', 'codex');

/** El plugin deja una carpeta por versión: vale la más nueva. */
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
  // Revisar y juzgar con el modelo más capaz; escribir con el rápido.
  models: { write: 'gpt-6.2-sol', review: 'gpt-6.2-astra', read: 'gpt-6.2-astra' },
  /** Sin `--write`, Codex trabaja en un sandbox de solo lectura. */
  readOnly: true,
  install: '/plugin install codex@openai-codex',
  installed: () => companion() !== null,
  command: ({ mode, model, effort, requestFile }) => ({
    cmd: process.execPath,
    args: [companion(), 'task', ...(mode === 'write' ? ['--write'] : []), '--fresh', '--model', model, '--effort', effort, '--prompt-file', requestFile],
  }),
  quotaExitsWithZero: true,
  quotaError: /^\[codex\] Codex error:[^\n]*\b(?:usage limit|rate limit|quota)\b[^\n]*/im,
};
