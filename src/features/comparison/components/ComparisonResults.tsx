import { ComparisonPredictionMatrix } from "@/features/comparison/components/ComparisonPredictionMatrix";
import { ComparisonReview } from "@/features/comparison/components/ComparisonReview";
import { useState } from "react";
import { api } from "@/api/client";
import { download } from "@/api/artifacts";
import { endpoints } from "@/api/endpoints";
import type { Row } from "@/api/types";
import type { HubProps } from "@/app/types";
import { Table } from "@/components/data-display/Table";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Notice";
import { Status } from "@/components/ui/Status";
import { useRemote } from "@/hooks/useRemote";
import { ComparisonDatasetMatrix } from "@/features/comparison/components/ComparisonDatasetMatrix";
import { ComparisonDisagreements } from "@/features/comparison/components/ComparisonDisagreements";
import { pct } from "@/utils/format";

export function ComparisonResults(
  props: Pick<HubProps, "revision" | "act"> & {
    selected: string;
    onDeleted: () => void;
  },
) {
  const { selected } = props;
  const [chosenTab, setTab] = useState<string | null>(null);
  const [drilldown, setDrilldown] = useState({
    candidate: "",
    category: "regression",
    csv: "",
    card: "",
  });
  const detail = useRemote<Row>(
    selected ? endpoints.comparisons.detail(selected) : null,
    {},
    props.revision,
  );

  const tab =
    chosenTab || (detail.data.purpose === "test" ? "datasets" : "summary");

  return (
    <Card
      title={detail.data.name || "Comparison result"}
      action={
        <div className="form-actions">
          {detail.data.job_id &&
            ["succeeded", "failed", "cancelled", "interrupted"].includes(
              detail.data.status,
            ) && (
              <button
                className="danger secondary"
                onClick={() => {
                  if (
                    window.confirm(
                      `Delete comparison "${detail.data.name}" and its snapshot? Source jobs and models are retained.`,
                    )
                  )
                    void props.act(async () => {
                      await api(endpoints.jobs.detail(detail.data.job_id), {
                        method: "DELETE",
                      });
                      props.onDeleted();
                    }, "Comparison deleted.");
                }}
              >
                Delete comparison
              </button>
            )}
          {detail.data.report_artifact_id && (
            <button
              className="secondary"
              onClick={() =>
                props.act(
                  () => download(detail.data.report_artifact_id),
                  "Comparison report downloaded.",
                )
              }
            >
              Download report
            </button>
          )}
        </div>
      }
    >
      <Notice error>{detail.data.error || detail.error}</Notice>
      <Status value={detail.data.status} />
      {detail.data.result && (
        <>
          <Notice error={!detail.data.result.comparable}>
            {detail.data.result.comparable
              ? `Compared on ${detail.data.result.common_samples} common samples.`
              : detail.data.result.reasons.join(" · ")}
          </Notice>
          {detail.data.purpose === "test" && (
            <p>
              <strong>Test-set assessment</strong> · Uses the saved predictions
              selected for this comparison.{" "}
              {detail.data.result.split_evidence === "confirmed_saved_split"
                ? "All sources use saved test-split prediction files."
                : "The test designation is reviewer-declared; it does not verify a held-out split."}
            </p>
          )}
          <p className="muted">{detail.data.result.warnings?.join(" ")}</p>
          <div
            className="report-tabs"
            role="tablist"
            aria-label="Comparison views"
          >
            {[
              ["summary", "Summary"],
              ["datasets", "Dataset comparison"],
              ["predictions", "Side-by-side predictions"],
              ["changes", "Changed predictions"],
              ["evidence", "Evidence"],
            ].map(([key, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                className={tab === key ? "active" : "secondary"}
                onClick={() => {
                  setTab(key);
                  if (key === "changes" || key === "predictions")
                    setDrilldown({
                      candidate: "",
                      category: "regression",
                      csv: "",
                      card: "",
                    });
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === "summary" && (
            <>
              <Table
                rows={detail.data.result.rows}
                columns={[
                  {
                    key: "name",
                    label: "Evidence",
                    render: (r) => (
                      <>
                        <strong>{r.name}</strong>
                      </>
                    ),
                  },
                  { key: "expected_samples", label: "Expected" },
                  { key: "valid_samples", label: "Eligible" },
                  { key: "failed_samples", label: "Failures" },
                  { key: "excluded_from_comparison", label: "Excluded" },
                  ...["tp", "tn", "fp", "fn"].map((key) => ({
                    key,
                    label: key.toUpperCase(),
                    render: (r: Row) => r.metrics?.[key] ?? "N/A",
                  })),
                  {
                    key: "far",
                    label: "FAR",
                    render: (r) => pct(r.metrics?.far),
                  },
                  {
                    key: "frr",
                    label: "FRR",
                    render: (r) => pct(r.metrics?.frr),
                  },
                  {
                    key: "delta",
                    label: `${(detail.data.result.metric || "frr").toUpperCase()} change`,
                    render: (r) =>
                      r.deltas?.[detail.data.result.metric] != null
                        ? `${r.deltas[detail.data.result.metric] > 0 ? "+" : ""}${(r.deltas[detail.data.result.metric] * 100).toFixed(2)} pp`
                        : "—",
                  },
                  {
                    key: "f2",
                    label: "F2",
                    render: (r) => pct(r.metrics?.f2_score),
                  },
                ]}
              />
              <Table
                rows={detail.data.result.changes || []}
                columns={[
                  {
                    key: "source_id",
                    label: "Candidate",
                    render: (r) =>
                      detail.data.result.rows.find(
                        (row: Row) => row.evaluation_id === r.source_id,
                      )?.name || r.source_id,
                  },
                  ...[
                    "improvement",
                    "regression",
                    "both_wrong",
                    "both_correct",
                    "failure",
                    "excluded",
                  ].map((key) => ({
                    key,
                    label: key.replaceAll("_", " "),
                    render: (r: Row) => (
                      <button
                        className="text-button"
                        onClick={() => {
                          setDrilldown({
                            candidate: r.source_id,
                            category: key,
                            csv: "",
                            card: "",
                          });
                          setTab("changes");
                        }}
                      >
                        {r[key]}
                      </button>
                    ),
                  })),
                ]}
              />
              <p className="muted">
                Paired metrics above use the common eligible cohort. Failures
                and exclusions are not confusion counts.
              </p>
              <details>
                <summary>Original metrics before alignment</summary>
                <Table
                  rows={detail.data.result.rows}
                  columns={[
                    { key: "name", label: "Evidence" },
                    ...["num_samples", "tp", "tn", "fp", "fn"].map((key) => ({
                      key,
                      label: key.toUpperCase(),
                      render: (r: Row) => r.original_metrics?.[key] ?? "N/A",
                    })),
                    ...["far", "frr"].map((key) => ({
                      key,
                      label: key.toUpperCase(),
                      render: (r: Row) => pct(r.original_metrics?.[key]),
                    })),
                  ]}
                />
              </details>
            </>
          )}
          {tab === "datasets" && (
            <ComparisonDatasetMatrix
              id={selected}
              sources={detail.data.result.rows}
              onInspect={(csv, card) => {
                setDrilldown({ candidate: "", csv, card, category: "" });
                setTab("predictions");
              }}
            />
          )}
          {tab === "predictions" && (
            <ComparisonPredictionMatrix
              key={`${drilldown.csv}:${drilldown.card}`}
              id={selected}
              sources={detail.data.result.rows}
              csv={drilldown.csv}
              card={drilldown.card}
            />
          )}
          {tab === "changes" && (
            <ComparisonDisagreements
              key={JSON.stringify(drilldown)}
              id={selected}
              candidates={detail.data.result.rows.slice(1)}
              initialCandidate={drilldown.candidate}
              initialCategory={drilldown.category}
              csv={drilldown.csv}
              card={drilldown.card}
            />
          )}
          {tab === "evidence" && (
            <>
              <ComparisonReview detail={detail.data} act={props.act} />
              <p>
                Purpose: {detail.data.purpose || "Exploratory"} · Evidence:{" "}
                {detail.data.result.evidence_state || "Legacy comparison"}
              </p>
              <p>
                Common cohort hash:{" "}
                <code>{detail.data.result.comparison_sample_hash}</code>
              </p>
              <p>
                Thresholds and normalized prediction rows are frozen in this
                comparison. Original images are not copied.
              </p>
              {detail.data.evidence_artifact_id && (
                <button
                  className="secondary"
                  onClick={() =>
                    props.act(
                      () => download(detail.data.evidence_artifact_id),
                      "Evidence snapshot downloaded.",
                    )
                  }
                >
                  Download evidence snapshot
                </button>
              )}
              {(detail.data.result.sources || []).map((source: Row) => (
                <details key={source.source_id}>
                  <summary>
                    {source.name} · {source.model_name}
                  </summary>
                  <pre>{JSON.stringify(source, null, 2)}</pre>
                </details>
              ))}
            </>
          )}
          <p className="muted">
            Focus metric: {detail.data.result.metric}. Coverage:{" "}
            {detail.data.result.coverage_policy}. Threshold policy:{" "}
            {detail.data.result.threshold_policy}.
          </p>
        </>
      )}
    </Card>
  );
}
