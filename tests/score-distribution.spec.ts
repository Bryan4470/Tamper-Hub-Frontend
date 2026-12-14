import { expect, test } from "@playwright/test";
import {
  recommendThreshold,
  scoreMetrics,
} from "../src/utils/scoreDistribution";

const cards = {
  mykadfront: [
    { score: 0.1, genuine: 99, tamper: 0 },
    { score: 0.5, genuine: 1, tamper: 10 },
    { score: 0.9, genuine: 0, tamper: 90 },
  ],
  mykadback: [{ score: 1, genuine: 10, tamper: 10 }],
  mykadfront_2026: [
    { score: 0.2, genuine: 10, tamper: 0 },
    { score: 0.8, genuine: 0, tamper: 10 },
  ],
};

test("FRR recommendations respect ties, boundaries and missing classes", () => {
  const threshold = recommendThreshold(cards.mykadfront, 0.01)!;
  expect(scoreMetrics(cards.mykadfront, threshold)).toMatchObject({
    frr: 0.01,
    detection: 1,
  });
  expect(threshold).toBeGreaterThan(0.1);
  const strict = recommendThreshold(cards.mykadfront, 0)!;
  expect(strict).toBeGreaterThan(0.5);
  expect(scoreMetrics(cards.mykadfront, strict)).toMatchObject({
    frr: 0,
    detection: 0.9,
  });
  expect(recommendThreshold(cards.mykadback, 0)).toBeNull();
  expect(recommendThreshold(cards.mykadback, 1)).toBe(0);
  expect(
    recommendThreshold([{ score: 0.2, genuine: 3, tamper: 0 }], 0),
  ).toBeNull();
  expect(recommendThreshold([], 0)).toBeNull();
  expect(recommendThreshold(cards.mykadfront, NaN)).toBeNull();
  expect(scoreMetrics([], 0.5).frr).toBeNull();
});

test("checkpoint distribution previews and applies FRR threshold without submitting jobs", async ({
  page,
}) => {
  const submissions: string[] = [];
  const distributionRequests: Record<string, unknown>[] = [];
  const collection = (items: unknown[] = []) => ({
    items,
    total: items.length,
    limit: 1000,
    offset: 0,
  });
  await page.route("**/studio-api/**", (route) =>
    route.fulfill({ json: collection() }),
  );
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/evaluations/score-distribution")) {
      distributionRequests.push(route.request().postDataJSON());
      await route.fulfill({
        json: {
          model_id: "model_one",
          cards,
          diagnostics: {
            total_samples: 243,
            evaluated_samples: 240,
            failed_samples: 1,
            invalid_scores: 1,
            unlabeled_samples: 1,
            duplicate_rows_removed: 2,
          },
        },
      });
      return;
    }
    if (route.request().method() !== "GET") submissions.push(path);
    const data = path.endsWith("/models")
      ? collection([
          { id: "model_one", name: "Checkpoint one" },
          { id: "model_two", name: "Checkpoint two" },
        ])
      : path.endsWith("/artifacts")
        ? collection([
            {
              id: "artifact_one",
              kind: "predictions",
              model_id: "model_one",
              dataset_id: "dataset_one",
              filename: "validation.csv",
            },
          ])
        : path.endsWith("/datasets")
          ? collection([{ id: "dataset_one", name: "Validation cards" }])
          : path.endsWith("/health")
            ? { status: "ok", workers: [] }
            : path.endsWith("/system/gpus")
              ? { gpus: [], workers: [] }
              : collection();
    await route.fulfill({ json: data });
  });
  await page.goto("/");
  await page
    .locator("nav")
    .getByRole("button", { name: "Evaluation", exact: true })
    .click();
  expect(distributionRequests).toHaveLength(0);
  await page
    .getByRole("group", { name: "Prediction artifacts" })
    .getByRole("checkbox")
    .check();
  const panel = page.getByRole("region", {
    name: "Score distribution and threshold selection",
  });
  await expect(panel.getByRole("img")).toBeVisible();
  await expect(panel).toContainText("240 of 243 unique samples evaluated");
  await panel.getByRole("button", { name: "Preview recommendation" }).click();
  await expect(
    panel.getByLabel("Preview threshold", { exact: true }),
  ).toHaveValue("0.10000000000000002");
  await panel
    .getByRole("button", { name: "Apply preview threshold to evaluation form" })
    .click();
  await expect(page.getByLabel("MyKad front threshold")).toHaveValue(
    "0.10000000000000002",
  );
  await panel.getByLabel("Maximum acceptable FRR (%)").fill("0");
  await panel.getByRole("button", { name: "Preview recommendation" }).click();
  await expect(
    panel.getByLabel("Preview threshold", { exact: true }),
  ).toHaveValue("0.5000000000000001");
  await panel.getByLabel("Distribution card type").selectOption("mykadback");
  await expect(panel).toContainText(
    "No threshold between 0 and 1 meets this FRR limit",
  );
  await expect(
    panel.getByRole("button", { name: "Preview recommendation" }),
  ).toBeDisabled();
  await panel.getByLabel("Preview threshold", { exact: true }).fill("0.75");
  await panel
    .getByRole("button", { name: "Apply preview threshold to evaluation form" })
    .click();
  await expect(page.getByLabel("MyKad back threshold")).toHaveValue("0.75");
  await panel
    .getByLabel("Distribution card type")
    .selectOption("mykadfront_2026");
  await panel.getByRole("button", { name: "Preview recommendation" }).click();
  await panel
    .getByRole("button", { name: "Apply preview threshold to evaluation form" })
    .click();
  await expect(page.getByLabel("mykadfront_2026 threshold")).toHaveValue(
    "0.20000000000000004",
  );
  await page
    .getByText("Override ground truth (optional)", { exact: true })
    .click();
  await page
    .getByRole("group", { name: "Ground-truth datasets" })
    .getByRole("checkbox")
    .check();
  await expect
    .poll(() => distributionRequests.at(-1)?.ground_truth_dataset_ids)
    .toEqual(["dataset_one"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(panel.getByRole("img")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("combobox", { name: "Model checkpoint", exact: true })
    .selectOption("model_two");
  await expect(panel.getByRole("img")).toHaveCount(0);
  await expect(panel).toContainText("Select saved prediction artifacts above");
  expect(submissions).toEqual([]);
  await page.route("**/api/v1/evaluations/score-distribution", (route) =>
    route.fulfill({
      status: 422,
      json: { detail: "Prediction artifact is incomplete" },
    }),
  );
  await page
    .getByRole("combobox", { name: "Model checkpoint", exact: true })
    .selectOption("model_one");
  await page
    .getByRole("group", { name: "Prediction artifacts" })
    .getByRole("checkbox")
    .check();
  await expect(panel.getByRole("alert")).toContainText(
    "Prediction artifact is incomplete",
  );
  await expect(panel.getByRole("img")).toHaveCount(0);
});

test("training run checkpoint scores load directly and training scores are never inferred from summaries", async ({
  page,
}) => {
  const id = "a".repeat(24);
  const run = {
    id,
    kind: "training",
    name: "Training experiment",
    status: "completed",
    directory: "/checkpoints/run",
    modified: "",
    error: "",
  };
  const artifacts = [
    {
      id: "val2",
      kind: "predictions",
      split: "validation",
      filename: "val_eval_results/predictions/epoch_2.csv.gz",
      label: "epoch_2",
      derived: false,
    },
    {
      id: "val1",
      kind: "predictions",
      split: "validation",
      filename: "val_eval_results/predictions/epoch_1.csv.gz",
      label: "epoch_1",
      derived: false,
    },
    {
      id: "train1",
      kind: "predictions",
      split: "training",
      filename: "train_eval_results/predictions/epoch_1.csv.gz",
      label: "epoch_1",
      derived: false,
    },
  ];
  const savedModels = [
    {
      id: "model1",
      name: "Saved epoch one",
      checkpoint_path: "/checkpoints/run/checkpoints/epoch_1.pth",
    },
    {
      id: "model2",
      name: "Saved epoch two",
      checkpoint_path: "/checkpoints/run/checkpoints/epoch_2.pth",
    },
    {
      id: "model9",
      name: "Missing epoch scores",
      checkpoint_path: "/checkpoints/run/checkpoints/epoch_9.pth",
    },
    {
      id: "unmatched",
      name: "Unmatched model",
      checkpoint_path: "/elsewhere/epoch_1.pth",
    },
  ];
  const mutations: string[] = [];
  const loaded: string[] = [];
  await page.route("**/api/v1/**", (route) => {
    if (route.request().method() !== "GET")
      mutations.push(route.request().url());
    return route.fulfill({
      json: {
        items: new URL(route.request().url()).pathname.endsWith("/models")
          ? savedModels
          : [],
        total: 0,
        gpus: [],
        workers: [],
        status: "ok",
      },
    });
  });
  await page.route("**/studio-api/**", (route) => {
    if (route.request().method() !== "GET")
      mutations.push(route.request().url());
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith("score-distribution")) {
      const artifact = url.searchParams.get("artifact")!;
      loaded.push(artifact);
      return route.fulfill({
        json: {
          checkpoint: artifact === "val2" ? "epoch_2" : "epoch_1",
          split: artifact === "train1" ? "training" : "validation",
          total: 200,
          evaluated: 200,
          excluded: 0,
          mismatched: 0,
          cards: { mykadfront: cards.mykadfront, mykadback: cards.mykadback },
          thresholds: { mykadfront: 0.6, mykadback: 0.35 },
        },
      });
    }
    return route.fulfill({
      json: path.endsWith(`/runs/${id}`)
        ? { run, artifacts, history: [], metrics: {}, warnings: [] }
        : {
            items: path.endsWith("/runs")
              ? [run]
              : path.endsWith("/checkpoints")
                ? savedModels
                    .filter((item) => item.id !== "unmatched")
                    .map((item) => ({
                      ...item,
                      run_id: id,
                      run_name: run.name,
                      name: item.checkpoint_path.split("/").at(-1),
                    }))
                : [],
            roots: [],
            warnings: [],
          },
    });
  });
  await page.goto("/");
  await page
    .locator("nav")
    .getByRole("button", { name: "Evaluation", exact: true })
    .click();
  await page.getByLabel("Score training run").selectOption(id);
  const panel = page.getByRole("region", {
    name: "Training checkpoint score distributions",
  });
  await expect(panel.getByRole("img")).toBeVisible();
  await expect(panel.getByLabel("Score checkpoint")).toHaveValue("epoch_2");
  await expect(panel).toContainText(
    "val_eval_results/predictions/epoch_2.csv.gz",
  );
  const cutoff = panel.getByLabel("Score threshold", { exact: true });
  const cardType = panel.getByLabel("Score card type");
  await expect(cutoff).toHaveValue("0.6");
  await cardType.selectOption("mykadback");
  await expect(cutoff).toHaveValue("0.35");
  await cutoff.fill("0.82");
  await cardType.selectOption("mykadfront");
  await expect(cutoff).toHaveValue("0.6");
  await panel
    .getByRole("button", { name: "Preview recommended score threshold" })
    .click();
  await expect(
    panel.getByLabel("Score threshold", { exact: true }),
  ).toHaveValue("0.10000000000000002");
  await cardType.selectOption("mykadback");
  await expect(cutoff).toHaveValue("0.82");
  await panel
    .getByRole("button", { name: "Reset mykadback threshold" })
    .click();
  await expect(cutoff).toHaveValue("0.35");
  await cardType.selectOption("mykadfront");
  await expect(cutoff).toHaveValue("0.10000000000000002");
  await panel.getByLabel("Score dataset split").selectOption("training");
  await expect(panel).toContainText(
    "Training-set prediction scores were not saved",
  );
  await expect(panel.getByRole("img")).toHaveCount(0);
  expect(loaded).not.toContain("train1");
  await panel.getByLabel("Score checkpoint").selectOption("epoch_1");
  await expect(panel.getByRole("img")).toBeVisible();
  expect(loaded).toContain("train1");
  await expect(panel).toContainText(
    "train_eval_results/predictions/epoch_1.csv.gz",
  );
  await page.getByLabel("Score selection source").selectOption("model");
  await page.getByLabel("Score saved model").selectOption("model1");
  await expect(panel.getByLabel("Score checkpoint")).toHaveValue("epoch_1");
  await expect(panel.getByLabel("Score checkpoint")).toBeDisabled();
  await expect(panel).toContainText(
    "val_eval_results/predictions/epoch_1.csv.gz",
  );
  await page.getByLabel("Score saved model").selectOption("model2");
  await expect(panel.getByLabel("Score checkpoint")).toHaveValue("epoch_2");
  await expect(panel).toContainText(
    "val_eval_results/predictions/epoch_2.csv.gz",
  );
  await page.getByLabel("Score saved model").selectOption("model9");
  await expect(panel.getByLabel("Score checkpoint")).toHaveValue("epoch_9");
  await expect(panel.getByRole("img")).toHaveCount(0);
  await expect(panel).toContainText(
    "No saved validation per-image prediction scores",
  );
  await page.getByLabel("Score saved model").selectOption("unmatched");
  await expect(panel).toHaveCount(0);
  await expect(
    page.getByText(
      "No saved training results were found for this model’s checkpoint.",
      { exact: false },
    ),
  ).toBeVisible();
  await page.getByLabel("Score selection source").selectOption("run");
  await expect(panel.getByLabel("Score checkpoint")).toBeEnabled();
  expect(mutations).toEqual([]);
});
