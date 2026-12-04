import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const apiUrl =
      process.env.LIQUIDATION_API_URL ?? "http://127.0.0.1:8180/api/v1/history";
    try {
      const response = await fetch(apiUrl, {
        cache: "no-store",
        signal: AbortSignal.timeout(1200),
      });
      if (response.ok)
        return NextResponse.json(await response.json(), {
          headers: { "Cache-Control": "no-store" },
        });
    } catch {
      /* Local JSON fallback keeps the research UI usable before Axum starts. */
    }
    let raw: string | undefined;
    for (const file of [
      path.resolve(process.cwd(), "data/derived/dashboard.json"),
      path.resolve(process.cwd(), "../../data/derived/dashboard.json"),
    ]) {
      try {
        raw = await readFile(file, "utf8");
        break;
      } catch {
        /* Try the alternate app-root layout. */
      }
    }
    if (!raw) throw new Error("No local snapshot");
    return NextResponse.json(JSON.parse(raw), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      {
        product: "Liquidation Intelligence",
        mode: "historical_observations",
        forecast_status: "unavailable",
        markets: [],
        coverage: { candle_files: 0, liquidation_files: 0, market_rows: 0 },
        disclaimer:
          "No local source data has been ingested. Start with the documented real-data workflow.",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }
}
