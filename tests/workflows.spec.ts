import { expect, test, type Page } from "@playwright/test";

const dataset = {
  id: "dataset_one",
  name: "Validation cards",
  rows: 24,
  labels: { genuine: 12, tamper: 12 },
  version: "abcdef123456",
  missing_images: 0,
  source_path: "/data/train.csv",
  dataset_role: "train",
};
const model = { id: "model_one", name: "Baseline model" };
const configYaml =
  "data:\n  batch_size: 16\nmodel:\n  num_classes: 2\ntraining:\n  epochs: 80\n";
const config = {
  data: { batch_size: 16, image_size: 1024, num_workers: 4, val_split: 0.2 },
  model: { pretrained: true },
  training: {
    epochs: 80,
    learning_rate: 0.0003,
    optimizer: "adamw",
    gradient_accumulation_steps: 1,
    early_stopping: { enabled: true, patience: 10 },
  },
  augmentation: { enabled: true },
  evaluation: {
    classification_threshold_by_card_type: {
      mykadfront: 0.25,
      mykadback: 0.55,
      mykadfront_2026: 0.25,
      mykadback_2026: 0.55,
    },
    far_constraint_threshold: 0.002,
  },
};
const collection = (items: unknown[] = []) => ({
  items,
  total: items.length,
  limit: 100,
  offset: 0,
});

async function openPage(page: Page, name: string) {
  await page.goto("/");
  await page.locator("nav").getByRole("button", { name }).click();
}

test.beforeEach(async ({ page }) => {
  await page.route("**/studio-api/v1/checkpoints", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    // Every request is intercepted: these tests never reach the real job queue.
    if (route.request().method() !== "GET") {
      await route.fulfill({
        status: 500,
        json: { detail: "Unexpected submission" },
      });
      return;
    }
    const data = path.endsWith("/health")
      ? { status: "ok", workers: [] }
      : path.endsWith("/system/gpus")
        ? { gpus: [], workers: [] }
        : path.endsWith("/training/configs")
          ? {
              ...collection([
                { id: "config.yaml", config, content: configYaml },
              ]),
              output_root: "/mnt5/dataset/tamper/tamper_hub/checkpoints",
            }
          : path.endsWith("/dataset-sources")
            ? {
                items: [
                  {
                    id: "source_train",
                    name: "train.csv",
                    path: "/data/train.csv",
                    relative_path: "train.csv",
                    role: "train",
                    card_type: "mykadfront",
                    labels: { genuine: 12, tamper: 12 },
                    rows: 24,
                    configured: true,
                  },
                ],
                root_dir: "/data",
                test_dir: "/data/test",
              }
            : path.endsWith("/datasets")
              ? collection([dataset])
              : path.endsWith("/models")
                ? collection([model])
                : path.endsWith("/checkpoints")
                  ? []
                  : collection();
    await route.fulfill({ json: data });
  });
});

test("saved collections show their assigned CSVs when selected", async ({
  page,
}) => {
  await page.route("**/api/v1/datasets?**", (route) =>
    route.fulfill({
      json: collection([
        dataset,
        {
          ...dataset,
          id: "dataset_collection",
          name: "Combined training",
          source_path: null,
          source_paths: ["/data/genuine/cards.csv", "/data/tamper/cards.csv"],
        },
        {
          ...dataset,
          id: "dataset_unknown",
          name: "Missing sources",
          source_path: null,
        },
      ]),
    }),
  );
  await openPage(page, "Datasets");
  const sources = page.getByRole("list", { name: "Collection CSV files" });
  await expect(sources).toHaveCount(0);
  await page.getByRole("button", { name: /Combined training/ }).click();
  await expect(sources.getByRole("listitem")).toHaveCount(2);
  await expect(sources).toContainText("/data/genuine/cards.csv");
  await expect(sources).toContainText("/data/tamper/cards.csv");
  await page.getByRole("button", { name: /Validation cards/ }).click();
  await expect(sources.getByRole("listitem")).toHaveCount(1);
  await expect(sources).toContainText("/data/train.csv");
  await expect(sources).not.toContainText("/data/genuine/cards.csv");
  await page.getByRole("button", { name: /Missing sources/ }).click();
  await expect(sources).toHaveCount(0);
  await expect(page.getByText("No source CSVs recorded")).toBeVisible();
});

test("training preflight and submission use the same form values", async ({
  page,
}) => {
  await page.route("**/api/v1/dataset-sources", (route) =>
    route.fulfill({
      json: {
        items: [
          { path: "/data/train.csv", role: "train", configured: true },
          { path: "/data/val.csv", role: "val", configured: true },
        ],
      },
    }),
  );
  await page.route("**/api/v1/datasets?**", (route) =>
    route.fulfill({
      json: collection([
        dataset,
        {
          ...dataset,
          id: "dataset_val",
          source_path: "/data/val.csv",
          dataset_role: "val",
        },
      ]),
    }),
  );
  let preflight: unknown;
  let submitted: unknown;
  await page.route("**/api/v1/training/validate", async (route) => {
    preflight = route.request().postDataJSON();
    await route.fulfill({
      json: { valid: true, split_counts: { train: 18, val: 6, test: 0 } },
    });
  });
  await page.route("**/api/v1/training-runs", async (route) => {
    submitted = route.request().postDataJSON();
    expect(route.request().headers()["idempotency-key"]).toBeTruthy();
    await route.fulfill({
      status: 202,
      json: { resource_id: "training_new", job_id: "job_new" },
    });
  });
  await page.route("**/api/v1/training-runs/training_new", (route) =>
    route.fulfill({
      json: {
        id: "training_new",
        name: "Refactor experiment",
        status: "queued",
        job_id: "job_new",
      },
    }),
  );
  await openPage(page, "Training");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Use datasets from config")).toBeChecked();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Experiment name").fill("Refactor experiment");
  await expect(page.getByLabel("Output location on server")).toHaveValue(
    "/mnt5/dataset/tamper/tamper_hub/checkpoints",
  );
  await page
    .getByLabel("Output location on server")
    .fill("/mnt5/dataset/tamper/custom-training");
  await page.getByRole("button", { name: "Use default location" }).click();
  await expect(page.getByLabel("Output location on server")).toHaveValue(
    "/mnt5/dataset/tamper/tamper_hub/checkpoints",
  );
  await page
    .getByLabel("Output location on server")
    .fill("/mnt5/dataset/tamper/custom-training");
  await page.getByRole("spinbutton", { name: /^Epochs/ }).fill("2");
  await page.getByText("Evaluation settings", { exact: true }).click();
  await expect(
    page.getByLabel("mykadfront tamper threshold", { exact: false }),
  ).toHaveValue("0.25");
  await expect(page.getByLabel("FAR constraint (%)")).toHaveValue("0.2");
  await page
    .getByLabel("mykadfront tamper threshold", { exact: false })
    .fill("0.4");
  await page.getByLabel("FAR constraint (%)").fill("1");
  await page
    .getByRole("button", { name: "Reset evaluation to config defaults" })
    .click();
  await expect(
    page.getByLabel("mykadfront tamper threshold", { exact: false }),
  ).toHaveValue("0.25");
  await expect(page.getByLabel("FAR constraint (%)")).toHaveValue("0.2");
  await expect(page.getByRole("spinbutton", { name: /^Epochs/ })).toHaveValue(
    "2",
  );
  await page
    .getByLabel("mykadfront tamper threshold", { exact: false })
    .fill("1.1");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(
    page.getByText("Each tamper threshold must be a number between 0 and 1."),
  ).toBeVisible();
  await page
    .getByLabel("mykadfront tamper threshold", { exact: false })
    .fill("0.4");
  await page.getByLabel("FAR constraint (%)").fill("101");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(
    page.getByText("FAR constraint must be a number between 0% and 100%."),
  ).toBeVisible();
  await page.getByLabel("FAR constraint (%)").fill("0.5");
  await page.getByRole("button", { name: "Continue" }).click();
  expect(submitted).toBeUndefined();
  await page.getByRole("button", { name: "Previous" }).click();
  await expect(page.getByLabel("Experiment name")).toHaveValue(
    "Refactor experiment",
  );
  await expect(page.getByRole("spinbutton", { name: /^Epochs/ })).toHaveValue(
    "2",
  );
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Validate configuration" }).click();
  await expect(
    page.getByText("Ready: 18 training, 6 validation, 0 test samples."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Start training" }).click();
  await expect(
    page.getByRole("heading", { name: "Refactor experiment", exact: true }),
  ).toBeVisible();
  expect(submitted).toEqual(preflight);
  expect(submitted).toEqual({
    name: "Refactor experiment",
    output_root: "/mnt5/dataset/tamper/custom-training",
    config_id: "config.yaml",
    train_dataset_ids: [dataset.id],
    validation_dataset_ids: ["dataset_val"],
    test_dataset_ids: [],
    device: "cpu",
    config_yaml: configYaml,
    overrides: {
      "training.epochs": 2,
      "evaluation.classification_threshold_by_card_type.mykadfront": 0.4,
      "evaluation.far_constraint_threshold": 0.005,
    },
  });
});

test("training defaults to the dataset collection selected by config.yaml", async ({
  page,
}) => {
  const configuredPaths = ["/data/genuine.csv", "/data/tamper.csv"];
  await page.route("**/api/v1/dataset-sources", (route) =>
    route.fulfill({
      json: {
        items: [
          { path: "/data/val.csv", role: "val", configured: true },
          ...configuredPaths.map((path) => ({
            path,
            role: "train",
            configured: true,
          })),
        ],
        root_dir: "/data",
        test_dir: "/data/test",
      },
    }),
  );
  await page.route("**/api/v1/datasets?**", (route) =>
    route.fulfill({
      json: collection([
        { ...dataset, source_paths: configuredPaths, dataset_role: "train" },
      ]),
    }),
  );

  await openPage(page, "Training");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(
    page.getByRole("radio", { name: /^Use datasets from config/ }),
  ).toBeChecked();
  await expect(
    page.getByRole("radio", { name: /^Use datasets from config/ }),
  ).toHaveAccessibleName(/Training: 2 CSVs/);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Configuration template")).toHaveValue(
    "config.yaml",
  );
  await expect(page.getByRole("spinbutton", { name: /^Epochs/ })).toHaveValue(
    "80",
  );
});

test("custom dataset selection shows configured CSV checkboxes by default", async ({
  page,
}) => {
  const configuredPaths = ["/data/genuine.csv", "/data/tamper.csv"];
  await page.route("**/api/v1/dataset-sources", (route) =>
    route.fulfill({
      json: {
        items: configuredPaths.map((path) => ({
          path,
          role: "train",
          configured: true,
        })),
        root_dir: "/data",
        test_dir: "/data/test",
      },
    }),
  );
  await page.route("**/api/v1/datasets?**", (route) =>
    route.fulfill({
      json: collection([
        {
          ...dataset,
          id: "genuine_old",
          name: "Genuine old",
          source_path: configuredPaths[0],
          created_at: "2026-01-01T00:00:00Z",
        },
        {
          ...dataset,
          id: "genuine_new",
          name: "Genuine new",
          source_path: configuredPaths[0],
          created_at: "2026-09-01T00:00:00Z",
        },
        {
          ...dataset,
          id: "tamper_new",
          name: "Tamper new",
          source_path: configuredPaths[1],
          created_at: "2026-09-01T00:00:00Z",
        },
      ]),
    }),
  );

  await openPage(page, "Training");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Custom selection").check();
  await expect(
    page.getByRole("group", { name: "Training CSVs" }).getByRole("checkbox"),
  ).toHaveCount(2);
  await expect(
    page.getByRole("checkbox", { name: /genuine.csv/ }),
  ).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: /tamper.csv/ }),
  ).toBeChecked();
});

test("registered models and compute settings are used by batch inference", async ({
  page,
}) => {
  const newModel = { id: "model_new", name: "Candidate model" };
  let registered = false;
  let batch: unknown;
  await page.route("**/api/v1/models**", async (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({
        name: newModel.name,
        remark: "",
        checkpoint_path: "/models/best.pth",
        config_path: "/models/config.yaml",
      });
      registered = true;
      await route.fulfill({ status: 201, json: newModel });
    } else
      await route.fulfill({
        json: collection(registered ? [model, newModel] : [model]),
      });
  });
  await page.route("**/api/v1/inference-runs", async (route) => {
    batch = route.request().postDataJSON();
    await route.fulfill({
      status: 202,
      json: { resource_id: "inference_new" },
    });
  });
  await openPage(page, "Models");
  await page.getByLabel("Model name", { exact: true }).fill(newModel.name);
  await page
    .getByLabel("Checkpoint path", { exact: true })
    .fill("/models/best.pth");
  await page
    .getByLabel("Model configuration path", { exact: true })
    .fill("/models/config.yaml");
  await page
    .getByRole("button", { name: "Register model", exact: true })
    .click();
  await expect(
    page
      .locator("td:first-child")
      .getByRole("button", { name: "Candidate model", exact: true }),
  ).toBeVisible();
  await page
    .locator("nav")
    .getByRole("button", { name: "Inference", exact: true })
    .click();
  await page.getByText("Registered datasets", { exact: true }).click();
  await page
    .getByRole("group", { name: "Model checkpoints" })
    .getByRole("checkbox", { name: /Candidate model/ })
    .check();
  await expect(
    page
      .getByRole("group", { name: "Model checkpoints" })
      .getByRole("checkbox", { name: /Candidate model/ }),
  ).toBeChecked();
  await page
    .getByRole("group", { name: "Input datasets" })
    .getByRole("checkbox")
    .check();
  await page.getByLabel("Crop original images before inference").check();
  await page.getByRole("button", { name: "Run batch inference" }).click();
  await expect(page.getByText("Batch inference queued.")).toBeVisible();
  expect(batch).toEqual({
    name: "Benchmark inference",
    model_ids: [newModel.id],
    dataset_ids: [dataset.id],
    device: "cpu",
    crop: true,
    batch_size: 16,
  });
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: "Models", exact: true })
    .click();
  await expect(
    page
      .locator("td:first-child")
      .getByRole("button", { name: "Candidate model", exact: true }),
  ).toBeVisible();
  await page
    .locator("nav")
    .getByRole("button", { name: "Inference", exact: true })
    .click();
  await page.getByText("Registered datasets", { exact: true }).click();
  await page
    .getByRole("group", { name: "Model checkpoints" })
    .getByRole("checkbox", { name: /Candidate model/ })
    .check();
  await expect(
    page.getByRole("heading", { name: "Run inference", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("group", { name: "Model checkpoints" })
      .getByRole("checkbox", { name: /Candidate model/ }),
  ).toBeChecked();
});

test("imported predictions and tuned thresholds feed the evaluation form", async ({
  page,
}) => {
  let imported = false;
  let tuned = false;
  let submitted: unknown;
  const artifact = {
    id: "artifact_imported",
    kind: "predictions",
    model_id: model.id,
    dataset_id: dataset.id,
    filename: "predictions.csv",
  };
  await page.route("**/api/v1/artifacts?**", (route) =>
    route.fulfill({ json: collection(imported ? [artifact] : []) }),
  );
  await page.route("**/api/v1/artifacts/import-predictions", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      path: "/predictions.csv",
      model_id: model.id,
      dataset_id: dataset.id,
    });
    imported = true;
    await route.fulfill({ status: 201, json: artifact });
  });
  await page.route("**/api/v1/threshold-sweeps?**", (route) =>
    route.fulfill({
      json: collection(
        tuned
          ? [{ id: "sweep_new", name: "Threshold sweep", status: "succeeded" }]
          : [],
      ),
    }),
  );
  await page.route("**/api/v1/threshold-sweeps", async (route) => {
    expect(route.request().postDataJSON().prediction_artifact_ids).toEqual([
      artifact.id,
    ]);
    tuned = true;
    await route.fulfill({ status: 202, json: { resource_id: "sweep_new" } });
  });
  await page.route("**/api/v1/threshold-sweeps/sweep_new", (route) =>
    route.fulfill({
      json: {
        status: "succeeded",
        result: {
          selection_policy: "Test threshold policy",
          recommendations: {
            mykadfront: { threshold: 0.72, far: 0, frr: 0.1 },
          },
        },
      },
    }),
  );
  await page.route("**/api/v1/evaluations", async (route) => {
    submitted = route.request().postDataJSON();
    await route.fulfill({
      status: 202,
      json: { resource_id: "evaluation_new" },
    });
  });
  await openPage(page, "Evaluation");
  await page
    .getByText("Import existing prediction CSVs", { exact: true })
    .click();
  await page.getByLabel("Prediction CSV path").fill("/predictions.csv");
  await page
    .getByRole("combobox", { name: "Source dataset", exact: true })
    .selectOption(dataset.id);
  await page
    .getByRole("button", { name: "Import predictions", exact: true })
    .click();
  await expect(
    page
      .getByRole("group", { name: "Prediction artifacts" })
      .getByRole("checkbox"),
  ).toBeChecked();
  await page.getByRole("button", { name: /Tune thresholds/ }).click();
  await page.getByRole("button", { name: "Apply to evaluation form" }).click();
  await expect(page.getByLabel("MyKad front threshold")).toHaveValue("0.72");
  await page.getByRole("button", { name: /Run evaluation/ }).click();
  await expect(
    page.getByText("Evaluation queued on the CPU worker."),
  ).toBeVisible();
  expect(submitted).toEqual({
    name: "Benchmark evaluation",
    prediction_artifact_ids: [artifact.id],
    ground_truth_dataset_ids: [],
    thresholds: { mykadfront: 0.72, mykadback: 0.5 },
  });
});

test("comparison preflight blocks mismatches and invalidates when policy changes", async ({
  page,
}) => {
  let submitted: unknown;
  await page.route("**/api/v1/comparison-sources?**", (route) =>
    route.fulfill({
      json: collection([
        {
          id: "evaluation_base",
          name: "Baseline",
          model_name: "Epoch 28",
          kind: "evaluation",
        },
        {
          id: "evaluation_candidate",
          name: "Candidate",
          model_name: "Epoch 36",
          kind: "inference",
        },
      ]),
    }),
  );
  await page.route("**/api/v1/comparisons/preflight", async (route) => {
    submitted = route.request().postDataJSON();
    await route.fulfill({
      json: {
        comparable: false,
        reasons: ["Ground truth differs"],
        warnings: [],
        rows: [],
        common_samples: 0,
      },
    });
  });
  await openPage(page, "Comparison");
  await page
    .getByRole("button", { name: "New comparison", exact: true })
    .click();
  await page.getByLabel("Baseline evidence").selectOption("evaluation_base");
  await page.getByLabel("Add candidate").selectOption("evaluation_candidate");
  await page.getByLabel("Sample coverage").selectOption("intersection");
  await page.getByLabel("Threshold policy").selectOption("per_evaluation");
  await page
    .getByRole("button", { name: "Check evidence", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("Ground truth differs");
  await expect(
    page.getByRole("button", { name: "Save comparison", exact: true }),
  ).toBeDisabled();
  expect(submitted).toMatchObject({
    baseline_evaluation_id: "evaluation_base",
    candidate_evaluation_ids: ["evaluation_candidate"],
    coverage_policy: "intersection",
    threshold_policy: "per_evaluation",
    purpose: "exploratory",
  });
  await page.getByLabel("Sample coverage").selectOption("strict");
  await expect(
    page.getByRole("button", { name: "Check evidence", exact: true }),
  ).toBeEnabled();
});

test("job details poll logs and disable cancellation after the job ends", async ({
  page,
}) => {
  let cancelled = false;
  let deleted = false;
  const job = () => ({
    id: "job_one",
    kind: "training",
    name: "RGB baseline experiment",
    status: cancelled ? "cancelled" : "running",
    resource_id: "training_one",
    progress: 0.2,
    device: "cpu",
  });
  await page.route("**/api/v1/jobs?**", (route) =>
    route.fulfill({ json: collection(deleted ? [] : [job()]) }),
  );
  await page.route("**/api/v1/jobs/job_one", async (route) => {
    if (route.request().method() === "DELETE") {
      deleted = true;
      await route.fulfill({ status: 204 });
    } else {
      await route.fulfill({ json: job() });
    }
  });
  await page.route("**/api/v1/jobs/job_one/logs?**", (route) =>
    route.fulfill({
      json: { next_cursor: 1, text: "Epoch 1 completed", finished: true },
    }),
  );
  await page.route("**/api/v1/jobs/job_one/cancel", async (route) => {
    expect(route.request().method()).toBe("POST");
    cancelled = true;
    await route.fulfill({ json: job() });
  });
  await openPage(page, "Job monitor");
  await page.getByRole("button", { name: /RGB baseline experiment/ }).click();
  await expect(
    page.getByRole("heading", { name: "RGB baseline experiment" }),
  ).toBeVisible();
  await expect(page.getByLabel("Execution log")).toContainText(
    "Epoch 1 completed",
  );
  await expect(page.getByRole("button", { name: "Delete job" })).toBeDisabled();
  await page.getByRole("button", { name: "Cancel job" }).click();
  await expect(page.getByRole("button", { name: "Cancel job" })).toBeDisabled();
  expect(cancelled).toBe(true);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete job" }).click();
  await expect(page.getByText("No jobs to show")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete job" })).toHaveCount(0);
  expect(deleted).toBe(true);
});

test("connection settings authenticate JSON, sample images, and report downloads", async ({
  page,
}) => {
  const imagePath = "/datasets/dataset_one/images/sample_one";
  const authenticated: string[] = [];
  await page.route("**/api/v1/datasets/dataset_one/preview?**", (route) =>
    route.fulfill({
      json: collection([
        {
          sample_id: "sample_one",
          fraud_type: "genuine",
          card_type: "mykadfront",
          image_url: `/api/v1${imagePath}`,
        },
      ]),
    }),
  );
  await page.route(`**/api/v1${imagePath}`, async (route) => {
    expect(route.request().headers().authorization).toBe("Bearer test-token");
    authenticated.push("image");
    await route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5ZkAAAAASUVORK5CYII=",
        "base64",
      ),
    });
  });
  await page.route("**/api/v1/evaluations?**", (route) =>
    route.fulfill({
      json: collection([
        {
          id: "evaluation_report",
          name: "Saved evaluation",
          status: "succeeded",
        },
      ]),
    }),
  );
  await page.route("**/api/v1/evaluations/evaluation_report", (route) =>
    route.fulfill({
      json: {
        id: "evaluation_report",
        name: "Saved evaluation",
        status: "succeeded",
        report_artifact_id: "artifact_report",
      },
    }),
  );
  await page.route(
    "**/api/v1/artifacts/artifact_report/download",
    async (route) => {
      expect(route.request().headers().authorization).toBe("Bearer test-token");
      authenticated.push("report");
      await route.fulfill({
        contentType: "application/json",
        body: '{"checked":true}',
      });
    },
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("API base URL").fill("http://127.0.0.1:7501/api/v1/");
  await page.getByLabel("Bearer token").fill("test-token");
  const health = page.waitForRequest(
    (request) =>
      request.url() === "http://127.0.0.1:7501/api/v1/health" &&
      request.headers().authorization === "Bearer test-token",
  );
  await page.getByRole("button", { name: "Save connection" }).click();
  await health;
  await page.locator("nav").getByRole("button", { name: "Datasets" }).click();
  await page.getByRole("button", { name: /Validation cards/ }).click();
  await expect(page.getByRole("img", { name: "Dataset sample" })).toBeVisible();
  await expect
    .poll(() =>
      page
        .getByRole("img", { name: "Dataset sample" })
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(1);
  await page.locator("nav").getByRole("button", { name: "Evaluation" }).click();
  await page
    .getByRole("button", { name: "Saved evaluation", exact: true })
    .click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download report" }).click();
  expect((await download).suggestedFilename()).toBe("report.json");
  expect(authenticated).toContain("image");
  expect(authenticated).toContain("report");
});

async function mockInferencePaths(page: Page) {
  let items: { id: string; path: string; input_type: string; label: string }[] =
    [];
  let counter = 0;
  await page.route("**/api/v1/inference-paths**", (route) => {
    const method = route.request().method();
    if (method === "POST") {
      const entry = {
        ...route.request().postDataJSON(),
        id: "saved_" + ++counter,
      };
      items.push(entry);
      return route.fulfill({ status: 201, json: entry });
    }
    if (method === "PATCH") {
      const item = items.find((row) =>
        route
          .request()
          .url()
          .endsWith("/" + row.id),
      );
      if (!item) return route.fulfill({ status: 404 });
      Object.assign(item, route.request().postDataJSON());
      return route.fulfill({ json: item });
    }
    if (method === "DELETE") {
      const id = new URL(route.request().url()).pathname.split("/").pop();
      items = items.filter((item) => item.id !== id);
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: collection(items) });
  });
}

test("direct inference reuses saved server paths and input types after reload", async ({
  page,
}) => {
  await mockFullReport(page);
  await mockInferencePaths(page);
  page.on("dialog", (dialog) => dialog.accept());
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") writes.push(request.url());
  });
  await openPage(page, "Inference");
  const form = page.getByRole("form", { name: "Direct inference" });
  await form.getByLabel("Input type").selectOption("csv_dir");
  await form
    .getByLabel("Card type for inference")
    .selectOption("mykadfront_2026");
  await form.getByLabel("Crop cards before prediction").check();
  await form.getByText("Result name and advanced options").click();
  await form.getByLabel("Known label (optional)").selectOption("genuine");
  await form.getByLabel("Input path on server").fill("/datasets/csv");
  await form.getByRole("button", { name: "Save path on server" }).click();
  await form.getByLabel("Input type").selectOption("directory");
  await form
    .getByLabel("Card type for inference")
    .selectOption("mykadback_2026");
  await form.getByRole("button", { name: "Save path on server" }).click();
  await openPage(page, "Inference");
  await form
    .getByLabel("Saved input paths")
    .selectOption({ label: "CSV folder · /datasets/csv" });
  await expect(form.getByLabel("Input path on server")).toHaveValue(
    "/datasets/csv",
  );
  await expect(form.getByLabel("Input type")).toHaveValue("csv_dir");
  await expect(form.getByLabel("Card type for inference")).toHaveValue(
    "mykadfront_2026",
  );
  await expect(form.getByLabel("Crop cards before prediction")).toBeChecked();
  await expect(form.getByLabel("Known label (optional)")).toHaveValue(
    "genuine",
  );
  await form.getByLabel("Card type for inference").selectOption("mykadback");
  await form.getByRole("button", { name: "Update saved options" }).click();
  await expect(
    form.getByRole("button", { name: "Update saved options" }),
  ).toHaveCount(0);
  await openPage(page, "Inference");
  await form
    .getByLabel("Saved input paths")
    .selectOption({ label: "CSV folder · /datasets/csv" });
  await expect(form.getByLabel("Card type for inference")).toHaveValue(
    "mykadback",
  );
  await form.getByRole("button", { name: "Delete saved path" }).click();
  await expect(form.getByLabel("Input path on server")).toHaveValue(
    "/datasets/csv",
  );
  await openPage(page, "Inference");
  const paths = form.getByLabel("Saved input paths");
  await expect(
    paths.getByRole("option", { name: "CSV folder · /datasets/csv" }),
  ).toHaveCount(0);
  await paths.selectOption({ label: "Image folder · /datasets/csv" });
  await expect(form.getByLabel("Card type for inference")).toHaveValue(
    "mykadback_2026",
  );
  await form.getByRole("button", { name: "Delete saved path" }).click();
  await expect(paths).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes.every((url) => url.endsWith("/inference-paths"))).toBe(true);
});

for (const mode of ["image", "directory", "csv", "csv_dir", "batch_config"]) {
  test(`direct inference runs ${mode} without registration`, async ({
    page,
  }) => {
    await mockFullReport(page);
    let submitted: Record<string, unknown> | undefined;
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST")
        writes.push(new URL(request.url()).pathname);
    });
    await page.route("**/api/v1/inference-runs/direct", async (route) => {
      submitted = route.request().postDataJSON();
      expect(route.request().headers()["idempotency-key"]).toBeTruthy();
      await route.fulfill({
        status: 202,
        json: { resource_id: "inference_direct" },
      });
    });
    await page.route("**/api/v1/inference-runs/inference_direct", (route) =>
      route.fulfill({
        json: {
          name: "Direct test",
          status: "succeeded",
          processed_samples: 1,
          request: { output_name: "results.csv" },
          prediction_artifact_ids: ["artifact_direct"],
        },
      }),
    );
    await page.route("**/api/v1/artifacts/artifact_direct/download", (route) =>
      route.fulfill({
        contentType: "text/csv",
        body: "image_path,prediction\n/data/card.png,genuine\n",
      }),
    );
    await openPage(page, "Inference");
    const form = page.getByRole("form", { name: "Direct inference" });
    await expect(
      form.getByRole("button", { name: "Run inference", exact: true }),
    ).toBeDisabled();
    await form.getByLabel("Checkpoint source").selectOption("path");
    await form
      .getByLabel("Checkpoint file", { exact: true })
      .fill("/models/best.pth");
    await form.getByLabel("Input type").selectOption(mode);
    const inputPath =
      mode === "directory"
        ? "/datasets/mykad_production/mykadback/"
        : `/inputs/${mode}`;
    const inputName = mode === "directory" ? "mykad_production" : mode;
    await form.getByLabel("Input path on server").fill(inputPath);
    await form.getByLabel("Card type for inference").selectOption("mykadback");
    await form.getByLabel("Crop cards before prediction").check();
    await form.getByText("Result name and advanced options").click();
    await form.getByLabel("Save full results").uncheck();
    await form.getByLabel("Results CSV filename").fill("results.csv");
    await form.getByLabel("Threshold override (optional)").fill("0.6");
    await form.getByLabel("Known label (optional)").selectOption("tamper");
    await expect(form.getByLabel("Inference run name")).toHaveAttribute(
      "placeholder",
      `${inputName} · best · MyKad back`,
    );
    if (mode === "csv")
      await form.getByLabel("Inference run name").fill("October review");
    expect(writes).toEqual([]);
    await form
      .getByRole("button", { name: "Run inference", exact: true })
      .click();
    await expect(page.getByText("Inference queued.")).toBeVisible();
    expect(submitted).toMatchObject({
      name:
        mode === "csv" ? "October review" : `${inputName} · best · MyKad back`,
      checkpoint_path: "/models/best.pth",
      config_path: null,
      input_type: mode,
      input_path: inputPath,
      card_type: "mykadback",
      crop: true,
      threshold: 0.6,
      default_label: "tamper",
      output_name: "results.csv",
      device: "cpu",
      batch_size: 32,
    });
    expect(writes).toEqual(["/api/v1/inference-runs/direct"]);
    const download = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Download results CSV", exact: true })
      .click();
    expect((await download).suggestedFilename()).toBe("results.csv");
  });
}

test("direct inference uses a saved training checkpoint and preserves inputs on errors", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis.crypto, "randomUUID", {
      value: undefined,
      configurable: true,
    });
  });
  const requestIds: string[] = [];
  await page.route("**/studio-api/v1/checkpoints", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "saved_one",
            run_name: "Training A",
            name: "best_auc.pth",
            checkpoint_path: "/training/checkpoints/best_auc.pth",
            config_path: "/training/config.yaml",
          },
        ],
      },
    }),
  );
  let submitted: Record<string, unknown> | undefined;
  await page.route("**/api/v1/inference-runs/direct", (route) => {
    const requestId = route.request().headers()["idempotency-key"];
    expect(requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    requestIds.push(requestId);
    submitted = route.request().postDataJSON();
    return route.fulfill({
      status: 422,
      json: { detail: "No CSV files found in the selected input" },
    });
  });
  await openPage(page, "Inference");
  const form = page.getByRole("form", { name: "Direct inference" });
  await form
    .getByRole("combobox", { name: /^Saved checkpoint/ })
    .selectOption("saved:saved_one");
  await form.getByLabel("Input type").selectOption("csv_dir");
  await form.getByLabel("Input path on server").fill("/empty");
  await form
    .getByRole("button", { name: "Run inference", exact: true })
    .click();
  await expect(
    form.getByText("No CSV files found in the selected input"),
  ).toBeVisible();
  await expect(form.getByLabel("Input path on server")).toHaveValue("/empty");
  expect(submitted).toMatchObject({
    checkpoint_path: "/training/checkpoints/best_auc.pth",
    config_path: "/training/config.yaml",
  });
  await form
    .getByRole("button", { name: "Run inference", exact: true })
    .click();
  await expect.poll(() => requestIds.length).toBe(2);
  expect(new Set(requestIds).size).toBe(2);
});

test("threshold displays config defaults, follows card and model, and only sends explicit overrides", async ({
  page,
}) => {
  const writes: unknown[] = [];
  await page.route("**/api/v1/inference-defaults?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const manual = params.has("checkpoint_path");
    return route.fulfill({
      json: {
        thresholds: {
          mykadfront: manual ? 0 : 0.25,
          mykadback: manual ? 0.7 : 0.55,
        },
      },
    });
  });
  await page.route("**/api/v1/inference-runs/direct", (route) => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({
      status: 202,
      json: { resource_id: "inference_defaults" },
    });
  });
  await openPage(page, "Inference");
  const form = page.getByRole("form", { name: "Direct inference" });
  await form
    .getByRole("combobox", { name: /^Saved checkpoint/ })
    .selectOption("model:model_one");
  await form.getByText("Result name and advanced options").click();
  const threshold = form.getByLabel("Threshold override (optional)");
  await expect(threshold).toHaveValue("0.25");
  await form.getByLabel("Card type for inference").selectOption("mykadback");
  await expect(threshold).toHaveValue("0.55");
  expect(writes).toEqual([]);
  await form.getByLabel("Input path on server").fill("/images");
  await form
    .getByRole("button", { name: "Run inference", exact: true })
    .click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ threshold: null });
  await page.getByRole("button", { name: "Back to inference runs" }).click();
  await threshold.fill("0.65");
  await form
    .getByRole("button", { name: "Run inference", exact: true })
    .click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toMatchObject({ threshold: 0.65 });
  await page.getByRole("button", { name: "Back to inference runs" }).click();
  await form.getByRole("button", { name: "Use configured default" }).click();
  await expect(threshold).toHaveValue("0.55");
  await threshold.fill("0.9");
  await form.getByLabel("Checkpoint source").selectOption("path");
  await form
    .getByLabel("Checkpoint file", { exact: true })
    .fill("/models/manual.pth");
  await expect(threshold).toHaveValue("0.7");
  await form.getByLabel("Card type for inference").selectOption("mykadfront");
  await expect(threshold).toHaveValue("0");
});

test("inference summary shows whole-run genuine and tampered counts across result pages", async ({
  page,
}) => {
  await page.route("**/api/v1/inference-runs?**", (route) =>
    route.fulfill({
      json: collection([
        {
          id: "inference_summary",
          name: "Folder predictions",
          status: "succeeded",
        },
      ]),
    }),
  );
  await page.route("**/api/v1/inference-runs/direct", (route) =>
    route.fulfill({ status: 202, json: { resource_id: "inference_summary" } }),
  );
  await page.route("**/api/v1/inference-runs/inference_summary", (route) =>
    route.fulfill({
      json: {
        name: "Folder predictions",
        status: "succeeded",
        processed_samples: 40,
        failed_samples: 0,
      },
    }),
  );
  await page.route(
    "**/api/v1/inference-runs/inference_summary/predictions?**",
    (route) => {
      const offset = Number(
        new URL(route.request().url()).searchParams.get("offset"),
      );
      return route.fulfill({
        json: {
          items: Array.from({ length: Math.min(25, 40 - offset) }, (_, i) => ({
            sample_id: `sample_${offset + i}`,
            prediction: offset + i === 0 ? "genuine" : "tampered",
          })),
          total: 40,
          offset,
          limit: 25,
          summary: { genuine: 1, tampered: 39, total: 40, failed: 0 },
        },
      });
    },
  );
  await openPage(page, "Inference");
  const form = page.getByRole("form", { name: "Direct inference" });
  await form
    .getByRole("combobox", { name: /^Saved checkpoint/ })
    .selectOption("model:model_one");
  await form.getByLabel("Input path on server").fill("/images/tamper");
  await form
    .getByRole("button", { name: "Run inference", exact: true })
    .click();
  const summary = page.getByRole("region", { name: "Prediction summary" });
  await expect(summary).toHaveText(
    "Summary: 1 genuine, 39 tampered (40 total)",
  );
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("sample_25", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Inference runs", exact: true }),
  ).toBeHidden();
  await expect(form).toBeHidden();
  await page.getByRole("button", { name: "Back to inference runs" }).click();
  await expect(
    page.getByRole("heading", { name: "Inference runs", exact: true }),
  ).toBeVisible();
  await expect(summary).toHaveCount(0);
  await expect(form.getByLabel("Input path on server")).toHaveValue(
    "/images/tamper",
  );
  await page
    .locator("button.text-button")
    .filter({ hasText: "Folder predictions" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Inference runs", exact: true }),
  ).toBeHidden();
  await expect(form).toBeHidden();
  await expect(summary).toHaveText(
    "Summary: 1 genuine, 39 tampered (40 total)",
  );
});

test("generated model names follow checkpoint changes while custom names remain editable", async ({
  page,
}) => {
  const checkpoints = [
    {
      id: "epoch36",
      run_id: "august",
      run_name: "A".repeat(150),
      run_kind: "training",
      name: "epoch_36.pth",
      checkpoint_path: "/august/epoch_36.pth",
      config_path: "/august/config.yaml",
    },
    {
      id: "epoch48",
      run_id: "september",
      run_name: "September run",
      run_kind: "training",
      name: "epoch_48.pth",
      checkpoint_path: "/september/epoch_48.pth",
      config_path: "/september/config.yaml",
    },
    {
      id: "best",
      run_id: "september",
      run_name: "September run",
      run_kind: "training",
      name: "best_auc.pth",
      checkpoint_path: "/september/best_auc.pth",
      config_path: "/september/config.yaml",
    },
  ];
  await page.route("**/studio-api/v1/checkpoints", (route) =>
    route.fulfill({ json: { items: checkpoints } }),
  );
  await openPage(page, "Models");
  const form = page
    .locator("section.card")
    .filter({ hasText: "Register a model checkpoint" });
  await form.getByLabel("Saved training run").selectOption("august");
  await form
    .getByRole("combobox", { name: "Checkpoint", exact: true })
    .selectOption("/august/epoch_36.pth");
  await expect(form.getByLabel("Model name", { exact: true })).toHaveValue(
    "A".repeat(104) + "… · epoch_36.pth",
  );
  await form.getByLabel("Saved training run").selectOption("september");
  await form
    .getByRole("combobox", { name: "Checkpoint", exact: true })
    .selectOption("/september/epoch_48.pth");
  await expect(form.getByLabel("Model name", { exact: true })).toHaveValue(
    "September run · epoch_48.pth",
  );
  await expect(form.getByLabel("Checkpoint path", { exact: true })).toHaveValue(
    "/september/epoch_48.pth",
  );
  await form
    .getByLabel("Model name", { exact: true })
    .fill("Deployment candidate");
  await form
    .getByRole("combobox", { name: "Checkpoint", exact: true })
    .selectOption("/september/best_auc.pth");
  await expect(form.getByLabel("Model name", { exact: true })).toHaveValue(
    "Deployment candidate",
  );
});

test("inference exposes actual checkpoint path even when registered label names another file", async ({
  page,
}) => {
  await page.route("**/api/v1/models?**", (route) =>
    route.fulfill({
      json: collection([
        {
          id: "model_wrong_label",
          name: "August · epoch_36.pth",
          checkpoint_path: "/september/epoch_48.pth",
        },
      ]),
    }),
  );
  await openPage(page, "Inference");
  const form = page.getByRole("form", { name: "Direct inference" });
  await form
    .getByRole("combobox", { name: /^Saved checkpoint/ })
    .selectOption("model:model_wrong_label");
  await expect(
    form.getByText("Checkpoint file: /september/epoch_48.pth"),
  ).toBeVisible();
});

const fullReport = {
  directory: "/results/review_20260928_120000",
  status: "succeeded",
  full_results: true,
  summary: { genuine: 2, tampered: 69, total: 71, failed: 0, unlabeled: 0 },
  metrics: {
    num_samples: 71,
    accuracy: 69 / 71,
    precision: 1,
    recall: 69 / 71,
    f1_score: 138 / 140,
    auc_roc: null,
    far: 2 / 71,
    frr: null,
    tp: 69,
    tn: 0,
    fp: 0,
    fn: 2,
  },
  error_counts: { fp: 0, fn: 2, failed: 0 },
  per_csv: [
    {
      csv: "test.csv",
      num_samples: 71,
      accuracy: 69 / 71,
      tp: 69,
      tn: 0,
      auc_roc: null,
      fn: 2,
      fp: 0,
    },
  ],
  files: [
    { name: "inference_out.csv", size_bytes: 12000 },
    { name: "inference_out_eval_results.txt", size_bytes: 125 },
  ],
  run_info:
    "model: /models/epoch_36.pth\nthresholds by card_type: {'mykadfront': 0.25}",
  warnings: [],
};

async function mockFullReport(page: Page) {
  await page.route("**/api/v1/inference-report?**", (route) =>
    route.fulfill({ json: fullReport }),
  );
  await page.route("**/api/v1/inference-report/rows?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    return route.fulfill({
      json: {
        items: [
          {
            row_index: 0,
            image_path: "/images/missed.jpg",
            ground_truth: "tamper",
            prediction: "genuine",
            prob_tampered: 0.1,
            threshold: 0.25,
            outcome: "fn",
          },
        ],
        total: params.get("outcome") === "errors" ? 2 : 71,
      },
    });
  });
  await page.route("**/api/v1/inference-report/image?**", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLj8AAAAASUVORK5CYII=",
        "base64",
      ),
    }),
  );
  await page.route("**/api/v1/inference-report/archive?**", (route) =>
    route.fulfill({ contentType: "application/zip", body: "mock zip" }),
  );
  await page.route("**/api/v1/inference-report/file?**", (route) =>
    route.fulfill({ contentType: "text/plain", body: "Accuracy: 0.9718" }),
  );
}

test("full-result run opens evaluation, error images, CSV summaries, and downloads", async ({
  page,
}) => {
  await mockFullReport(page);
  await page.route("**/api/v1/inference-report/options", (route) =>
    route.fulfill({
      json: { results_root: "/mnt5/dataset/tamper/tamper_hub/results" },
    }),
  );
  let submission: Record<string, unknown> | undefined;
  await page.route("**/api/v1/inference-runs/direct", (route) => {
    submission = route.request().postDataJSON();
    return route.fulfill({
      status: 202,
      json: { resource_id: "inference_full" },
    });
  });
  await page.route("**/api/v1/inference-runs/inference_full", (route) =>
    route.fulfill({
      json: {
        name: "Full result",
        status: "succeeded",
        output_dir: fullReport.directory,
      },
    }),
  );
  await openPage(page, "Inference");
  const form = page.getByRole("form", { name: "Direct inference" });
  await expect(form.getByLabel("Save full results")).toBeChecked();
  const location = form.getByLabel("Output location on server");
  await expect(location).toHaveValue("/mnt5/dataset/tamper/tamper_hub/results");
  await location.fill("/mnt5/custom/reports");
  await form.getByRole("button", { name: "Use default location" }).click();
  await expect(location).toHaveValue("/mnt5/dataset/tamper/tamper_hub/results");
  await location.fill("/mnt5/custom/reports");
  await form
    .getByRole("combobox", { name: /^Saved checkpoint/ })
    .selectOption("model:model_one");
  await form.getByLabel("Input path on server").fill("/test.csv");
  await form.getByLabel("Input type").selectOption("csv");
  await form.getByLabel("Output folder name").fill("review");
  await form
    .getByRole("button", { name: "Run inference", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Full inference report" }),
  ).toBeVisible();
  expect(submission).toMatchObject({
    save_full_results: true,
    output_prefix: "review",
    output_root: "/mnt5/custom/reports",
  });
  await expect(
    page.getByText("Summary: 2 genuine, 69 tampered (71 total)"),
  ).toBeVisible();
  const report = page.getByRole("region", { name: "Full inference report" });
  await page.route("**/api/v1/inference-report?**threshold=0", (route) =>
    route.fulfill({
      json: {
        ...fullReport,
        summary: { ...fullReport.summary, genuine: 0, tampered: 71 },
        metrics: { ...fullReport.metrics, accuracy: 1, tp: 71, fn: 0 },
        error_counts: { fp: 0, fn: 0, failed: 0 },
      },
    }),
  );
  await report.getByLabel("Tamper probability threshold").fill("0");
  const previewRows = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return (
      url.pathname.endsWith("/inference-report/rows") &&
      url.searchParams.get("threshold") === "0"
    );
  });
  await report.getByRole("button", { name: "Apply threshold" }).click();
  await previewRows;
  await expect(report).toContainText("Summary: 0 genuine, 71 tampered");
  await expect(
    report.getByRole("tab", { name: "Error cases (0)" }),
  ).toBeVisible();
  await report
    .getByRole("button", { name: "Restore saved thresholds" })
    .click();
  await expect(report).toContainText("Summary: 2 genuine, 69 tampered");

  await report.getByRole("tab", { name: "Evaluation", exact: true }).click();
  await expect(
    report.getByRole("heading", { name: "Confusion matrix" }),
  ).toBeVisible();
  await expect(report.getByText("N/A", { exact: true }).first()).toBeVisible();
  await report.getByRole("tab", { name: /Error cases/ }).click();
  await report
    .getByRole("button", { name: /Missed tampering.*missed.jpg/ })
    .click();
  await expect(
    report.getByRole("region", { name: "Image details" }),
  ).toContainText("Applied threshold: 25.00%");
  await report.getByRole("tab", { name: "Per-CSV results" }).click();
  await expect(
    report.getByRole("button", { name: "Run Grad-CAM for test.csv" }),
  ).toBeVisible();
  await expect(report.getByRole("columnheader")).toHaveText([
    "Input CSV",
    "Evaluated",
    "FP",
    "FN",
    "TP",
    "TN",
    "Accuracy",
    "Precision",
    "Recall",
    "F1",
    "AUC",
    "FAR",
    "FRR",
    "Grad-CAM",
  ]);
  await expect(
    report.getByRole("button", { name: "View FP images for test.csv" }),
  ).toBeDisabled();
  for (const outcome of ["fn", "tp", "evaluated"]) {
    const request = page.waitForRequest((request) => {
      const url = new URL(request.url());
      return (
        url.pathname.endsWith("/inference-report/rows") &&
        url.searchParams.get("source_csv") === "test.csv" &&
        url.searchParams.get("outcome") === outcome &&
        url.searchParams.get("offset") === "0"
      );
    });
    await report
      .getByRole("button", {
        name: `View ${outcome.toUpperCase()} images for test.csv`,
      })
      .click();
    await request;
    const dialog = page.getByRole("dialog", {
      name: `${outcome.toUpperCase()} images — test.csv`,
    });
    await expect(dialog.getByLabel("Prediction filter")).toHaveCount(0);
    await expect(dialog.getByRole("img")).toBeVisible();
    await dialog
      .getByRole("button", { name: /Missed tampering.*missed.jpg/ })
      .click();
    await expect(
      dialog.getByRole("region", { name: "Image details" }),
    ).toContainText("/images/missed.jpg");
    await expect(dialog.getByRole("img")).toHaveCount(1);
    await expect(dialog.locator(".report-image-grid")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
  }
  const csvCells = report
    .getByRole("row")
    .filter({ hasText: "test.csv" })
    .getByRole("cell");
  await expect(csvCells.nth(2)).toHaveText("0");
  await expect(csvCells.nth(3)).toHaveText("2");
  await expect(csvCells.nth(4)).toHaveText("69");
  await expect(csvCells.nth(5)).toHaveText("0");
  await expect(
    report.getByRole("cell", { name: "test.csv", exact: true }),
  ).toBeVisible();
  await report.getByRole("tab", { name: "Files & run details" }).click();
  await expect(report.getByText(/model: \/models\/epoch_36.pth/)).toBeVisible();
  const file = page.waitForEvent("download");
  await report
    .getByRole("button", {
      name: "Download inference_out_eval_results.txt",
      exact: true,
    })
    .click();
  expect((await file).suggestedFilename()).toBe(
    "inference_out_eval_results.txt",
  );
  const archive = page.waitForEvent("download");
  await report
    .getByRole("button", { name: "Download all results (.zip)" })
    .click();
  expect((await archive).suggestedFilename()).toBe(
    "review_20260928_120000.zip",
  );
  await page.route("**/api/v1/inference-report/gradcam-batch?**", (route) => {
    expect(route.request().method()).toBe("POST");
    const params = new URL(route.request().url()).searchParams;
    expect(params.get("source_csv")).toBe("test.csv");
    expect(params.get("outcome")).toBe("tp");
    expect(params.get("q")).toBe("missed");
    return route.fulfill({
      json: {
        input_path: "/inputs/selection.csv",
        total: 71,
        card_type: "mykadfront",
        threshold: 0.25,
        source_csv: "test.csv",
        outcome: "tp",
      },
    });
  });
  await report.getByRole("tab", { name: "Per-CSV results" }).click();
  await report
    .getByRole("button", { name: "View TP images for test.csv" })
    .click();
  const gallery = page.getByRole("dialog");
  await gallery.getByLabel("Search image filenames").fill("missed");
  await gallery
    .getByRole("button", { name: "Run Grad-CAM for all 71 matching images" })
    .click();
  await expect(
    page.getByRole("button", { name: "Generate 71 visualizations" }),
  ).toBeVisible();
  await expect(page.getByLabel("Server input path")).toHaveValue(
    "/inputs/selection.csv",
  );
});

test("saved results excludes CLI inference without submitting jobs", async ({
  page,
}) => {
  await mockFullReport(page);
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(r.url());
  });
  const run = {
    id: "legacy_output",
    name: "CLI results",
    kind: "inference",
    directory: fullReport.directory,
    status: "succeeded",
    modified: "2026-09-28",
    error: "",
  };
  await page.route("**/studio-api/v1/runs?kind=training", (route) =>
    route.fulfill({ json: { items: [run], roots: [], warnings: [] } }),
  );
  await page.route("**/studio-api/v1/runs/legacy_output", (route) =>
    route.fulfill({
      json: { run, artifacts: [], metrics: {}, history: [], warnings: [] },
    }),
  );
  await openPage(page, "Saved results");
  await expect(page.getByRole("button", { name: "CLI results" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("heading", { name: "No saved results found" }),
  ).toBeVisible();
  expect(writes).toEqual([]);
});

test("saved results excludes custom inference reports", async ({ page }) => {
  await mockFullReport(page);
  await page.route("**/studio-api/v1/runs?kind=training", (route) =>
    route.fulfill({ json: { items: [], roots: [], warnings: [] } }),
  );
  await page.route("**/api/v1/inference-report/saved", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "hub:custom",
            inference_id: "custom",
            name: "Custom folder report",
            kind: "inference",
            directory: "/mnt5/custom/reports/review_20260928",
            status: "succeeded",
            modified: "2026-09-28",
            error: "",
          },
        ],
        roots: [],
        warnings: [],
      },
    }),
  );
  await openPage(page, "Saved results");
  await expect(
    page.getByRole("button", { name: "Custom folder report" }),
  ).toHaveCount(0);
});

test("inference list describes inputs, checkpoints and available result counts", async ({
  page,
}) => {
  const request = {
    input_type: "directory",
    input_path: "/images/affin_tamper/",
    checkpoint_path: "/models/August/epoch_36.pth",
    card_type: "mykadfront",
    crop: true,
  };
  await page.route("**/api/v1/inference-runs?**", (route) =>
    route.fulfill({
      json: collection([
        {
          id: "inference_old",
          name: "Image folder inference",
          request,
          processed_samples: 120,
          total_samples: 120,
          failed_samples: 0,
          status: "succeeded",
        },
        {
          id: "inference_custom",
          name: "October review",
          request,
          processed_samples: 120,
          total_samples: 120,
          genuine_samples: 15,
          tampered_samples: 103,
          failed_samples: 2,
          status: "succeeded",
        },
      ]),
    }),
  );
  await openPage(page, "Inference");
  const old = page
    .getByRole("row")
    .filter({ hasText: "affin_tamper · epoch_36 · MyKad front" });
  await expect(old).toContainText(
    "Image folder · MyKad front · Cropping enabled",
  );
  await expect(old).toContainText("/images/affin_tamper/");
  await expect(old).toContainText("/models/August/epoch_36.pth");
  await expect(old).toContainText("120 processed / 120 total");
  await expect(old).toContainText("— genuine · — tampered");
  const custom = page.getByRole("row").filter({ hasText: "October review" });
  await expect(custom).toContainText("15 genuine · 103 tampered");
  await expect(custom).toContainText("2 failures");
});

test("saved training runs show dataset distribution and switch runs without stale counts", async ({
  page,
}) => {
  const runs = ["first", "legacy"].map((id) => ({
    id,
    name: `${id} training`,
    kind: id === "legacy" ? "training-legacy" : "training",
    status: "completed",
    directory: `/saved/${id}`,
    modified: "2026-10-08",
    error: "",
  }));
  await page.route("**/studio-api/v1/runs?kind=training", (route) =>
    route.fulfill({ json: { items: runs, roots: [], warnings: [] } }),
  );
  await page.route("**/studio-api/v1/runs/*", (route) =>
    route.fulfill({
      json: {
        run: runs.find((run) => route.request().url().endsWith(run.id)),
        history: [],
        artifacts: [],
        metrics: {},
        warnings: [],
      },
    }),
  );
  await page.route("**/studio-api/v1/runs/*/distribution", (route) =>
    route.fulfill({
      json: route.request().url().includes("/first/")
        ? {
            total: 10,
            unique_images: 10,
            cross_split_images: 0,
            duplicate_rows: 0,
            splits: [
              { split: "Train", samples: 8, genuine: 6, tamper: 2 },
              { split: "Validation", samples: 2, genuine: 1, tamper: 1 },
            ],
            counts: {
              fraud_type: [{ split: "Train", value: "genuine", samples: 6 }],
              camera: [{ split: "Train", value: "phone", samples: 8 }],
            },
            sources: [],
            warnings: [],
          }
        : {
            total: 0,
            unique_images: 0,
            cross_split_images: 0,
            duplicate_rows: 0,
            splits: [],
            counts: {},
            sources: [],
            warnings: [],
          },
    }),
  );
  await page.route("**/studio-api/v1/runs/*/epochs", (route) =>
    route.fulfill({ json: { items: [], warnings: [] } }),
  );
  await openPage(page, "Saved results");
  await page.getByRole("button", { name: /first training/ }).click();
  await page.getByRole("tab", { name: "Dataset distribution" }).click();
  await expect(
    page.getByText("10 dataset rows", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Distribution field").selectOption("camera");
  await expect(
    page.getByRole("cell", { name: "phone", exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Results", exact: true }).click();
  await expect(page.getByText("No result files yet")).toBeVisible();
  await page.getByRole("button", { name: /legacy training/ }).click();
  await page.getByRole("tab", { name: "Dataset distribution" }).click();
  await expect(
    page.getByText("Exact split manifests are unavailable"),
  ).toBeVisible();
  await expect(page.getByText("10 dataset rows", { exact: true })).toHaveCount(
    0,
  );
});

for (const [pageName, resource] of [
  ["Training", "training"],
  ["Inference", "inference"],
]) {
  test(`${pageName} run deletion uses its job and preserves rows on cancellation or failure`, async ({
    page,
  }) => {
    let deleted = false;
    let attempts = 0;
    const finished = {
      id: `${resource}_finished`,
      name: "Finished experiment",
      job_id: "job_finished",
      status: "succeeded",
      created_at: "2026-10-08T00:00:00Z",
    };
    const active = {
      ...finished,
      id: `${resource}_active`,
      name: "Active experiment",
      job_id: "job_active",
      status: "running",
    };
    const imported = {
      ...finished,
      id: `${resource}_imported`,
      name: "Imported experiment",
      job_id: null,
    };
    await page.route(`**/api/v1/${resource}-runs?*`, (route) =>
      route.fulfill({
        json: collection(
          deleted ? [active, imported] : [finished, active, imported],
        ),
      }),
    );
    await page.route("**/api/v1/jobs/job_finished", async (route) => {
      expect(route.request().method()).toBe("DELETE");
      attempts++;
      if (attempts === 1)
        return route.fulfill({
          status: 409,
          json: { detail: "Job outputs are still referenced by a model" },
        });
      deleted = true;
      await route.fulfill({ status: 204 });
    });
    await openPage(page, pageName);
    await expect(
      page.getByRole("button", {
        name: "Delete run Active experiment",
        exact: true,
      }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", {
        name: "Delete run Imported experiment",
        exact: true,
      }),
    ).toBeDisabled();
    const button = page.getByRole("button", {
      name: "Delete run Finished experiment",
      exact: true,
    });
    page.once("dialog", async (dialog) => {
      expect(dialog.message()).toContain("checkpoints, and logs");
      await dialog.dismiss();
    });
    await button.click();
    expect(attempts).toBe(0);
    page.once("dialog", (dialog) => dialog.accept());
    await button.click();
    await expect(page.getByRole("alert")).toContainText("still referenced");
    await expect(button).toBeEnabled();
    page.once("dialog", (dialog) => dialog.accept());
    await button.click();
    await expect(button).toHaveCount(0);
    expect(attempts).toBe(2);
    await expect(
      page.getByRole("button", {
        name: "Delete run Active experiment",
        exact: true,
      }),
    ).toBeVisible();
  });
}

test("saved results epoch tab switches checkpoints and splits without changing the results view", async ({
  page,
}) => {
  const run = {
    id: "epoch_run",
    name: "Epoch navigation run",
    kind: "training",
    status: "completed",
    directory: "/saved/epochs",
    modified: "2026-10-08",
    error: "",
  };
  await page.route("**/studio-api/v1/runs?kind=training", (route) =>
    route.fulfill({ json: { items: [run], roots: [], warnings: [] } }),
  );
  await page.route("**/studio-api/v1/runs/epoch_run", (route) =>
    route.fulfill({
      json: { run, artifacts: [], history: [], metrics: {}, warnings: [] },
    }),
  );
  const prediction = (id: string, split: string) => ({
    id,
    split,
    kind: "predictions",
    derived: false,
    label: id,
    filename: `${split}/predictions/epoch_1.csv.gz`,
  });
  await page.route("**/studio-api/v1/runs/epoch_run/performance?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const tuned =
      query.get("mykadfront") === "0.75" && query.get("mykadback") === "0.3";
    const isTest =
      new URL(route.request().url()).searchParams.get("artifact") ===
      "test-predictions";
    return route.fulfill({
      json: {
        overall: tuned ? { far: 0.12, fn: 12 } : {},
        warnings: [],
        datasets: [
          {
            csv: isTest ? "test-source.csv" : "validation-source.csv",
            fn: tuned ? 12 : 4,
            num_samples: 100,
            far: tuned ? 0.12 : isTest ? 0.04 : 0.01,
          },
        ],
        cards: [
          {
            card_type: isTest ? "mykadback" : "mykadfront",
            num_samples: 100,
            frr: 0.02,
            far: tuned ? 0.12 : isTest ? 0.04 : 0.01,
            tp: 49,
            tn: 49,
            fp: 1,
            fn: 1,
          },
        ],
      },
    });
  });
  await page.route("**/studio-api/v1/runs/epoch_run/image?*", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=",
        "base64",
      ),
    }),
  );
  await page.route("**/studio-api/v1/runs/epoch_run/table?*", (route) => {
    const isTest =
      new URL(route.request().url()).searchParams.get("artifact") ===
      "test-predictions";
    return route.fulfill({
      json: {
        items: [
          {
            _row_index: 0,
            confusion_cell: "fn",
            image_path: isTest ? "/test-image.jpg" : "/validation-image.jpg",
            source_csv: isTest ? "test-source.csv" : "validation-source.csv",
          },
        ],
        columns: ["image_path", "source_csv"],
        total: 1,
        unfiltered: 1,
        offset: 0,
        limit: 50,
      },
    });
  });
  const entry = {
    checkpoint: "epoch_1",
    epoch: 1,
    split: "validation",
    metrics: { far: 0.01, frr: 0.02, far_constraint_met: "False" },
    metric_source: "Validation summary",
    history: [{ epoch: 1, val_loss: 0.125 }],
    datasets: [],
    predictions: [prediction("val-predictions", "validation")],
  };
  await page.route("**/studio-api/v1/runs/epoch_run/epochs", (route) =>
    route.fulfill({
      json: {
        items: [
          entry,
          {
            ...entry,
            checkpoint: "epoch_2",
            epoch: 2,
            metrics: { far: 0.03 },
            history: [],
            predictions: [],
          },
          {
            ...entry,
            split: "test",
            predictions: [prediction("test-predictions", "test")],
            metrics: { far: 0.04 },
            datasets: [{ csv: "external.csv", far: 0.04 }],
          },
        ],
        warnings: [],
      },
    }),
  );
  await openPage(page, "Saved results");
  await page.getByRole("button", { name: /Epoch navigation run/ }).click();
  await expect(page.getByRole("tab")).toHaveText([
    "Overview",
    "Results",
    "Dataset distribution",
    "Epoch details",
    "Best epochs per CSV",
    "Score distributions",
  ]);
  await page.getByRole("tab", { name: "Results", exact: true }).focus();
  await page.keyboard.press("End");
  await expect(
    page.getByRole("tab", { name: "Score distributions" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("tab", { name: "Best epochs per CSV" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Epoch details" })).toBeFocused();
  await expect(page.locator(".epoch-metric-grid")).toContainText("1.00%");
  const farHelp = page.getByRole("button", { name: "About FAR", exact: true });
  await farHelp.focus();
  await expect(page.getByRole("tooltip")).toContainText("FAR = FN / (TP + FN)");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await farHelp.click();
  await expect(page.getByRole("tooltip")).toContainText("Lower is better");
  await page.getByLabel("Epoch checkpoint").focus();
  await page.getByLabel("Epoch checkpoint").hover();
  await expect(page.getByRole("tooltip")).toHaveCount(0);

  await expect(
    page.getByText("Production FAR constraint: not met"),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Validation record for this epoch" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Test datasets for this epoch" }),
  ).toHaveCount(0);
  const cardTable = page
    .locator("section")
    .filter({
      has: page.getByRole("heading", {
        name: "Performance by card type",
        exact: true,
      }),
    })
    .last()
    .getByRole("table");
  await expect(cardTable.getByRole("columnheader").first()).toHaveText(
    "card type",
  );
  await expect(cardTable.getByRole("columnheader")).toHaveText([
    "card type",
    "num samples",
    "frr",
    "far",
    "tp",
    "tn",
    "fp",
    "fn",
    "accuracy",
    "precision",
    "recall",
    "f1 score",
    "f2 score",
    "auc roc",
    "evaluated",
    "excluded",
    "threshold",
  ]);
  await expect(
    cardTable.getByRole("row").filter({ hasText: "mykadfront" }),
  ).toContainText("1.00%");
  const csvSection = page.getByRole("region", {
    name: "Per-CSV metrics and predictions",
  });
  await expect(
    csvSection.getByRole("button", {
      name: "validation-source.csv",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    csvSection.getByRole("heading", { name: "Per-CSV metrics for this epoch" }),
  ).toBeVisible();
  await csvSection
    .getByRole("button", { name: "validation-source.csv", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "CSV image viewer" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: "Predictions for this epoch",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Per-CSV metrics displayed")).toHaveValue(
    "Confusion matrix",
  );
  const clicked = page.waitForRequest(
    (request) =>
      request.url().includes("/table?") &&
      new URL(request.url()).searchParams.get("confusion") === "fn",
  );
  await page
    .getByRole("button", { name: "View FN images for validation-source.csv" })
    .click();
  expect(new URL((await clicked).url()).searchParams.get("source_csv")).toBe(
    "validation-source.csv",
  );
  await expect(page.getByLabel("Image outcome")).toHaveValue("fn");
  await page.getByLabel("mykadfront threshold").fill("0.75");
  await page.getByLabel("mykadback threshold").fill("0.3");
  await page.getByRole("button", { name: "Apply thresholds" }).click();
  await expect(page.locator(".epoch-metric-grid")).toContainText("12.00%");
  await expect(cardTable).toContainText("12.00%");
  const tunedFn = csvSection.getByRole("button", {
    name: "View FN images for validation-source.csv",
  });
  await expect(tunedFn).toHaveText("12");
  const tunedImages = page.waitForRequest((req) => {
    const url = new URL(req.url());
    return (
      url.pathname.endsWith("/table") &&
      url.searchParams.get("confusion") === "fn" &&
      url.searchParams.get("mykadfront") === "0.75" &&
      url.searchParams.get("mykadback") === "0.3"
    );
  });
  await tunedFn.click();
  await tunedImages;
  await page.getByRole("button", { name: "Restore saved thresholds" }).click();
  await expect(page.locator(".epoch-metric-grid")).toContainText("1.00%");
  await page.getByLabel("Epoch checkpoint").selectOption("epoch_2");
  await expect(
    page.getByRole("region", { name: "CSV image viewer" }),
  ).toHaveCount(0);
  await expect(
    csvSection.getByText("No per-CSV metrics saved for this epoch"),
  ).toBeVisible();
  await expect(
    csvSection.getByText("/validation-image.jpg", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("No saved predictions for card-type metrics", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "mykadfront", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".epoch-metric-grid")).toContainText("3.00%");

  await page.getByLabel("Evaluation split").selectOption("test");
  await expect(page.getByLabel("Epoch checkpoint")).toHaveValue("epoch_1");
  await expect(
    page.getByRole("row").filter({ hasText: "mykadback" }),
  ).toContainText("4.00%");
  await expect(page.locator(".epoch-metric-grid")).toContainText("4.00%");
  await expect(
    page.getByRole("heading", { name: "Test datasets for this epoch" }),
  ).toHaveCount(0);
  await expect(
    csvSection.getByRole("button", { name: "test-source.csv", exact: true }),
  ).toBeVisible();
  await expect(
    csvSection.getByText("/validation-image.jpg", { exact: true }),
  ).toHaveCount(0);
  await page.getByRole("tab", { name: "Results", exact: true }).click();
  await expect(page.getByText("No result files yet")).toBeVisible();
  await expect(page.getByLabel("Epoch checkpoint")).toHaveCount(0);
});

test("saved result checkpoint selects metrics and epoch opens matching details", async ({
  page,
}) => {
  const run = {
    id: "linked_run",
    name: "Linked epochs",
    kind: "training",
    status: "completed",
    directory: "/saved/linked",
    modified: "2026-10-09",
    error: "",
  };
  const artifacts = ["validation", "test"].map((split) => ({
    id: split,
    split,
    kind: "metrics",
    label: "Checkpoint summary",
    filename: `${split}/summary.csv`,
    derived: false,
  }));
  const rows = [
    { checkpoint: "best_f1", epoch: 46, far: 0.0046 },
    { checkpoint: "epoch_29", epoch: 29, far: 0.0088 },
  ];
  artifacts.push({
    id: "test-board",
    split: "test",
    kind: "metrics",
    label: "Leaderboard by FAR",
    filename: "eval_results/leaderboard_by_far.csv",
    derived: false,
  });
  const requests: URLSearchParams[] = [];
  await page.route(
    "**/studio-api/v1/runs/linked_run/leaderboard?*",
    (route) => {
      requests.push(new URL(route.request().url()).searchParams);
      return route.fulfill({
        json: {
          items: [{ checkpoint: "epoch_29", epoch: 29, far: 0, rank: 1 }],
          warnings: [],
        },
      });
    },
  );
  await page.route("**/studio-api/v1/runs?kind=training", (route) =>
    route.fulfill({ json: { items: [run], roots: [], warnings: [] } }),
  );
  await page.route("**/studio-api/v1/runs/linked_run", (route) =>
    route.fulfill({
      json: { run, artifacts, history: [], metrics: {}, warnings: [] },
    }),
  );
  await page.route("**/studio-api/v1/runs/linked_run/table?*", (route) =>
    route.fulfill({
      json: {
        items: rows,
        columns: ["checkpoint", "epoch", "far"],
        total: 2,
        unfiltered: 2,
        offset: 0,
        limit: 50,
      },
    }),
  );
  await page.route("**/studio-api/v1/runs/linked_run/epochs", (route) =>
    route.fulfill({
      json: {
        items: ["validation", "test"].flatMap((split) =>
          rows.map((row) => ({
            checkpoint: row.checkpoint,
            epoch: row.epoch,
            split,
            metrics: row,
            history: [],
            datasets: [],
            predictions: [],
          })),
        ),
        warnings: [],
      },
    }),
  );
  await openPage(page, "Saved results");
  await page.getByRole("button", { name: /Linked epochs/ }).click();
  await page.getByRole("button", { name: "epoch_29", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Results", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByText("Metrics for epoch_29.", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "29", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Epoch details" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Epoch checkpoint")).toHaveValue("epoch_29");
  await expect(
    page.getByRole("combobox", { name: "Evaluation split", exact: true }),
  ).toHaveValue("validation");
  await page.getByRole("tab", { name: "Results", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Result split", exact: true })
    .selectOption("test");
  await page.getByRole("button", { name: "46", exact: true }).click();
  await expect(page.getByLabel("Epoch checkpoint")).toHaveValue("best_f1");
  await expect(
    page.getByRole("combobox", { name: "Evaluation split", exact: true }),
  ).toHaveValue("test");
  await page.getByRole("tab", { name: "Results", exact: true }).click();
  await page.getByLabel("Saved artifact").selectOption("test-board");
  await page.getByLabel("mykadback threshold").fill("0");
  expect(requests).toHaveLength(0);
  await page.getByRole("button", { name: "Apply thresholds" }).click();
  await expect(
    page.getByText("Metrics for epoch_29.", { exact: false }),
  ).toBeVisible();
  expect(requests[0].get("artifact")).toBe("test-board");
  expect(requests[0].get("mykadback")).toBe("0");
  expect(requests[0].has("mykadfront")).toBe(false);
  await expect(
    page.getByRole("button", { name: "best_f1", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Restore saved thresholds" }).click();
  await expect(
    page.getByRole("button", { name: "best_f1", exact: true }),
  ).toBeVisible();
});

test("job name can be renamed by double-click and persists after refresh", async ({
  page,
}) => {
  let name = "Original experiment";
  let updates = 0;
  const job = () => ({
    id: "job_rename",
    name,
    kind: "inference",
    status: "succeeded",
    progress: 1,
    device: "cpu",
  });
  await page.route("**/api/v1/jobs?*", (route) =>
    route.fulfill({ json: collection([job()]) }),
  );
  await page.route("**/api/v1/jobs/job_rename", async (route) => {
    if (route.request().method() === "PATCH") {
      name = route.request().postDataJSON().name;
      updates++;
    }
    await route.fulfill({ json: job() });
  });
  await openPage(page, "Job monitor");
  await page.getByRole("button", { name, exact: true }).dblclick();
  await page.getByLabel("Experiment name").fill("Renamed experiment");
  await page.getByLabel("Experiment name").press("Enter");
  await expect(
    page.getByRole("button", { name: "Renamed experiment", exact: true }),
  ).toBeVisible();
  await openPage(page, "Job monitor");
  await page
    .getByRole("button", { name: "Renamed experiment", exact: true })
    .dblclick();
  await page.getByLabel("Experiment name").fill("Discard this");
  await page.getByLabel("Experiment name").press("Escape");
  await expect(
    page.getByRole("button", { name: "Renamed experiment", exact: true }),
  ).toBeVisible();
  expect(updates).toBe(1);
});

test("registered checkpoint links existing jobs and opens or unlinks them", async ({
  page,
}) => {
  const job = {
    id: "job_linked",
    name: "Saved experiment",
    kind: "inference",
    status: "succeeded",
    resource_id: "inference_saved",
    progress: 1,
    device: "cpu",
  };
  let linked = false;
  await page.route("**/api/v1/models/model_one/jobs", (route) =>
    route.fulfill({ json: { items: linked ? [job] : [] } }),
  );
  await page.route(
    "**/api/v1/models/model_one/jobs/job_linked",
    async (route) => {
      expect(["POST", "DELETE"]).toContain(route.request().method());
      linked = route.request().method() === "POST";
      await route.fulfill({
        status: linked ? 200 : 204,
        ...(linked ? { json: model } : {}),
      });
    },
  );
  await page.route("**/api/v1/jobs?*", (route) =>
    route.fulfill({ json: collection([job]) }),
  );
  await page.route("**/api/v1/jobs/job_linked", (route) =>
    route.fulfill({ json: job }),
  );
  await openPage(page, "Models");
  const links = page.getByRole("region", {
    name: "Linked jobs for Baseline model",
  });
  await links.getByRole("button", { name: "Add jobs", exact: true }).click();
  await links
    .getByRole("combobox", { name: "Choose a job to link" })
    .selectOption("job_linked");
  await links.getByRole("button", { name: "Add", exact: true }).click();
  await expect(
    links.getByRole("button", { name: "Saved experiment", exact: true }),
  ).toBeVisible();
  await expect(
    links.getByRole("button", { name: "Link Saved experiment", exact: true }),
  ).toHaveCount(0);
  await openPage(page, "Models");
  await links
    .getByRole("button", { name: "Saved experiment", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "All jobs" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Saved experiment", exact: true }),
  ).toBeVisible();
  await page
    .locator("nav")
    .getByRole("button", { name: "Models", exact: true })
    .click();
  await links
    .getByRole("button", { name: "Unlink Saved experiment", exact: true })
    .click();
  await expect(links.getByText("No linked jobs")).toBeVisible();
  expect(linked).toBe(false);
});

for (const kind of ["training"] as const) {
  test(`saved ${kind} card deletes its associated job after confirmation`, async ({
    page,
  }) => {
    const run = {
      id: "saved_delete",
      name: "Delete example",
      kind,
      directory: "/saved/delete-example",
      status: "completed",
      modified: "2026-10-09",
      error: "",
    };
    const resource = {
      id: `${kind}_delete`,
      job_id: "job_delete",
      artifact_dir: run.directory,
    };
    let deleted = false;
    await page.route("**/studio-api/v1/runs?kind=training", (route) =>
      route.fulfill({
        json: { items: deleted ? [] : [run], roots: [], warnings: [] },
      }),
    );
    await page.route("**/studio-api/v1/runs/saved_delete", (route) =>
      route.fulfill({
        json: { run, artifacts: [], history: [], metrics: {}, warnings: [] },
      }),
    );
    await page.route("**/api/v1/inference-report/saved", (route) =>
      route.fulfill({ json: { items: [], roots: [], warnings: [] } }),
    );
    await page.route("**/api/v1/inference-report?*", (route) =>
      route.fulfill({ json: fullReport }),
    );
    await page.route(`**/api/v1/${kind}-runs/${kind}_delete`, (route) =>
      route.fulfill({ json: resource }),
    );
    await page.route("**/api/v1/training-runs?*", (route) =>
      route.fulfill({ json: collection([resource]) }),
    );
    await page.route("**/api/v1/jobs/job_delete", async (route) => {
      if (route.request().method() === "DELETE") {
        deleted = true;
        await route.fulfill({ status: 204 });
      } else
        await route.fulfill({
          json: { id: "job_delete", status: "succeeded" },
        });
    });
    await openPage(page, "Saved results");
    await page.getByRole("button", { name: /Delete example/ }).click();
    const button = page.getByRole("button", {
      name: "Delete run Delete example",
      exact: true,
    });
    await expect(button).toBeEnabled();
    page.once("dialog", (dialog) => dialog.dismiss());
    await button.click();
    expect(deleted).toBe(false);
    page.once("dialog", (dialog) => {
      expect(dialog.message()).toContain("generated results");
      return dialog.accept();
    });
    await button.click();
    await expect(
      page.getByRole("heading", { name: "Select a saved run" }),
    ).toBeVisible();
    expect(deleted).toBe(true);
    await expect(
      page.getByRole("button", { name: /Delete example/ }),
    ).toHaveCount(0);
  });
}

test("saved comparison opens matrix, regression images, notes and persists on reload", async ({
  page,
}) => {
  const values = {
    tp: 8,
    tn: 8,
    fp: 1,
    fn: 1,
    num_samples: 18,
    far: 0.1,
    frr: 0.1,
  };
  const rows = ["base", "candidate", "candidate2"].map((id) => ({
    evaluation_id: id,
    name: id,
    expected_samples: 20,
    valid_samples: 18,
    failed_samples: 2,
    excluded_from_comparison: 2,
    metrics: values,
    original_metrics: values,
    deltas: { frr: 0 },
  }));
  const detail = {
    id: "comparison_saved",
    name: "Production review",
    updated_at: "v1",
    purpose: "exploratory",
    status: "succeeded",
    result: {
      comparable: true,
      common_samples: 18,
      metric: "frr",
      rows,
      ranking: [],
      sources: [],
      warnings: ["Path-based identity"],
      changes: [
        {
          source_id: "candidate",
          regression: 1,
          improvement: 2,
          both_wrong: 0,
          both_correct: 15,
          failure: 2,
          excluded: 0,
        },
      ],
    },
  };
  await page.route("**/api/v1/comparisons?**", (route) =>
    route.fulfill({ json: collection([detail]) }),
  );
  await page.route("**/api/v1/comparisons/comparison_saved", async (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      expect(body.expected_updated_at).toBe("v1");
      detail.name = body.name;
    }
    await route.fulfill({ json: detail });
  });
  await page.route(
    "**/api/v1/comparisons/comparison_saved/dataset-matrix?**",
    (route) =>
      route.fulfill({
        json: collection([
          {
            source_csv: "/data/april.csv",
            card_type: "mykadfront",
            models: rows.map((row) => ({
              source_id: row.evaluation_id,
              metrics: values,
              expected_samples: 20,
              failed_samples: 2,
              excluded_samples: 2,
              deltas: { far: 0, frr: 0 },
            })),
          },
        ]),
      }),
  );
  const sample = {
    sample_id: "sample1",
    candidate_id: "candidate",
    source_csv: "/data/april.csv",
    ground_truth: "genuine",
    category: "regression",
    baseline: {
      image_path: "/data/card.png",
      prediction: "genuine",
      score: 0.1,
      threshold: 0.5,
    },
    candidate: {
      image_path: "/data/card.png",
      prediction: "tamper",
      score: 0.8,
      threshold: 0.5,
    },
  };
  await page.route(
    "**/api/v1/comparisons/comparison_saved/prediction-matrix?**",
    (route) => {
      const params = new URL(route.request().url()).searchParams;
      expect(params.get("source_csv")).toBe("/data/april.csv");
      return route.fulfill({
        json: collection([
          {
            ...sample,
            predictions: {
              base: {
                ...sample.baseline,
                image_candidate_id: "candidate",
                side: "baseline",
              },
              candidate: {
                ...sample.candidate,
                image_candidate_id: "candidate",
                side: "candidate",
                change: "regression",
              },
              candidate2: {
                ...sample.baseline,
                image_candidate_id: "candidate2",
                side: "candidate",
                change: "both_correct",
              },
            },
          },
        ]),
      });
    },
  );
  await page.route("**/api/v1/comparisons/comparison_saved/image?**", (route) =>
    route.fulfill({ status: 404, json: { detail: "Missing original" } }),
  );
  await openPage(page, "Comparison");
  await page
    .getByRole("button", { name: "Production review", exact: true })
    .click();
  await page
    .getByRole("tab", { name: "Dataset comparison", exact: true })
    .click();
  await expect(page.getByText("april.csv", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "View predictions", exact: true })
    .click();
  await expect(
    page.getByRole("tab", { name: "Side-by-side predictions", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "card.png", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Side-by-side predictions" }),
  ).toBeVisible();
  await expect(
    page.getByText("Original image unavailable.", { exact: false }),
  ).toHaveCount(3);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("tab", { name: "Evidence", exact: true }).click();
  await page.getByRole("button", { name: "Edit name and notes" }).click();
  await page.getByLabel("Saved comparison name").fill("Reviewed production");
  await page.getByRole("button", { name: "Save review", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Reviewed production", exact: true }),
  ).toBeVisible();
  await page.reload();
  await page
    .locator("nav")
    .getByRole("button", { name: "Comparison", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Reviewed production", exact: true })
    .click();
  await expect(page.getByText("Compared on 18 common samples.")).toBeVisible();
});

test("test comparison setup excludes validation checkpoint predictions", async ({
  page,
}) => {
  await page.route("**/api/v1/comparison-sources?**", (route) =>
    route.fulfill({
      json: collection([
        {
          id: "training:run:test:epoch_1.csv",
          name: "Epoch 1 test",
          model_name: "Checkpoint one",
          kind: "training",
          split: "test",
        },
        {
          id: "training:run:test:epoch_2.csv",
          name: "Epoch 2 test",
          model_name: "Checkpoint two",
          kind: "training",
          split: "test",
        },
        {
          id: "training:run:validation:epoch_1.csv",
          name: "Epoch 1 validation",
          model_name: "Checkpoint one",
          kind: "training",
          split: "validation",
        },
      ]),
    }),
  );
  await openPage(page, "Comparison");
  await page
    .getByRole("button", { name: "New comparison", exact: true })
    .click();
  await page.getByLabel("Purpose").selectOption("test");
  await expect(
    page.getByLabel("Baseline evidence").locator("option"),
  ).toHaveCount(3);
  await expect(
    page.getByLabel("Baseline evidence").locator("option"),
  ).not.toContainText(["Epoch 1 validation"]);
  await page
    .getByLabel("Baseline evidence")
    .selectOption("training:run:test:epoch_1.csv");
  await page
    .getByLabel("Add candidate")
    .selectOption("training:run:test:epoch_2.csv");
  await page.getByLabel("Purpose").selectOption("validation");
  await expect(page.getByLabel("Baseline evidence")).toHaveValue("");
  await expect(
    page.getByLabel("Baseline evidence").locator("option"),
  ).toHaveCount(2);
  await expect(
    page.getByRole("button", { name: "Check evidence", exact: true }),
  ).toBeDisabled();
});

test("saved epoch details register only the selected available checkpoint", async ({
  page,
}) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") writes.push(request.url());
  });
  const run = {
    id: "registry_run",
    name: "Registry training",
    kind: "training",
    status: "completed",
    directory: "/saved/registry",
    modified: "2026-10-30",
    error: "",
  };
  const newModel = {
    name: "Registry training · best_f1.pth",
    checkpoint_path: "/saved/registry/best_f1.pth",
    config_path: "/saved/registry/config.yaml",
  };
  const cutoffs = {
    mykadfront: 0,
    mykadback: 0.2,
    mykadfront_2026: 0.7,
    mykadback_2026: 1,
  };
  const registry = [
    {
      ...model,
      result_thresholds: cutoffs,
      checkpoint_path: "/saved/registry/epoch_61.pth",
    },
  ];
  await page.route("**/api/v1/models", (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual(newModel);
    const added = { id: "new_model", ...newModel };
    registry.push(added);
    return route.fulfill({ status: 201, json: added });
  });
  await page.route("**/api/v1/models?*", (route) =>
    route.fulfill({
      json: collection(registry),
    }),
  );
  await page.route("**/studio-api/v1/checkpoints", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            ...newModel,
            id: "other",
            run_id: "other_run",
            run_name: "Other run",
            name: "best_f1.pth",
            checkpoint_path: "/other/best_f1.pth",
          },
          {
            ...newModel,
            id: "best",
            run_id: run.id,
            run_name: run.name,
            name: "best_f1.pth",
          },
          {
            id: "checkpoint_61",
            run_name: run.name,
            run_id: run.id,
            name: "epoch_61.pth",
            checkpoint_path: "/saved/registry/epoch_61.pth",
          },
        ],
      },
    }),
  );
  await page.route("**/studio-api/v1/runs?kind=training", (route) =>
    route.fulfill({ json: { items: [run], roots: [], warnings: [] } }),
  );
  await page.route("**/studio-api/v1/runs/registry_run", (route) =>
    route.fulfill({
      json: { run, artifacts: [], history: [], metrics: {}, warnings: [] },
    }),
  );
  await page.route("**/studio-api/v1/runs/registry_run/epochs", (route) =>
    route.fulfill({
      json: {
        items: [1, 40, 61].map((epoch) => ({
          checkpoint: epoch === 40 ? "best_f1" : `epoch_${epoch}`,
          epoch,
          split: "validation",
          metrics: {},
          history: [],
          datasets: [],
          predictions:
            epoch === 61 ? [{ id: "pred_61", filename: "epoch_61.csv" }] : [],
        })),
        warnings: [],
      },
    }),
  );
  await page.route(
    "**/studio-api/v1/runs/registry_run/performance?**",
    (route) =>
      route.fulfill({
        json: { overall: {}, cards: [], datasets: [], warnings: [] },
      }),
  );
  await openPage(page, "Models");
  const registryTable = page.getByRole("table").filter({
    has: page.getByRole("columnheader", { name: "Checkpoint", exact: true }),
  });
  await expect(registryTable.getByRole("columnheader")).toHaveText([
    "Model",
    /Linked jobs/,
    "Checkpoint",
    "Thresholds",
    "Remark",
    "Saved",
    "Actions",
  ]);
  const row = registryTable.getByRole("row").filter({
    has: page.getByRole("button", { name: model.name, exact: true }),
  });
  for (const [card, cutoff] of Object.entries(cutoffs))
    await expect(row).toContainText(card + " · " + cutoff);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    }),
  );
  await row
    .getByRole("button", { name: "Copy checkpoint path for " + model.name })
    .click();
  const copied = await page.evaluate(async () => {
    Reflect.deleteProperty(navigator, "clipboard");
    return navigator.clipboard.readText();
  });
  expect(copied).toBe("/saved/registry/epoch_61.pth");
  const performance = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return (
      url.pathname.endsWith("/registry_run/performance") &&
      Object.entries(cutoffs).every(
        ([card, value]) => url.searchParams.get(card) === String(value),
      )
    );
  });
  await page.getByRole("button", { name: model.name, exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Epoch details" }),
  ).toHaveAttribute("aria-selected", "true");
  await performance;
  for (const [card, value] of Object.entries(cutoffs))
    await expect(
      page.getByLabel(card + " threshold", { exact: true }),
    ).toHaveValue(String(value));
  await expect(page.getByLabel("Epoch checkpoint")).toHaveValue("epoch_61");
  await expect(
    page.getByRole("button", { name: "Already in Models" }),
  ).toBeDisabled();
  await page.getByLabel("Epoch checkpoint").selectOption("epoch_1");
  const add = page.getByRole("button", { name: "Add to Models" });
  await expect(add).toBeDisabled();
  await page.getByLabel("Epoch checkpoint").selectOption("best_f1");
  expect(writes).toEqual([]);
  await add.click();
  await expect(
    page.getByRole("button", { name: newModel.name, exact: true }),
  ).toBeVisible();
  expect(writes.map((url) => new URL(url).pathname)).toEqual([
    "/api/v1/models",
  ]);
});

test("registered model reports when its saved checkpoint is unavailable", async ({
  page,
}) => {
  await openPage(page, "Models");
  await page.getByRole("button", { name: model.name, exact: true }).click();
  await expect(
    page.getByText("No saved training results were found for this checkpoint."),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Registered checkpoints" }),
  ).toBeVisible();
});

test("saved training without a job deletes its folder after confirmation", async ({
  page,
}) => {
  const run = {
    id: "unlinked",
    name: `Unlinked training ${"long_run_name_".repeat(30)}`,
    kind: "training",
    directory: "/saved/unlinked",
    status: "completed",
    modified: "2026-10-09",
    error: "",
  };
  let deleted = false;
  await page.route("**/studio-api/v1/runs?kind=training", (route) =>
    route.fulfill({
      json: { items: deleted ? [] : [run], roots: [], warnings: [] },
    }),
  );
  await page.route("**/studio-api/v1/runs/unlinked", (route) => {
    if (route.request().method() === "DELETE") {
      deleted = true;
      return route.fulfill({ json: { deleted: run.id } });
    }
    return route.fulfill({
      json: { run, artifacts: [], history: [], metrics: {}, warnings: [] },
    });
  });
  await page.route("**/api/v1/training-runs?*", (route) =>
    route.fulfill({ json: collection([]) }),
  );
  await openPage(page, "Saved results");
  await page.getByRole("button", { name: /Unlinked training/ }).click();
  const button = page.getByRole("button", {
    name: `Delete run ${run.name}`,
  });
  await expect(button).toBeEnabled();
  for (const width of [1440, 1100, 390]) {
    await page.setViewportSize({ width, height: 1050 });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport();
    const header = page.locator(".saved-results-detail > .card > .card-head");
    const headerBounds = await header.boundingBox();
    const buttonBounds = await button.boundingBox();
    expect(headerBounds).not.toBeNull();
    expect(buttonBounds).not.toBeNull();
    expect(buttonBounds!.x + buttonBounds!.width).toBeLessThanOrEqual(width);
    expect(buttonBounds!.x).toBeGreaterThanOrEqual(headerBounds!.x);
    expect(buttonBounds!.x + buttonBounds!.width).toBeLessThanOrEqual(
      headerBounds!.x + headerBounds!.width,
    );
  }
  page.once("dialog", (dialog) => dialog.dismiss());
  await button.click();
  expect(deleted).toBe(false);
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toContain(run.directory);
    return dialog.accept();
  });
  await button.click();
  await expect(
    page.getByRole("heading", { name: "Select a saved run" }),
  ).toBeVisible();
  expect(deleted).toBe(true);
});

test("job monitor filters type across pages and combines it with status", async ({
  page,
}) => {
  const jobs = [
    ...Array.from({ length: 100 }, (_, i) => ({
      id: `training_${i}`,
      name: `Training ${i}`,
      kind: "training",
      status: "succeeded",
    })),
    {
      id: "gradcam_old",
      name: "Older Grad-CAM",
      kind: "gradcam",
      status: "succeeded",
    },
    {
      id: "gradcam_running",
      name: "Running Grad-CAM",
      kind: "gradcam",
      status: "running",
    },
    {
      id: "evaluation_old",
      name: "Older evaluation",
      kind: "evaluation",
      status: "succeeded",
    },
  ];
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") writes.push(request.url());
  });
  await page.route("**/api/v1/jobs?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const filtered = jobs.filter(
      (job) => !query.get("status") || job.status === query.get("status"),
    );
    const offset = Number(query.get("offset") || 0);
    return route.fulfill({
      json: {
        items: filtered.slice(offset, offset + 100),
        total: filtered.length,
        limit: 100,
        offset,
      },
    });
  });
  await openPage(page, "Job monitor");
  await page.getByLabel("Filter jobs by type").selectOption("gradcam");
  await expect(
    page.getByRole("button", { name: "Older Grad-CAM", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Running Grad-CAM", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Training 0", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Filter jobs by status").selectOption("running");
  await expect(
    page.getByRole("button", { name: "Running Grad-CAM", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Older Grad-CAM", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Filter jobs by type").selectOption("evaluation");
  await expect(
    page.getByText("No jobs match these filters. Try another type or status."),
  ).toBeVisible();
  await page.getByLabel("Filter jobs by status").selectOption("");
  await expect(
    page.getByRole("button", { name: "Older evaluation", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Filter jobs by type").selectOption("");
  await expect(
    page.getByRole("button", { name: "Training 0", exact: true }),
  ).toBeVisible();
  expect(writes).toEqual([]);
});

test("model editing opens visibly above a long registry and saves changes", async ({
  page,
}) => {
  const models = Array.from({ length: 40 }, (_, index) => ({
    id: `model_${index}`,
    name: `Checkpoint ${index}`,
    remark: "Original remark",
  }));
  await page.route("**/api/v1/models?*", (route) =>
    route.fulfill({ json: collection(models) }),
  );
  await page.route("**/api/v1/models/model_0", async (route) => {
    expect(route.request().method()).toBe("PATCH");
    expect(route.request().postDataJSON()).toEqual({
      name: "Updated checkpoint",
      remark: "Updated remark",
      result_thresholds: { mykadback_2026: 0 },
    });
    models[0] = { ...models[0], ...route.request().postDataJSON() };
    await route.fulfill({ json: models[0] });
  });
  await openPage(page, "Models");
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Edit registered model" });
  await expect(dialog).toBeInViewport();
  await expect(dialog.getByLabel("Model name", { exact: true })).toHaveValue(
    "Checkpoint 0",
  );
  await dialog
    .getByLabel("Model name", { exact: true })
    .fill("Updated checkpoint");
  await dialog.getByLabel("mykadback_2026 threshold").fill("0");
  await dialog.getByLabel("Remark", { exact: true }).fill("Updated remark");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "Updated checkpoint", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).not.toBeVisible();
});

test("prediction picker uses run names and filters by model checkpoint", async ({
  page,
}) => {
  await page.route("**/api/v1/models?**", (route) =>
    route.fulfill({
      json: collection([model, { id: "model_two", name: "Second checkpoint" }]),
    }),
  );
  await page.route("**/api/v1/inference-runs?**", (route) =>
    route.fulfill({
      json: collection([
        { id: "inference_one", name: "Internal test run" },
        { id: "inference_two", name: "Other checkpoint run" },
      ]),
    }),
  );
  await page.route("**/api/v1/artifacts?**", (route) =>
    route.fulfill({
      json: collection([
        {
          id: "artifact_one",
          kind: "predictions",
          model_id: model.id,
          inference_run_id: "inference_one",
          filename: "inference_out.csv",
        },
        {
          id: "artifact_two",
          kind: "predictions",
          model_id: "model_two",
          inference_run_id: "inference_two",
          filename: "inference_out.csv",
        },
        {
          id: "artifact_import",
          kind: "predictions",
          model_id: model.id,
          dataset_id: dataset.id,
          filename: "imported.csv",
        },
      ]),
    }),
  );
  await openPage(page, "Evaluation");
  const picker = page.getByRole("group", { name: "Prediction artifacts" });
  await expect(
    picker.getByRole("checkbox", { name: "Internal test run" }),
  ).toBeVisible();
  await expect(
    picker.getByRole("checkbox", { name: /Validation cards · imported.csv/ }),
  ).toBeVisible();
  await expect(
    picker.getByRole("checkbox", { name: /Other checkpoint run/ }),
  ).toHaveCount(0);
  await picker.getByRole("checkbox", { name: "Internal test run" }).check();
  await page
    .getByRole("combobox", { name: "Model checkpoint", exact: true })
    .selectOption("model_two");
  await expect(
    picker.getByRole("checkbox", { name: /Other checkpoint run/ }),
  ).toBeVisible();
  await expect(
    picker.getByRole("checkbox", { name: /Internal test run/ }),
  ).toHaveCount(0);
  await expect(picker).toContainText("0 selected");
});

test("capture metadata expands independently and breakdown drills into filtered images", async ({
  page,
}) => {
  await mockFullReport(page);
  await page.route("**/api/v1/inference-runs?**", (route) =>
    route.fulfill({
      json: collection([
        {
          id: "inference_capture",
          name: "Capture review",
          status: "succeeded",
        },
      ]),
    }),
  );
  await page.route("**/api/v1/inference-runs/inference_capture", (route) =>
    route.fulfill({
      json: {
        name: "Capture review",
        status: "succeeded",
        output_dir: fullReport.directory,
      },
    }),
  );
  const requests: URL[] = [];
  await page.route("**/api/v1/inference-report/rows?**", (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    return route.fulfill({
      json: {
        total: 30,
        items: [
          {
            row_index: Number(url.searchParams.get("offset")),
            image_path: "/data/mykadfront/crop/capture.jpg",
            prediction: "genuine",
            ground_truth: "tamper",
            outcome: "fn",
            prob_tampered: 0.1,
            threshold: 0.25,
            capture_metadata: {
              device: "iphone-16e",
              lighting: "office_dark",
              platform: "Web SDK",
              sources: { device: "Annotation CSV" },
            },
          },
        ],
      },
    });
  });
  const group = {
    value: "office_dark",
    total: 40,
    evaluated: 35,
    fp: 2,
    fn: 28,
    errors: 30,
    failed: 2,
    unlabeled: 3,
    error_rate: 30 / 35,
  };
  await page.route("**/api/v1/inference-report/metadata?**", (route) =>
    route.fulfill({
      json: {
        total: 40,
        groups: {
          lighting: [group],
          device: [{ ...group, value: "iphone-16e" }],
          platform: [{ ...group, value: "Web SDK" }],
        },
      },
    }),
  );
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") writes.push(request.url());
  });
  await openPage(page, "Inference");
  await page.getByRole("button", { name: /^Capture review/ }).click();
  const report = page.getByRole("region", { name: "Full inference report" });
  await report.getByRole("tab", { name: /Error cases/ }).click();
  await report.getByText("Capture details", { exact: true }).click();
  await expect(report.locator(".capture-details")).toContainText("iphone-16e");
  await expect(report.locator(".capture-details")).toContainText("Web SDK");
  await expect(
    report.getByRole("region", { name: "Image details" }),
  ).toHaveCount(0);
  await report
    .getByRole("button", { name: /Missed tampering.*capture.jpg/ })
    .click();
  await expect(
    report.getByRole("region", { name: "Image details" }),
  ).toBeVisible();
  await report.getByRole("tab", { name: "Metadata breakdown" }).click();
  await expect(report.getByText("85.71%", { exact: true })).toBeVisible();
  await expect(
    report.getByText(/40 images across the entire run/),
  ).toBeVisible();
  await report
    .getByRole("button", {
      name: "Total errors for office_dark: 30",
      exact: true,
    })
    .click();
  const modal = page.getByRole("dialog");
  await expect(
    modal.getByRole("button", { name: /Missed tampering.*capture.jpg/ }),
  ).toBeVisible();
  await modal.getByRole("button", { name: "Next images" }).click();
  await expect
    .poll(() =>
      requests.some(
        (url) =>
          url.searchParams.get("metadata_field") === "lighting" &&
          url.searchParams.get("metadata_value") === "office_dark" &&
          url.searchParams.get("outcome") === "errors" &&
          url.searchParams.get("offset") === "24",
      ),
    )
    .toBe(true);
  await page.keyboard.press("Escape");
  await report.getByLabel("Group results by").selectOption("platform");
  await expect(
    report.getByRole("rowheader", { name: "Web SDK" }),
  ).toBeVisible();
  expect(writes).toEqual([]);
});

test("Job monitor shows inference input while queued and its recorded output when available", async ({
  page,
}) => {
  const job = {
    id: "job_paths",
    resource_id: "inference_paths",
    name: "Production backs",
    kind: "inference",
    status: "queued",
    progress: 0,
  };
  const input = "/datasets/mykad_production/mykadback";
  const output = "/results/production_20261214";
  let folder = "";
  await page.route("**/api/v1/jobs?**", (route) =>
    route.fulfill({ json: collection([job]) }),
  );
  await page.route("**/api/v1/jobs/job_paths", (route) =>
    route.fulfill({ json: job }),
  );
  await page.route("**/api/v1/inference-runs/inference_paths", (route) =>
    route.fulfill({
      json: {
        request: { input_path: input, output_root: "/results" },
        output_dir: folder,
      },
    }),
  );
  await openPage(page, "Job monitor");
  await page.getByRole("button", { name: job.name }).click();
  const paths = page.getByLabel("Inference paths", { exact: true });
  await expect(paths).toContainText(input);
  await expect(paths).toContainText("Waiting for output folder");
  job.status = "running";
  folder = output;
  await expect(paths).toContainText(output, { timeout: 10000 });
  job.status = "failed";
  await expect(page.locator(".detail-summary .status")).toHaveText("failed");
  await expect(paths).toContainText(output);
  await expect(
    page.getByRole("region", { name: "Inference results" }),
  ).toHaveCount(0);
});

test("completed inference job redisplays artifact predictions at the selected threshold", async ({
  page,
}) => {
  const job = {
    id: "job_complete",
    name: "Completed batch",
    kind: "inference",
    resource_id: "inference_complete",
    status: "succeeded",
    progress: 1,
  };
  await mockFullReport(page);
  await page.route("**/api/v1/jobs?**", (route) =>
    route.fulfill({ json: collection([job]) }),
  );
  await page.route("**/api/v1/jobs/job_complete", (route) =>
    route.fulfill({ json: job }),
  );
  await page.route("**/api/v1/inference-runs/inference_complete", (route) =>
    route.fulfill({
      json: {
        name: job.name,
        request: {
          input_path: "/datasets/october.csv",
          save_full_results: false,
        },
        status: "succeeded",
        prediction_artifact_ids: ["artifact_one", "artifact_two"],
      },
    }),
  );
  let fraudType: string | null = null;
  await page.route(
    "**/api/v1/inference-runs/inference_complete/fraud-type",
    (route) => {
      expect(route.request().method()).toBe("PATCH");
      fraudType = route.request().postDataJSON().fraud_type;
      return route.fulfill({ json: { fraud_type: fraudType } });
    },
  );
  let saved: number | null = null;
  await page.route("**/api/v1/inference-report/threshold?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    expect(route.request().method()).toBe("PATCH");
    expect(query.get("run_id")).toBe(job.resource_id);
    expect(query.get("artifact_id")).toBe("artifact_two");
    saved = route.request().postDataJSON().threshold;
    return route.fulfill({ json: { saved_threshold: saved } });
  });
  await page.route("**/api/v1/inference-report?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const savedThreshold =
      query.get("artifact_id") === "artifact_two" ? saved : null;
    const threshold = query.get("threshold") ?? savedThreshold;
    return route.fulfill({
      json: {
        ...fullReport,
        provenance: { "thresholds by card_type": "mykadfront 0.25" },
        saved_threshold: savedThreshold,
        fraud_type: fraudType,
        summary:
          String(threshold) === "0"
            ? { ...fullReport.summary, genuine: 0, tampered: 71 }
            : fullReport.summary,
      },
    });
  });
  await openPage(page, "Job monitor");
  await page.getByRole("button", { name: job.name }).click();
  await expect(
    page.getByLabel("Inference paths", { exact: true }),
  ).toContainText("/datasets/october.csv");
  await expect(
    page.getByLabel("Inference paths", { exact: true }),
  ).toContainText("No output folder recorded");
  const results = page.getByRole("region", {
    name: "Inference results",
    exact: true,
  });
  await results.getByLabel("Prediction results").selectOption("artifact_two");
  await results.getByLabel("Tamper probability threshold").fill("0");
  await results.getByRole("button", { name: "Apply threshold" }).click();
  await expect(results).toContainText("Applied thresholds: 0 (all card types)");
  await expect(results).toContainText("Summary: 0 genuine, 71 tampered");
  await results
    .getByRole("button", { name: "Restore saved thresholds" })
    .click();
  await expect(results).toContainText("Summary: 2 genuine, 69 tampered");
  await results.getByLabel("Tamper probability threshold").fill("0");
  await results.getByRole("button", { name: "Save threshold" }).click();
  await expect(results).toContainText("Saved threshold 0 for all card types");
  await results
    .getByLabel("Fraud type for unlabeled predictions")
    .selectOption("tamper");
  await results.getByRole("button", { name: "Save fraud type" }).click();
  await expect(results).toContainText("Fraud type: tamper");
  await expect(results).toContainText("Applied thresholds: 0 (all card types)");
  await openPage(page, "Job monitor");
  await page.getByRole("button", { name: job.name }).click();
  await expect(results).toContainText("Fraud type: tamper");
  await expect(results).toContainText("Summary: 2 genuine, 69 tampered");
  await results.getByLabel("Prediction results").selectOption("artifact_two");
  await expect(results).toContainText("Applied thresholds: 0 (all card types)");
  await expect(results).toContainText("Summary: 0 genuine, 71 tampered");
  await expect(results.getByLabel("Tamper probability threshold")).toHaveValue(
    "0",
  );
  await results
    .getByRole("button", { name: "Restore inference thresholds" })
    .click();
  await expect(results).toContainText("Summary: 2 genuine, 69 tampered");
  await expect(results).toContainText("Applied thresholds: mykadfront 0.25");
  expect(saved).toBeNull();
});

test("edits a selected saved run name and finds it after reload", async ({
  page,
}) => {
  const run = {
    id: "saved_rename",
    name: "Original run",
    kind: "training-legacy",
    status: "completed",
    directory: "/saved/original",
    modified: "2026-10-08",
    error: "",
  };
  const patches: unknown[] = [];
  await page.route("**/studio-api/v1/runs?kind=training", (route) =>
    route.fulfill({ json: { items: [run], roots: [], warnings: [] } }),
  );
  await page.route("**/studio-api/v1/runs/saved_rename", (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      patches.push(body);
      run.name = body.name;
      return route.fulfill({ json: { id: run.id, name: run.name } });
    }
    return route.fulfill({
      json: { run, artifacts: [], history: [], metrics: {}, warnings: [] },
    });
  });
  await openPage(page, "Saved results");
  await page.getByRole("button", { name: /Original run/ }).click();
  await page.getByRole("button", { name: "Edit run name" }).click();
  await page.getByRole("textbox", { name: "Run name", exact: true }).fill(" ");
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(patches).toEqual([]);
  await page.getByRole("button", { name: "Edit run name" }).click();
  await page
    .getByRole("textbox", { name: "Run name", exact: true })
    .fill("  Renamed baseline  ");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Renamed baseline" }),
  ).toBeVisible();
  expect(patches).toEqual([{ name: "Renamed baseline" }]);
  await openPage(page, "Saved results");
  await page.getByLabel("Search saved runs").fill("baseline");
  await page.getByRole("button", { name: /Renamed baseline/ }).click();
  await expect(page.getByText(run.directory, { exact: true })).toBeVisible();
});

test("Inference paths launches one inference per selected server path and retries only failures", async ({
  page,
}) => {
  await mockInferencePaths(page);
  await page.route("**/api/v1/system/gpus", (route) =>
    route.fulfill({
      json: {
        gpus: [
          {
            uuid: "GPU-test",
            index: 0,
            name: "Test GPU",
            memory_total_mb: 8192,
            memory_used_mb: 0,
          },
        ],
        workers: [],
      },
    }),
  );
  await page.route("**/studio-api/v1/checkpoints", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "ck",
            run_id: "run_a",
            name: "epoch_50.pth",
            checkpoint_path: "/model/epoch_50.pth",
            config_path: "/model/config.yaml",
          },
        ],
      },
    }),
  );
  const requests: { path: string; key: string }[] = [];
  await page.route("**/api/v1/inference-runs/direct", (route) => {
    const body = route.request().postDataJSON();
    if (body.checkpoint_path === "/custom/epoch.pth") {
      expect(body.config_path).toBe("/custom/config.yaml");
      expect(body.threshold).toBeNull();
      return route.fulfill({
        status: 202,
        json: { resource_id: "inference_custom" },
      });
    }
    expect(body.threshold).toBe(0.31);
    if (body.input_type === "directory")
      expect(body.name).toContain("mykad_production · ");
    expect(body.device).toBe("GPU-test");
    expect(body.checkpoint_path).toBe("/model/epoch_50.pth");
    expect(body.input_type).toBe(
      body.input_path === "/data/mykad_production/mykadback_2026"
        ? "directory"
        : "csv",
    );
    expect(body.card_type).toBe(
      body.input_path === "/data/mykad_production/mykadback_2026"
        ? "mykadback_2026"
        : "mykadfront_2026",
    );
    expect(body.crop).toBe(
      body.input_path === "/data/mykad_production/mykadback_2026",
    );
    expect(body.default_label).toBe(
      body.input_path === "/data/mykad_production/mykadback_2026"
        ? "tamper"
        : null,
    );
    requests.push({
      path: body.input_path,
      key: route.request().headers()["idempotency-key"],
    });
    if (requests.length === 2)
      return route.fulfill({ status: 503, json: { detail: "Unavailable" } });
    return route.fulfill({
      status: 202,
      json: { resource_id: "inference_test" },
    });
  });
  await openPage(page, "Inference");
  await page.getByText("Inference paths", { exact: true }).click();
  const panel = page.getByRole("region", { name: "Saved inference paths" });
  await panel.getByLabel("Compute device").selectOption("GPU-test");
  for (const path of [
    "/data/front.csv",
    "/data/mykad_production/mykadback_2026",
  ]) {
    await page.getByRole("button", { name: "Add path" }).click();
    await panel.getByLabel("Input type").selectOption("csv");
    if (path === "/data/mykad_production/mykadback_2026") {
      await panel.getByLabel("Input type").selectOption("directory");
      await panel.getByLabel("Saved card type").selectOption("mykadback_2026");
      await panel.getByLabel("Crop cards before prediction").check();
      await panel.getByLabel("Known label (optional)").selectOption("tamper");
    } else
      await panel.getByLabel("Saved card type").selectOption("mykadfront_2026");
    await panel.getByLabel("Server path").fill(path);
    await page.getByRole("button", { name: "Save path", exact: true }).click();
    await page.getByRole("checkbox", { name: "Select " + path }).check();
  }
  await panel.getByLabel("Saved checkpoint").selectOption("saved:ck");
  await page.getByLabel("Fallback card type").selectOption("mykadback");
  await panel.getByLabel("Threshold override (optional)").fill("0.31");
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: "Run inference on 2 paths" }).click();
  await expect(page.getByText("Unavailable", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Run inference on 1 path" }).click();
  await expect.poll(() => requests.length).toBe(3);
  expect(requests.map((item) => item.path)).toEqual([
    "/data/front.csv",
    "/data/mykad_production/mykadback_2026",
    "/data/mykad_production/mykadback_2026",
  ]);
  expect(requests[0].key).toBeTruthy();
  expect(requests[1].key).toBe(requests[2].key);
  await panel.getByLabel("Checkpoint source").selectOption("path");
  await panel.getByLabel("Checkpoint file").fill("/custom/epoch.pth");
  await panel
    .getByLabel("Configuration file (optional)")
    .fill("/custom/config.yaml");
  await panel.getByRole("checkbox", { name: "Select /data/front.csv" }).check();
  const customRequest = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      request.url().endsWith("/inference-runs/direct"),
  );
  await panel.getByRole("button", { name: "Run inference on 1 path" }).click();
  expect((await customRequest).postDataJSON()).toMatchObject({
    checkpoint_path: "/custom/epoch.pth",
    config_path: "/custom/config.yaml",
    threshold: null,
  });
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete /data/front.csv" }).click();
  await expect(
    page.getByRole("checkbox", { name: "Select /data/front.csv" }),
  ).toHaveCount(0);
});
