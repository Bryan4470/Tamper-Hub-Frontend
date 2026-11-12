import type { EpochRecord } from "@/api/studioTypes";
import { Table } from "@/components/data-display/Table";
import { Empty } from "@/components/ui/Empty";
import { bestCsvEpochs } from "@/utils/bestCsvEpochs";
import { csvDisplayName } from "@/utils/csvDisplayName";

export function BestCsvEpochs({
  epochs,
  onSelect,
}: {
  epochs: EpochRecord[];
  onSelect: (checkpoint: string) => void;
}) {
  const rows = bestCsvEpochs(epochs);
  return (
    <section aria-label="Best epoch per CSV">
      <h4>Best epoch per CSV</h4>
      <p className="muted">
        Within this run and split, tamper CSVs use lowest FN and genuine CSVs
        use lowest FP. Each CSV shows one winning epoch; ties choose the
        earliest epoch, then checkpoint name. CSV type comes from saved
        ground-truth counts. Mixed or unknown types and missing counts show N/A.
      </p>
      {rows.length ? (
        <Table
          rows={rows}
          columns={[
            {
              key: "csv",
              label: "CSV",
              render: (row) => (
                <span title={String(row.csv)}>{csvDisplayName(row.csv)}</span>
              ),
            },
            { key: "csv_type", label: "CSV type" },
            { key: "criterion", label: "Selected by" },
            { key: "epoch", label: "Best epoch" },
            {
              key: "checkpoint",
              label: "Checkpoint",
              render: (row) =>
                row.checkpoint ? (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => onSelect(String(row.checkpoint))}
                  >
                    {String(row.checkpoint)}
                  </button>
                ) : (
                  "N/A"
                ),
            },
            { key: "fn", label: "FN" },
            { key: "fp", label: "FP" },
            { key: "num_samples", label: "Samples" },
            { key: "threshold", label: "Threshold" },
          ]}
        />
      ) : (
        <Empty title="No saved evaluation CSV results">
          Best epochs appear when checkpoint evaluation predictions or per-CSV
          summaries are available.
        </Empty>
      )}
    </section>
  );
}
