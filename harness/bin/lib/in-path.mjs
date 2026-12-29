import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';

const isExecutable = (path) => { try { accessSync(path, constants.X_OK); return true; } catch { return false; } };

/** ¿Está este programa en el PATH? Sin lanzarlo: algunos tardan o se actualizan al arrancar. */
export const inPath = (program) => (process.env.PATH ?? '').split(delimiter).filter(Boolean).some((dir) => isExecutable(join(dir, program)));
