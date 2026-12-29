import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HARNESS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The user's measurements, lessons, profiles and approvals: outside the clone, so git never sees them. */
// A relative path starts at the home folder: starting at the current one, a cloned repo could bring its own approvals.
export const DATA_DIR = resolve(homedir(), process.env.HARNESS_DATA_DIR || join('.local', 'share', 'devline-harness'));

/** What can be deleted without losing anything: logs, work orders, worktrees and quota state. */
export const CACHE_DIR = join(homedir(), '.cache', 'devline-harness');
