import { fail, oneOf } from './args.mjs';

export const SEVERITIES = ['high', 'medium', 'low'];
export const REVIEWERS = ['reviewer-claude', 'reviewer-gpt'];
export const JUDGES = ['judge-opus', 'judge-gpt'];
/** `human` es lo que no escribió un modelo: el dueño o un robot como Dependabot. */
export const FAMILIES = ['gpt', 'claude', 'human'];

const MODEL = /^(claude-(opus|sonnet|haiku|fable)-\d[\w.-]*|gpt-\d[\w.-]*)$/;

export function familyOf(agent) {
  return /gpt|codex/i.test(agent) ? 'gpt' : 'claude';
}

export const severityOf = (value) => oneOf('--severity', value, SEVERITIES);
export const reviewerOf = (value) => oneOf('--agent', value, REVIEWERS);

/** Sin la versión, el informe mezclaría dos modelos en una fila. */
export function modelOf(value) {
  if (!MODEL.test(value)) fail(`--model debe ser el modelo con su versión, como claude-opus-5-6 o gpt-6.2-astra (llegó «${value}»)`);
  return value;
}
