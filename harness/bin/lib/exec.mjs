import { execFileSync } from 'node:child_process';

export const MAX_OUTPUT = 64 * 1024 * 1024;

export function runCommand(cmd, args, cwd) {
  return execFileSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: MAX_OUTPUT, stdio: ['ignore', 'pipe', 'pipe'] });
}

export const linesOf = (text) => text.split('\n').filter(Boolean);
