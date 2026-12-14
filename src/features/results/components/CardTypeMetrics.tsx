import type { CardPerformance, SavedArtifact } from "@/api/studioTypes";
import { Table } from "@/components/data-display/Table";
import { Empty } from "@/components/ui/Empty";
import { Notice } from "@/components/ui/Notice";
import { pct } from "@/utils/format";

const keys = [
  "card_type",
  "num_samples",
  "frr",
  "far",
  "tp",
  "tn",
  "fp",
  "fn",
  "accuracy",
  "precision",
  "recall",
  "f1_score",
  "f2_score",
  "auc_roc",
  "evaluated",
  "excluded",
  "threshold",
];
const rates = new Set([
  "frr",
  "far",
  "accuracy",
  "precision",
  "recall",
  "f1_score",
  "f2_score",
  "auc_roc",
]);

export function CardTypeMetrics({
  prediction,
  performance,
  loading,
}: {
  prediction?: SavedArtifact;
  performance: CardPerformance | null;
  loading: boolean;
}) {
  return (
    <section>
      <h4>Performance by card type</h4>
      {!prediction ? (
        <Empty title="No saved predictions for card-type metrics">
          This checkpoint and split need saved per-image predictions to
          calculate the breakdown.
        </Empty>
      ) : loading ? (
        <p role="status">Calculating card-type metrics…</p>
      ) : (
        performance && (
          <>
            {performance.warnings.map((warning) => (
              <Notice error key={warning}>
                {warning}
              </Notice>
            ))}
            <p className="muted">
              Calculated from saved predictions at the selected thresholds.
              Tamper is the positive class. Failed or unlabeled rows are
              excluded; unavailable rates are N/A.
            </p>
            {performance.cards.length ? (
              <Table
                rows={performance.cards}
                columns={keys.map((key) => ({
                  key,
                  label: key.replaceAll("_", " "),
                  render: (row) =>
                    row[key] == null
                      ? "N/A"
                      : rates.has(key)
                        ? pct(row[key])
                        : String(row[key]),
                }))}
              />
            ) : (
              <Empty title="No card-type results available" />
            )}
            <details className="inner-details">
              <summary>Prediction source</summary>
              <p className="result-path">{prediction.filename}</p>
            </details>
          </>
        )
      )}
    </section>
  );
}
