import { inPath } from '../bin/lib/in-path.mjs';
import { QUOTA_SPENT } from '../bin/lib/quota-words.mjs';

/** Escrito desde https://geminicli.com/docs/cli/headless/ y https://geminicli.com/docs/cli/cli-reference/, sin probarlo con una cuenta. */
export default {
  id: 'gemini',
  name: 'Gemini',
  tool: 'Gemini CLI',
  rank: 2,
  experimental: true,
  modelPattern: /^gemini-\d[\w.-]*$/,
  models: { write: 'gemini-3.8-flash', review: 'gemini-3.1-pro-preview', read: 'gemini-3.1-pro-preview' },
  // Su modo `plan` es una regla que el usuario puede cambiar, no un límite del sistema: revisa en una copia.
  readOnly: false,
  install: 'npm install -g @google/gemini-cli',
  installed: () => inPath('gemini'),
  // El encargo entra por la entrada estándar; `-p` se añade detrás y evita el modo interactivo.
  // Con la carpeta de confianza, arrancaría los servidores y hooks que traiga el código revisado.
  repoConfig: /(?:^|\/)(?:\.gemini|\.env[^/]*)(?:\/|$)/i,
  command: ({ mode, model, requestFile }) => ({
    cmd: 'gemini',
    args: ['--model', model, '--approval-mode', 'yolo', ...(mode === 'write' ? [] : ['--skip-trust']), '--output-format', 'text', '-p', 'Haz el encargo anterior.'],
    stdin: requestFile,
  }),
  quotaError: QUOTA_SPENT,
};
