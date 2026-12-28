import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { POLICY } from './ledger.mjs';

const MINUTE = 60_000;

export const QUOTA_FILE = process.env.HARNESS_QUOTA_FILE
  ?? join(process.env.HOME ?? '.', '.cache', 'claude-scratch', 'harness', 'gpt-quota.json');

const CODEX_ERROR = /^\[codex\] Codex error:[^\n]*\b(usage limit|rate limit|quota)\b[^\n]*/im;

export function quotaErrorLine(logText) {
  return CODEX_ERROR.exec(logText)?.[0] ?? null;
}

export function resetFromLog(text, now = Date.now()) {
  const relative = /try again in\s+(\d+)\s*(minute|min|hour|h)/i.exec(text);
  if (relative) return now + Number(relative[1]) * (/^h/i.test(relative[2]) ? 60 : 1) * MINUTE;
  // Con el límite semanal, Codex da también el día: «try again at Dec 26th, 2026 5:03 PM».
  const dated = /try again at\s+([a-z]{3,9} \d{1,2})(?:st|nd|rd|th)?,? (\d{4}),? (\d{1,2}:\d{2}(?: ?[ap]m)?)/i.exec(text);
  const day = dated ? Date.parse(`${dated[1]}, ${dated[2]} ${dated[3].replace(/ ?([ap]m)$/i, ' $1')}`) : NaN;
  if (day > now) return day;
  const clock = /try again at\s+(\d{1,2}):(\d{2})\s*(am|pm)?/i.exec(text);
  if (!clock) return null;
  const meridiem = clock[3]?.toLowerCase();
  let hours = Number(clock[1]);
  if (meridiem === 'pm' && hours < 12) hours += 12;
  if (meridiem === 'am' && hours === 12) hours = 0;
  const at = new Date(now);
  at.setHours(hours, Number(clock[2]), 0, 0);
  return at.getTime() <= now ? at.getTime() + 24 * 60 * MINUTE : at.getTime();
}

export function quotaHit(logText, now = Date.now(), file = QUOTA_FILE) {
  const retry = (POLICY.quota?.gptRetryAfterMinutes ?? 60) * MINUTE;
  const state = { detectedAt: new Date(now).toISOString(), until: new Date(resetFromLog(logText, now) ?? now + retry).toISOString() };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(state) + '\n');
  return state;
}

export function quotaClear(file = QUOTA_FILE) {
  rmSync(file, { force: true });
}

const CODEX_DIR = process.env.HARNESS_CODEX_DIR ?? join(process.env.HOME ?? '.', '.claude', 'plugins', 'cache', 'openai-codex', 'codex');

export function codexInstalled(dir = CODEX_DIR) {
  try {
    return readdirSync(dir).some((version) => existsSync(join(dir, version, 'scripts', 'codex-companion.mjs')));
  } catch {
    return false;
  }
}

export function gptStatus(now = Date.now(), file = QUOTA_FILE, installed = codexInstalled()) {
  if (!installed) return { available: false, until: null, reason: 'Codex no está instalado en esta máquina' };
  if (!existsSync(file)) return { available: true, until: null };
  const { until } = JSON.parse(readFileSync(file, 'utf8'));
  return Date.parse(until) <= now ? { available: true, until: null } : { available: false, until };
}
