import { useEffect, useState } from "react";
import { api } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import type { CardPerformance, EpochRecord } from "@/api/studioTypes";

export function useEvaluatedCsvEpochs(
  runId: string,
  epochs: EpochRecord[],
  split: string | undefined,
  thresholds: Record<string, string>,
) {
  const [state, setState] = useState<{
    epochs: EpochRecord[];
    warnings: string[];
    completed: number;
    total: number;
    loading: boolean;
  }>({ epochs: [], warnings: [], completed: 0, total: 0, loading: true });
  useEffect(() => {
    const controller = new AbortController();
    const candidates = epochs.filter((item) => item.split === split);
    const total = candidates.length;
    setState({ epochs: [], warnings: [], completed: 0, total, loading: true });
    async function load() {
      const resolved: EpochRecord[] = [];
      const warnings: string[] = [];
      const tuning = Object.keys(thresholds).length > 0;
      for (const epoch of candidates) {
        const datasets = new Map(
          (tuning ? [] : epoch.datasets).map((row) => [
            String(row.csv || row.source_csv || ""),
            row,
          ]),
        );
        for (const prediction of epoch.predictions) {
          if (controller.signal.aborted) return;
          try {
            const result = await api<CardPerformance>(
              endpoints.studio.performance(runId, prediction.id, thresholds),
              { signal: controller.signal },
            );
            for (const row of result.datasets || []) {
              if (tuning && Number(row.excluded) > 0) {
                warnings.push(
                  `${epoch.checkpoint}: ${row.csv} has incomplete predictions and was excluded from the ranking.`,
                );
                continue;
              }
              datasets.set(String(row.csv || row.source_csv || ""), row);
            }
            warnings.push(
              ...result.warnings.map(
                (warning) => `${epoch.checkpoint}: ${warning}`,
              ),
            );
          } catch (error) {
            if (controller.signal.aborted) return;
            warnings.push(`${epoch.checkpoint}: ${(error as Error).message}.`);
          }
        }
        if (controller.signal.aborted) return;
        resolved.push({ ...epoch, datasets: [...datasets.values()] });
        const completed = resolved.length;
        setState((previous) => ({ ...previous, completed }));
      }
      if (!controller.signal.aborted)
        setState({
          epochs: resolved,
          warnings,
          completed: total,
          total,
          loading: false,
        });
    }
    void load();
    return () => controller.abort();
  }, [runId, epochs, split, thresholds]);
  return state;
}
