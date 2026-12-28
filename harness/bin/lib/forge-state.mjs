import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const statePath = (dir, run) => join(dir, '.harness-out', `forge-${run}.json`);

export function loadForgeState(dir, run) {
  const file = statePath(dir, run);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

const UNPROVEN = { state: 'unconfirmed', reason: 'el estado lo da por hecho, pero no consta que GPT lo entregara' };

const KNOWN = ['done', 'running', 'pending'];
const isGpt = ({ writer }) => /gpt|codex/i.test(writer ?? '');
const unknownStatus = ({ id, status }) => ({ id, delivery: { state: 'unconfirmed', reason: `el estado del bloque es «${status}», que no existe (${KNOWN.join(', ')})` } });

/** Un bloque de GPT está hecho solo si GPT lo dijo. Si no, lo que dejara escrito lo continúa Claude. */
export function resumePlan(state, deliveryOf) {
  const blocks = state.blocks ?? [];
  const deliveryOfBlock = (b) => (isGpt(b) && b.label ? deliveryOf(b.label) : null);
  const marked = blocks.filter((b) => b.status === 'done').map((b) => ({ id: b.id, writer: b.writer, delivery: deliveryOfBlock(b) }));
  const isProven = ({ delivery, ...block }) => !isGpt(block) || delivery?.state === 'done';
  const running = blocks
    .filter((b) => b.status === 'running')
    .map((b) => ({ id: b.id, delivery: deliveryOfBlock(b) }));
  const inState = (...states) => running.filter(({ delivery }) => states.includes(delivery?.state));
  const ids = (list) => list.map(({ id }) => id);
  return {
    phase: state.phase,
    round: state.round ?? 0,
    maxIterations: state.maxIterations ?? null,
    greenSha: state.greenSha ?? null,
    done: ids(marked.filter(isProven)),
    deliveredByGpt: ids(inState('done')),
    stillRunning: ids(inState('running')),
    toFinish: [
      ...inState('quota', 'unconfirmed', 'incomplete', 'failed'),
      ...marked.filter((b) => !isProven(b)).map(({ id, delivery }) => ({ id, delivery: delivery ?? UNPROVEN })),
      ...blocks.filter(({ status }) => !KNOWN.includes(status)).map(unknownStatus),
    ],
    toRelaunch: ids(running.filter(({ delivery }) => !delivery)),
    pending: ids(blocks.filter((b) => b.status === 'pending')),
  };
}
