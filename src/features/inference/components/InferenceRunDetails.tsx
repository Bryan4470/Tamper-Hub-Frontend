import { terminal } from "@/utils/jobs";
import { useState } from "react";
import { endpoints } from "@/api/endpoints";
import { download } from "@/api/artifacts";
import { emptyPage, type Page, type Row } from "@/api/types";
import type { HubProps } from "@/app/types";
import { Table } from "@/components/data-display/Table";
import { Field } from "@/components/ui/Field";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Notice";
import { Status } from "@/components/ui/Status";
import { useRemote } from "@/hooks/useRemote";
import { InferenceReport } from "@/features/inference/components/InferenceReport";
import { describeRun } from "@/features/inference/utils/runDescription";
import { pct, short } from "@/utils/format";

type PredictionPage = Page & {
  summary?: {
    genuine: number;
    tampered: number;
    failed: number;
    total: number;
  };
};

export function InferenceRunDetails(
  props: Pick<HubProps, "revision" | "go" | "act" | "models" | "datasets"> & {
    selected: string;
    jobStatus?: string;
  },
) {
  const { selected } = props;
  const [offset, setOffset] = useState(0);
  const [artifact, setArtifact] = useState("");
  const details = useRemote<Row>(
    selected ? endpoints.inference.detail(selected) : null,
    {},
    props.revision,
  );
  const artifacts: string[] = details.data.prediction_artifact_ids || [];
  const hasReport = Boolean(
    details.data.output_dir ||
    (details.data.status === "succeeded" && artifacts.length),
  );
  const artifactId = details.data.output_dir
    ? undefined
    : artifacts.includes(artifact)
      ? artifact
      : artifacts[0];
  const showResults = !props.jobStatus || props.jobStatus === "succeeded";
  const results = useRemote<PredictionPage>(
    selected && showResults && !hasReport
      ? endpoints.inference.predictions(selected, offset)
      : null,
    emptyPage,
    props.revision,
  );
  const summary = results.data.summary;
  const display = describeRun(details.data, props.models, props.datasets);

  const content = (
    <>
      <Notice error>
        {details.error || details.data.error || results.error}
      </Notice>
      {!hasReport && (
        <div className="detail-summary">
          <Status value={details.data.status} />
          <span>{details.data.processed_samples || 0} processed</span>
          <span>{details.data.failed_samples || 0} failures</span>
        </div>
      )}
      {!hasReport && summary && summary.total > 0 && (
        <section
          aria-label="Prediction summary"
          className="notice"
          aria-live="polite"
        >
          <strong>
            {details.data.status === "succeeded" ? "Summary" : "Summary so far"}
            : {summary.genuine} genuine, {summary.tampered} tampered (
            {summary.total} total)
          </strong>
          {summary.failed > 0 && (
            <p>
              {summary.failed} failed predictions, included in the total above.
            </p>
          )}
        </section>
      )}
      {hasReport && (
        <>
          {artifactId && artifacts.length > 1 && (
            <Field label="Prediction results">
              <select
                value={artifactId}
                onChange={(event) => setArtifact(event.target.value)}
              >
                {artifacts.map((id, index) => (
                  <option value={id} key={id}>
                    Predictions {index + 1} · {id}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <InferenceReport
            key={artifactId || selected}
            go={props.go}
            source={{ runId: selected, artifactId }}
            act={props.act}
            revision={props.revision}
          />
        </>
      )}
      {!details.data.output_dir && artifacts.length > 0 && (
        <div className="form-actions">
          {artifacts.map((id, index) => (
            <button
              key={id}
              className="secondary"
              onClick={() =>
                props.act(
                  () =>
                    download(
                      id,
                      details.data.request?.output_name ||
                        `predictions_${index + 1}.csv`,
                    ),
                  "Predictions downloaded.",
                )
              }
            >
              Download results CSV
              {details.data.prediction_artifact_ids.length > 1
                ? ` ${index + 1}`
                : ""}
            </button>
          ))}
          <button
            className="primary"
            onClick={() =>
              props.go(
                "evaluation",
                details.data.prediction_artifact_ids.join(","),
              )
            }
          >
            Evaluate saved predictions →
          </button>
        </div>
      )}
      {!hasReport && results.data.items.length > 0 && (
        <Table
          rows={results.data.items}
          columns={[
            {
              key: "sample_id",
              label: "Sample",
              render: (r) => (
                <code title={r.image_path}>{short(r.sample_id)}</code>
              ),
            },
            { key: "card_type", label: "Card type" },
            { key: "ground_truth", label: "Ground truth" },
            { key: "prediction", label: "Prediction" },
            {
              key: "prob_tampered",
              label: "Tamper probability",
              render: (r) => pct(r.prob_tampered),
            },
            { key: "error", label: "Error" },
            {
              key: "gradcam",
              label: "Explain",
              render: (r) => (
                <button
                  className="text-button"
                  onClick={() =>
                    props.go(
                      "gradcam",
                      JSON.stringify({
                        image_path: r.image_path,
                        card_type: r.card_type,
                        model_id: props.models.some((m) => m.id === r.model_id)
                          ? r.model_id
                          : undefined,
                        checkpoint_path: details.data.request?.checkpoint_path,
                      }),
                    )
                  }
                >
                  View Grad-CAM
                </button>
              ),
            },
          ]}
        />
      )}
      {!hasReport && (
        <div className="pagination">
          <span>{results.data.total} predictions</span>
          <button disabled={!offset} onClick={() => setOffset((o) => o - 25)}>
            Previous
          </button>
          <button
            disabled={offset + 25 >= results.data.total}
            onClick={() => setOffset((o) => o + 25)}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
  if (props.jobStatus) {
    const output =
      details.data.output_dir ||
      (terminal(props.jobStatus) ||
      details.data.request?.save_full_results === false
        ? "No output folder recorded"
        : "Waiting for output folder");
    return (
      <>
        <dl className="review-list" aria-label="Inference paths">
          <div>
            <dt>Input path</dt>
            <dd className="result-path">
              {display.input ||
                (details.loading ? "Loading…" : "No input path recorded")}
            </dd>
          </div>
          <div>
            <dt>Run output folder</dt>
            <dd className="result-path">
              {details.loading ? "Loading…" : output}
            </dd>
          </div>
        </dl>
        {showResults ? (
          <section aria-label="Inference results">
            <h3>Inference results</h3>
            {content}
          </section>
        ) : (
          <Notice error>{details.error}</Notice>
        )}
      </>
    );
  }
  return (
    <Card
      title={display.name}
      subtitle={
        display.input ? `${display.description} · ${display.input}` : undefined
      }
      action={
        <button
          className="secondary"
          onClick={() => props.go("jobs", details.data.job_id)}
        >
          Open job log
        </button>
      }
    >
      {content}
    </Card>
  );
}
