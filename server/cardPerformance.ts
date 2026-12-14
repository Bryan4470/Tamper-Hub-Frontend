import type { CardPerformance, ResultRow } from "../src/api/studioTypes.ts";

export function checkpointName(value: unknown): string {
  return String(value ?? "").replace(/\.pth$/, "");
}

function numeric(value: unknown): number | null {
  if (value == null || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function binary(value: unknown): number | null {
  const text = String(value ?? "")
    .trim()
    .toLowerCase();
  if (["genuine", "real", "0"].includes(text)) return 0;
  if (["tamper", "tampered", "1"].includes(text)) return 1;
  return null;
}

type Group = {
  num_samples: number;
  evaluated: number;
  excluded: number;
  tp: number;
  tn: number;
  fp: number;
  fn: number;
  thresholds: Set<number>;
  scores: { score: number; truth: number }[];
};
const group = (): Group => ({
  num_samples: 0,
  evaluated: 0,
  excluded: 0,
  tp: 0,
  tn: 0,
  fp: 0,
  fn: 0,
  thresholds: new Set(),
  scores: [],
});
const ratio = (numerator: number, denominator: number) =>
  denominator ? numerator / denominator : null;

function metrics(value: Group): ResultRow {
  const { tp, tn, fp, fn, evaluated, excluded, num_samples } = value;
  const scores = value.scores.sort((a, b) => a.score - b.score);
  let positive = 0,
    negative = 0,
    favorablePairs = 0;
  for (let start = 0; start < scores.length;) {
    let end = start,
      positives = 0;
    while (end < scores.length && scores[end].score === scores[start].score) {
      positives += scores[end].truth;
      end++;
    }
    const negatives = end - start - positives;
    favorablePairs += positives * (negative + negatives / 2);
    positive += positives;
    negative += negatives;
    start = end;
  }
  return {
    num_samples,
    evaluated,
    excluded,
    num_genuine: tn + fp,
    num_tamper: tp + fn,
    tp,
    tn,
    fp,
    fn,
    threshold: [...value.thresholds].sort((a, b) => a - b).join(", ") || null,
    accuracy: ratio(tp + tn, evaluated),
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    far: ratio(fn, tp + fn),
    frr: ratio(fp, tn + fp),
    f1_score: ratio(2 * tp, 2 * tp + fp + fn),
    f2_score: ratio(5 * tp, 5 * tp + fp + 4 * fn),
    // Do not silently report AUC from only the rows that happened to save scores.
    auc_roc:
      scores.length === evaluated
        ? ratio(favorablePairs, positive * negative)
        : null,
    scored_samples: scores.length,
  };
}

export function sourceCsv(row: ResultRow): string {
  let originalCsv = row.metadata_source_csv;
  if (!originalCsv && typeof row.metadata_json === "string") {
    try {
      const metadata = JSON.parse(row.metadata_json);
      if (typeof metadata?.source_csv === "string")
        originalCsv = metadata.source_csv;
    } catch {
      // Legacy malformed metadata falls back to the saved source column.
    }
  }
  return String(
    originalCsv || row.source_csv || row.csv || "Unknown source CSV",
  );
}

export function predictionValues(row: ResultRow) {
  const truth =
    binary(row.ground_truth) ??
    binary(row.ground_truth_index) ??
    binary(row.fraud_type);
  const savedPrediction =
    binary(row.prediction) ?? binary(row.prediction_index);
  const rawScore = numeric(row.prob_tampered);
  const score =
    rawScore !== null && rawScore >= 0 && rawScore <= 1 ? rawScore : null;
  const rawThreshold = numeric(row.threshold);
  const threshold =
    rawThreshold !== null && rawThreshold >= 0 && rawThreshold <= 1
      ? rawThreshold
      : null;
  const prediction =
    savedPrediction ??
    (score !== null && threshold !== null ? Number(score >= threshold) : null);
  return { truth, prediction, score, threshold };
}

export function applyCardThreshold(
  row: ResultRow,
  thresholds: ReadonlyMap<string, number>,
  csv?: string,
): ResultRow {
  if (!thresholds.size) return row;
  const folderCard = (csv ?? sourceCsv(row))
    .toLowerCase()
    .split(/[\\/]/)
    .find((part) => /^mykad(front|back)(_2026)?$/.test(part));
  const card =
    folderCard ||
    String(row.card_type ?? "")
      .trim()
      .toLowerCase();
  const cutoff = thresholds.get(card.replace(/_2026$/, ""));
  if (cutoff === undefined) return row;
  const { score } = predictionValues(row);
  const decision = score === null ? null : Number(score >= cutoff);
  return {
    ...row,
    threshold: cutoff,
    prediction_index: decision,
    prediction: decision === null ? null : decision ? "tamper" : "genuine",
  };
}

export function confusionCell(row: ResultRow): string {
  const { truth, prediction } = predictionValues(row);
  if (truth === null || prediction === null) return "excluded";
  return truth === 1
    ? prediction === 1
      ? "tp"
      : "fn"
    : prediction === 1
      ? "fp"
      : "tn";
}

export async function cardPerformance(
  rows: AsyncIterable<ResultRow>,
  checkpoint: string,
  split: string,
  thresholds: ReadonlyMap<string, number> = new Map(),
): Promise<CardPerformance> {
  const overall = group();
  const groups = new Map<string, Group>();
  const datasets = new Map<string, Group>();
  let mismatched = 0;
  for await (const row of rows) {
    const rowSplit = String(row.split || "").toLowerCase();
    if (
      (row.checkpoint && checkpointName(row.checkpoint) !== checkpoint) ||
      (rowSplit && (rowSplit === "val" ? "validation" : rowSplit) !== split)
    ) {
      mismatched++;
      continue;
    }
    const card =
      String(row.card_type || "unknown")
        .trim()
        .toLowerCase() || "unknown";
    const value = groups.get(card) || group();
    groups.set(card, value);
    const csv = sourceCsv(row);
    const dataset = datasets.get(csv) || group();
    datasets.set(csv, dataset);
    const { truth, score, threshold, prediction } = predictionValues(
      applyCardThreshold(row, thresholds, csv),
    );
    for (const target of [overall, value, dataset]) {
      target.num_samples++;
      if (truth === null || prediction === null) {
        target.excluded++;
        continue;
      }
      target.evaluated++;
      if (threshold !== null) target.thresholds.add(threshold);
      if (truth === 1) {
        if (prediction === 1) target.tp++;
        else target.fn++;
      } else {
        if (prediction === 1) target.fp++;
        else target.tn++;
      }
      if (score !== null) target.scores.push({ score, truth });
    }
  }
  return {
    overall: metrics(overall),
    cards: [...groups]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([card_type, value]) => ({ card_type, ...metrics(value) })),
    datasets: [...datasets]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([csv, value]) => ({ csv, ...metrics(value) })),
    warnings: mismatched
      ? [
          `Excluded ${mismatched} rows belonging to a different checkpoint or split.`,
        ]
      : [],
  };
}
