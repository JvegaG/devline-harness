import { delimiter, join } from 'node:path';
import { existsSync } from 'node:fs';

/** Claude orquesta siempre y trabaja con sus propios agentes: por eso no tiene `command`. */
export default {
  id: 'claude',
  name: 'Claude',
  tool: 'Claude Code',
  rank: 0,
  modelPattern: /^claude-(?:opus|sonnet|haiku|fable)-\d[\w.-]*$/,
  required: true,
  // Sus votos se guardan como `judge-opus` desde antes de que hubiera más proveedores.
  judge: 'opus',
  install: 'https://code.claude.com/docs',
  // Dentro de una sesión de Claude Code el programa puede no estar en el PATH.
  installed: () => Boolean(process.env.CLAUDECODE) || (process.env.PATH ?? '').split(delimiter).some((dir) => existsSync(join(dir, 'claude'))),
};
