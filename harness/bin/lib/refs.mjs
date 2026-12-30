const PLACES = ['refs/remotes/', 'refs/heads/'];
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

export const shortName = (ref) => PLACES.reduce((name, place) => (name.startsWith(place) ? name.slice(place.length) : name), ref);

export function refExists(ref, { dir, exec }) {
  try { exec('git', ['show-ref', '--verify', '--quiet', ref], dir); return true; } catch { return false; }
}

/**
 * The full name of a branch, the published one first. With the short name, git takes a tag called `origin/main` before the
 * branch, and anyone who can push can create that tag.
 */
export function fullBranch(name, { dir, exec }) {
  return PLACES.map((place) => place + name).find((ref) => refExists(ref, { dir, exec })) ?? null;
}

/** What to compare with: a branch or a commit. A whole commit id is that commit, even if a branch is called the same. */
export const baseRef = (name, context) => (COMMIT.test(name) ? name : fullBranch(name, context) ?? name);
