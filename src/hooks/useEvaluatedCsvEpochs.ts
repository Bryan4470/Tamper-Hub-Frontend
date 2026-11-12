import { useEffect, useState } from "react";
import { api } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import type { CardPerformance, EpochRecord } from "@/api/studioTypes";

export function useEvaluatedCsvEpochs(
  runId: string,
  epochs: EpochRecord[],
  split: string | undefined,
) {
  const [state, setState] = useState<{
    epochs: EpochRecord[];
    warnings: string[];
    loading: boolean;
  }>({ epochs: [], warnings: [], loading: true });
  useEffect(() => {
    const controller = new AbortController();
    setState({ epochs: [], warnings: [], loading: true });
    async function load() {
      const resolved: EpochRecord[] = [];
      const warnings: string[] = [];
      for (const epoch of epochs.filter((item) => item.split === split)) {
        const datasets = new Map(
          epoch.datasets.map((row) => [
            String(row.csv || row.source_csv || ""),
            row,
          ]),
        );
        for (const prediction of epoch.predictions) {
          if (controller.signal.aborted) return;
          try {
            const result = await api<CardPerformance>(
              endpoints.studio.performance(runId, prediction.id),
              { signal: controller.signal },
            );
            for (const row of result.datasets || []) {
              datasets.set(String(row.csv || row.source_csv || ""), row);
            }
            warnings.push(
              ...result.warnings.map(
                (warning) => `${epoch.checkpoint}: ${warning}`,
              ),
            );
          } catch (error) {
            if (controller.signal.aborted) return;
            warnings.push(
              `${epoch.checkpoint}: ${(error as Error).message}. Only available saved summaries are included for this artifact.`,
            );
          }
        }
        resolved.push({ ...epoch, datasets: [...datasets.values()] });
      }
      if (!controller.signal.aborted)
        setState({ epochs: resolved, warnings, loading: false });
    }
    void load();
    return () => controller.abort();
  }, [runId, epochs, split]);
  return state;
}
