import { expect, test } from "@playwright/test";

test("dataset CSV opens paths and previews images without submitting jobs", async ({
  page,
}) => {
  let imageAvailable = false;
  const writes: string[] = [];
  const imageRequests: number[] = [];
  const offsets: number[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") writes.push(request.url());
  });
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ json: { items: [], status: "ok", gpus: [], workers: [] } }),
  );
  await page.route("**/api/v1/dataset-sources", (route) =>
    route.fulfill({
      json: {
        root_dir: "/data",
        test_dir: "/data/test",
        items: [
          {
            id: "csv",
            name: "cards.csv",
            path: "/data/cards.csv",
            relative_path: "cards.csv",
            role: "train",
            card_type: "mykadfront",
            rows: 1,
            labels: { genuine: 1 },
            configured: true,
          },
        ],
      },
    }),
  );
  await page.route("**/studio-api/v1/dataset-csv?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.has("index")) {
      imageRequests.push(Number(query.get("index")));
      if (!imageAvailable)
        return route.fulfill({
          status: 400,
          json: { detail: "Image file does not exist: images/card.png" },
        });
      return route.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=",
          "base64",
        ),
      });
    }
    const offset = Number(query.get("offset") || 0);
    offsets.push(offset);
    return route.fulfill({
      json: {
        total: 25,
        items: Array.from({ length: Math.min(12, 25 - offset) }, (_, i) => ({
          index: offset + i,
          values: {
            image_path:
              offset + i === 0
                ? "images/card.png"
                : `images/card-${offset + i}.png`,
            fraud_type: "genuine",
          },
        })),
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Datasets", exact: true }).click();
  await page.getByRole("button", { name: "cards.csv", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "View paths" }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(imageRequests).toEqual([]);
  await page
    .getByRole("button", { name: "images/card.png", exact: true })
    .click();
  await expect(
    page.getByText(
      "Image unavailable: Image file does not exist: images/card.png",
      { exact: true },
    ),
  ).toBeVisible();
  imageAvailable = true;
  await page.getByRole("button", { name: "Retry image", exact: true }).click();
  await expect(
    page.getByRole("img", { name: "images/card.png" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 800, height: 600 });
  await page.getByRole("button", { name: "View images", exact: true }).click();
  const gallery = page.getByLabel("CSV image gallery");
  await expect(gallery.getByRole("button")).toHaveCount(12);
  await expect(
    gallery.getByRole("img", { name: "images/card.png", exact: true }),
  ).toBeVisible();
  expect(imageRequests).not.toContain(11);
  expect(offsets).not.toContain(12);
  await gallery
    .getByRole("button", { name: "View image 12", exact: true })
    .scrollIntoViewIfNeeded();
  await expect(
    gallery.getByRole("img", { name: "images/card-11.png", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(
    gallery.getByRole("button", { name: "View image 13", exact: true }),
  ).toBeAttached();
  expect(offsets).toContain(12);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(gallery.getByRole("button")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Next", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "View paths", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "images/card-24.png", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(writes).toEqual([]);
});
