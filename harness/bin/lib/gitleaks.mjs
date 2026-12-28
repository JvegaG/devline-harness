import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function existsInCommit({ dir, exec }, commit, file) {
  try { exec('git', ['cat-file', '-e', `${commit}:${file}`], dir); return true; } catch { return false; }
}

/** Segunda mirada con un catálogo que mantienen otros. `null` si no está instalado: entonces se dice. */
export function gitleaksFindings({ dir, base, exec }) {
  const scratch = mkdtempSync(join(tmpdir(), 'harness-gitleaks-'));
  const report = join(scratch, 'report.json');
  try {
    // `--remerge-diff`: sin él, git no enseña lo que se escribió al resolver un merge.
    exec('gitleaks', ['git', '--no-banner', '--redact', '--exit-code', '0', '--report-format', 'json', '--report-path', report, `--log-opts=--remerge-diff ${base}..HEAD`, '.'], dir);
    const rows = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) ?? [] : [];
    // En un merge con conflicto, gitleaks deja en la ruta el prefijo `b/` de git; sin conflicto no, y `b/` es una carpeta de verdad.
    const pathOf = ({ File, Commit }) => (!File.startsWith('b/') || existsInCommit({ dir, exec }, Commit, File) ? File : File.slice(2));
    return rows.map((row) => ({ file: pathOf(row), line: row.StartLine, kind: `${row.RuleID} (gitleaks)`, commit: row.Commit.slice(0, 8) }));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
