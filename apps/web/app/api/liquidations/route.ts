import { NextRequest, NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";
type Event = {
  timestamp: string;
  coin: string;
  dex: string;
  direction: string;
  side: string;
  execution_price: number;
  size: number;
  liquidation_mark_price: number | null;
  liquidation_method: string | null;
  tx_hash: string | null;
  order_id: number | null;
  trade_id: number | null;
  fill_notional_usdc: number;
};

export async function GET(request: NextRequest) {
  try {
    let raw: string | undefined;
    for (const file of [
      path.resolve(process.cwd(), "data/derived/liquidations.json"),
      path.resolve(process.cwd(), "../../data/derived/liquidations.json"),
    ]) {
      try {
        raw = await readFile(file, "utf8");
        break;
      } catch {
        /* Try the alternate app-root layout. */
      }
    }
    if (!raw) throw new Error("No liquidation event snapshot");
    const snapshot = JSON.parse(raw) as {
      as_of?: string;
      window_start?: string;
      events: Event[];
    };
    const q = request.nextUrl.searchParams;
    const market = (q.get("market") ?? "").toLowerCase();
    const venue = (q.get("venue") ?? "").toLowerCase();
    const direction = (q.get("direction") ?? "").toLowerCase();
    const rawMinNotional = q.get("minNotional") ?? "0";
    const minNotional = Number(rawMinNotional);
    if (!Number.isFinite(minNotional) || minNotional < 0)
      return NextResponse.json(
        { error: "minNotional must be a non-negative number" },
        { status: 400 },
      );
    const start = q.get("start") ?? "";
    const end = q.get("end") ?? "";
    let endExclusive = "";
    if (end) {
      const parsedEnd = new Date(`${end}T00:00:00Z`);
      if (Number.isNaN(parsedEnd.valueOf()))
        return NextResponse.json(
          { error: "end must be an ISO date" },
          { status: 400 },
        );
      parsedEnd.setUTCDate(parsedEnd.getUTCDate() + 1);
      endExclusive = parsedEnd.toISOString();
    }
    const filtered = snapshot.events.filter(
      (event) =>
        (!market ||
          `${event.coin} ${event.dex} ${event.dex}:${event.coin}`
            .toLowerCase()
            .includes(market)) &&
        (!venue || event.dex.toLowerCase() === venue) &&
        (!direction || event.direction.toLowerCase().includes(direction)) &&
        event.fill_notional_usdc >= minNotional &&
        (!start || event.timestamp >= `${start}T00:00:00Z`) &&
        (!endExclusive || event.timestamp < endExclusive),
    );
    const venues = Array.from(
      new Set(snapshot.events.map((event) => event.dex)),
    ).sort();
    if (q.get("format") === "csv") {
      const columns: (keyof Event)[] = [
        "timestamp",
        "coin",
        "dex",
        "direction",
        "side",
        "execution_price",
        "liquidation_mark_price",
        "size",
        "fill_notional_usdc",
        "liquidation_method",
        "tx_hash",
        "order_id",
        "trade_id",
      ];
      const quote = (value: unknown) =>
        `"${String(value ?? "").replaceAll('"', '""')}"`;
      const csv = [
        columns.join(","),
        ...filtered.map((event) =>
          columns.map((column) => quote(event[column])).join(","),
        ),
      ].join("\n");
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="liquidation-fills.csv"',
          "Cache-Control": "no-store",
        },
      });
    }
    const limit = Math.max(
      1,
      Math.min(200, Number(q.get("limit") ?? 50) || 50),
    );
    const page = Math.max(1, Number(q.get("page") ?? 1) || 1);
    return NextResponse.json(
      {
        as_of: snapshot.as_of,
        window_start: snapshot.window_start,
        total: filtered.length,
        page,
        limit,
        venues,
        events: filtered.slice((page - 1) * limit, page * limit),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      {
        as_of: null,
        window_start: null,
        total: 0,
        page: 1,
        limit: 50,
        events: [],
        error:
          "No local liquidation event snapshot. Run `uv run liquidation snapshot` after ingesting source data.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
}
