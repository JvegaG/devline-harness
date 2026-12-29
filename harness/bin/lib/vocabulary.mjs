import { fail, oneOf } from './args.mjs';
import { PROVIDERS } from './providers.mjs';

export const SEVERITIES = ['high', 'medium', 'low'];
export const STYLE = 'style';
export const CATEGORIES = ['security', 'bug', 'rule', 'design', STYLE];
/** Taste is always low. A serious one saved before that was required is a real failure with the wrong name. */
export const isTaste = ({ category, severity }) => category === STYLE && severity === 'low';
export const REVIEWERS = PROVIDERS.map(({ id }) => `reviewer-${id}`);
const judgeOf = ({ id, judge = id }) => `judge-${judge}`;
export const JUDGES = PROVIDERS.map(judgeOf);
export const MAIN_JUDGE = judgeOf(PROVIDERS.find(({ required }) => required));
/** `human` is anything a model did not write: the owner, or a bot such as Dependabot. */
export const FAMILIES = [...PROVIDERS.map(({ id }) => id), 'human'];

/** Comes from the name, not the registry: what a removed provider reviewed is still its own. The old `reviewer-claude-sonnet` belongs to Claude. */
export const familyOf = (reviewer) => /^(?:reviewer-)?([a-z0-9]+)/.exec(reviewer)[1];
export const isJudge = (agent) => agent.startsWith('judge-');

export const severityOf = (value) => oneOf('--severity', value, SEVERITIES);
export const reviewerOf = (value) => oneOf('--agent', value, REVIEWERS);

/** `claude-opus-5.6` and `claude-opus-5-6` are the same model; GPT does write its version with a dot. */
export const canonicalModel = (model) => (/^claude-/.test(model ?? '') ? model.replaceAll('.', '-') : model);

/** Without the version, the report would mix two models in one row. */
export function modelOf(value) {
  if (!PROVIDERS.some(({ modelPattern }) => modelPattern.test(value))) fail(`--model must be the model with its version, such as claude-opus-5-6 or gpt-6.2-astra (got "${value}")`);
  return canonicalModel(value);
}
