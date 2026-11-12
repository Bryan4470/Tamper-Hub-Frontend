import { expect, test } from "@playwright/test";

for (const mode of ["saved", "missing", "batch", "batch-error"]) {
  const available = mode !== "missing";
  const batchMode = mode.startsWith("batch");
  test(`image outcome opens Grad-CAM with ${mode} checkpoint`, async ({
    page,
  }) => {
    let submissions = 0;
    let preparations = 0;
    await page.route("**/api/v1/**", (route) => {
      if (route.request().method() === "POST") {
        submissions++;
        expect(route.request().postDataJSON()).toMatchObject({
          checkpoint_path: "/saved/epoch_1.pth",
          config_path: "/saved/config.yaml",
          input_path: batchMode
            ? "/snapshots/selection.csv"
            : "/images/missed.jpg",
          card_type: "mykadback",
          threshold: 0,
          input_type: batchMode ? "csv" : "image",
          ...(batchMode ? { limit: null } : {}),
        });
        expect(route.request().headers()["idempotency-key"]).toBeTruthy();
        return route.fulfill({ status: 202, json: { resource_id: "cam_1" } });
      }
      return route.fulfill({
        json: { items: [], total: 0, workers: [], gpus: [] },
      });
    });
    const artifact = {
      id: "pred",
      filename: "epoch_1.csv",
      kind: "predictions",
      split: "validation",
      label: "Predictions",
      derived: false,
    };
    const run = {
      id: "run_1",
      name: "Image review",
      kind: "training",
      status: "completed",
      directory: "/saved",
      modified: "2026-10-30",
      error: "",
    };
    await page.route("**/studio-api/v1/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      let json: unknown = { items: [], warnings: [] };
      if (path.endsWith("/gradcam-batch")) {
        preparations++;
        expect(route.request().method()).toBe("POST");
        const query = new URL(route.request().url()).searchParams;
        expect(query.get("source_csv")).toBe("cards.csv");
        expect(query.get("confusion")).toBe("fn");
        expect(query.get("artifact")).toBe("pred");
        expect(query.has("offset")).toBe(false);
        if (mode === "batch-error" && preparations === 1)
          return route.fulfill({
            status: 400,
            json: { detail: "Snapshot storage unavailable" },
          });
        json = {
          input_path: "/snapshots/selection.csv",
          total: 65,
          source_csv: "cards.csv",
          outcome: "fn",
          card_type: "mykadback",
          threshold: 0,
        };
      } else if (path.endsWith("/checkpoints"))
        json = {
          items: available
            ? [
                {
                  id: "cp",
                  run_id: "run_1",
                  run_name: "Image review",
                  name: "epoch_1.pth",
                  checkpoint_path: "/saved/epoch_1.pth",
                  config_path: "/saved/config.yaml",
                },
              ]
            : [],
        };
      else if (path.endsWith("/runs"))
        json = { items: [run], roots: [], warnings: [] };
      else if (path.endsWith("/runs/run_1"))
        json = {
          run,
          artifacts: [artifact],
          history: [],
          metrics: {},
          warnings: [],
        };
      else if (path.endsWith("/epochs"))
        json = {
          items: [
            {
              checkpoint: "epoch_1",
              epoch: 1,
              split: "validation",
              metrics: {},
              history: [],
              datasets: [],
              predictions: [artifact],
            },
          ],
          warnings: [],
        };
      else if (path.endsWith("/performance"))
        json = {
          overall: {},
          cards: [],
          datasets: [{ csv: "cards.csv", fn: 1, num_samples: 1 }],
          warnings: [],
        };
      else if (path.endsWith("/table"))
        json = {
          items: [
            {
              _row_index: 0,
              image_path: "/images/missed.jpg",
              card_type: "mykadback",
              threshold: 0,
              confusion_cell: "fn",
            },
          ],
          columns: [],
          total: batchMode ? 65 : 1,
          unfiltered: 1,
          offset: 0,
          limit: 12,
        };
      return route.fulfill({ json });
    });
    await page.goto("/");
    await page
      .locator("nav")
      .getByRole("button", { name: "Saved results", exact: true })
      .click();
    await page.getByRole("button", { name: /Image review/ }).click();
    await page.getByRole("tab", { name: "Epoch details" }).click();
    await page.getByRole("button", { name: "cards.csv", exact: true }).click();
    expect(preparations).toBe(0);
    expect(submissions).toBe(0);
    if (batchMode) {
      await page.getByLabel("Image outcome").selectOption("fn");
      await page
        .getByRole("button", { name: "Next images", exact: true })
        .click();
      const batchButton = page.getByRole("button", {
        name: "Run Grad-CAM for all 65 matching images",
        exact: true,
      });
      await batchButton.click();
      if (mode === "batch-error") {
        await expect(
          page.getByText("Snapshot storage unavailable"),
        ).toBeVisible();
        expect(submissions).toBe(0);
        await batchButton.click();
      }
      await expect(
        page.getByText("65 images · FN", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("combobox", { name: "Input type", exact: true }),
      ).toHaveValue("csv");
      await expect(
        page.getByRole("combobox", { name: "Input type", exact: true }),
      ).toBeDisabled();
    } else {
      await page
        .getByRole("button", { name: "Run Grad-CAM", exact: true })
        .click();
    }
    await expect(
      page.getByLabel("Server input path", { exact: true }),
    ).toHaveValue(
      batchMode ? "/snapshots/selection.csv" : "/images/missed.jpg",
    );
    await expect(
      page.getByRole("combobox", { name: /^Card type/ }),
    ).toHaveValue("mykadback");
    await expect(
      page.getByRole("combobox", { name: "Saved checkpoint", exact: true }),
    ).toHaveValue(available ? "checkpoint:/saved/epoch_1.pth" : "");
    expect(submissions).toBe(0);
    if (available) {
      await page
        .getByRole("button", {
          name: batchMode
            ? "Generate 65 visualizations"
            : "Generate visualization",
          exact: true,
        })
        .click();
      await expect(
        page.getByRole("button", { name: "Back to Grad-CAM runs" }),
      ).toBeVisible();
      expect(submissions).toBe(1);
    } else {
      await expect(
        page.getByRole("button", {
          name: "Generate visualization",
          exact: true,
        }),
      ).toBeDisabled();
    }
  });
}
