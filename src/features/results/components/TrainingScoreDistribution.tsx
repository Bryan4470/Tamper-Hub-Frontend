import { useState } from "react";
import type { SavedArtifact } from "@/api/studioTypes";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { TrainingScorePreview } from "@/features/results/components/TrainingScorePreview";

function checkpointName(artifact: SavedArtifact) {
  return artifact.filename
    .split("/")
    .at(-1)!
    .replace(/\.csv(\.gz)?$/, "")
    .replace(/\.pth$/, "");
}

export function TrainingScoreDistribution({
  runId,
  artifacts,
  revision,
  initialCheckpoint = "",
  fixedCheckpoint,
}: {
  runId: string;
  artifacts: SavedArtifact[];
  revision: number;
  initialCheckpoint?: string;
  fixedCheckpoint?: string;
}) {
  const predictions = artifacts.filter(
    (item) =>
      item.kind === "predictions" &&
      ["training", "validation", "test"].includes(item.split),
  );
  const checkpoints = [
    ...new Set([
      ...predictions.map(checkpointName),
      ...(fixedCheckpoint ? [fixedCheckpoint] : []),
      ...(initialCheckpoint ? [initialCheckpoint.replace(/\.pth$/, "")] : []),
    ]),
  ].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  const [checkpoint, setCheckpoint] = useState(
    initialCheckpoint.replace(/\.pth$/, ""),
  );
  const [overrides, setOverrides] = useState(new Map<string, number>());
  const [split, setSplit] = useState("validation");
  const selected =
    fixedCheckpoint ||
    (checkpoints.includes(checkpoint) ? checkpoint : checkpoints[0] || "");
  const artifact = predictions.find(
    (item) => checkpointName(item) === selected && item.split === split,
  );
  return (
    <section aria-label="Training checkpoint score distributions">
      <h3>Training run score distributions</h3>
      <p className="muted">
        Per-image genuine and tampered prediction scores saved during this
        training run, for one checkpoint and dataset split.
      </p>
      <div className="form-grid">
        <Field label="Score checkpoint">
          <select
            value={selected}
            disabled={Boolean(fixedCheckpoint)}
            onChange={(event) => setCheckpoint(event.target.value)}
          >
            {!checkpoints.length && (
              <option value="">No saved prediction scores</option>
            )}
            {checkpoints.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Score dataset split">
          <select
            value={split}
            onChange={(event) => setSplit(event.target.value)}
          >
            <option value="training">Training</option>
            <option value="validation">Validation</option>
            <option value="test">Test</option>
          </select>
        </Field>
      </div>
      {artifact ? (
        <TrainingScorePreview
          key={`${runId}:${artifact.id}`}
          runId={runId}
          artifact={artifact}
          overrides={overrides}
          onThresholdChange={(card, value) => {
            setOverrides((current) => {
              const next = new Map(current);
              if (value === null) next.delete(card);
              else next.set(card, value);
              return next;
            });
          }}
          revision={revision}
        />
      ) : (
        <Notice>
          {split === "training"
            ? "Training-set prediction scores were not saved for this checkpoint. Training loss/accuracy and dataset counts cannot reconstruct score distributions. Evaluate this checkpoint on its training dataset to obtain these scores; no inference is started here."
            : `No saved ${split} per-image prediction scores for this checkpoint. Summary metrics alone cannot reconstruct the distribution.`}
        </Notice>
      )}
    </section>
  );
}
