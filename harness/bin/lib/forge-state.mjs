import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const statePath = (dir, run) => join(dir, '.harness-out', `forge-${run}.json`);

export function loadForgeState(dir, run) {
  const file = statePath(dir, run);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

const UNPROVEN = { state: 'unconfirmed', reason: 'the state says it is done, but there is no record that its author delivered it' };

const KNOWN = ['done', 'running', 'pending'];
/** For an unknown writer we ask for its delivery: taking it as done without one would let half-finished work through. */
const CLAUDE_WORDS = new Set(['claude', 'code', 'opus', 'sonnet', 'haiku', 'fable', 'implementer', 'e2e', 'tester', 'refactorer', 'devline']);
const isClaudeWord = (word) => CLAUDE_WORDS.has(word) || /^\d+m?$/.test(word);
const wordsOf = (writer) => writer.toLowerCase().split(/[^\p{L}\d]+/u).filter(Boolean);
const isClaude = (words) => words.every(isClaudeWord) && words.some((word) => CLAUDE_WORDS.has(word));
const isExternal = ({ writer }) => Boolean(writer) && !isClaude(wordsOf(writer));
const unknownStatus = ({ id, status }) => ({ id, delivery: { state: 'unconfirmed', reason: `the state of the block is "${status}", which does not exist (${KNOWN.join(', ')})` } });

/** Another provider's block is done only if that provider said so. If not, Claude continues whatever it left written. */
export function resumePlan(state, deliveryOf) {
  const blocks = state.blocks ?? [];
  const deliveryOfBlock = (b) => (isExternal(b) && b.label ? deliveryOf(b.label) : null);
  const marked = blocks.filter((b) => b.status === 'done').map((b) => ({ id: b.id, writer: b.writer, delivery: deliveryOfBlock(b) }));
  const isProven = ({ delivery, ...block }) => !isExternal(block) || delivery?.state === 'done';
  const running = blocks
    .filter((b) => b.status === 'running')
    .map((b) => ({ id: b.id, delivery: deliveryOfBlock(b) }));
  const inState = (...states) => running.filter(({ delivery }) => states.includes(delivery?.state));
  const ids = (list) => list.map(({ id }) => id);
  const delivered = ids(inState('done'));
  const stillRunning = ids(inState('running'));
  const done = ids(marked.filter(isProven));
  const settled = new Set([...done, ...delivered, ...stillRunning]);
  return {
    phase: state.phase,
    round: state.round ?? 0,
    maxIterations: state.maxIterations ?? null,
    greenSha: state.greenSha ?? null,
    done,
    delivered,
    stillRunning,
    toFinish: [
      ...inState('quota', 'unconfirmed', 'incomplete', 'failed'),
      ...marked.filter((b) => !isProven(b)).map(({ id, delivery }) => ({ id, delivery: delivery ?? UNPROVEN })),
      ...blocks.filter(({ status }) => !KNOWN.includes(status)).map(unknownStatus),
    ],
    toRelaunch: ids(running.filter(({ delivery }) => !delivery)),
    pending: ids(blocks.filter((b) => b.status === 'pending')),
    orders: blocks.filter(({ id }) => !settled.has(id)).map(({ id, order }) => ({ id, order: order || null })),
  };
}
