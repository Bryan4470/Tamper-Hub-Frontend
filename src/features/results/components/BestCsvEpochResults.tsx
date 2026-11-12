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
  onSelect: (checkpoint: string, split: string) => void;
}) {
  const remote = useRemote<EpochList>(
    endpoints.studio.epochs(runId),
    { items: [], warnings: [] },
    revision,
    60000,
  );
  const [split, setSplit] = useState("test");
  const splits = [...new Set(remote.data.items.map((item) => item.split))];
  const activeSplit = splits.find((value) => value === split) || splits[0];
  const evaluated = useEvaluatedCsvEpochs(
    runId,
    remote.data.items,
    activeSplit,
  );
  return (
    <>
      <p>
        Best epochs within <strong>{runName}</strong>. Each CSV is ranked using
        only this run’s saved epoch predictions.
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
          {evaluated.warnings.map((warning) => (
            <Notice error key={warning}>
              {warning}
            </Notice>
          ))}
          {evaluated.loading ? (
            <p role="status">Reading checkpoint evaluation CSVs…</p>
          ) : (
            <BestCsvEpochs
              epochs={evaluated.epochs}
              onSelect={(checkpoint) => onSelect(checkpoint, activeSplit)}
            />
          )}
        </>
      )}
    </>
  );
}
