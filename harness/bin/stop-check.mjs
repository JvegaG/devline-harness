import { existsSync, readFileSync } from 'node:fs';

import { loadPolicy } from './lib/policy.mjs';
import { missingChecks, readJson, runLocation, saveRun, sessionFile } from './lib/run-record.mjs';
import { snapshot } from './lib/snapshot.mjs';

function stop({ session_id: id, stop_hook_active: active, background_tasks: tasks = [] }) {
  const session = sessionFile(id);
  const running = tasks.filter(({ status }) => !status || status === 'running');
  if (!session || running.some(({ type }) => type !== 'shell')) return;
  const blocking = [];
  const exhausted = [];
  let maxBlocks;
  for (const root of new Set(readJson(session)?.dirs ?? [])) {
    if (!existsSync(root)) continue;
    const { dir, file } = runLocation(root);
    const record = readJson(file);
    if (record?.session !== id) continue;
    const tree = snapshot(dir);
    if (!tree) throw new Error(`Cannot snapshot ${dir}`);
    if (record.pause?.tree === tree || (!record.acceptance && record.opened === tree)) continue;
    const missing = missingChecks(dir, record, tree);
    if (!missing) continue;
    const reason = `Run ${record.run} in ${dir}: ${missing}.`;
    if (running.length) {
      exhausted.push(`Work is NOT checked yet. ${reason}`);
      continue;
    }
    const blocks = active ? record.blocks + 1 : 1;
    maxBlocks ??= loadPolicy({ exitOnError: false }).forge.maxStopBlocks;
    if (blocks > maxBlocks) {
      exhausted.push(`Work is NOT checked. ${reason}`);
    } else {
      saveRun(file, record, { blocks });
      blocking.push(`${reason} Run devline trust checks, use pause if the owner must decide, or use close --abandon.`);
    }
  }
  if (blocking.length) {
    console.error([...blocking, ...exhausted].join('\n'));
    process.exitCode = 2;
  } else if (exhausted.length) {
    const shells = running.map(({ description, command, id }) => String(description || command || id || 'shell').slice(0, 80));
    const systemMessage = [...exhausted, ...(shells.length ? [`Still running: ${shells.join(', ')}`] : [])].join('\n');
    console.log(JSON.stringify({ systemMessage }));
  }
}

try { stop(JSON.parse(readFileSync(0, 'utf8'))); } catch (error) {
  console.error(`stop-check: ${error.message.split('\n')[0]}`);
}
