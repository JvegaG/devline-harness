import { inPath } from '../bin/lib/in-path.mjs';

/** Escrito desde https://docs.grok.com/build/cli/headless-scripting y https://docs.grok.com/build/features/sandbox, sin probarlo con una cuenta. */
export default {
  id: 'grok',
  name: 'Grok',
  tool: 'Grok Build',
  rank: 3,
  experimental: true,
  modelPattern: /^grok-[a-z0-9][\w.-]*$/,
  models: { write: 'grok-build', review: 'grok-4.7', read: 'grok-4.7' },
  // Su perfil `read-only` depende del sistema y la documentación no lo garantiza: además revisa en una copia.
  readOnly: false,
  install: 'https://docs.grok.com/build/overview',
  installed: () => inPath('grok'),
  // Solo admite el encargo como argumento, y uno largo no cabe: se le dice en qué archivo está.
  command: ({ mode, model, effort, requestFile }) => ({
    cmd: 'grok',
    args: ['--no-auto-update', '--model', model, '--effort', effort, '--sandbox', mode === 'write' ? 'workspace' : 'read-only', '--always-approve', '--output-format', 'plain',
      '-p', `Lee entero el archivo ${requestFile} y haz el encargo que contiene.`],
  }),
  quotaError: /^.*(?:rate.?limit|usage limit|\bquota\b|\b429\b|out of credits).*$/im,
};
