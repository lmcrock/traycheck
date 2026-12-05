/** Shared evaluation metrics (used by evaluation.html and tools/run-eval.mjs). */
export function summarize(rows) {
  const n = rows.length;
  const exact = rows.filter((r) => r.detected === r.expected).length;
  const absErr = rows.reduce((a, r) => a + Math.abs(r.detected - r.expected), 0);
  const signed = rows.reduce((a, r) => a + (r.detected - r.expected), 0);
  return {
    n,
    exact,
    accuracy: n ? exact / n : 0,
    mae: n ? absErr / n : 0,
    bias: n ? signed / n : 0,
    totalExpected: rows.reduce((a, r) => a + r.expected, 0),
    totalDetected: rows.reduce((a, r) => a + r.detected, 0),
  };
}
