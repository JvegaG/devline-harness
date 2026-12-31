import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import { git, readJson, runLocation } from './lib/run-record.mjs';

const TEST = /([.-](spec|test)\.[cm]?[jt]sx?$|\/(e2e|__tests__|tests?|spec)\/|\/test_[^/]*\.py$|_test\.(py|go|rs)$|_(spec|test)\.rb$|Tests?\.(php|java|kt|cs)$|\/src\/test\/|\.Tests?\/|\.snap$)/;

function ancestor(path) {
  while (!statSync(path, { throwIfNoEntry: false })?.isDirectory()) path = dirname(path);
  return path;
}

function frozen(path) {
  const parent = ancestor(dirname(path));
  let location;
  try { location = runLocation(parent); } catch (error) {
    if (error.status === 128) return false;
    throw error;
  }
  return Object.hasOwn(readJson(location.file)?.acceptance?.files ?? {}, relative(location.dir, path));
}

function protect(file) {
  if (!file) return;
  const dir = ancestor(dirname(resolve(file)));
  if (TEST.test(file)) {
    let common;
    try { common = git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir').trimEnd(); } catch { /* Outside a repo. */ }
    if (common && existsSync(join(common, 'harness-polish.lock'))) {
      console.error(`BLOCKED by /polish: ${file} is a test. Tests are the contract of the refactor and must not change. If a test looks wrong, report it to the orchestrator.`);
      process.exitCode = 2;
      return;
    }
  }
  const canonical = existsSync(file) ? realpathSync(file) : resolve(realpathSync(dir), relative(dir, resolve(file)));
  if (frozen(canonical) || (canonical !== resolve(file) && frozen(resolve(file)))) {
    console.error(`BLOCKED: ${file} is an acceptance test, frozen since the owner approved the plan. If it is wrong, tell the owner. With their yes, use devline trust unfreeze.`);
    process.exitCode = 2;
  }
}

try {
  const { tool_input: input } = JSON.parse(readFileSync(0, 'utf8'));
  protect(input?.file_path || input?.notebook_path);
} catch (error) {
  console.error(`protect-tests: ${error.message.split('\n')[0]}`);
}
