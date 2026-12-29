import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { POLICY } from './ledger.mjs';
import { CACHE_DIR } from './paths.mjs';

const MINUTE = 60_000;

export const quotaFile = (id) => join(CACHE_DIR, `quota-${id}.json`);

export const quotaErrorLine = (provider, output) => provider.quotaError.exec(output)?.[0] ?? null;

export function resetFromLog(text, now = Date.now()) {
  const relative = /try again in\s+(\d+)\s*(minute|min|hour|h)/i.exec(text);
  if (relative) return now + Number(relative[1]) * (/^h/i.test(relative[2]) ? 60 : 1) * MINUTE;
  // For the weekly limit, Codex gives the day too: "try again at Dec 26th, 2026 5:03 PM".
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

export function quotaHit(provider, line, now = Date.now()) {
  const until = resetFromLog(line, now) ?? now + POLICY.providers.retryAfterMinutes * MINUTE;
  const file = quotaFile(provider.id);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ detectedAt: new Date(now).toISOString(), until: new Date(until).toISOString() })}\n`);
}

export const quotaClear = (provider) => rmSync(quotaFile(provider.id), { force: true });

/** Can it take work now? If not, `reason` says why. */
export function providerStatus(provider, now = Date.now()) {
  if (!provider.installed()) return { available: false, until: null, reason: `${provider.tool} is not installed on this machine${provider.install ? `. To add it: ${provider.install}` : ''}` };
  if (!existsSync(quotaFile(provider.id))) return { available: true, until: null, reason: null };
  const { until } = JSON.parse(readFileSync(quotaFile(provider.id), 'utf8'));
  return Date.parse(until) <= now ? { available: true, until: null, reason: null } : { available: false, until, reason: `out of quota until ${until}` };
}
