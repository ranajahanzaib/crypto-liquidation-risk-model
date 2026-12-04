import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("shows historical-only mode and never invents a forecast", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Risk overview" }),
  ).toBeVisible();
  await expect(page.getByText(/Historical observations only/)).toBeVisible();
  await expect(page.getByText("Forecast unavailable")).toBeVisible();
  await expect(page.getByRole("link", { name: "Data source" })).toHaveAttribute(
    "href",
    /huggingface\.co\/datasets/,
  );
});

test("market search and reset operate on the loaded snapshot", async ({
  page,
}) => {
  const snapshotResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/overview"),
  );
  await page.goto("/");
  const snapshot = await (await snapshotResponse).json();
  const rows = page.locator("#market-universe tbody tr");
  if (!snapshot.markets?.length) {
    await expect(page.getByText("Local dataset is not loaded")).toBeVisible();
    await expect(page.getByText(/0 markets/)).toBeVisible();
    return;
  }
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  const search = page.getByRole("textbox", { name: "Search markets" });
  await search.fill("this-market-does-not-exist");
  await expect(page.getByText(/0 markets/)).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect.poll(() => rows.count()).toBe(count);
});

test("market explorer filters real observations and exports the selected rows", async ({
  page,
}) => {
  await page.goto("/markets");
  await expect(
    page.getByRole("heading", { name: "Market risk explorer" }),
  ).toBeVisible();
  const rows = page.locator(".market-table tbody tr");
  if ((await rows.count()) === 0) {
    await expect(
      page.getByText(/No markets match the current filters/),
    ).toBeVisible();
    return;
  }
  const marketId = await rows
    .first()
    .locator("td")
    .first()
    .locator("small")
    .innerText();
  await page.getByRole("textbox", { name: "Search markets" }).fill(marketId);
  await expect(rows.first()).toContainText(marketId);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export filtered CSV" }).click();
  expect((await download).suggestedFilename()).toBe(
    "liquidation-market-snapshot.csv",
  );
});

test("observed heatmap filters and links to venue-aware market detail", async ({
  page,
}) => {
  await page.goto("/heatmap");
  await expect(
    page.getByRole("heading", { name: "Market stress heatmap" }),
  ).toBeVisible();
  await expect(
    page.getByText("OBSERVED VALUES · NOT A FORECAST"),
  ).toBeVisible();
  const tiles = page.locator(".market-heatmap a");
  if ((await tiles.count()) === 0) {
    await expect(page.getByText(/No observed markets match/)).toBeVisible();
    return;
  }
  const target = await tiles.first().getAttribute("href");
  expect(target).toMatch(/^\/markets\//);
  await tiles.first().click();
  await expect(page).toHaveURL(
    new RegExp(target!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  );
  await expect(page.getByText(/Forecast unavailable/)).toBeVisible();
});

test("market detail keeps observed fills separate from forecast risk", async ({
  page,
}) => {
  await page.goto("/markets");
  const links = page.locator(".market-table tbody a.market-detail-link");
  if ((await links.count()) === 0) {
    await expect(page.getByText(/No markets match/)).toBeVisible();
    return;
  }
  await links.first().click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Recent source liquidation fills" }),
  ).toBeVisible();
  await expect(page.getByText(/Forecast unavailable/)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Market explorer" }),
  ).toHaveAttribute("href", "/markets");
});

test("data observatory renders the local source manifest and empty state", async ({
  page,
}) => {
  await page.goto("/data-health");
  await expect(
    page.getByRole("heading", { name: "Data observatory" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Dataset partition coverage" }),
  ).toBeVisible();
  const files = page.locator(".manifest-table tbody tr");
  if (await files.count()) await expect(files.first()).toBeVisible();
  else
    await expect(
      page.getByText(/No ingestion manifest is available/),
    ).toBeVisible();
});

test("liquidations explorer filters source fills and exports filtered CSV", async ({
  page,
}) => {
  const snapshotResponse = page.waitForResponse((response) =>
    response.url().includes("/api/liquidations"),
  );
  await page.goto("/liquidations");
  const snapshot = await (await snapshotResponse).json();
  await expect(
    page.getByRole("heading", { name: "Liquidations explorer" }),
  ).toBeVisible();
  const rows = page.locator(".event-table tbody tr");
  if (!snapshot.events?.length) {
    const emptyState = page.locator(".market-empty");
    await expect(emptyState).toBeVisible();
    if (snapshot.error) await expect(emptyState).toContainText(snapshot.error);
    else
      await expect(emptyState).toContainText(
        "No source liquidation fills match these filters.",
      );
    await expect(
      page.getByRole("button", { name: "Export filtered CSV" }),
    ).toBeDisabled();
    return;
  }
  await page.getByRole("textbox", { name: "Search market" }).fill("BTC");
  await expect(rows.first()).toContainText("BTC");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export filtered CSV" }).click();
  expect((await download).suggestedFilename()).toBe("liquidation-fills.csv");
});

test("model reports show only local holdout results and stay distinct from forecasts", async ({
  page,
}) => {
  await page.goto("/models");
  await expect(
    page.getByRole("heading", { name: "Model reports" }),
  ).toBeVisible();
  await expect(
    page.getByText(/Forecast serving remains disabled/),
  ).toBeVisible();
  const rows = page.locator(".model-report-table tbody tr");
  if (await rows.count()) await expect(rows.first()).toBeVisible();
  else
    await expect(
      page.getByText(/No local training reports are present/),
    ).toBeVisible();
});

test("methodology page documents temporal and scientific limits", async ({
  page,
}) => {
  await page.goto("/methodology");
  await expect(
    page.getByRole("heading", { name: "Research methodology" }),
  ).toBeVisible();
  await expect(
    page.getByText(/latest sampled snapshot at or before the decision time/),
  ).toBeVisible();
  await expect(page.getByText(/account margin thresholds/)).toBeVisible();
});

test("layout fits desktop, tablet, and mobile widths", async ({ page }) => {
  for (const width of [1920, 1440, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Risk overview" }),
    ).toBeVisible();
    const dimensions = await page.evaluate(() => ({
      inner: window.innerWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.inner + 1);
  }
});

test("mobile navigation opens and scroll links to the selected section", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await page.getByRole("button", { name: "Data observatory" }).click();
  await expect(page).toHaveURL(/data-health/);
  await expect(
    page.getByRole("heading", { name: "Data observatory" }),
  ).toBeVisible();
});

test("meets automated WCAG 2.2 AA checks on the overview", async ({ page }) => {
  await page.goto("/");
  const audit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(audit.violations).toEqual([]);
});

test("market explorer passes automated WCAG 2.2 AA checks", async ({
  page,
}) => {
  await page.goto("/markets");
  const audit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(audit.violations).toEqual([]);
});

test("liquidations explorer passes automated WCAG 2.2 AA checks", async ({
  page,
}) => {
  await page.goto("/liquidations");
  const audit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(audit.violations).toEqual([]);
});

test("model reports pass automated WCAG 2.2 AA checks", async ({ page }) => {
  await page.goto("/models");
  const audit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(audit.violations).toEqual([]);
});
