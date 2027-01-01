import { fail } from './args.mjs';
import { POLICY } from './ledger.mjs';
import { PROVIDERS } from './providers.mjs';
import { providerStatus } from './quota.mjs';

/** A misspelled name in `exclude` would let someone the user does not want do the work. */
function requireKnown(field, ids) {
  const unknown = ids.filter((id) => !PROVIDERS.some((provider) => provider.id === id));
  if (unknown.length) fail(`policy.json → providers.${field}: there is no provider "${unknown.join('", "')}" (there are ${PROVIDERS.map(({ id }) => id).join(', ')})`);
}

/** Having the program installed for something else is not a wish to send the code to someone nobody has tried here. */
export const isOff = ({ id, experimental }, { order } = POLICY.providers) => Boolean(experimental) && !order.includes(id);

/** Who can work besides Claude, in the user's order first and then in the harness's. */
export function externalProviders(settings = POLICY.providers) {
  const { order, exclude } = settings;
  requireKnown('order', order);
  requireKnown('exclude', exclude);
  const place = ({ id }) => (order.includes(id) ? order.indexOf(id) : order.length);
  return PROVIDERS.filter((provider) => !provider.required && !exclude.includes(provider.id) && !isOff(provider, settings)).sort((a, b) => place(a) - place(b));
}

/** Who can work now, as `devline trust quota` and `devline setup` tell it. */
export function providersReport() {
  const rows = externalProviders().map((provider) => ({ provider, status: providerStatus(provider) }));
  const ready = rows.filter(({ status }) => status.available).map(({ provider }) => provider.id);
  const lines = [
    ...rows.map(({ provider, status }) => `${provider.id}: ${status.reason ?? 'available'}${provider.experimental ? ' (experimental)' : ''}`),
    ...PROVIDERS.filter((provider) => isOff(provider) && provider.installed()).map(({ id }) => `${id}: experimental, off (to use it, add it to providers.order in policy.json)`),
    ready.length ? `Writes first: ${ready[0]}. Then: ${[...ready.slice(1), 'claude'].join(', ')}` : 'Only Claude: Claude writes and reviews',
  ];
  return { lines, ready };
}

export const availableProviders = (now = Date.now()) => externalProviders().filter((provider) => providerStatus(provider, now).available);
