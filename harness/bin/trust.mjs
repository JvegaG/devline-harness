#!/usr/bin/env node
import { UsageError, parseArgs } from './lib/args.mjs';

const [name, ...rest] = process.argv.slice(2);

function errorText(error) {
  return error instanceof UsageError ? error.message : String(error.stderr || error.message).trim().split('\n')[0];
}

// Se cargan aquí, y no arriba, para que una política rota salga como un mensaje y no como una traza.
async function loadCommands() {
  const { findingCommands } = await import('./commands/findings.mjs');
  const { reviewCommands } = await import('./commands/review.mjs');
  const { forgeCommands } = await import('./commands/forge.mjs');
  const { measureCommands } = await import('./commands/measure.mjs');
  return { ...findingCommands, ...reviewCommands, ...forgeCommands, ...measureCommands };
}

async function main() {
  const commands = await loadCommands();
  if (Object.hasOwn(commands, name ?? '')) return commands[name](parseArgs(rest));
  console.log(`uso: trust.mjs <${Object.keys(commands).join('|')}> [flags]`);
  return process.exit(name ? 1 : 0);
}

try {
  await main();
} catch (error) {
  console.error(`trust: ${errorText(error)}`);
  process.exitCode = 1;
}
