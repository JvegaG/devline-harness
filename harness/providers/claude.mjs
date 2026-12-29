/** Claude orquesta siempre y trabaja con sus propios agentes: por eso no dice cómo se lanza. */
export default {
  id: 'claude',
  name: 'Claude',
  tool: 'Claude Code',
  rank: 0,
  modelPattern: /^claude-(?:opus|sonnet|haiku|fable)-\d[\w.-]*$/,
  required: true,
  // Sus votos se guardan como `judge-opus` desde antes de que hubiera más proveedores.
  judge: 'opus',
  install: 'https://code.claude.com/docs',
};
