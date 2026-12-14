import { useState } from "react";
import { endpoints } from "@/api/endpoints";
import type {
  SavedCheckpointList,
  SavedRunDetail,
  SavedRunList,
} from "@/api/studioTypes";
import type { HubProps } from "@/app/types";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { TrainingScoreDistribution } from "@/features/results/components/TrainingScoreDistribution";
import { useRemote } from "@/hooks/useRemote";

export function TrainingScoreExplorer({
  revision,
  models,
}: Pick<HubProps, "revision" | "models">) {
  const runs = useRemote<SavedRunList>(
    endpoints.studio.trainingRuns,
    { items: [], roots: [], warnings: [] },
    revision,
    60000,
  );
  const [selected, setSelected] = useState("");
  const [source, setSource] = useState("run");
  const [modelId, setModelId] = useState("");
  const checkpoints = useRemote<SavedCheckpointList>(
    source === "model" ? endpoints.studio.checkpoints : null,
    { items: [] },
    revision,
    60000,
  );
  const model = models.find((item) => item.id === modelId);
  const checkpoint = model?.checkpoint_path
    ? checkpoints.data.items.find(
        (item) => item.checkpoint_path === model.checkpoint_path,
      )
    : undefined;
  const training = runs.data.items.filter(
    (run) => run.kind === "training" || run.kind === "training-legacy",
  );
  const runId =
    source === "model"
      ? checkpoint?.run_id || ""
      : training.some((run) => run.id === selected)
        ? selected
        : "";
  const detail = useRemote<SavedRunDetail | null>(
    runId ? endpoints.studio.detail(runId) : null,
    null,
    revision,
    60000,
  );
  return (
    <Card
      title="Training checkpoint score distributions"
      subtitle="Select a training run or saved model to inspect checkpoint prediction scores by dataset split."
    >
      <Notice error>{runs.error || detail.error || checkpoints.error}</Notice>
      <Field label="Score selection source">
        <select
          value={source}
          onChange={(event) => setSource(event.target.value)}
        >
          <option value="run">Training run</option>
          <option value="model">Saved model</option>
        </select>
      </Field>
      {source === "model" ? (
        <>
          <Field label="Score saved model">
            <select
              value={modelId}
              onChange={(event) => setModelId(event.target.value)}
            >
              <option value="">Select a saved model</option>
              {models.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </Field>
          {checkpoint && (
            <p className="muted">
              Training run: {checkpoint.run_name} · Checkpoint:{" "}
              {checkpoint.name}
            </p>
          )}
          {modelId &&
            !checkpoints.loading &&
            !checkpoints.error &&
            !checkpoint && (
              <Notice>
                No saved training results were found for this model’s
                checkpoint. Select a training run directly or choose another
                saved model.
              </Notice>
            )}
        </>
      ) : (
        <Field label="Score training run">
          <select
            value={runId}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">Select a training run</option>
            {training.map((run) => (
              <option key={run.id} value={run.id}>
                {run.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {runs.loading ||
      (source === "model" && checkpoints.loading) ||
      (runId && detail.loading) ? (
        <p role="status">Loading training results…</p>
      ) : runId && detail.data?.run.id === runId ? (
        <TrainingScoreDistribution
          key={`${source}:${runId}:${checkpoint?.name || ""}`}
          runId={runId}
          artifacts={detail.data.artifacts}
          fixedCheckpoint={
            source === "model"
              ? checkpoint?.name.replace(/\.(pth|pt)$/i, "")
              : undefined
          }
          revision={revision}
        />
      ) : (
        <p className="muted">
          Choose a training run or saved model. No prediction import or new
          inference is required for saved scores.
        </p>
      )}
    </Card>
  );
}
