"use client";

import { ArrowDownRight, ArrowLeft, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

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
type Event = {
  timestamp: string;
  coin: string;
  dex: string;
  direction: string;
  execution_price: number;
  liquidation_mark_price: number | null;
  size: number;
  liquidation_method: string | null;
  fill_notional_usdc: number;
  trade_id: number | null;
};
type Payload = { markets: Market[]; as_of?: string };
type Events = {
  events: Event[];
  total: number;
  window_start?: string;
  as_of?: string;
};
const money = (x: number) =>
  x >= 1e6
    ? `$${(x / 1e6).toFixed(2)}M`
    : x >= 1e3
      ? `$${(x / 1e3).toFixed(1)}K`
      : `$${x.toFixed(2)}`;
const pct = (x: number) => `${(x * 100).toFixed(2)}%`;

export default function MarketDetail() {
  const params = useParams<{ id: string }>();
  const marketId = decodeURIComponent(params.id);
  const [market, setMarket] = useState<Market | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [eventCount, setEventCount] = useState(0);
  const [asOf, setAsOf] = useState<string>();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/overview").then((r) => r.json() as Promise<Payload>),
      fetch(
        `/api/liquidations?market=${encodeURIComponent(marketId)}&limit=20`,
      ).then((r) => r.json() as Promise<Events>),
    ])
      .then(([snapshot, observed]) => {
        if (!active) return;
        setMarket(
          snapshot.markets.find((row) => row.market_id === marketId) ?? null,
        );
        setEvents(observed.events ?? []);
        setEventCount(observed.total ?? 0);
        setAsOf(snapshot.as_of);
      })
      .catch(() => {
        if (active) setMarket(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [marketId]);
  const symbol = market?.coin.startsWith(`${market.dex}:`)
    ? market.coin.slice(market.dex.length + 1)
    : (market?.coin ?? marketId);
  return (
    <main className="market-page">
      <header className="market-head">
        <div>
          <Link href="/markets" className="market-back">
            <ArrowLeft size={14} /> Market explorer
          </Link>
          <div className="market-eyebrow">HISTORICAL MARKET INTELLIGENCE</div>
          <h1>{symbol}</h1>
          <p>
            {market?.market_id ?? marketId} · observed local source conditions
            only
          </p>
        </div>
      </header>
      {market ? (
        <>
          <div className="market-summary">
            <article>
              <span>LAST OBSERVED PRICE</span>
              <b>
                {market.last_observed_price.toLocaleString("en-US", {
                  maximumFractionDigits: 8,
                })}
              </b>
            </article>
            <article>
              <span>AVAILABLE-WINDOW RETURN</span>
              <b
                className={
                  market.return_24h_available_window >= 0
                    ? "positive"
                    : "negative"
                }
              >
                {market.return_24h_available_window >= 0 ? (
                  <ArrowUpRight size={14} />
                ) : (
                  <ArrowDownRight size={14} />
                )}{" "}
                {pct(market.return_24h_available_window)}
              </b>
            </article>
            <article>
              <span>OBSERVED REALIZED VOLATILITY</span>
              <b>{pct(market.realized_volatility_available_window)}</b>
            </article>
            <article>
              <span>OBSERVED FILL NOTIONAL · USDC</span>
              <b>
                {money(market.liquidation_fill_notional_24h_available_window)}
              </b>
            </article>
          </div>
          <div className="market-summary market-summary-secondary">
            <article>
              <span>VENUE</span>
              <b>{market.dex}</b>
            </article>
            <article>
              <span>OBSERVED FILLS · NOT UNIQUE POSITIONS</span>
              <b>
                {market.liquidation_fills_24h_available_window.toLocaleString()}
              </b>
            </article>
            <article>
              <span>LONG-DIRECTION NOTIONAL · USDC</span>
              <b>{money(market.long_liquidation_notional)}</b>
            </article>
            <article>
              <span>SHORT-DIRECTION NOTIONAL · USDC</span>
              <b>{money(market.short_liquidation_notional)}</b>
            </article>
          </div>
          <section className="market-panel">
            <div className="health-title">
              <div>
                <h2>Recent source liquidation fills</h2>
                <p>
                  {eventCount.toLocaleString()} fills for this venue-aware
                  market in the local event window
                </p>
              </div>
              <span>
                {asOf
                  ? new Date(asOf)
                      .toISOString()
                      .replace("T", " ")
                      .slice(0, 16) + " UTC"
                  : ""}
              </span>
            </div>
            <div
              className="market-table-wrap"
              role="region"
              aria-label="Recent market liquidation fills"
              tabIndex={0}
            >
              <table className="market-table event-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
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
                  {events.map((event, index) => (
                    <tr key={`${event.trade_id ?? event.timestamp}-${index}`}>
                      <td>
                        {new Date(event.timestamp).toLocaleString("en-US", {
                          timeZone: "UTC",
                          month: "short",
                          day: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                          hour12: false,
                        })}{" "}
                        UTC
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
                        {event.liquidation_mark_price?.toLocaleString("en-US", {
                          maximumFractionDigits: 8,
                        }) ?? "—"}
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
                  ))}
                </tbody>
              </table>
              {events.length === 0 && (
                <div className="market-empty">
                  No liquidation fills for this market are in the local event
                  window.
                </div>
              )}
            </div>
            <Link className="source-link" href="/liquidations">
              Open the liquidation fills explorer →
            </Link>
          </section>
          <div className="model-warning">
            <span>
              Forecast unavailable. This page shows observed market conditions
              and historical fills, not account-level risk or a live prediction.
            </span>
          </div>
        </>
      ) : (
        <section className="market-panel">
          {loading ? (
            <div className="market-empty">
              Loading the local market snapshot…
            </div>
          ) : (
            <div className="market-empty">
              No matching market exists in the latest local snapshot. Missing
              markets are not classified as low risk.
            </div>
          )}
        </section>
      )}
    </main>
  );
}
