import type { ScoreCount } from "@/api/scoreDistributionTypes";

export function scoreMetrics(rows: ScoreCount[], threshold: number) {
  let genuine = 0,
    tamper = 0,
    fp = 0,
    tp = 0;
  for (const row of rows) {
    genuine += row.genuine;
    tamper += row.tamper;
    if (row.score >= threshold) {
      fp += row.genuine;
      tp += row.tamper;
    }
  }
  return {
    genuine,
    tamper,
    fp,
    tp,
    frr: genuine ? fp / genuine : null,
    far: tamper ? (tamper - tp) / tamper : null,
    detection: tamper ? tp / tamper : null,
  };
}

// The decision is >=, so tied genuine scores must move together. Preserve the
// exact next representable cutoff when applying it to the evaluation form.
function nextUp(value: number) {
  if (value === 0) return Number.MIN_VALUE;
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  view.setBigUint64(0, view.getBigUint64(0) + 1n);
  return view.getFloat64(0);
}

export function recommendThreshold(
  rows: ScoreCount[],
  maxFrr: number,
): number | null {
  const totals = scoreMetrics(rows, 0);
  if (
    !totals.genuine ||
    !totals.tamper ||
    !Number.isFinite(maxFrr) ||
    maxFrr < 0 ||
    maxFrr > 1
  )
    return null;
  if (maxFrr === 1) return 0;
  let rejected = totals.genuine;
  for (const row of [...rows].sort((a, b) => a.score - b.score)) {
    rejected -= row.genuine;
    if (rejected / totals.genuine <= maxFrr) {
      return row.score < 1 ? nextUp(row.score) : null;
    }
  }
  return null;
}

export function scoreHistogram(rows: ScoreCount[], count = 20) {
  const bins = Array.from({ length: count }, (_, index) => ({
    start: index / count,
    genuine: 0,
    tamper: 0,
  }));
  for (const row of rows) {
    const bin = bins[Math.min(count - 1, Math.floor(row.score * count))];
    bin.genuine += row.genuine;
    bin.tamper += row.tamper;
  }
  return bins;
}
