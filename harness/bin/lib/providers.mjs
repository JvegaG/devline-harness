import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { DATA_DIR, HARNESS_DIR } from './paths.mjs';

const isText = (value) => typeof value === 'string' && value.length > 0;
const isFunction = (value) => typeof value === 'function';

const FIELDS = {
  id: (value) => isText(value) && /^[a-z][a-z0-9]*$/.test(value) && value !== 'human',
  name: isText,
  tool: isText,
  install: isText,
  rank: Number.isFinite,
  modelPattern: (value) => value instanceof RegExp,
};
/** Also required from anyone launched as a program; Claude works with its own agents, and without it nobody would call this. */
const LAUNCH_FIELDS = {
  installed: isFunction,
  command: isFunction,
  quotaError: (value) => value instanceof RegExp,
  readOnly: (value) => typeof value === 'boolean',
  models: (value) => ['write', 'review', 'read'].every((mode) => isText(value?.[mode])),
};

const wrongFields = (provider, fields) => Object.entries(fields).filter(([key, isValid]) => !isValid(provider?.[key])).map(([key]) => key);

async function load(file) {
  const { default: provider } = await import(pathToFileURL(file));
  const wrong = wrongFields(provider, provider?.required ? FIELDS : { ...FIELDS, ...LAUNCH_FIELDS });
  if (wrong.length) throw new Error(`broken provider: ${file} (missing or invalid: ${wrong.join(', ')})`);
  return provider;
}

const modulesIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.mjs')).sort().map((name) => join(dir, name)) : []);

async function loadAll() {
  const providers = new Map();
  for (const file of [...modulesIn(join(HARNESS_DIR, 'providers')), ...modulesIn(join(DATA_DIR, 'providers'))]) {
    const provider = await load(file);
    // A user's provider cannot pass itself off as another one: their measurements would mix.
    if (providers.has(provider.id)) throw new Error(`duplicate provider: ${file} uses the id "${provider.id}", which already exists`);
    providers.set(provider.id, provider);
  }
  return [...providers.values()].sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id));
}

/** With a broken provider there is no telling who writes or who reviews: say which one it is and stop. */
export const PROVIDERS = await loadAll().catch((error) => {
  console.error(error.message);
  return process.exit(1);
});

export const providerOf = (id) => PROVIDERS.find((provider) => provider.id === id) ?? null;
