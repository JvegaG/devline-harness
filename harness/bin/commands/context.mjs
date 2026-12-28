import { loadProfile } from '../profile.mjs';
import { csv, fail, numberOf, required } from '../lib/args.mjs';
import { measureSize, recordedAuthorLines } from '../lib/gate.mjs';
import { readEvents } from '../lib/ledger.mjs';
import { changedFiles, readPullRequest } from '../lib/pull-request.mjs';
import { FAMILIES } from '../lib/vocabulary.mjs';

export function parseAuthorLines(value) {
  if (!value || value === true) return null;
  return Object.fromEntries(csv(value).map((pair) => {
    const [family, lines] = pair.split('=');
    if (!FAMILIES.includes(family)) fail(`familia «${family}» desconocida: usa ${FAMILIES.join(', ')} (Sonnet y Opus son claude)`);
    return [family, numberOf(`líneas de ${family}`, lines)];
  }));
}

function measuredPr({ dir, pr }) {
  const source = readPullRequest({ dir, pr });
  const files = changedFiles({ dir, source });
  // Sacar un archivo de una ruta sensible también la toca: para la política cuentan los dos nombres.
  return { source, paths: files.flatMap((f) => (f.from ? [f.path, f.from] : [f.path])), ...measureSize(files) };
}

/** Lo que `reviewers` y `verdict` necesitan saber del cambio, venga de un PR o de --files. */
export function changeContext(flags) {
  required(flags, 'dir');
  const size = flags.pr && !flags.files ? measuredPr(flags) : null;
  if (!size) required(flags, 'files');
  const profile = loadProfile(flags.dir);
  const events = readEvents();
  const authorLines = parseAuthorLines(flags['author-lines']) ?? (flags.pr ? recordedAuthorLines(events, profile.repo, flags.pr) : null);
  return { profile, events, size, authorLines, files: size?.paths ?? csv(flags.files) };
}

export function sourceText({ headRefName, local, ahead, diverged }) {
  if (local) return `Medido en la rama local ${headRefName}${ahead ? ` (${ahead} commit(s) sin subir)` : ''}.`;
  return diverged
    ? `⚠ Medido en GitHub: la rama local ${headRefName} no contiene lo publicado. Tráelo antes de seguir.`
    : `Medido en GitHub: no hay rama local ${headRefName}.`;
}
