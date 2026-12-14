import { EpochThresholdForm } from "@/features/results/components/EpochThresholdForm";
import { useEvaluatedCsvEpochs } from "@/hooks/useEvaluatedCsvEpochs";
import { useState } from "react";
import { endpoints } from "@/api/endpoints";
import type { EpochList } from "@/api/studioTypes";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { BestCsvEpochs } from "@/features/results/components/BestCsvEpochs";
import { useRemote } from "@/hooks/useRemote";

export function BestCsvEpochResults({
  runId,
  runName,
  revision,
  onSelect,
}: {
  runId: string;
  runName: string;
  revision: number;
  onSelect: (
    checkpoint: string,
    split: string,
    thresholds: Record<string, string>,
  ) => void;
}) {
  const remote = useRemote<EpochList>(
    endpoints.studio.epochs(runId),
    { items: [], warnings: [] },
    revision,
    0, // Refresh saved results explicitly so polling cannot interrupt the scan.
  );
  const [split, setSplit] = useState("test");
  const [thresholds, setThresholds] = useState<Record<string, string>>({});
  const splits = [...new Set(remote.data.items.map((item) => item.split))];
  const activeSplit = splits.find((value) => value === split) || splits[0];
  const evaluated = useEvaluatedCsvEpochs(
    runId,
    remote.data.items,
    activeSplit,
    thresholds,
  );
  return (
    <>
      <p>
        Best epochs within <strong>{runName}</strong>. Each CSV is ranked using
        this run’s saved results. Custom rankings use complete per-image
        predictions.
      </p>
      <Notice error>{remote.error}</Notice>
      {remote.data.warnings.map((warning) => (
        <Notice error key={warning}>
          {warning}
        </Notice>
      ))}
      {remote.loading ? (
        <p role="status">Reading saved epochs…</p>
      ) : (
        <>
          {splits.length > 0 && (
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
          )}
          {splits.length > 0 && (
            <EpochThresholdForm
              thresholds={thresholds}
              onApply={setThresholds}
            />
          )}
          {evaluated.warnings.map((warning) => (
            <Notice error key={warning}>
              {warning}
            </Notice>
          ))}
          {evaluated.loading ? (
            <p role="status">
              Reading checkpoint evaluation CSVs… {evaluated.completed} of{" "}
              {evaluated.total} checkpoints read.
            </p>
          ) : (
            <BestCsvEpochs
              epochs={evaluated.epochs}
              onSelect={(checkpoint) =>
                onSelect(checkpoint, activeSplit, thresholds)
              }
            />
          )}
        </>
      )}
    </>
  );
}
