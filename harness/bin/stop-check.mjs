import { existsSync, readFileSync } from 'node:fs';

import { loadPolicy } from './lib/policy.mjs';
import { missingChecks, readJson, runLocation, sessionFile, writeJson } from './lib/run-record.mjs';
import { snapshot } from './lib/snapshot.mjs';

function stop({ session_id: id, stop_hook_active: active, background_tasks: tasks = [] }) {
  const session = sessionFile(id);
  if (!session || tasks.some(({ status }) => !status || status === 'running')) return;
  const blocking = [];
  const exhausted = [];
  let maxBlocks;
  for (const root of new Set(readJson(session)?.dirs ?? [])) {
    if (!existsSync(root)) continue;
    const { dir, file } = runLocation(root);
    const record = readJson(file);
    if (!record) continue;
    const tree = snapshot(dir);
    if (!tree) throw new Error(`Cannot snapshot ${dir}`);
    if (record.pause?.tree === tree || (!record.acceptance && record.opened === tree)) continue;
    const missing = missingChecks(dir, record, tree);
    if (!missing) continue;
    const reason = `Run ${record.run} in ${dir}: ${missing}.`;
    const blocks = active ? record.blocks + 1 : 1;
    maxBlocks ??= loadPolicy({ exitOnError: false }).forge.maxStopBlocks;
    if (blocks > maxBlocks) {
      exhausted.push(`Work is NOT checked. ${reason}`);
    } else {
      writeJson(file, { ...record, blocks });
      blocking.push(`${reason} Run trust.mjs checks, use pause if the owner must decide, or use close --abandon.`);
    }
  }
  if (blocking.length) {
    console.error([...blocking, ...exhausted].join('\n'));
    process.exitCode = 2;
  } else if (exhausted.length) console.log(JSON.stringify({ systemMessage: exhausted.join('\n') }));
}

try { stop(JSON.parse(readFileSync(0, 'utf8'))); } catch (error) {
  console.error(`stop-check: ${error.message.split('\n')[0]}`);
}
