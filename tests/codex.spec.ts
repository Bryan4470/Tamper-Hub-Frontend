import { expect, test } from "@playwright/test";

test("Codex connects explicitly and submits only the selected skill and question", async ({
  page,
}) => {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ json: { items: [] } }),
  );
  const requests: string[] = [];
  await page.route("**/studio-api/v1/codex/**", async (route) => {
    requests.push(new URL(route.request().url()).pathname);
    expect(route.request().headers()["x-tamper-codex-token"]).toBe(
      "test-access",
    );
    if (route.request().method() === "GET")
      return route.fulfill({
        json: {
          skills: ["summarize-predictions"],
          roots: ["/mnt5/fixtures"],
          signedIn: true,
        },
      });
    expect(route.request().postDataJSON()).toEqual({
      skill: "summarize-predictions",
      question: "Count the cards in sample.csv",
    });
    return route.fulfill({ json: { answer: "sample.csv contains 3 rows." } });
  });
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: "Codex", exact: true })
    .click();
  expect(requests).toEqual([]);
  await page.getByLabel("Workspace access token").fill("test-access");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await page
    .getByLabel("Skill", { exact: true })
    .selectOption("summarize-predictions");
  await page
    .getByLabel("Question or skill instructions")
    .fill("Count the cards in sample.csv");
  expect(requests).toHaveLength(1);
  await page.getByRole("button", { name: "Run skill" }).click();
  await expect(
    page.getByRole("region", { name: "Codex answer" }),
  ).toContainText("3 rows");
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByLabel("Workspace access token")).toHaveValue("");
});
