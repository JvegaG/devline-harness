import { fail, oneOf } from './args.mjs';
import { PROVIDERS } from './providers.mjs';

export const SEVERITIES = ['high', 'medium', 'low'];
export const REVIEWERS = PROVIDERS.map(({ id }) => `reviewer-${id}`);
const judgeOf = ({ id, judge = id }) => `judge-${judge}`;
export const JUDGES = PROVIDERS.map(judgeOf);
export const MAIN_JUDGE = judgeOf(PROVIDERS.find(({ required }) => required));
/** `human` es lo que no escribió un modelo: el dueño o un robot como Dependabot. */
export const FAMILIES = [...PROVIDERS.map(({ id }) => id), 'human'];

/** Sale del nombre y no del registro: lo que revisó un proveedor que ya no está sigue siendo suyo. `reviewer-claude-sonnet`, de antes, es de Claude. */
export const familyOf = (reviewer) => /^(?:reviewer-)?([a-z0-9]+)/.exec(reviewer)[1];
export const isJudge = (agent) => agent.startsWith('judge-');

export const severityOf = (value) => oneOf('--severity', value, SEVERITIES);
export const reviewerOf = (value) => oneOf('--agent', value, REVIEWERS);

/** `claude-opus-5.6` y `claude-opus-5-6` son el mismo modelo; GPT sí escribe su versión con punto. */
export const canonicalModel = (model) => (/^claude-/.test(model ?? '') ? model.replaceAll('.', '-') : model);

/** Sin la versión, el informe mezclaría dos modelos en una fila. */
export function modelOf(value) {
  if (!PROVIDERS.some(({ modelPattern }) => modelPattern.test(value))) fail(`--model debe ser el modelo con su versión, como claude-opus-5-6 o gpt-6.2-astra (llegó «${value}»)`);
  return canonicalModel(value);
}
