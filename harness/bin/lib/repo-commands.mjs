import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { DATA_DIR } from './paths.mjs';

const TRUST_FILE = join(DATA_DIR, 'trusted-commands.json');

/** Todo lo que un `.harness.json` haría ejecutar, con el sitio de donde sale. */
export function commandsOf({ ticket, acceptance, stacks }) {
  const gates = (Array.isArray(stacks) ? stacks : []).flatMap(({ dir, gates: own }) => Object.entries(own ?? {}).map(([gate, command]) => ({ from: `stacks[${dir}].gates.${gate}`, command })));
  return [
    { from: 'ticket.inProgressCmd', command: ticket?.inProgressCmd },
    { from: 'acceptance.startCmd', command: acceptance?.startCmd },
    ...gates,
  ].filter(({ command }) => command);
}

/** Cambiar una sola orden cambia la huella, y con ella el permiso. */
export const fingerprint = (commands) => createHash('sha256').update(JSON.stringify(commands)).digest('hex').slice(0, 16);

function readTrusted() {
  if (!existsSync(TRUST_FILE)) return {};
  try { return JSON.parse(readFileSync(TRUST_FILE, 'utf8')); } catch (error) { throw new Error(`permisos rotos: ${TRUST_FILE} (${error.message})`); }
}

export const isTrusted = (repoKey, commands) => !commands.length || readTrusted()[repoKey] === fingerprint(commands);

export function trust(repoKey, commands) {
  mkdirSync(dirname(TRUST_FILE), { recursive: true, mode: 0o700 });
  const draft = `${TRUST_FILE}.${process.pid}`;
  writeFileSync(draft, `${JSON.stringify({ ...readTrusted(), [repoKey]: fingerprint(commands) }, null, 2)}\n`, { mode: 0o600 });
  renameSync(draft, TRUST_FILE);
}

/** El perfil sin sus órdenes: lo demás (rutas sensibles, documentación) solo se lee. */
export function withoutCommands({ ticket, acceptance, stacks, ...rest }) {
  const { inProgressCmd, ...ticketData } = ticket ?? {};
  const { startCmd, ...acceptanceData } = acceptance ?? {};
  return {
    ...rest, ticket: ticketData, acceptance: acceptanceData,
    ...(Array.isArray(stacks) ? { stacks: stacks.map(({ gates, ...stack }) => stack) } : {}),
  };
}
