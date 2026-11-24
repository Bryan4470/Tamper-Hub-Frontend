import { expect, test } from "@playwright/test";

test.skip(true, "CSV export is temporarily hidden from navigation.");

test("CSV export requires explicit folder labels, submits selections, and reports failures", async ({
  page,
}) => {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ json: { status: "ok", items: [], gpus: [], workers: [] } }),
  );
  const submissions: unknown[] = [];
  await page.route("**/studio-api/v1/collection-export", async (route) => {
    if (route.request().method() === "POST") {
      submissions.push(route.request().postDataJSON());
      await route.fulfill({
        json: {
          results: [
            {
              name: "front",
              path: "/exports/front.csv",
              row_count: 2,
              fraud_type: "tamper",
            },
            { name: "back", error: "Folder is unavailable" },
          ],
        },
      });
    } else
      await route.fulfill({
        json: {
          source: "/collections",
          destination: "/exports",
          items: [
            { name: "front", counts: { mykadfront: 2 }, image_count: 2 },
            { name: "back", counts: { mykadback: 1 }, image_count: 1 },
            { name: "empty", counts: {}, image_count: 0 },
            {
              name: "front/mykadfront",
              counts: { mykadfront: 2 },
              image_count: 2,
            },
          ],
        },
      });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "CSV export", exact: true }).click();
  await expect(page.getByLabel("Select empty", { exact: true })).toBeDisabled();
  await expect(
    page.getByLabel("Select front/mykadfront", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Select all available folders").check();
  const submit = page.getByRole("button", { name: "Export selected folders" });
  await expect(submit).toBeDisabled();
  await page
    .getByLabel("Fraud type for front", { exact: true })
    .selectOption("tamper");
  await expect(submit).toBeDisabled();
  await page.getByLabel("Fraud type for back").selectOption("genuine");
  expect(submissions).toHaveLength(0);
  await submit.click();
  await expect(page.getByText("1 exported · 1 failed")).toBeVisible();
  await expect(page.getByText("back: Folder is unavailable")).toBeVisible();
  expect(submissions).toEqual([
    {
      destination: "source",
      folders: [
        { name: "front", fraud_type: "tamper" },
        { name: "back", fraud_type: "genuine" },
      ],
    },
  ]);
  await page.screenshot({
    path: "output/playwright/csv-export.png",
    fullPage: true,
  });
});

test("CSV export submits a nested folder and custom destination", async ({
  page,
}) => {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ json: { items: [], gpus: [], workers: [] } }),
  );
  let submission: unknown;
  await page.route("**/studio-api/v1/collection-export", async (route) => {
    if (route.request().method() === "POST") {
      submission = route.request().postDataJSON();
      await route.fulfill({ json: { results: [] } });
    } else
      await route.fulfill({
        json: {
          source: "/collections",
          destination: "/exports",
          items: [
            {
              name: "v1_mykad26_tamper/tamper_ic_1digit_crop/mykadfront",
              counts: { mykadfront: 2 },
              image_count: 2,
            },
          ],
        },
      });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "CSV export", exact: true }).click();
  await page
    .getByLabel("Select v1_mykad26_tamper/tamper_ic_1digit_crop/mykadfront", {
      exact: true,
    })
    .check();
  await page
    .getByLabel(
      "Fraud type for v1_mykad26_tamper/tamper_ic_1digit_crop/mykadfront",
    )
    .selectOption("tamper");
  await page.getByLabel("Save location").selectOption("custom");
  await page
    .getByLabel("Destination folder", { exact: true })
    .fill("/exports/chosen");
  await page.getByRole("button", { name: "Export selected folders" }).click();
  await expect
    .poll(() => submission)
    .toEqual({
      destination: "/exports/chosen",
      folders: [
        {
          name: "v1_mykad26_tamper/tamper_ic_1digit_crop/mykadfront",
          fraud_type: "tamper",
        },
      ],
    });
});
