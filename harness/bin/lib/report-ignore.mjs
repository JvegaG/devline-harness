import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { runCommand } from './exec.mjs';

/** Reports belong to the harness, not to the repo: git must not see them. */
export function ignoreReports(dir) {
  mkdirSync(join(dir, '.harness-out'), { recursive: true });
  let exclude;
  try { exclude = resolve(dir, runCommand('git', ['rev-parse', '--git-path', 'info/exclude'], dir).trim()); } catch { return; }
  mkdirSync(dirname(exclude), { recursive: true });
  const text = existsSync(exclude) ? readFileSync(exclude, 'utf8') : '';
  if (!text.split('\n').includes('.harness-out/')) appendFileSync(exclude, `${text && !text.endsWith('\n') ? '\n' : ''}.harness-out/\n`);
}
