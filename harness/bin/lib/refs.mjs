const PLACES = ['refs/remotes/', 'refs/heads/'];

export const shortName = (ref) => PLACES.reduce((name, place) => (name.startsWith(place) ? name.slice(place.length) : name), ref);

/**
 * The full name of a branch, the published one first. With the short name, git takes a tag called `origin/main` before the
 * branch, and anyone who can push can create that tag.
 */
export function fullBranch(name, { dir, exec }) {
  return PLACES.map((place) => place + name).find((ref) => {
    try { exec('git', ['show-ref', '--verify', '--quiet', ref], dir); return true; } catch { return false; }
  }) ?? null;
}

/** What to compare with: a branch, or the commit someone wrote as such. */
export const baseRef = (name, context) => fullBranch(name, context) ?? name;
