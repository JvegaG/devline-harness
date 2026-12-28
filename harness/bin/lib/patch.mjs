const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/;
const IMPORT_START = /^(import\b|use\s|from\s|export\s+(\*|\{[^}]*\}?)\s*(from\b|$)|#include\b|require\()/;
const IMPORT_END = /(;|\bfrom\s+['"][^'"]+['"];?)\s*$/;

function isBlank(text) {
  return text.trim() === '';
}

export function changedPositions(patch) {
  const positions = [];
  let oldLine = 0;
  let inImport = false;

  for (const raw of (patch ?? '').split('\n')) {
    const header = HUNK_HEADER.exec(raw);
    if (header) { oldLine = Number(header[1]); inImport = false; continue; }

    const marker = raw[0];
    const text = raw.slice(1);
    const trimmed = text.trim();
    if (marker !== '+' && marker !== '-') {
      inImport = IMPORT_START.test(trimmed) ? !IMPORT_END.test(trimmed) : inImport && !IMPORT_END.test(trimmed);
      oldLine++;
      continue;
    }

    const startsImport = IMPORT_START.test(trimmed);
    const trivial = isBlank(text) || startsImport || inImport;
    if (startsImport) inImport = !IMPORT_END.test(trimmed);
    else if (inImport && IMPORT_END.test(trimmed)) inImport = false;

    positions.push({ line: oldLine, trivial });
    if (marker === '-') oldLine++;
  }
  return positions;
}

export function touchesLine(patch, line, tolerance) {
  return changedPositions(patch).some((p) => !p.trivial && Math.abs(p.line - line) <= tolerance);
}
