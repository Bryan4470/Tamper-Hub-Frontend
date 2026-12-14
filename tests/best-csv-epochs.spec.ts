import { expect, test } from "@playwright/test";

test("best CSV epochs choose FN for tamper and FP for genuine with one winner and isolated splits", async ({
  page,
}) => {
  const run = {
    id: "run_1",
    name: "Best CSV run",
    kind: "training",
    status: "completed",
    directory: "/saved",
    modified: "2026-11-03",
    error: "",
  };
  let writes = 0;
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      json: { items: [], roots: [], warnings: [], workers: [], gpus: [] },
    }),
  );
  await page.route("**/studio-api/v1/**", (route) => {
    if (route.request().method() !== "GET") writes++;
    const path = new URL(route.request().url()).pathname;
    let json: unknown = { items: [], warnings: [] };
    if (path.endsWith("/runs"))
      json = { items: [run], roots: [], warnings: [] };
    if (path.endsWith("/runs/run_1"))
      json = { run, artifacts: [], history: [], metrics: {}, warnings: [] };
    if (path.endsWith("/epochs"))
      json = {
        warnings: [],
        items: [
          ...[3, 1, 2].map((epoch) => ({
            checkpoint: `epoch_${epoch}`,
            epoch,
            split: "validation",
            metrics: {},
            history: [],
            predictions: [],
            datasets: [
              {
                csv: "/a/cards.csv",
                fn: epoch === 1 ? 4 : "0",
                fp: 0,
                num_tamper: 10,
                num_genuine: 0,
              },
              {
                csv: "/b/cards.csv",
                fn: 0,
                fp: epoch === 1 ? 0 : 3,
                num_tamper: 0,
                num_genuine: 10,
              },
              { csv: "mixed.csv", fn: 0, fp: 0, num_tamper: 5, num_genuine: 5 },
              { csv: "unknown.csv", fn: 0, fp: 0 },
              { csv: "missing.csv", fn: "", fp: null },
            ],
          })),
          {
            checkpoint: "epoch_9",
            epoch: 9,
            split: "test",
            metrics: {},
            history: [],
            predictions: [{ id: "test_predictions" }],
            datasets: [],
          },
        ],
      };
    if (path.endsWith("/performance"))
      json = {
        datasets: [
          {
            csv: "test.csv",
            fn: 0,
            fp: 0,
            evaluated: 10,
            num_tamper: 10,
            num_genuine: 0,
          },
        ],
        warnings: [],
        overall: {},
        cards: [],
      };
    return route.fulfill({ json });
  });
  await page.goto("/");
  await page
    .locator("nav")
    .getByRole("button", { name: "Saved results", exact: true })
    .click();
  await page.getByRole("button", { name: /Best CSV run/ }).click();
  await page.getByRole("tab", { name: "Best epochs per CSV" }).click();
  await expect(page.getByLabel("Evaluation split")).toHaveValue("test");
  await page.getByLabel("Evaluation split").selectOption("validation");
  const section = page.getByRole("region", { name: "Best epoch per CSV" });
  await expect(
    section.getByRole("button", { name: "epoch_2", exact: true }),
  ).toBeVisible();
  await expect(
    section.getByRole("button", { name: "epoch_3", exact: true }),
  ).toHaveCount(0);
  await expect(
    section.locator('span[title="/b/cards.csv"]').locator("../.."),
  ).toContainText("epoch_1");
  await expect(
    section.getByRole("row").filter({ hasText: "missing.csv" }),
  ).toContainText("N/A");
  await expect(section.getByRole("row")).toHaveCount(6);
  await expect(
    section.getByRole("row").filter({ hasText: "mixed.csv" }),
  ).toContainText("N/A");
  await expect(
    section.getByRole("row").filter({ hasText: "unknown.csv" }),
  ).toContainText("N/A");
  await expect(
    section.locator('span[title="/a/cards.csv"]').locator("../.."),
  ).toContainText("Lowest FN");
  await expect(
    section.locator('span[title="/b/cards.csv"]').locator("../.."),
  ).toContainText("Lowest FP");
  await expect(page.getByLabel("Choose best epoch by")).toHaveCount(0);
  await section.getByRole("button", { name: "epoch_2", exact: true }).click();
  await expect(page.getByLabel("Epoch checkpoint")).toHaveValue("epoch_2");
  await expect(section).toHaveCount(0);
  await page.getByRole("tab", { name: "Best epochs per CSV" }).click();
  await page.getByLabel("Evaluation split").selectOption("validation");
  await page.getByLabel("Evaluation split").selectOption("test");
  await expect(
    section.getByRole("button", { name: "epoch_9", exact: true }),
  ).toBeVisible();
  await expect(section.getByText("cards.csv", { exact: true })).toHaveCount(0);
  await section.getByRole("button", { name: "epoch_9", exact: true }).click();
  await expect(page.getByLabel("Epoch checkpoint")).toHaveValue("epoch_9");
  await expect(page.getByLabel("Evaluation split")).toHaveValue("test");
  expect(writes).toBe(0);
});

test("each selected run ranks its own evaluation epochs for the same CSV", async ({
  page,
}) => {
  const runs = ["first", "second"].map((id) => ({
    id,
    name: `${id} training run`,
    kind: "training",
    status: "completed",
    directory: `/saved/${id}`,
    modified: "2026-11-03",
    error: "",
  }));
  const reads: string[] = [];
  let epochLists = 0;
  let release!: () => void;
  const slowCheckpoint = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.clock.install();
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      json: { items: [], roots: [], warnings: [], workers: [], gpus: [] },
    }),
  );
  await page.route("**/studio-api/v1/**", async (route) => {
    expect(route.request().method()).toBe("GET");
    const url = new URL(route.request().url());
    const path = url.pathname;
    const run = runs.find((item) => path.includes(`/runs/${item.id}`));
    let json: unknown = { items: [], warnings: [] };
    if (path.endsWith("/runs")) json = { items: runs, roots: [], warnings: [] };
    if (run && path.endsWith(`/runs/${run.id}`))
      json = { run, artifacts: [], history: [], metrics: {}, warnings: [] };
    if (run && path.endsWith("/epochs")) {
      epochLists++;
      reads.push(run.id);
      json = {
        warnings: [],
        items: [1, 2].map((epoch) => ({
          checkpoint: `epoch_${epoch}`,
          epoch,
          split: "test",
          metrics: {},
          history: [],
          datasets: [],
          predictions: [{ id: `pred_${epoch}` }],
        })),
      };
    }
    if (run && path.endsWith("/performance")) {
      reads.push(run.id);
      const epoch = Number(url.searchParams.get("artifact")?.slice(-1));
      if (epoch === 2) await slowCheckpoint;
      const custom =
        url.searchParams.get("mykadfront") === "0.75" &&
        url.searchParams.get("mykadback") === "0.25";
      const fn = custom
        ? 3 - epoch
        : run.id === "first"
          ? epoch === 1
            ? 1
            : 4
          : epoch === 1
            ? 3
            : 0;
      json = {
        datasets: [
          {
            csv: "shared.csv",
            fn,
            fp: 0,
            evaluated: 10,
            num_tamper: 10,
            num_genuine: 0,
          },
        ],
        overall: {},
        cards: [],
        warnings: [],
      };
    }
    return route.fulfill({ json });
  });
  await page.goto("/");
  await page
    .locator("nav")
    .getByRole("button", { name: "Saved results", exact: true })
    .click();
  await page.getByRole("button", { name: /first training run/ }).click();
  await page.getByRole("tab", { name: "Best epochs per CSV" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "1 of 2 checkpoints read" }),
  ).toBeVisible();
  const listsBeforeRefresh = epochLists;
  await page.clock.fastForward(65000);
  release();
  const section = page.getByRole("region", { name: "Best epoch per CSV" });
  await expect(
    section.getByRole("button", { name: "epoch_1", exact: true }),
  ).toBeVisible();
  await expect(
    section.getByRole("button", { name: "epoch_2", exact: true }),
  ).toHaveCount(0);
  expect(reads.every((id) => id === "first")).toBe(true);
  expect(epochLists).toBe(listsBeforeRefresh);
  await page.getByLabel("mykadfront threshold").fill("0.75");
  await page.getByLabel("mykadback threshold").fill("0.25");
  await page.getByRole("button", { name: "Apply thresholds" }).click();
  await expect(
    section.getByRole("button", { name: "epoch_2", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Restore saved thresholds" }).click();
  await expect(
    section.getByRole("button", { name: "epoch_1", exact: true }),
  ).toBeVisible();
  reads.length = 0;
  await page.getByRole("button", { name: /second training run/ }).click();
  await page.getByRole("tab", { name: "Best epochs per CSV" }).click();
  await expect(
    section.getByRole("button", { name: "epoch_2", exact: true }),
  ).toBeVisible();
  await expect(
    section.getByRole("button", { name: "epoch_1", exact: true }),
  ).toHaveCount(0);
  expect(reads.every((id) => id === "second")).toBe(true);
});
