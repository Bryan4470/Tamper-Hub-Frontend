import { checkpointName, predictionValues } from "./cardPerformance.ts";
import type {
  ResultRow,
  SavedScoreDistribution,
} from "../src/api/studioTypes.ts";

export async function readScoreDistribution(
  rows: AsyncIterable<ResultRow>,
  checkpoint: string,
  split: string,
): Promise<SavedScoreDistribution> {
  const cards = new Map<
    string,
    Map<number, { score: number; genuine: number; tamper: number }>
  >();
  let total = 0,
    evaluated = 0,
    excluded = 0,
    mismatched = 0;
  for await (const row of rows) {
    total++;
    const rowSplit = String(row.split || "")
      .toLowerCase()
      .replace(/^val$/, "validation")
      .replace(/^train$/, "training");
    if (
      (row.checkpoint && checkpointName(row.checkpoint) !== checkpoint) ||
      (rowSplit && rowSplit !== split)
    ) {
      mismatched++;
      continue;
    }
    const { truth, score } = predictionValues(row);
    if (
      truth === null ||
      score === null ||
      (row.status && row.status !== "ok")
    ) {
      excluded++;
      continue;
    }
    const card = String(row.card_type || "unknown");
    const scores =
      cards.get(card) ||
      new Map<number, { score: number; genuine: number; tamper: number }>();
    const counts = scores.get(score) || { score, genuine: 0, tamper: 0 };
    if (truth === 0) counts.genuine++;
    else counts.tamper++;
    scores.set(score, counts);
    cards.set(card, scores);
    evaluated++;
  }
  return {
    checkpoint,
    split,
    total,
    evaluated,
    excluded,
    mismatched,
    cards: Object.fromEntries(
      [...cards].map(([card, scores]) => [
        card,
        [...scores.values()].sort((a, b) => a.score - b.score),
      ]),
    ),
  };
}
