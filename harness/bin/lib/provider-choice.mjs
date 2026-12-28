import { fail } from './args.mjs';
import { POLICY } from './ledger.mjs';
import { PROVIDERS } from './providers.mjs';
import { providerStatus } from './quota.mjs';

/** Un nombre mal escrito en `exclude` dejaría trabajar a quien el usuario no quiere. */
function requireKnown(field, ids) {
  const unknown = ids.filter((id) => !PROVIDERS.some((provider) => provider.id === id));
  if (unknown.length) fail(`policy.json → providers.${field}: no hay ningún proveedor «${unknown.join('», «')}» (hay ${PROVIDERS.map(({ id }) => id).join(', ')})`);
}

/** Quien puede trabajar además de Claude, en el orden del usuario y después en el del harness. */
export function externalProviders({ order, exclude } = POLICY.providers) {
  requireKnown('order', order);
  requireKnown('exclude', exclude);
  const place = ({ id }) => (order.includes(id) ? order.indexOf(id) : order.length);
  return PROVIDERS.filter(({ id, required }) => !required && !exclude.includes(id)).sort((a, b) => place(a) - place(b));
}

export const availableProviders = (now = Date.now()) => externalProviders().filter((provider) => providerStatus(provider, now).available);
