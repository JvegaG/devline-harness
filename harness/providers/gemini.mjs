import { inPath } from '../bin/lib/in-path.mjs';
import { QUOTA_SPENT } from '../bin/lib/quota-words.mjs';

/** Written from https://geminicli.com/docs/cli/headless/ and https://geminicli.com/docs/cli/cli-reference/, not tried with an account. */
export default {
  id: 'gemini',
  name: 'Gemini',
  tool: 'Gemini CLI',
  rank: 2,
  experimental: true,
  modelPattern: /^gemini-\d[\w.-]*$/,
  models: { write: 'gemini-3.8-flash', review: 'gemini-3.1-pro-preview', read: 'gemini-3.1-pro-preview' },
  // Its `plan` mode is a rule the user can change, not a limit of the system: it reviews in a copy.
  readOnly: false,
  install: 'npm install -g @google/gemini-cli',
  installed: () => inPath('gemini'),
  // The order goes through standard input; `-p` is appended to it and avoids the interactive mode.
  // It only trusts the folder when reviewing, because the copy lacks the configuration the repo brings.
  command: ({ mode, model, requestFile }) => ({
    cmd: 'gemini',
    args: ['--model', model, '--approval-mode', 'yolo', ...(mode === 'write' ? [] : ['--skip-trust']), '--output-format', 'text', '-p', 'Carry out the order above.'],
    stdin: requestFile,
  }),
  quotaError: QUOTA_SPENT,
};
