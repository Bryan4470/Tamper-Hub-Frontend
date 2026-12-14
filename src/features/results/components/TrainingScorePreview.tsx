import { useState } from "react";
import { endpoints } from "@/api/endpoints";
import type { SavedArtifact, SavedScoreDistribution } from "@/api/studioTypes";
import { Field } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { ScoreDistributionChart } from "@/components/data-display/ScoreDistributionChart";
import { useRemote } from "@/hooks/useRemote";
import { recommendThreshold, scoreMetrics } from "@/utils/scoreDistribution";
import { pct } from "@/utils/format";

export function TrainingScorePreview({
  runId,
  artifact,
  revision,
  overrides,
  onThresholdChange,
}: {
  runId: string;
  artifact: SavedArtifact;
  revision: number;
  overrides: ReadonlyMap<string, number>;
  onThresholdChange: (card: string, value: number | null) => void;
}) {
  const remote = useRemote<SavedScoreDistribution | null>(
    endpoints.studio.scoreDistribution(runId, artifact.id),
    null,
    revision,
    60000,
  );
  const [card, setCard] = useState("");
  const [budget, setBudget] = useState("1");
  const data = remote.data;
  const cards = Object.keys(data?.cards || {});
  const selectedCard = cards.includes(card) ? card : cards[0] || "";
  const savedThreshold = data?.thresholds?.[selectedCard];
  const thresholdFor = (name: string) =>
    overrides.get(name) ?? data?.thresholds?.[name] ?? 0.5;
  const threshold = thresholdFor(selectedCard);
  const setThreshold = (value: number) =>
    onThresholdChange(selectedCard, value);
  const rows = data?.cards[selectedCard] || [];
  const metrics = scoreMetrics(rows, threshold);
  const maxFrr = budget.trim() ? Number(budget) / 100 : NaN;
  const recommended = recommendThreshold(rows, maxFrr);
  const validBudget = Number.isFinite(maxFrr) && maxFrr >= 0 && maxFrr <= 1;
  const proposed =
    recommended === null ? null : scoreMetrics(rows, recommended);
  return (
    <>
      <Notice error>{remote.error}</Notice>
      {remote.loading ? (
        <p role="status">Reading saved checkpoint scores…</p>
      ) : (
        data && (
          <>
            <p>
              {data.evaluated} scored images · {data.excluded} missing labels,
              invalid scores or failures · {data.mismatched} rows from another
              checkpoint/split excluded.
            </p>
            <p className="muted">Source: {artifact.filename}</p>
            {!cards.length ? (
              <Notice>No eligible labeled scores were saved.</Notice>
            ) : (
              <>
                <div className="form-grid">
                  <Field label="Score card type">
                    <select
                      value={selectedCard}
                      onChange={(event) => setCard(event.target.value)}
                    >
                      {cards.map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Maximum acceptable FRR (%)">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      value={budget}
                      onChange={(event) => setBudget(event.target.value)}
                    />
                  </Field>
                </div>
                <ScoreDistributionChart rows={rows} threshold={threshold} />
                <div className="form-grid">
                  <Field label="Score threshold">
                    <input
                      type="number"
                      min="0"
                      max="1"
                      step="any"
                      value={threshold}
                      onChange={(event) => {
                        const value = event.target.valueAsNumber;
                        if (Number.isFinite(value) && value >= 0 && value <= 1)
                          setThreshold(value);
                      }}
                    />
                  </Field>
                  <Field label="Adjust score threshold">
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.001"
                      value={threshold}
                      onChange={(event) =>
                        setThreshold(Number(event.target.value))
                      }
                    />
                  </Field>
                </div>
                <p className="muted">
                  {savedThreshold == null
                    ? "No common saved threshold for " +
                      selectedCard +
                      ". Preview default: 0.5."
                    : "Saved threshold for " +
                      selectedCard +
                      ": " +
                      savedThreshold}
                </p>
                <button
                  type="button"
                  className="secondary"
                  disabled={!overrides.has(selectedCard)}
                  onClick={() => onThresholdChange(selectedCard, null)}
                >
                  Reset {selectedCard} threshold
                </button>
                <p aria-live="polite">
                  Genuine: {metrics.genuine} · Tampered: {metrics.tamper} · FRR:{" "}
                  {pct(metrics.frr)} ({metrics.fp} rejected) · Tamper detection:{" "}
                  {pct(metrics.detection)} ({metrics.tp} detected) · FAR:{" "}
                  {pct(metrics.far)}
                </p>
                {cards.length > 1 && (
                  <table>
                    <caption>Preview by card type</caption>
                    <thead>
                      <tr>
                        <th>Card type</th>
                        <th>Threshold</th>
                        <th>FAR</th>
                        <th>FRR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cards.map((name) => {
                        const cutoff = thresholdFor(name);
                        const result = scoreMetrics(data.cards[name], cutoff);
                        return (
                          <tr key={name}>
                            <th scope="row">{name}</th>
                            <td>{cutoff}</td>
                            <td>{pct(result.far)}</td>
                            <td>{pct(result.frr)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                {!validBudget ? (
                  <Notice error>
                    Enter an FRR percentage between 0 and 100.
                  </Notice>
                ) : proposed ? (
                  <p>
                    Recommended threshold: <strong>{recommended}</strong> · FRR{" "}
                    {pct(proposed.frr)} · Tamper detection{" "}
                    {pct(proposed.detection)}
                  </p>
                ) : (
                  <Notice>
                    {!metrics.genuine || !metrics.tamper
                      ? "Both genuine and tampered samples are required for a recommendation."
                      : "No threshold in [0, 1] meets this FRR limit."}
                  </Notice>
                )}
                <button
                  type="button"
                  className="secondary"
                  disabled={recommended === null}
                  onClick={() => {
                    if (recommended !== null) setThreshold(recommended);
                  }}
                >
                  Preview recommended score threshold
                </button>
                <p className="muted">
                  Tune thresholds on validation scores; use training scores to
                  inspect fit and test scores for final verification.
                  Percentages are normalized within each class. Recommendations
                  use exact saved scores, not chart bins, and do not change
                  checkpoint defaults.
                </p>
              </>
            )}
          </>
        )
      )}
    </>
  );
}
