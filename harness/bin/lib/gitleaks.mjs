import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Segunda mirada con un catálogo que mantienen otros. `null` si no está instalado: entonces se dice. */
export function gitleaksFindings({ dir, base, exec }) {
  const scratch = mkdtempSync(join(tmpdir(), 'harness-gitleaks-'));
  const report = join(scratch, 'report.json');
  try {
    exec('gitleaks', ['git', '--no-banner', '--redact', '--exit-code', '0', '--report-format', 'json', '--report-path', report, `--log-opts=${base}..HEAD`, '.'], dir);
    const rows = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) ?? [] : [];
    return rows.map(({ File, StartLine, RuleID, Commit }) => ({ file: File, line: StartLine, kind: `${RuleID} (gitleaks)`, commit: Commit.slice(0, 8) }));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
