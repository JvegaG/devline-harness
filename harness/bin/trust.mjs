#!/usr/bin/env node
import { findingCommands } from './commands/findings.mjs';
import { forgeCommands } from './commands/forge.mjs';
import { measureCommands } from './commands/measure.mjs';
import { runCheckCommands } from './commands/run-checks.mjs';
import { reviewCommands } from './commands/review.mjs';
import { UsageError, parseArgs } from './lib/args.mjs';

const commands = { ...findingCommands, ...reviewCommands, ...forgeCommands, ...measureCommands, ...runCheckCommands };
const [name, ...rest] = process.argv.slice(2);

function errorText(error) {
  return error instanceof UsageError ? error.message : String(error.stderr || error.message).trim().split('\n')[0];
}

if (!Object.hasOwn(commands, name ?? '')) {
  console.log(`usage: devline trust <${Object.keys(commands).join('|')}> [flags]`);
  process.exit(name ? 1 : 0);
}
try {
  commands[name](parseArgs(rest));
} catch (error) {
  console.error(`trust: ${errorText(error)}`);
  process.exitCode = 1;
}
