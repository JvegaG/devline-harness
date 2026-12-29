import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * In a merge with conflicts, gitleaks leaves git's `b/` prefix in the path; without conflicts it does not, and `b/` is a real folder.
 * If both files exist there is no way to know which one it is: both are reported.
 */
function pathsOf({ File, Commit }, { dir, exec }) {
  const exists = (object) => { try { exec('git', ['cat-file', '-e', object], dir); return true; } catch { return false; } };
  if (!File.startsWith('b/') || !exists(`${Commit}^2`)) return [File];
  const found = [File, File.slice(2)].filter((path) => exists(`${Commit}:${path}`));
  return found.length ? found : [File];
}

/** A second look with a catalogue that others maintain. `null` if it is not installed: the report says so. */
export function gitleaksFindings({ dir, base, exec }) {
  const scratch = mkdtempSync(join(tmpdir(), 'harness-gitleaks-'));
  const report = join(scratch, 'report.json');
  try {
    // `--remerge-diff`: without it, git does not show what was written while resolving a merge.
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
