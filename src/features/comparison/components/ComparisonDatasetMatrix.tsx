import { useState } from "react";
import { endpoints } from "@/api/endpoints";
import { emptyPage, type Page, type Row } from "@/api/types";
import { useRemote } from "@/hooks/useRemote";
import { Table } from "@/components/data-display/Table";
import { Notice } from "@/components/ui/Notice";
import { Field } from "@/components/ui/Field";
import { pct } from "@/utils/format";

export function ComparisonDatasetMatrix({
  id,
  sources,
  onInspect,
}: {
  id: string;
  sources: Row[];
  onInspect: (csv: string, card: string) => void;
}) {
  const [offset, setOffset] = useState(0);
  const [card, setCard] = useState("");
  const [metric, setMetric] = useState("accuracy");
  const data = useRemote<Page>(
    endpoints.comparisons.datasetMatrix(
      id,
      new URLSearchParams({
        offset: String(offset),
        limit: "25",
        card_type: card,
      }),
    ),
    emptyPage,
    0,
  );
  return (
    <>
      <p className="muted">
        Compare each CSV across models on the same eligible images. FAR = FN /
        tampered; FRR = FP / genuine. Failures and exclusions are shown
        separately. A rate without the required class is N/A.
      </p>
      <div className="form-grid">
        <Field label="Highlight metric">
          <select value={metric} onChange={(e) => setMetric(e.target.value)}>
            {[
              ["accuracy", "Accuracy"],
              ["far", "FAR"],
              ["frr", "FRR"],
              ["f1_score", "F1"],
              ["auc_roc", "ROC AUC"],
            ].map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Card type">
          <select
            value={card}
            onChange={(e) => {
              setCard(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">All card types</option>
            {[
              "mykadfront",
              "mykadback",
              "mykadfront_2026",
              "mykadback_2026",
            ].map((key) => (
              <option key={key}>{key}</option>
            ))}
          </select>
        </Field>
      </div>
      <Notice error>{data.error}</Notice>
      <Table
        rows={data.data.items}
        columns={[
          {
            key: "source_csv",
            label: "Input CSV",
            render: (r) => (
              <div className="comparison-prediction">
                <strong title={r.source_csv}>
                  {r.source_csv.split("/").pop()}
                </strong>
                <small>{r.card_type}</small>
                <button
                  className="secondary small"
                  onClick={() => onInspect(r.source_csv, r.card_type)}
                >
                  View predictions
                </button>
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
            render: (r: Row) => {
              const model = r.models.find(
                (m: Row) => m.source_id === source.evaluation_id,
              );
              if (!model) return "No evidence";
              const m = model.metrics;
              return (
                <div className="comparison-prediction">
                  <strong>
                    {pct(m[metric])} {metric.replaceAll("_", " ").toUpperCase()}
                  </strong>
                  <span>
                    TP {m.tp} · TN {m.tn} · FP {m.fp} · FN {m.fn}
                  </span>
                  <small>
                    FAR {pct(m.far)} · FRR {pct(m.frr)}
                  </small>
                  <small>
                    {m.num_samples} paired / {model.expected_samples} expected ·{" "}
                    {model.failed_samples} failures · {model.excluded_samples}{" "}
                    excluded
                  </small>
                  <small>
                    Genuine {m.num_genuine} · Tampered {m.num_tamper}
                  </small>
                  {index > 0 && (
                    <small>
                      Δ FAR{" "}
                      {model.deltas.far == null
                        ? "N/A"
                        : `${(model.deltas.far * 100).toFixed(2)} pp`}{" "}
                      · Δ FRR{" "}
                      {model.deltas.frr == null
                        ? "N/A"
                        : `${(model.deltas.frr * 100).toFixed(2)} pp`}
                    </small>
                  )}
                </div>
              );
            },
          })),
        ]}
      />
      <div className="form-actions">
        <button
          className="secondary"
          disabled={!offset}
          onClick={() => setOffset(offset - 25)}
        >
          Previous
        </button>
        <span>
          {offset + (data.data.items.length ? 1 : 0)}–
          {offset + data.data.items.length} of {data.data.total} CSV/card groups
        </span>
        <button
          className="secondary"
          disabled={offset + 25 >= data.data.total}
          onClick={() => setOffset(offset + 25)}
        >
          Next
        </button>
      </div>
    </>
  );
}
