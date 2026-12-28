import { inPath } from '../bin/lib/in-path.mjs';

/** Written from https://docs.grok.com/build/cli/headless-scripting and https://docs.grok.com/build/features/sandbox, not tried with an account. */
export default {
  id: 'grok',
  name: 'Grok',
  tool: 'Grok Build',
  rank: 3,
  experimental: true,
  modelPattern: /^grok-[a-z0-9][\w.-]*$/,
  models: { write: 'grok-build', review: 'grok-4.7', read: 'grok-4.7' },
  // Its `read-only` profile depends on the system and the documentation does not guarantee it: it also reviews in a copy.
  readOnly: false,
  install: 'https://docs.grok.com/build/overview',
  installed: () => inPath('grok'),
  // It only takes the order as an argument, and a long one does not fit: it is told which file holds it.
  command: ({ mode, model, effort, requestFile }) => ({
    cmd: 'grok',
    args: ['--no-auto-update', '--model', model, '--effort', effort, '--sandbox', mode === 'write' ? 'workspace' : 'read-only', '--always-approve', '--output-format', 'plain',
      '-p', `Read the whole file ${requestFile} and carry out the order it contains.`],
  }),
  quotaError: /^.*(?:rate.?limit|usage limit|\bquota\b|\b429\b|out of credits).*$/im,
};
