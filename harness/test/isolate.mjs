import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Va antes que cualquier otro import: las pruebas nunca leen ni escriben los datos de quien las lanza.
for (const key of ['HARNESS_LEDGER', 'HARNESS_POLICY']) delete process.env[key];
process.env.HARNESS_DATA_DIR = join(tmpdir(), `harness-test-sin-datos-${process.pid}`);
// La caché, donde se anota la cuota, sale de la carpeta personal.
process.env.HOME = join(tmpdir(), `harness-test-sin-casa-${process.pid}`);
