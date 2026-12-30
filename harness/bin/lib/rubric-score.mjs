/** Weights of rubric.md. The reviewer judges each dimension; the sum is done here, because models get sums wrong. */
const WEIGHTS = { correctness: 3, design: 2, readability: 2, dry: 1, conventions: 1, comments: 0.5, size: 0.5 };
const TOTAL = Object.values(WEIGHTS).reduce((sum, weight) => sum + weight, 0);

/** NaN if a dimension is missing or out of range, so that an incomplete score is rejected. Older reports bring only `final`. */
export function finalScore(row) {
  if (!Object.hasOwn(row, 'scores')) return row.final;
  const valid = (score) => Number.isFinite(score) && score >= 0 && score <= 10;
  const sum = Object.entries(WEIGHTS).reduce((acc, [dimension, weight]) => acc + (valid(row.scores?.[dimension]) ? row.scores[dimension] * weight : NaN), 0);
  // Decimals leave the sum a hair below its value (69.4999…), and there the rounding would take a module under the bar of /polish.
  return Math.round(Number(((sum / TOTAL) * 10).toFixed(10))) / 10;
}
