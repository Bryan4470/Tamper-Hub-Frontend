import { test } from "node:test";
import assert from "node:assert/strict";
import { readScoreDistribution } from "./scoreDistribution.ts";
import type { ResultRow } from "../src/api/studioTypes.ts";

async function* rows(values: ResultRow[]) {
  yield* values;
}

test("score distributions preserve exact ties and exclude other checkpoints, splits, failures and missing labels", async () => {
  const result = await readScoreDistribution(
    rows([
      {
        checkpoint: "epoch_2.pth",
        split: "val",
        card_type: "mykadfront",
        ground_truth: "genuine",
        prob_tampered: 0.3,
      },
      {
        checkpoint: "epoch_2",
        split: "validation",
        card_type: "mykadfront",
        ground_truth_index: 0,
        prob_tampered: 0.3,
      },
      { card_type: "mykadfront", ground_truth: "tampered", prob_tampered: 0.9 },
      { card_type: "mykadback", ground_truth: "1", prob_tampered: 1 },
      { checkpoint: "epoch_1", ground_truth: "tamper", prob_tampered: 0.8 },
      { split: "train", ground_truth: "tamper", prob_tampered: 0.8 },
      { status: "failed", ground_truth: "tamper", prob_tampered: 0.8 },
      { ground_truth: "genuine", prob_tampered: "" },
      { prob_tampered: 0.8 },
    ]),
    "epoch_2",
    "validation",
  );
  assert.equal(result.total, 9);
  assert.equal(result.evaluated, 4);
  assert.equal(result.excluded, 3);
  assert.equal(result.mismatched, 2);
  assert.deepEqual(result.cards.mykadfront, [
    { score: 0.3, genuine: 2, tamper: 0 },
    { score: 0.9, genuine: 0, tamper: 1 },
  ]);
  assert.equal(result.cards.mykadback[0].score, 1);
});

test("train is normalized without confusing test predictions with training", async () => {
  const result = await readScoreDistribution(
    rows([
      { split: "train", ground_truth: "genuine", prob_tampered: 0 },
      { split: "test", ground_truth: "genuine", prob_tampered: 0.5 },
    ]),
    "epoch_1",
    "training",
  );
  assert.equal(result.evaluated, 1);
  assert.equal(result.mismatched, 1);
});
