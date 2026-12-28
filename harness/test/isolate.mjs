import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Va antes que cualquier otro import: las pruebas nunca leen ni escriben los datos de quien las lanza.
for (const key of ['HARNESS_LEDGER', 'HARNESS_POLICY', 'HARNESS_QUOTA_FILE']) delete process.env[key];
process.env.HARNESS_DATA_DIR = join(tmpdir(), `harness-test-sin-datos-${process.pid}`);
