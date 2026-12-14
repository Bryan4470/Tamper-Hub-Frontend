import { EpochThresholdForm } from "@/features/results/components/EpochThresholdForm";
import { numericThresholds } from "@/utils/cardThresholds";
import { checkpointModelName } from "@/utils/modelName";
import type { HubProps } from "@/app/types";
import { EpochCsvResults } from "@/features/results/components/EpochCsvResults";
import { MetricLabel } from "@/components/data-display/MetricLabel";
import { useState } from "react";
import { submit } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import type {
  EpochList,
  CardPerformance,
  SavedCheckpointList,
} from "@/api/studioTypes";
import { Empty } from "@/components/ui/Empty";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { CardTypeMetrics } from "@/features/results/components/CardTypeMetrics";
import { useRemote } from "@/hooks/useRemote";
import { pct } from "@/utils/format";

export function EpochDetails({
  go,
  act,
  busy,
  models,
  runId,
  revision,
  initialSplit = "validation",
  initialCheckpoint = "",
  initialThresholds = {},
}: Pick<HubProps, "go" | "act" | "busy" | "models"> & {
  runId: string;
  revision: number;
  initialSplit?: string;
  initialCheckpoint?: string;
  initialThresholds?: Record<string, string>;
}) {
  const remote = useRemote<EpochList>(
    endpoints.studio.epochs(runId),
    { items: [], warnings: [] },
    revision,
    60000,
  );
  const [split, setSplit] = useState("");
  const [checkpoint, setCheckpoint] = useState(initialCheckpoint);
  const splits = [...new Set(remote.data.items.map((item) => item.split))];
  const activeSplit =
    splits.find((value) => value === split) ||
    remote.data.items.find(
      (item) =>
        item.checkpoint === initialCheckpoint && item.split === initialSplit,
    )?.split ||
    remote.data.items.find((item) => item.checkpoint === initialCheckpoint)
      ?.split ||
    splits.find((value) => value === initialSplit) ||
    splits.find((value) => value === "validation") ||
    splits[0];
  const epochs = remote.data.items.filter((item) => item.split === activeSplit);
  const epoch =
    epochs.find((item) => item.checkpoint === checkpoint) || epochs[0];
  const [selectedArtifact, setSelectedArtifact] = useState("");
  const [checkpointThresholds, setCheckpointThresholds] = useState<
    Record<string, Record<string, string>>
  >({ [initialCheckpoint]: initialThresholds });
  const thresholds = checkpointThresholds[epoch?.checkpoint ?? ""] ?? {};
  const prediction =
    epoch?.predictions.find((item) => item.id === selectedArtifact) ||
    epoch?.predictions[0];
  const performance = useRemote<CardPerformance | null>(
    prediction
      ? endpoints.studio.performance(runId, prediction.id, thresholds)
      : null,
    null,
    revision,
    60000,
  );
  const tuning = !!prediction && Object.keys(thresholds).length > 0;
  const metrics = tuning
    ? (performance.data?.overall ?? {})
    : (epoch?.metrics ?? {});
  const catalog = useRemote<SavedCheckpointList>(
    endpoints.studio.checkpoints,
    { items: [] },
    revision,
    60000,
  );
  const saved = catalog.data.items.find(
    (item) =>
      item.run_id === runId &&
      item.name.replace(/\.(pth|pt)$/, "") ===
        epoch?.checkpoint.replace(/\.(pth|pt)$/, ""),
  );
  const registered =
    saved && models.some((m) => m.checkpoint_path === saved.checkpoint_path);
  const constraint = tuning ? null : epoch?.metrics.far_constraint_met;
  const constraintMet =
    constraint === true ||
    constraint === 1 ||
    String(constraint).toLowerCase() === "true";
  return (
    <section className="epoch-details">
      <h3>Epoch details</h3>
      <Notice error>{remote.error}</Notice>
      {remote.data.warnings.map((warning) => (
        <Notice error key={warning}>
          {warning}
        </Notice>
      ))}
      {remote.loading ? (
        <p role="status">Reading saved epochs…</p>
      ) : epoch ? (
        <>
          <div className="results-filters">
            <Field label="Evaluation split">
              <select
                value={activeSplit}
                onChange={(event) => setSplit(event.target.value)}
              >
                {splits.map((value) => (
                  <option key={value} value={value}>
                    {value === "validation" ? "Validation" : "Test"}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Epoch checkpoint">
              <select
                value={epoch.checkpoint}
                onChange={(event) => setCheckpoint(event.target.value)}
              >
                {epochs.map((item) => (
                  <option key={item.checkpoint} value={item.checkpoint}>
                    {item.checkpoint}
                    {item.epoch == null ? "" : ` · epoch ${item.epoch}`}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {epoch.predictions.length > 1 && (
            <Field label="Epoch prediction file">
              <select
                value={prediction?.id}
                onChange={(event) => setSelectedArtifact(event.target.value)}
              >
                {epoch.predictions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.filename}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {prediction ? (
            <EpochThresholdForm
              thresholds={thresholds}
              key={epoch.checkpoint}
              onApply={(values) =>
                setCheckpointThresholds((previous) => ({
                  ...previous,
                  [epoch.checkpoint]: values,
                }))
              }
            />
          ) : (
            <p className="muted">
              Threshold tuning requires saved per-image predictions for this
              checkpoint and split.
            </p>
          )}
          <Notice error>{performance.error}</Notice>
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              disabled={busy || !saved || !!registered}
              onClick={() => {
                if (!saved) return;
                void act(async () => {
                  await submit(
                    endpoints.models.create,
                    {
                      ...(Object.keys(thresholds).length > 0 && {
                        result_thresholds: numericThresholds(thresholds),
                      }),
                      name: checkpointModelName(saved.run_name, saved.name),
                      checkpoint_path: saved.checkpoint_path,
                      config_path: saved.config_path,
                    },
                    false,
                  );
                  go("models");
                }, "Checkpoint added to Models.");
              }}
            >
              {registered ? "Already in Models" : "Add to Models"}
            </button>
            {!catalog.loading && !catalog.error && !saved && (
              <span className="muted">
                No saved checkpoint file and configuration are available for
                this epoch.
              </span>
            )}
          </div>
          <Notice error>{catalog.error}</Notice>
          <p className="muted">
            {activeSplit === "validation"
              ? "Use validation results for checkpoint selection."
              : "Test results are for final evaluation."}{" "}
            Source:{" "}
            {tuning
              ? "Saved predictions with custom thresholds"
              : epoch.metric_source || "No saved aggregate metrics"}
            .
          </p>
          <div className="epoch-metric-grid">
            {[
              ["far", "FAR"],
              ["recall", "Tamper recall"],
              ["frr", "FRR"],
              ["f2_score", "F2"],
              ["f1_score", "F1"],
              ["auc_roc", "AUC"],
            ].map(([key, label]) => (
              <div className="metric" key={key}>
                <MetricLabel metric={key} label={label} />
                <strong>{pct(metrics[key])}</strong>
              </div>
            ))}
          </div>
          {["tp", "tn", "fp", "fn"].some((key) => metrics[key] != null) && (
            <div className="epoch-count-grid">
              {[
                ["tp", "True tamper"],
                ["tn", "True genuine"],
                ["fp", "False reject"],
                ["fn", "Missed tamper"],
              ].map(([key, label]) => (
                <div className="metric" key={key}>
                  <MetricLabel metric={key} label={label} />
                  <strong>
                    {metrics[key] == null
                      ? "N/A"
                      : Number(metrics[key]).toLocaleString()}
                  </strong>
                </div>
              ))}
            </div>
          )}
          {constraint != null && (
            <p className="muted">
              Production FAR constraint: {constraintMet ? "met" : "not met"}
            </p>
          )}
          <CardTypeMetrics
            prediction={prediction}
            performance={performance.data}
            loading={performance.loading}
          />
          <EpochCsvResults
            go={go}
            key={JSON.stringify([
              runId,
              activeSplit,
              epoch.checkpoint,
              prediction?.id,
              thresholds,
            ])}
            runId={runId}
            epoch={epoch}
            revision={revision}
            prediction={prediction}
            performance={performance.data}
            loading={performance.loading}
            thresholds={thresholds}
          />
        </>
      ) : (
        !remote.error && (
          <Empty title="No saved epoch results">
            Epoch details appear when checkpoint summaries or training history
            are available.
          </Empty>
        )
      )}
    </section>
  );
}
