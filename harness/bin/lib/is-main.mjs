import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** ¿Se ha llamado a este archivo desde la terminal? install.sh enlaza el harness: la ruta puede ser un enlace simbólico. */
export function isMain(moduleUrl) {
  return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(moduleUrl);
}
