"use client";

import { ArrowLeft, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

type Market = {
  coin: string;
  dex: string;
  market_id: string;
  last_observed_price: number;
  return_24h_available_window: number;
  realized_volatility_available_window: number;
  liquidation_fill_notional_24h_available_window: number;
  liquidation_fills_24h_available_window: number;
};
type Payload = { as_of?: string; markets: Market[] };
type Measure = "return" | "liquidation";
const money = (x: number) =>
  x >= 1e6
    ? `$${(x / 1e6).toFixed(2)}M`
    : x >= 1e3
      ? `$${(x / 1e3).toFixed(1)}K`
      : `$${x.toFixed(0)}`;
const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
const symbol = (m: Market) =>
  m.coin.startsWith(`${m.dex}:`) ? m.coin.slice(m.dex.length + 1) : m.coin;

export default function Heatmap() {
  const [data, setData] = useState<Payload | null>(null);
  const [query, setQuery] = useState("");
  const [measure, setMeasure] = useState<Measure>("return");
  const [venue, setVenue] = useState("all");
  useEffect(() => {
    fetch("/api/overview")
      .then((r) => r.json())
      .then(setData)
      .catch(() => setData({ markets: [] }));
  }, []);
  const markets = useMemo(() => {
    const rows = (data?.markets ?? []).filter(
      (m) =>
        (venue === "all" || m.dex === venue) &&
        `${m.coin} ${m.dex} ${m.market_id}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    );
    return rows.sort((a, b) =>
      measure === "return"
        ? Math.abs(b.return_24h_available_window) -
          Math.abs(a.return_24h_available_window)
        : b.liquidation_fill_notional_24h_available_window -
          a.liquidation_fill_notional_24h_available_window,
    );
  }, [data, query, measure, venue]);
  const positives = markets.filter(
    (m) => m.return_24h_available_window > 0,
  ).length;
  const max =
    measure === "return"
      ? Math.max(
          0.0001,
          ...markets.map((m) => Math.abs(m.return_24h_available_window)),
        )
      : Math.max(
          1,
          ...markets.map(
            (m) => m.liquidation_fill_notional_24h_available_window,
          ),
        );
  return (
    <main className="market-page heatmap-page">
      <header className="market-head">
        <div>
          <Link href="/" className="market-back">
            <ArrowLeft size={14} /> Risk overview
          </Link>
          <div className="market-eyebrow">
            OBSERVED CROSS-SECTION · HISTORICAL
          </div>
          <h1>Market stress heatmap</h1>
          <p>
            Tile color encodes observed return or liquidation fill notional in
            the locally available 24-hour window. Tile size is equal. Predictive
            liquidation risk is unavailable.
          </p>
        </div>
      </header>
      <section className="market-summary">
        <article>
          <span>MARKETS IN VIEW</span>
          <b>{markets.length.toLocaleString()}</b>
        </article>
        <article>
          <span>POSITIVE AVAILABLE-WINDOW RETURN</span>
          <b>{positives.toLocaleString()}</b>
        </article>
        <article>
          <span>MEASURE</span>
          <b>
            {measure === "return"
              ? "Observed return"
              : "Observed fill notional"}
          </b>
        </article>
        <article>
          <span>AS OF UTC</span>
          <b>
            {data?.as_of
              ? new Date(data.as_of)
                  .toISOString()
                  .replace("T", " ")
                  .slice(0, 16)
              : "No local snapshot"}
          </b>
        </article>
      </section>
      <section className="market-panel">
        <div className="heatmap-controls">
          <label className="market-search">
            <Search size={16} />
            <input
              aria-label="Search heatmap markets"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search market or venue"
            />
          </label>
          <select
            aria-label="Heatmap measure"
            value={measure}
            onChange={(e) => setMeasure(e.target.value as Measure)}
          >
            <option value="return">Color by observed return</option>
            <option value="liquidation">Color by fill notional</option>
          </select>
          <select
            aria-label="Heatmap venue"
            value={venue}
            onChange={(e) => setVenue(e.target.value)}
          >
            <option value="all">All venues</option>
            {Array.from(new Set((data?.markets ?? []).map((m) => m.dex)))
              .sort()
              .map((dex) => (
                <option key={dex}>{dex}</option>
              ))}
          </select>
        </div>
        <div className="heatmap-legend">
          {measure === "return" ? (
            <>
              <span>
                <i className="heat-negative" /> Negative return
              </span>
              <span>
                <i className="heat-neutral" /> Near zero
              </span>
              <span>
                <i className="heat-positive" /> Positive return
              </span>
            </>
          ) : (
            <>
              <span>
                <i className="heat-neutral" /> Lower observed notional
              </span>
              <span>
                <i className="heat-liquidity" /> Higher observed notional
              </span>
            </>
          )}
          <em>OBSERVED VALUES · NOT A FORECAST</em>
        </div>
        {markets.length ? (
          <div className="market-heatmap" aria-label="Observed market heatmap">
            {markets.map((m) => {
              const value =
                measure === "return"
                  ? m.return_24h_available_window
                  : m.liquidation_fill_notional_24h_available_window;
              const intensity = Math.min(
                0.68,
                0.12 + (0.56 * Math.abs(value)) / max,
              );
              const color =
                measure === "return"
                  ? value > 0
                    ? `rgba(80,209,165,${intensity})`
                    : value < 0
                      ? `rgba(240,121,128,${intensity})`
                      : `rgba(141,154,169,.15)`
                  : `rgba(111,164,255,${intensity})`;
              return (
                <Link
                  key={m.market_id}
                  href={`/markets/${encodeURIComponent(m.market_id)}`}
                  className="heat-tile"
                  style={{ backgroundColor: color }}
                  aria-label={`${symbol(m)} on ${m.dex}, observed 24 hour return ${pct(m.return_24h_available_window)}, liquidation fill notional ${money(m.liquidation_fill_notional_24h_available_window)}`}
                >
                  <b>{symbol(m)}</b>
                  <span
                    className={
                      m.return_24h_available_window >= 0
                        ? "positive"
                        : "negative"
                    }
                  >
                    {pct(m.return_24h_available_window)}
                  </span>
                  <small>
                    {m.dex} ·{" "}
                    {money(m.liquidation_fill_notional_24h_available_window)}{" "}
                    liq.
                  </small>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="market-empty">
            No observed markets match the current filters.
          </div>
        )}
        <div className="market-pagination">
          <span>
            Equal-size tiles · sorted by absolute return or observed fill
            notional
          </span>
          <span>
            {data?.as_of
              ? `Last source candle: ${new Date(data.as_of).toLocaleString("en-US", { timeZone: "UTC" })} UTC`
              : "No local snapshot"}
          </span>
        </div>
      </section>
      <p className="market-footnote">
        The color shows a historical observation, not probability, current
        liquidation levels, or a future liquidation map. Notional is summed from
        observed liquidation fills and does not represent unique positions or
        trader losses.
      </p>
    </main>
  );
}
