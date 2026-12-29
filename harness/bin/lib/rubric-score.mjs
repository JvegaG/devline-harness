/** Weights of rubric.md. The reviewer judges each dimension; the sum is done here, because models get sums wrong. */
const WEIGHTS = { correctness: 3, design: 2, readability: 2, dry: 1, conventions: 1, comments: 0.5, size: 0.5 };
const TOTAL = Object.values(WEIGHTS).reduce((sum, weight) => sum + weight, 0);

/** NaN if a dimension is missing or out of range, so that an incomplete score is rejected. Older reports bring only `final`. */
export function finalScore({ scores, final }) {
  if (!scores) return final;
  const valid = (score) => Number.isFinite(score) && score >= 0 && score <= 10;
  const sum = Object.entries(WEIGHTS).reduce((acc, [dimension, weight]) => acc + (valid(scores[dimension]) ? scores[dimension] * weight : NaN), 0);
  return Math.round((sum / TOTAL) * 10) / 10;
}
