import { useState } from "react";
import { endpoints } from "@/api/endpoints";
import { emptyPage, type Page, type Row } from "@/api/types";
import { useRemote } from "@/hooks/useRemote";
import { Table } from "@/components/data-display/Table";
import { Notice } from "@/components/ui/Notice";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { ComparisonSampleImage } from "@/features/comparison/components/ComparisonSampleImage";

export function ComparisonDisagreements({
  id,
  candidates,
  initialCandidate,
  initialCategory = "regression",
  csv = "",
  card = "",
}: {
  id: string;
  candidates: Row[];
  initialCandidate?: string;
  initialCategory?: string;
  csv?: string;
  card?: string;
}) {
  const [candidate, setCandidate] = useState(
    initialCandidate || candidates[0]?.evaluation_id || "",
  );
  const [category, setCategory] = useState(initialCategory);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Row | null>(null);
  const query = new URLSearchParams({
    candidate_id: candidate,
    category,
    source_csv: csv,
    card_type: card,
    offset: String(offset),
    limit: "50",
  });
  const data = useRemote<Page>(
    endpoints.comparisons.samples(id, query),
    emptyPage,
    0,
  );
  return (
    <>
      <p className="muted">
        Changes use the global common cohort. Failures and excluded samples
        remain separate. Original images are read on demand and may have changed
        since inference.
      </p>
      {(csv || card) && (
        <p>
          Dataset: {csv} · {card}
        </p>
      )}
      <div className="form-grid">
        <Field label="Candidate">
          <select
            value={candidate}
            onChange={(e) => {
              setCandidate(e.target.value);
              setOffset(0);
            }}
          >
            {candidates.map((r) => (
              <option key={r.evaluation_id} value={r.evaluation_id}>
                {r.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Prediction change">
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setOffset(0);
            }}
          >
            {[
              ["regression", "Regressions"],
              ["improvement", "Improvements"],
              ["both_wrong", "Both wrong"],
              ["both_correct", "Both correct"],
              ["failure", "Processing failures"],
              ["excluded", "Excluded / missing"],
              ["", "All samples"],
            ].map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Notice error>{data.error}</Notice>
      <Table
        rows={data.data.items}
        columns={[
          {
            key: "image",
            label: "Image",
            render: (r) => (
              <button className="text-button" onClick={() => setSelected(r)}>
                {(
                  r.baseline.image_path ||
                  r.candidate.image_path ||
                  r.sample_id
                )
                  .split("/")
                  .pop()}
              </button>
            ),
          },
          { key: "ground_truth", label: "Label" },
          { key: "category", label: "Change" },
          {
            key: "baseline",
            label: "Baseline",
            render: (r) =>
              `${r.baseline.prediction || r.baseline.status} · ${r.baseline.score ?? "N/A"}`,
          },
          {
            key: "candidate",
            label: "Candidate",
            render: (r) =>
              `${r.candidate.prediction || r.candidate.status} · ${r.candidate.score ?? "N/A"}`,
          },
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
          {offset + data.data.items.length} of {data.data.total}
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
        <Modal title="Compared sample" onClose={() => setSelected(null)}>
          <p>
            Label: <strong>{selected.ground_truth || "Unknown"}</strong> ·{" "}
            {selected.category}
          </p>
          <p className="muted">{selected.source_csv}</p>
          <div className="form-grid">
            {(["baseline", "candidate"] as const).map((side) => (
              <div key={side}>
                <h3>{side === "baseline" ? "Baseline" : "Candidate"}</h3>
                <ComparisonSampleImage
                  id={id}
                  sample={selected.sample_id}
                  candidate={candidate}
                  side={side}
                />
                <p>
                  Score: {selected[side].score ?? "N/A"} · threshold:{" "}
                  {selected[side].threshold ?? "N/A"} · decision:{" "}
                  {selected[side].prediction || "Unavailable"}
                </p>
                <Notice error>{selected[side].error}</Notice>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
