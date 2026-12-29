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
    if (!FAMILIES.includes(family)) fail(`unknown family "${family}": use ${FAMILIES.join(', ')} (Sonnet and Opus are claude)`);
    return [family, numberOf(`lines of ${family}`, lines)];
  }));
}

function measuredPr({ dir, pr }) {
  const source = readPullRequest({ dir, pr });
  const files = changedFiles({ dir, source });
  // Moving a file out of a sensitive path touches it too: both names count for the policy.
  return { source, paths: files.flatMap((f) => (f.from ? [f.path, f.from] : [f.path])), ...measureSize(files) };
}

/** What `reviewers` and `verdict` need to know about the change, whether it comes from a PR or from --files. */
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
  if (local) return `Measured on the local branch ${headRefName}${ahead ? ` (${ahead} commit(s) not pushed)` : ''}.`;
  return diverged
    ? `⚠ Measured on GitHub: the local branch ${headRefName} does not contain what is published. Merge that into it before continuing.`
    : `Measured on GitHub: there is no local branch ${headRefName}.`;
}
