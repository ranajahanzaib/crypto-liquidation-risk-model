"use client";

import { ArrowLeft, Download, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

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
type Result = {
  as_of: string | null;
  window_start: string | null;
  total: number;
  page: number;
  limit: number;
  venues?: string[];
  events: Event[];
  error?: string;
};
const money = (x: number) =>
  x >= 1e6
    ? `$${(x / 1e6).toFixed(2)}M`
    : x >= 1e3
      ? `$${(x / 1e3).toFixed(1)}K`
      : `$${x.toFixed(2)}`;

export default function LiquidationsExplorer() {
  const [query, setQuery] = useState("");
  const [venue, setVenue] = useState("all");
  const [direction, setDirection] = useState("all");
  const [minNotional, setMinNotional] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Result | null>(null);
  const params = useMemo(() => {
    const p = new URLSearchParams({ page: String(page), limit: "50" });
    if (query) p.set("market", query);
    if (venue !== "all") p.set("venue", venue);
    if (direction !== "all") p.set("direction", direction);
    if (minNotional) p.set("minNotional", minNotional);
    if (start) p.set("start", start);
    if (end) p.set("end", end);
    return p;
  }, [page, query, venue, direction, minNotional, start, end]);
  useEffect(() => {
    let active = true;
    fetch(`/api/liquidations?${params}`)
      .then((r) => r.json())
      .then((data) => {
        if (active) setResult(data);
      })
      .catch(() => {
        if (active)
          setResult({
            as_of: null,
            window_start: null,
            total: 0,
            page,
            limit: 50,
            events: [],
            error: "Unable to read the local liquidation snapshot.",
          });
      });
    return () => {
      active = false;
    };
  }, [params, page]);
  const current = result?.events ?? [];
  const visibleNotional = current.reduce(
    (sum, event) => sum + event.fill_notional_usdc,
    0,
  );
  const longs = current.filter((event) =>
    event.direction.toLowerCase().includes("long"),
  ).length;
  const shorts = current.filter((event) =>
    event.direction.toLowerCase().includes("short"),
  ).length;
  const filterChange = (update: () => void) => {
    update();
    setPage(1);
  };
  const exportCsv = () => {
    const p = new URLSearchParams(params);
    p.set("format", "csv");
    window.location.href = `/api/liquidations?${p}`;
  };
  const formatTime = (value: string) =>
    new Date(value).toLocaleString("en-US", {
      timeZone: "UTC",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }) + " UTC";
  return (
    <main className="market-page liquidation-page">
      <header className="market-head">
        <div>
          <Link href="/" className="market-back">
            <ArrowLeft size={14} /> Risk overview
          </Link>
          <div className="market-eyebrow">HISTORICAL SOURCE EVENTS</div>
          <h1>Liquidations explorer</h1>
          <p>
            Observed liquidation fills from the local archive window. A row is a
            fill, not a unique liquidation event, position value, or trader
            loss.
          </p>
        </div>
        <button
          className="primary"
          onClick={exportCsv}
          disabled={!result?.total}
        >
          <Download size={15} /> Export filtered CSV
        </button>
      </header>
      <section className="market-summary">
        <article>
          <span>OBSERVED FILLS</span>
          <b>{result?.total.toLocaleString() ?? "—"}</b>
        </article>
        <article>
          <span>PAGE NOTIONAL · USDC</span>
          <b>{money(visibleNotional)}</b>
        </article>
        <article>
          <span>LONG-DIRECTION FILLS · PAGE</span>
          <b>{longs.toLocaleString()}</b>
        </article>
        <article>
          <span>SHORT-DIRECTION FILLS · PAGE</span>
          <b>{shorts.toLocaleString()}</b>
        </article>
      </section>
      <section className="market-panel">
        <div className="liquidation-filter">
          <label className="market-search">
            <Search size={16} />
            <input
              value={query}
              aria-label="Search market"
              placeholder="Market or venue-aware identifier"
              onChange={(e) => filterChange(() => setQuery(e.target.value))}
            />
          </label>
          <select
            aria-label="Filter by venue"
            value={venue}
            onChange={(e) => filterChange(() => setVenue(e.target.value))}
          >
            <option value="all">All venues</option>
            {(result?.venues ?? []).map((dex) => (
              <option key={dex}>{dex}</option>
            ))}
          </select>
          <select
            aria-label="Filter by liquidation direction"
            value={direction}
            onChange={(e) => filterChange(() => setDirection(e.target.value))}
          >
            <option value="all">Both directions</option>
            <option value="long">Close Long</option>
            <option value="short">Close Short</option>
          </select>
          <label className="notional-filter">
            Min fill notional
            <input
              type="number"
              min="0"
              step="1000"
              value={minNotional}
              onChange={(e) =>
                filterChange(() => setMinNotional(e.target.value))
              }
              aria-label="Minimum fill notional in USDC"
              placeholder="0 USDC"
            />
          </label>
          <label className="date-filter">
            From date
            <input
              type="date"
              value={start}
              onChange={(e) => filterChange(() => setStart(e.target.value))}
              aria-label="Filter from date"
            />
          </label>
          <label className="date-filter">
            To date
            <input
              type="date"
              value={end}
              onChange={(e) => filterChange(() => setEnd(e.target.value))}
              aria-label="Filter to date"
            />
          </label>
        </div>
        <div className="event-window">
          Snapshot window:{" "}
          {result?.window_start
            ? formatTime(result.window_start)
            : "not available"}{" "}
          to {result?.as_of ? formatTime(result.as_of) : "not available"} ·{" "}
          {result?.error ?? "USDC quote-denominated perpetual fills"}
        </div>
        <div
          className="market-table-wrap"
          role="region"
          aria-label="Historical liquidation fills"
          tabIndex={0}
        >
          <table className="market-table event-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Market</th>
                <th>Direction</th>
                <th>Method</th>
                <th>Execution price</th>
                <th>Mark price</th>
                <th>Size</th>
                <th>Fill notional · USDC</th>
                <th>Trade ID</th>
              </tr>
            </thead>
            <tbody>
              {current.map((event, index) => {
                const coin = event.coin.startsWith(`${event.dex}:`)
                  ? event.coin.slice(event.dex.length + 1)
                  : event.coin;
                const marketId = event.coin.startsWith(`${event.dex}:`)
                  ? event.coin
                  : `${event.dex}:${event.coin}`;
                return (
                  <tr
                    key={`${event.trade_id ?? event.tx_hash ?? event.timestamp}-${index}`}
                  >
                    <td>{formatTime(event.timestamp)}</td>
                    <td>
                      <b>{coin}</b>
                      <small>{marketId}</small>
                    </td>
                    <td
                      className={
                        event.direction.toLowerCase().includes("long")
                          ? "positive"
                          : "negative"
                      }
                    >
                      {event.direction}
                    </td>
                    <td>{event.liquidation_method ?? "—"}</td>
                    <td className="numeric">
                      {event.execution_price.toLocaleString("en-US", {
                        maximumFractionDigits: 8,
                      })}
                    </td>
                    <td className="numeric">
                      {event.liquidation_mark_price == null
                        ? "—"
                        : event.liquidation_mark_price.toLocaleString("en-US", {
                            maximumFractionDigits: 8,
                          })}
                    </td>
                    <td className="numeric">
                      {event.size.toLocaleString("en-US", {
                        maximumFractionDigits: 8,
                      })}
                    </td>
                    <td className="numeric">
                      {money(event.fill_notional_usdc)}
                    </td>
                    <td className="numeric">{event.trade_id ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {current.length === 0 && (
            <div className="market-empty">
              {result?.error ??
                "No source liquidation fills match these filters."}
            </div>
          )}
        </div>
        <div className="market-pagination">
          <span>
            Showing{" "}
            {current.length
              ? `${(page - 1) * 50 + 1}–${Math.min(page * 50, result?.total ?? 0)} of ${result?.total.toLocaleString()}`
              : "0 fills"}{" "}
            · fill counts are not unique events
          </span>
          <div>
            <button
              className="secondary"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </button>
            <span>
              Page {page} of {Math.max(1, Math.ceil((result?.total ?? 0) / 50))}
            </span>
            <button
              className="secondary"
              disabled={page * 50 >= (result?.total ?? 0)}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </section>
      <p className="market-footnote">
        Execution price, mark price, size, and source method remain separate
        fields. Notional is source execution price multiplied by size for the
        sampled USDC-quoted partitions. Rows are not deduplicated into positions
        or accounts.
      </p>
    </main>
  );
}
