import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * En un merge con conflicto, gitleaks deja en la ruta el prefijo `b/` de git; sin conflicto no, y `b/` es una carpeta de verdad.
 * Si existen los dos archivos no hay forma de saber cuál es: se dicen ambos.
 */
function pathsOf({ File, Commit }, { dir, exec }) {
  const exists = (object) => { try { exec('git', ['cat-file', '-e', object], dir); return true; } catch { return false; } };
  if (!File.startsWith('b/') || !exists(`${Commit}^2`)) return [File];
  const found = [File, File.slice(2)].filter((path) => exists(`${Commit}:${path}`));
  return found.length ? found : [File];
}

/** Segunda mirada con un catálogo que mantienen otros. `null` si no está instalado: entonces se dice. */
export function gitleaksFindings({ dir, base, exec }) {
  const scratch = mkdtempSync(join(tmpdir(), 'harness-gitleaks-'));
  const report = join(scratch, 'report.json');
  try {
    // `--remerge-diff`: sin él, git no enseña lo que se escribió al resolver un merge.
    exec('gitleaks', ['git', '--no-banner', '--redact', '--exit-code', '0', '--report-format', 'json', '--report-path', report, `--log-opts=--remerge-diff ${base}..HEAD`, '.'], dir);
    const rows = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) ?? [] : [];
    return rows.flatMap((row) => pathsOf(row, { dir, exec }).map((file) => ({ file, line: row.StartLine, kind: `${row.RuleID} (gitleaks)`, commit: row.Commit.slice(0, 8) })));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
