import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Was this file called from the terminal? install.sh links the harness, so the path can be a symbolic link. */
export function isMain(moduleUrl) {
  return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(moduleUrl);
}
