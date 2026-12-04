import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const browser = await chromium.launch({ headless: true });
await mkdir("docs/screenshots", { recursive: true });
for (const { name, route, width, height } of [
  {
    name: "risk-command-center-desktop.png",
    route: "/",
    width: 1440,
    height: 1100,
  },
  {
    name: "risk-command-center-mobile.png",
    route: "/",
    width: 390,
    height: 844,
  },
  {
    name: "market-risk-explorer-desktop.png",
    route: "/markets",
    width: 1440,
    height: 1100,
  },
  {
    name: "market-stress-heatmap-desktop.png",
    route: "/heatmap",
    width: 1440,
    height: 1100,
  },
  {
    name: "market-detail-desktop.png",
    route: "/markets/hyperliquid%3ABTC",
    width: 1440,
    height: 1100,
  },
  {
    name: "data-observatory-desktop.png",
    route: "/data-health",
    width: 1440,
    height: 1100,
  },
  {
    name: "liquidations-explorer-desktop.png",
    route: "/liquidations",
    width: 1440,
    height: 1100,
  },
  {
    name: "model-reports-desktop.png",
    route: "/models",
    width: 1440,
    height: 1100,
  },
  {
    name: "research-methodology-desktop.png",
    route: "/methodology",
    width: 1440,
    height: 1100,
  },
]) {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1,
  });
  await page.goto(`http://127.0.0.1:3100${route}`, {
    waitUntil: "networkidle",
  });
  await page.locator("h1").waitFor();
  await page.screenshot({ path: `docs/screenshots/${name}`, fullPage: true });
  await page.close();
}
await browser.close();
