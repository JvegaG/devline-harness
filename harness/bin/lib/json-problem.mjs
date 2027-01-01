/** Why a file could not be read as JSON. Node's own message copies a piece of the file, and it can be a key. */
export function jsonProblem(error) {
  if (!(error instanceof SyntaxError)) return error.message.split('\n')[0];
  const at = /\(line \d+ column \d+\)/.exec(error.message)?.[0];
  return `not valid JSON${at ? ` ${at}` : ''}`;
}
