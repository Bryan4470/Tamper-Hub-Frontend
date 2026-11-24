import { useEffect, useState } from "react";
import { api } from "@/api/client";
import { endpoints } from "@/api/endpoints";
import type { ScoreDistribution } from "@/api/scoreDistributionTypes";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { ScoreDistributionChart } from "@/components/data-display/ScoreDistributionChart";
import { recommendThreshold, scoreMetrics } from "@/utils/scoreDistribution";
import { pct } from "@/utils/format";

export function ScoreDistributionPanel({
  modelId,
  revision,
  artifactIds,
  groundTruthIds,
  onApply,
}: {
  modelId: string;
  revision: number;
  artifactIds: string[];
  groundTruthIds: string[];
  onApply: (card: string, threshold: number) => void;
}) {
  const [result, setResult] = useState<{
    key: string;
    data: ScoreDistribution;
  } | null>(null);
  const [error, setError] = useState("");
  const [card, setCard] = useState("mykadfront");
  const [threshold, setThreshold] = useState(0.5);
  const [budget, setBudget] = useState("1");
  const [applied, setApplied] = useState("");
  const key = JSON.stringify({
    model_id: modelId,
    prediction_artifact_ids: artifactIds,
    ground_truth_dataset_ids: groundTruthIds,
  });
  const ready = Boolean(modelId && artifactIds.length);
  useEffect(() => {
    setError("");
    setResult(null);
    setApplied("");
    if (!ready) return;
    const controller = new AbortController();
    api<ScoreDistribution>(endpoints.evaluations.scoreDistribution, {
      method: "POST",
      body: key,
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data });
      })
      .catch((reason: Error) => {
        if (!controller.signal.aborted) setError(reason.message);
      });
    return () => controller.abort();
  }, [key, ready, revision]);
  const data = result?.key === key ? result.data : null;
  const cards = Object.keys(data?.cards || {});
  const selectedCard = cards.includes(card) ? card : cards[0] || "";
  const rows = data?.cards[selectedCard] || [];
  const metrics = scoreMetrics(rows, threshold);
  const maxFrr = budget.trim() ? Number(budget) / 100 : NaN;
  const validBudget = Number.isFinite(maxFrr) && maxFrr >= 0 && maxFrr <= 1;
  const recommended = recommendThreshold(rows, maxFrr);
  return (
    <section
      className="score-distribution-panel"
      aria-label="Score distribution and threshold selection"
    >
      <h3>Score distribution & threshold selection</h3>
      <p className="muted">
        Ground-truth genuine and tampered scores for the selected checkpoint and
        predictions. Loading this chart does not run inference.
      </p>
      {!ready ? (
        <p>
          Select saved prediction artifacts above. If none are available, run
          inference explicitly on a labeled dataset or import predictions below.
        </p>
      ) : error ? (
        <Notice error>{error}</Notice>
      ) : !data ? (
        <p role="status">Loading score distribution…</p>
      ) : (
        <>
          <p>
            {data.diagnostics.evaluated_samples} of{" "}
            {data.diagnostics.total_samples} unique samples evaluated.
            Exclusions: {data.diagnostics.failed_samples} failed,{" "}
            {data.diagnostics.invalid_scores} invalid scores,{" "}
            {data.diagnostics.unlabeled_samples} unlabeled (categories may
            overlap). {data.diagnostics.duplicate_rows_removed} duplicate rows
            removed.
          </p>
          {!cards.length ? (
            <Notice>
              No valid labeled scores available for this selection.
            </Notice>
          ) : (
            <>
              <div className="form-grid">
                <Field label="Distribution card type">
                  <select
                    value={selectedCard}
                    onChange={(event) => {
                      setCard(event.target.value);
                      setApplied("");
                    }}
                  >
                    {cards.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  label="Maximum acceptable FRR (%)"
                  hint="1 means at most 1% of genuine images rejected on these samples."
                >
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={budget}
                    onChange={(event) => {
                      setBudget(event.target.value);
                      setApplied("");
                    }}
                  />
                </Field>
              </div>
              <ScoreDistributionChart rows={rows} threshold={threshold} />
              <div className="form-grid">
                <Field label="Preview threshold">
                  <input
                    type="number"
                    min="0"
                    max="1"
                    step="any"
                    value={threshold}
                    onChange={(event) => {
                      const value = event.target.valueAsNumber;
                      if (Number.isFinite(value) && value >= 0 && value <= 1) {
                        setThreshold(value);
                        setApplied("");
                      }
                    }}
                  />
                </Field>
                <Field label="Adjust threshold">
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.001"
                    value={threshold}
                    onChange={(event) => {
                      setThreshold(Number(event.target.value));
                      setApplied("");
                    }}
                  />
                </Field>
              </div>
              <p aria-live="polite">
                Genuine: {metrics.genuine} · Tampered: {metrics.tamper} · FRR:{" "}
                {pct(metrics.frr)} ({metrics.fp} rejected) · Tamper detection:{" "}
                {pct(metrics.detection)} ({metrics.tp} detected) · FAR:{" "}
                {pct(metrics.far)}
              </p>
              {!validBudget ? (
                <Notice error>
                  Enter an FRR percentage between 0 and 100.
                </Notice>
              ) : recommended === null ? (
                <Notice>
                  {!metrics.genuine || !metrics.tamper
                    ? "Both genuine and tampered samples are required for a recommendation."
                    : "No threshold between 0 and 1 meets this FRR limit. Genuine scores at 1 are always rejected."}
                </Notice>
              ) : (
                <p>
                  Recommended threshold: <strong>{recommended}</strong> · FRR{" "}
                  {pct(scoreMetrics(rows, recommended).frr)} · Tamper detection{" "}
                  {pct(scoreMetrics(rows, recommended).detection)}
                </p>
              )}
              <div className="form-actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={recommended === null}
                  onClick={() => {
                    if (recommended !== null) {
                      setThreshold(recommended);
                      setApplied("");
                    }
                  }}
                >
                  Preview recommendation
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={
                    ![
                      "mykadfront",
                      "mykadback",
                      "mykadfront_2026",
                      "mykadback_2026",
                    ].includes(selectedCard)
                  }
                  onClick={() => {
                    onApply(selectedCard, threshold);
                    setApplied(
                      `Applied ${selectedCard} threshold ${threshold} to the evaluation form.`,
                    );
                  }}
                >
                  Apply preview threshold to evaluation form
                </button>
              </div>
              <Notice>{applied}</Notice>
              <p className="muted">
                Recommendation maximizes tamper detection within the observed
                FRR limit using exact scores, including ties. Histogram bins are
                for display only. This is an empirical estimate, not a
                production guarantee; tune on validation data and verify on a
                separate test set. Applying a threshold changes this form only.
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
