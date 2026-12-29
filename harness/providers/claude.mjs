/** Claude always orchestrates and works with its own agents, so it does not say how to launch it. */
export default {
  id: 'claude',
  name: 'Claude',
  tool: 'Claude Code',
  rank: 0,
  modelPattern: /^claude-(?:opus|sonnet|haiku|fable)-\d[\w.-]*$/,
  required: true,
  // Its votes are saved as `judge-opus` since before there were more providers.
  judge: 'opus',
  install: 'https://code.claude.com/docs',
};
