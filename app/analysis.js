/**
 * Analyzes whether the trend direction is consistent across the 3 chart windows.
 *
 * chartDataArray: array of 3 items, each being either:
 *   - an array of data points [{ value: number }, ...] (or [number, ...])
 *   - null/undefined if data was not available for that period
 *
 * Returns:
 *   { seasonal: true,  direction: 'up'|'down', deltas: [...], labels: [...] }
 *   { seasonal: false,                          deltas: [...], labels: [...] }
 *   { seasonal: null }  — not enough data to determine
 */
export function analyzeSeasonality(chartDataArray) {
  const labels = ['Current Year', 'T-1 Year', 'T-2 Year'];

  const deltas = chartDataArray.map((data, i) => {
    if (!data) return null;
    const points = normalizePoints(data);
    if (points.length < 2) return null;
    return points[points.length - 1] - points[0];
  });

  // Need all 3 deltas to make a determination
  if (deltas.some(d => d === null)) {
    return { seasonal: null };
  }

  const signs = deltas.map(Math.sign);
  const allSame = signs.every(s => s === signs[0]);

  const direction = signs[0] > 0 ? 'up' : signs[0] < 0 ? 'down' : 'flat';

  return {
    seasonal: allSame && direction !== 'flat',
    direction,
    deltas,
    labels,
  };
}

/**
 * Normalises varied data shapes into a flat array of numbers.
 * Handles: number[], {value:number}[], {y:number}[], {v:number}[]
 */
function normalizePoints(data) {
  if (!Array.isArray(data)) return [];
  return data
    .map(p => {
      if (typeof p === 'number') return p;
      return p?.value ?? p?.y ?? p?.v ?? null;
    })
    .filter(v => v !== null && isFinite(v));
}
