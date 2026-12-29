import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Goes before any other import: the tests never read or write the data of whoever runs them.
for (const key of ['HARNESS_LEDGER', 'HARNESS_POLICY']) delete process.env[key];
process.env.HARNESS_DATA_DIR = join(tmpdir(), `harness-test-no-data-${process.pid}`);
// The cache, where the quota is noted, comes from the home folder.
process.env.HOME = join(tmpdir(), `harness-test-no-home-${process.pid}`);
