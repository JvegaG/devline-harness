import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HARNESS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Mediciones, lecciones, perfiles y permisos del usuario: fuera del clon, para que git nunca los vea. */
// Una ruta relativa parte de la carpeta personal: si partiera de la actual, un repo clonado podría traer sus propios permisos.
export const DATA_DIR = resolve(homedir(), process.env.HARNESS_DATA_DIR || join('.local', 'share', 'devline-harness'));

/** Lo que se puede borrar sin perder nada: logs, encargos, worktrees y estado de cuota. */
export const CACHE_DIR = join(homedir(), '.cache', 'devline-harness');
