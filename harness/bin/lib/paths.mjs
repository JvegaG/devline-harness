import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HARNESS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Mediciones, lecciones, perfiles y permisos del usuario: fuera del clon, para que git nunca los vea. */
export const DATA_DIR = process.env.HARNESS_DATA_DIR || join(homedir(), '.local', 'share', 'devline-harness');

/** Lo que se puede borrar sin perder nada: logs, encargos, worktrees y estado de cuota. */
export const CACHE_DIR = join(homedir(), '.cache', 'devline-harness');
