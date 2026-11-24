import { expect, test } from "@playwright/test";

const root = "/mnt5/dataset/tamper/tamper_csv/data/data_2026";
const splits = ["train", "val", "test"] as const;
const template = {
  data: { batch_size: 16, image_size: 1024, num_workers: 4 },
  model: { pretrained: true },
  training: { epochs: 80, learning_rate: 0.0003 },
};

test("all split CSVs are available, config defaults follow the template, and submission keeps validation separate", async ({
  page,
}) => {
  const collections: Record<string, string[]> = {};
  let submitted: Record<string, unknown> | undefined;
  const yaml = "data: {}\nmodel: {}\ntraining: {}\n";
  await page.route("**/studio-api/**", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    if (method === "POST") {
      const body = route.request().postDataJSON();
      if (path.endsWith("/dataset-collections")) {
        const split = splits.find((split) =>
          body.source_paths[0].startsWith(`${root}/${split}/`),
        )!;
        collections[split] = body.source_paths;
        await route.fulfill({ json: { id: `dataset_${split}` } });
      } else if (path.endsWith("/training-runs")) {
        submitted = body;
        await route.fulfill({
          json: { resource_id: "new_run", job_id: "new_job" },
        });
      } else
        await route.fulfill({
          status: 500,
          json: { detail: "Unexpected submission" },
        });
      return;
    }
    let data: unknown = { items: [], total: 0 };
    if (path.endsWith("/health")) data = { status: "ok" };
    if (path.endsWith("/system/gpus")) data = { gpus: [], workers: [] };
    if (path.endsWith("/training/configs"))
      data = {
        items: ["config.yaml", "config_other.yaml"].map((id) => ({
          id,
          config: template,
          content: yaml,
        })),
      };
    if (path.endsWith("/dataset-sources")) {
      const other = url.searchParams.get("config_id") === "config_other.yaml";
      data = {
        root_dir: root,
        items: splits.flatMap((role) =>
          ["selected", "excluded"].map((name) => ({
            path: `${root}/${role}/mykadfront/genuine/${name}.csv`,
            relative_path: `${role}/mykadfront/genuine/${name}.csv`,
            role,
            card_type: "mykadfront",
            default_label: "genuine",
            rows: 3,
            configured: name === (other ? "excluded" : "selected"),
          })),
        ),
      };
    }
    if (path.endsWith("/new_run"))
      data = { id: "new_run", name: "Split experiment", status: "queued" };
    await route.fulfill({ json: data });
  });
  await page.goto("/");
  await page
    .locator("nav")
    .getByRole("button", { name: "Training", exact: true })
    .click();
  const form = page.locator(".training-workspace > div").first();
  const runs = page.locator(".training-workspace > div").nth(1);
  const formBox = (await form.boundingBox())!;
  const runsBox = (await runs.boundingBox())!;
  expect(runsBox.y).toBeGreaterThanOrEqual(formBox.y + formBox.height);
  expect(Math.abs(runsBox.width - formBox.width)).toBeLessThan(2);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Custom selection").check();
  for (const label of ["Training CSVs", "Validation CSVs", "Testing CSVs"]) {
    const group = page.getByRole("group", { name: label });
    await expect(group.getByRole("checkbox")).toHaveCount(2);
    await expect(
      group.getByRole("checkbox", { name: /selected.csv/ }),
    ).toBeChecked();
    await expect(
      group.getByRole("checkbox", { name: /excluded.csv/ }),
    ).not.toBeChecked();
  }
  await page
    .getByRole("group", { name: "Validation CSVs" })
    .getByRole("checkbox", { name: /selected.csv/ })
    .uncheck();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(
    page.getByText(
      "Select at least one validation CSV from the separate validation folder.",
    ),
  ).toBeVisible();
  await page
    .getByRole("group", { name: "Validation CSVs" })
    .getByRole("checkbox", { name: /excluded.csv/ })
    .check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page
    .getByLabel("Configuration template")
    .selectOption("config_other.yaml");
  await page.getByRole("button", { name: "Previous" }).click();
  for (const label of ["Training CSVs", "Validation CSVs", "Testing CSVs"]) {
    const group = page.getByRole("group", { name: label });
    await expect(
      group.getByRole("checkbox", { name: /excluded.csv/ }),
    ).toBeChecked();
    await expect(
      group.getByRole("checkbox", { name: /selected.csv/ }),
    ).not.toBeChecked();
  }
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Experiment name").fill("Split experiment");
  await page.getByRole("button", { name: "Continue" }).click();
  expect(submitted).toBeUndefined();
  await page.getByRole("button", { name: "Start training" }).click();
  await expect.poll(() => submitted).toBeDefined();
  expect(submitted).toMatchObject({
    config_id: "config_other.yaml",
    train_dataset_ids: ["dataset_train"],
    validation_dataset_ids: ["dataset_val"],
    test_dataset_ids: ["dataset_test"],
  });
  for (const split of splits)
    expect(collections[split]).toEqual([
      `${root}/${split}/mykadfront/genuine/excluded.csv`,
    ]);
  await page.screenshot({
    path: "output/playwright/training-full-width.png",
    fullPage: true,
  });
});
