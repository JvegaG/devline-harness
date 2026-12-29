import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';

const isExecutable = (path) => { try { accessSync(path, constants.X_OK); return true; } catch { return false; } };

/** Is this program on the PATH? Without launching it: some are slow or update themselves on start. */
export const inPath = (program) => (process.env.PATH ?? '').split(delimiter).filter(Boolean).some((dir) => isExecutable(join(dir, program)));
