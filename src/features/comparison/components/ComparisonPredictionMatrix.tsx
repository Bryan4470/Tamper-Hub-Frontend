import { useState } from "react";
import { endpoints } from "@/api/endpoints";
import { emptyPage, type Page, type Row } from "@/api/types";
import { Table } from "@/components/data-display/Table";
import { Notice } from "@/components/ui/Notice";
import { Modal } from "@/components/ui/Modal";
import { useRemote } from "@/hooks/useRemote";
import { ComparisonSampleImage } from "@/features/comparison/components/ComparisonSampleImage";

export function ComparisonPredictionMatrix({
  id,
  sources,
  csv = "",
  card = "",
}: {
  id: string;
  sources: Row[];
  csv?: string;
  card?: string;
}) {
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Row | null>(null);
  const query = new URLSearchParams({
    source_csv: csv,
    card_type: card,
    offset: String(offset),
    limit: "50",
  });
  const data = useRemote<Page>(
    endpoints.comparisons.predictionMatrix(id, query),
    emptyPage,
    0,
  );
  function prediction(row: Row, source: Row) {
    const value = row.predictions[source.evaluation_id];
    if (!value || !value.prediction)
      return (
        <span className="muted">
          {value?.status === "missing" || !value
            ? "Missing prediction"
            : "Not evaluated"}
          {value?.error && <small>{value.error}</small>}
        </span>
      );
    return (
      <div className="comparison-prediction">
        <strong>{value.prediction}</strong>
        <span
          className={
            value.prediction === row.ground_truth
              ? "comparison-correct"
              : "comparison-incorrect"
          }
        >
          {value.prediction === row.ground_truth ? "Correct" : "Incorrect"}
        </span>
        <small>
          Tamper score:{" "}
          {value.score == null ? "N/A" : Number(value.score).toFixed(4)} ·
          threshold: {value.threshold ?? "N/A"}
        </small>
        {value.change && <small>{value.change.replaceAll("_", " ")}</small>}
      </div>
    );
  }
  return (
    <>
      <p>
        {csv ? (
          <>
            Input CSV: <strong title={csv}>{csv.split("/").pop()}</strong> ·{" "}
            {card}
          </>
        ) : (
          "All input CSVs"
        )}
      </p>
      <p className="muted">
        One row per image, with the saved decision from every model. Failed and
        missing predictions stay visible; only the common eligible cohort
        contributes to paired metrics.
      </p>
      <Notice error>{data.error}</Notice>
      <Table
        rows={data.data.items}
        columns={[
          {
            key: "image",
            label: "Image / ground truth",
            render: (r) => (
              <div className="comparison-prediction">
                <button className="text-button" onClick={() => setSelected(r)}>
                  {(
                    Object.values(r.predictions).find(
                      (v) => (v as Row).image_path,
                    ) as Row | undefined
                  )?.image_path
                    .split("/")
                    .pop() || r.sample_id}
                </button>
                <strong>{r.ground_truth || "Unknown label"}</strong>
                <small title={r.source_csv}>
                  {r.source_csv.split("/").pop()}
                </small>
              </div>
            ),
          },
          ...sources.map((source, index) => ({
            key: source.evaluation_id,
            label: (
              <>
                {source.name}
                <small>{index === 0 ? "Baseline" : `Candidate ${index}`}</small>
              </>
            ),
            render: (r: Row) => prediction(r, source),
          })),
        ]}
      />
      <div className="form-actions">
        <button
          className="secondary"
          disabled={!offset}
          onClick={() => setOffset(offset - 50)}
        >
          Previous
        </button>
        <span>
          {offset + (data.data.items.length ? 1 : 0)}–
          {offset + data.data.items.length} of {data.data.total} images
        </span>
        <button
          className="secondary"
          disabled={offset + 50 >= data.data.total}
          onClick={() => setOffset(offset + 50)}
        >
          Next
        </button>
      </div>
      {selected && (
        <Modal
          title="Side-by-side predictions"
          onClose={() => setSelected(null)}
        >
          <p>
            Ground truth: <strong>{selected.ground_truth || "Unknown"}</strong>
          </p>
          <div className="comparison-image-grid">
            {sources.map((source) => {
              const value = selected.predictions[source.evaluation_id];
              return (
                <section key={source.evaluation_id}>
                  <h3>{source.name}</h3>
                  {value?.image_path ? (
                    <ComparisonSampleImage
                      id={id}
                      sample={selected.sample_id}
                      candidate={value.image_candidate_id}
                      side={value.side}
                    />
                  ) : (
                    <p>Input image unavailable</p>
                  )}
                  {prediction(selected, source)}
                </section>
              );
            })}
          </div>
        </Modal>
      )}
    </>
  );
}
