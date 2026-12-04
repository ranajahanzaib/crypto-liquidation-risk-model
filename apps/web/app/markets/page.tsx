"use client";

import { Activity, ArrowDown, ArrowUp, Download, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

type Market = {
  coin: string;
  dex: string;
  market_id: string;
  last_observed_price: number;
  last_observed_minute: string;
  observed_volume_latest_minute: number;
  return_24h_available_window: number;
  realized_volatility_available_window: number;
  liquidation_fill_notional_24h_available_window: number;
  liquidation_fills_24h_available_window: number;
  long_liquidation_notional: number;
  short_liquidation_notional: number;
};
type Snapshot = { as_of?: string; markets: Market[]; forecast_status: string };
type Sort = keyof Market;
const money = (value: number) =>
  value >= 1e9
    ? `$${(value / 1e9).toFixed(2)}B`
    : value >= 1e6
      ? `$${(value / 1e6).toFixed(2)}M`
      : value >= 1e3
        ? `$${(value / 1e3).toFixed(1)}K`
        : `$${value.toFixed(0)}`;
const pct = (value: number) => `${(value * 100).toFixed(2)}%`;

export default function MarketExplorer() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [query, setQuery] = useState("");
  const [venue, setVenue] = useState("all");
  const [side, setSide] = useState("all");
  const [sort, setSort] = useState<Sort>(
    "liquidation_fill_notional_24h_available_window",
  );
  const [descending, setDescending] = useState(true);
  const [page, setPage] = useState(0);
  useEffect(() => {
    fetch("/api/overview")
      .then((r) => r.json())
      .then(setSnapshot)
      .catch(() =>
        setSnapshot({ markets: [], forecast_status: "unavailable" }),
      );
  }, []);
  const rows = useMemo(
    () =>
      (snapshot?.markets ?? [])
        .filter(
          (m) =>
            (venue === "all" || m.dex === venue) &&
            (side === "all" ||
              (side === "positive"
                ? m.return_24h_available_window >= 0
                : m.return_24h_available_window < 0)) &&
            `${m.coin} ${m.dex} ${m.market_id}`
              .toLowerCase()
              .includes(query.toLowerCase()),
        )
        .sort((a, b) => {
          const av = a[sort],
            bv = b[sort];
          const order =
            typeof av === "string"
              ? av.localeCompare(String(bv))
              : Number(av) - Number(bv);
          return descending ? -order : order;
        }),
    [snapshot, query, venue, side, sort, descending],
  );
  const pageSize = 25,
    pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const visible = rows.slice(page * pageSize, (page + 1) * pageSize);
  const update = (next: () => void) => {
    next();
    setPage(0);
  };
  const exportCsv = () => {
    const columns: Sort[] = [
      "market_id",
      "coin",
      "dex",
      "last_observed_price",
      "return_24h_available_window",
      "realized_volatility_available_window",
      "observed_volume_latest_minute",
      "liquidation_fill_notional_24h_available_window",
      "liquidation_fills_24h_available_window",
      "long_liquidation_notional",
      "short_liquidation_notional",
    ];
    const csv = [
      columns.join(","),
      ...rows.map((row) =>
        columns.map((col) => JSON.stringify(row[col] ?? "")).join(","),
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "liquidation-market-snapshot.csv";
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <main className="market-page">
      <header className="market-head">
        <div>
          <Link href="/" className="market-back">
            ← Risk overview
          </Link>
          <div className="market-eyebrow">
            <Activity size={13} /> HISTORICAL MARKET RESEARCH
          </div>
          <h1>Market risk explorer</h1>
          <p>
            Sortable and filterable observations from the latest locally
            ingested snapshot. No predicted risk scores are available.
          </p>
        </div>
        <button className="primary" onClick={exportCsv}>
          <Download size={15} /> Export filtered CSV
        </button>
      </header>
      <section className="market-summary">
        <article>
          <span>OBSERVED MARKETS</span>
          <b>{snapshot?.markets.length.toLocaleString() ?? "—"}</b>
        </article>
        <article>
          <span>FILTERED RESULTS</span>
          <b>{rows.length.toLocaleString()}</b>
        </article>
        <article>
          <span>SNAPSHOT AS OF</span>
          <b>
            {snapshot?.as_of
              ? new Date(snapshot.as_of)
                  .toISOString()
                  .replace("T", " ")
                  .slice(0, 16) + " UTC"
              : "Awaiting local data"}
          </b>
        </article>
        <article>
          <span>DATA MODE</span>
          <b>Historical only</b>
        </article>
      </section>
      <section className="market-panel">
        <div className="market-controls">
          <label className="market-search">
            <Search size={16} />
            <input
              value={query}
              onChange={(e) => update(() => setQuery(e.target.value))}
              aria-label="Search markets"
              placeholder="Search coin, venue, or identifier"
            />
          </label>
          <select
            aria-label="Filter by venue"
            value={venue}
            onChange={(e) => update(() => setVenue(e.target.value))}
          >
            <option value="all">All venues</option>
            {Array.from(new Set((snapshot?.markets ?? []).map((m) => m.dex)))
              .sort()
              .map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
          </select>
          <select
            aria-label="Filter by return"
            value={side}
            onChange={(e) => update(() => setSide(e.target.value))}
          >
            <option value="all">All returns</option>
            <option value="positive">Positive</option>
            <option value="negative">Negative</option>
          </select>
          <label className="market-sort">
            Sort by
            <select
              value={sort}
              onChange={(e) => update(() => setSort(e.target.value as Sort))}
            >
              <option value="liquidation_fill_notional_24h_available_window">
                Liquidation notional
              </option>
              <option value="observed_volume_latest_minute">
                Latest minute volume
              </option>
              <option value="return_24h_available_window">24h return</option>
              <option value="realized_volatility_available_window">
                Realized volatility
              </option>
              <option value="coin">Market name</option>
              <option value="last_observed_price">Last price</option>
            </select>
          </label>
          <button
            className="secondary"
            aria-label={`Sort direction ${descending ? "descending" : "ascending"}`}
            onClick={() => setDescending(!descending)}
          >
            {descending ? <ArrowDown size={15} /> : <ArrowUp size={15} />}{" "}
            {descending ? "Descending" : "Ascending"}
          </button>
        </div>
        <div
          className="market-table-wrap"
          role="region"
          aria-label="Market observations table"
          tabIndex={0}
        >
          <table className="market-table">
            <thead>
              <tr>
                {[
                  "Market",
                  "Venue",
                  "Last price",
                  "24h return",
                  "Realized vol.",
                  "Latest minute vol.",
                  "Liquidation notional · USDC",
                  "Observed fills",
                  "Long side · USDC",
                  "Short side · USDC",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((m) => (
                <tr key={m.market_id}>
                  <td>
                    <Link
                      href={`/markets/${encodeURIComponent(m.market_id)}`}
                      className="market-detail-link"
                    >
                      <strong>
                        {m.coin.startsWith(`${m.dex}:`)
                          ? m.coin.slice(m.dex.length + 1)
                          : m.coin}
                      </strong>
                      <small>{m.market_id}</small>
                    </Link>
                  </td>
                  <td>{m.dex}</td>
                  <td className="numeric">
                    {Number(m.last_observed_price).toLocaleString("en-US", {
                      maximumFractionDigits: 7,
                    })}
                  </td>
                  <td
                    className={
                      m.return_24h_available_window >= 0
                        ? "positive"
                        : "negative"
                    }
                  >
                    {pct(m.return_24h_available_window)}
                  </td>
                  <td className="numeric">
                    {pct(m.realized_volatility_available_window)}
                  </td>
                  <td className="numeric">
                    {money(m.observed_volume_latest_minute)}
                  </td>
                  <td className="numeric">
                    {money(m.liquidation_fill_notional_24h_available_window)}
                  </td>
                  <td className="numeric">
                    {m.liquidation_fills_24h_available_window.toLocaleString()}
                  </td>
                  <td className="numeric">
                    {money(m.long_liquidation_notional)}
                  </td>
                  <td className="numeric">
                    {money(m.short_liquidation_notional)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <div className="market-empty">
              No markets match the current filters.
            </div>
          )}
        </div>
        <div className="market-pagination">
          <span>
            Showing{" "}
            {rows.length
              ? `${page * pageSize + 1}–${Math.min((page + 1) * pageSize, rows.length)} of ${rows.length}`
              : "0 markets"}{" "}
            · observed data only
          </span>
          <div>
            <button
              className="secondary"
              disabled={page === 0}
              onClick={() => setPage(Math.max(0, page - 1))}
            >
              Previous
            </button>
            <span>
              Page {page + 1} of {pageCount}
            </span>
            <button
              className="secondary"
              disabled={page + 1 >= pageCount}
              onClick={() => setPage(Math.min(pageCount - 1, page + 1))}
            >
              Next
            </button>
          </div>
        </div>
      </section>
      <p className="market-footnote">
        Liquidation rows are fills and may represent parts of one event.
        Long/short side labels follow source direction. Return and volatility
        use the source window available for each market.
      </p>
    </main>
  );
}
