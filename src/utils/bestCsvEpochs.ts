import type { EpochRecord, ResultRow } from "@/api/studioTypes";

function count(value: unknown): number | null {
  if (
    (typeof value !== "number" && typeof value !== "string") ||
    String(value).trim() === ""
  )
    return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function total(row: ResultRow, key: string, first: string, second: string) {
  const saved = count(row[key]);
  if (saved !== null) return saved;
  const a = count(row[first]);
  const b = count(row[second]);
  return a !== null && b !== null ? a + b : null;
}

export function bestCsvEpochs(epochs: EpochRecord[]) {
  const groups = new Map<string, ResultRow[]>();
  // Sorting first makes equal counts choose the earliest known epoch, then checkpoint name.
  const ordered = [...epochs].sort(
    (a, b) =>
      (a.epoch ?? Infinity) - (b.epoch ?? Infinity) ||
      a.checkpoint.localeCompare(b.checkpoint),
  );
  for (const epoch of ordered) {
    for (const dataset of epoch.datasets) {
      const csv = String(dataset.csv || dataset.source_csv || "");
      if (!csv) continue;
      const rows = groups.get(csv) || [];
      rows.push({
        ...dataset,
        csv,
        checkpoint: epoch.checkpoint,
        epoch: epoch.epoch,
      });
      groups.set(csv, rows);
    }
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([csv, rows]) => {
      const tamper = rows.some(
        (row) => (total(row, "num_tamper", "tp", "fn") ?? 0) > 0,
      );
      const genuine = rows.some(
        (row) => (total(row, "num_genuine", "tn", "fp") ?? 0) > 0,
      );
      const type =
        tamper && genuine
          ? "Mixed"
          : tamper
            ? "Tamper"
            : genuine
              ? "Genuine"
              : "Unknown";
      const metric =
        type === "Tamper" ? "fn" : type === "Genuine" ? "fp" : null;
      let best: ResultRow | undefined;
      let minimum = Infinity;
      if (metric)
        for (const row of rows) {
          if (row.evaluated != null && Number(row.evaluated) <= 0) continue;
          const value = count(row[metric]);
          if (value !== null && value < minimum) {
            best = row;
            minimum = value;
          }
        }
      return {
        ...(best || { csv, checkpoint: null, epoch: null, fn: null, fp: null }),
        csv_type: type,
        criterion: metric ? `Lowest ${metric.toUpperCase()}` : "N/A",
      };
    });
}
