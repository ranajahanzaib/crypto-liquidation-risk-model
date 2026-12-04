"use client";

import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  ChevronDown,
  CircleHelp,
  Database,
  Download,
  ExternalLink,
  Gauge,
  Grid2X2,
  Layers3,
  Menu,
  Search,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Waves,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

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
type Payload = {
  product: string;
  mode: string;
  as_of?: string;
  window_hours?: number;
  coverage: {
    candle_files: number;
    liquidation_files: number;
    market_rows: number;
  };
  markets: Market[];
  forecast_status: string;
  disclaimer: string;
};
const nav: { title: string; items: [string, any, string][] }[] = [
  {
    title: "COMMAND",
    items: [
      ["Risk overview", Activity, "top"],
      ["Market universe", Grid2X2, "/markets"],
      ["Risk heatmap", Layers3, "/heatmap"],
      ["Liquidation tape", Waves, "/liquidations"],
    ],
  },
  {
    title: "RESEARCH",
    items: [
      ["Model evaluation", Gauge, "/models"],
      ["Data observatory", Database, "/data-health"],
      ["Source methodology", CircleHelp, "/methodology"],
    ],
  },
];
const money = (x: number) =>
  x >= 1e9
    ? `$${(x / 1e9).toFixed(2)}B`
    : x >= 1e6
      ? `$${(x / 1e6).toFixed(2)}M`
      : x >= 1e3
        ? `$${(x / 1e3).toFixed(1)}K`
        : `$${x.toFixed(0)}`;
const pct = (x: number | null | undefined) =>
  x == null ? "—" : `${(x * 100).toFixed(2)}%`;
const symbol = (m: Market) =>
  m.coin.startsWith(`${m.dex}:`) ? m.coin.slice(m.dex.length + 1) : m.coin;

export default function Home() {
  const [data, setData] = useState<Payload | null>(null),
    [query, setQuery] = useState(""),
    [venue, setVenue] = useState("all"),
    [sort, setSort] = useState<"notional" | "volume" | "return">("notional"),
    [mobile, setMobile] = useState(false),
    [error, setError] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    fetch("/api/overview")
      .then((r) => r.json())
      .then(setData)
      .catch(() => setError("Unable to read the local data snapshot."));
  }, []);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const rows = useMemo(() => {
    if (!data) return [];
    return data.markets
      .filter(
        (m) =>
          (venue === "all" || m.dex === venue) &&
          `${m.coin} ${m.dex}`.toLowerCase().includes(query.toLowerCase()),
      )
      .sort((a, b) =>
        sort === "volume"
          ? b.observed_volume_latest_minute - a.observed_volume_latest_minute
          : sort === "return"
            ? Math.abs(b.return_24h_available_window) -
              Math.abs(a.return_24h_available_window)
            : b.liquidation_fill_notional_24h_available_window -
              a.liquidation_fill_notional_24h_available_window,
      );
  }, [data, query, venue, sort]);
  const universe = data?.markets ?? [];
  const total = universe.reduce(
      (s, m) => s + m.liquidation_fill_notional_24h_available_window,
      0,
    ),
    positive = universe.filter((m) => m.return_24h_available_window > 0).length;
  return (
    <main className="shell">
      <aside className={`sidebar ${mobile ? "open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">
            <Activity size={19} />
          </div>
          <div>
            <b>LIQUIDATION</b>
            <span>INTELLIGENCE</span>
          </div>
          <button
            className="mobile-close"
            onClick={() => setMobile(false)}
            aria-label="Close menu"
          >
            ×
          </button>
        </div>
        <div className="workspace">
          <span className="venue-icon">H</span>
          <div>
            <b>Hyperliquid</b>
            <small>Perpetual markets</small>
          </div>
          <ChevronDown size={15} />
        </div>
        {nav.map((group) => (
          <section className="nav-group" key={group.title}>
            <label>{group.title}</label>
            {group.items.map(([name, Icon, target], i) => (
              <button
                className={`nav-item ${group.title === "COMMAND" && i === 0 ? "active" : ""}`}
                key={name}
                onClick={() => {
                  if (target.startsWith("/")) window.location.href = target;
                  else
                    document
                      .getElementById(target)
                      ?.scrollIntoView({ behavior: "smooth" });
                  setMobile(false);
                }}
              >
                <Icon size={16} />
                <span>{name}</span>
                {name === "Risk overview" && <i />}
              </button>
            ))}
          </section>
        ))}
        <div className="side-bottom">
          <div className="status-card">
            <div className="status-dot" />
            <span>Historical data mode</span>
            <small>Local source snapshot</small>
          </div>
          <a
            className="nav-item"
            href="https://huggingface.co/datasets/Hydromancer/hyperliquid-reservoir"
          >
            <Settings2 size={16} />
            <span>Source &amp; license</span>
          </a>
          <div className="profile">
            <div className="avatar">LI</div>
            <div>
              <b>Research terminal</b>
              <small>Local workspace</small>
            </div>
            <ChevronDown size={15} />
          </div>
        </div>
      </aside>
      <section className="main">
        <header className="topbar">
          <button
            className="hamburger"
            onClick={() => setMobile(!mobile)}
            aria-label="Toggle navigation"
          >
            <Menu size={20} />
          </button>
          <div className="crumb">
            <span>MARKET INTELLIGENCE</span>
            <i>/</i>
            <b>RISK OVERVIEW</b>
          </div>
          <div className="top-actions">
            <span className="mode">
              <i /> HISTORICAL MODE
            </span>
            <button className="icon-btn" aria-label="Notifications">
              <Bell size={17} />
            </button>
            <button className="help-btn">
              <CircleHelp size={15} /> Help
            </button>
          </div>
        </header>
        <div className="content" id="top">
          <div className="page-title">
            <div>
              <div className="eyebrow">
                <span className="pulse" /> OBSERVED MARKET CONDITIONS{" "}
                <span className="sep">/</span> HYPERLIQUID PERPS
              </div>
              <h1>Risk overview</h1>
              <p>
                Historical market stress and liquidation activity across the
                observed universe.
              </p>
            </div>
            <div className="title-actions">
              <a
                className="secondary"
                href="/api/overview"
                download="liquidation-overview.json"
              >
                <Download size={15} /> Export snapshot
              </a>
              <a
                className="primary"
                href="https://huggingface.co/datasets/Hydromancer/hyperliquid-reservoir"
              >
                <ExternalLink size={15} /> Data source
              </a>
            </div>
          </div>
          <div className="notice" id="methodology">
            <div className="notice-icon">
              <ShieldAlert size={17} />
            </div>
            <p>
              <b>Historical observations only.</b> This terminal displays
              records from locally ingested source files. No live forecast is
              available. Liquidation fills are not unique positions or trader
              losses.
            </p>
            <a
              href="https://huggingface.co/datasets/Hydromancer/hyperliquid-reservoir#dataset-card"
              className="notice-link"
            >
              SOURCE NOTES <ExternalLink size={12} />
            </a>
          </div>
          <div className="snapshot-line">
            <span>
              <i className="green-dot" /> SOURCE SNAPSHOT
            </span>
            <span>
              {data?.as_of
                ? new Date(data.as_of).toLocaleString("en-US", {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: "UTC",
                  }) + " UTC"
                : "AWAITING LOCAL DATA"}
            </span>
            <span className="line" />
            <button onClick={() => location.reload()}>
              <Activity size={13} /> Refresh snapshot
            </button>
          </div>
          <div className="metric-grid">
            <Metric
              label="LIQUIDATION FILL NOTIONAL · USDC"
              value={data ? money(total) : "—"}
              note="Observed USDC-denominated fills"
              icon={<Waves size={16} />}
              tone="red"
            />
            <Metric
              label="MARKETS IN SNAPSHOT"
              value={data?.coverage.market_rows?.toLocaleString() ?? "—"}
              note="Perpetuals with candle observations"
              icon={<Grid2X2 size={16} />}
              tone="blue"
            />
            <Metric
              label="OBSERVED LIQUIDATION FILLS"
              value={
                data
                  ? universe
                      .reduce(
                        (s, m) => s + m.liquidation_fills_24h_available_window,
                        0,
                      )
                      .toLocaleString()
                  : "—"
              }
              note="Rows may share one liquidation event"
              icon={<Activity size={16} />}
              tone="amber"
            />
            <Metric
              label="POSITIVE RETURN MARKETS"
              value={data ? `${positive} / ${universe.length}` : "—"}
              note="Within each local 24h window"
              icon={<ArrowUpRight size={16} />}
              tone="green"
            />
          </div>
          <div className="grid-two">
            <section className="panel chart-panel" id="risk-heatmap">
              <div className="panel-head">
                <div>
                  <h2>Market stress map</h2>
                  <p>Observed 24h return and liquidation fill notional</p>
                </div>
                <span className="small-select">24H OBSERVATION WINDOW</span>
              </div>
              <div className="chart-legend">
                <span>Tile color is decorative</span>
                <span>Tile size is equal across markets</span>
                <em>NO PREDICTIVE SCORE</em>
              </div>
              {rows.length ? (
                <div className="treemap">
                  {rows.slice(0, 14).map((m, i) => (
                    <button
                      key={m.market_id}
                      onClick={() => {
                        setQuery(m.coin);
                        document
                          .getElementById("market-universe")
                          ?.scrollIntoView({ behavior: "smooth" });
                      }}
                      className={`tile tile-${i % 5}`}
                    >
                      <b>{symbol(m)}</b>
                      <span>{pct(m.return_24h_available_window)}</span>
                      <small>
                        {money(
                          m.liquidation_fill_notional_24h_available_window,
                        )}{" "}
                        liq.
                      </small>
                    </button>
                  ))}
                </div>
              ) : (
                <Empty
                  title="No observed market snapshot"
                  detail="Run the data workflow to populate this view with sourced observations."
                />
              )}
              <div className="chart-footer">
                <span>
                  <span className="tiny-dot" /> Values are calculated from local
                  candle and liquidation files
                </span>
                <span>Historical window ends at last ingested minute</span>
              </div>
            </section>
            <section className="panel activity-panel" id="liquidation-tape">
              <div className="panel-head">
                <div>
                  <h2>Liquidation activity</h2>
                  <p>Observed fill notional by market</p>
                </div>
                <span className="chart-label">HISTORICAL WINDOW</span>
              </div>
              {rows.length ? (
                <div className="bar-chart">
                  {rows.slice(0, 8).map((m, i) => (
                    <div className="bar-row" key={m.market_id}>
                      <span className="bar-label">{symbol(m)}</span>
                      <div className="bar-track">
                        <div
                          className={`bar b${i % 4}`}
                          style={{
                            width: `${Math.max(2, (m.liquidation_fill_notional_24h_available_window / Math.max(1, ...rows.slice(0, 8).map((x) => x.liquidation_fill_notional_24h_available_window))) * 100)}%`,
                          }}
                        />
                      </div>
                      <b>
                        {money(
                          m.liquidation_fill_notional_24h_available_window,
                        )}
                      </b>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty
                  title="No liquidation records available"
                  detail="The chart will reflect real local liquidation rows after ingestion."
                />
              )}
              <div className="activity-foot">
                <div>
                  <small>LONG SIDE FILLS</small>
                  <b>
                    {data
                      ? money(
                          rows.reduce(
                            (s, m) => s + m.long_liquidation_notional,
                            0,
                          ),
                        )
                      : "—"}
                  </b>
                </div>
                <div>
                  <small>SHORT SIDE FILLS</small>
                  <b>
                    {data
                      ? money(
                          rows.reduce(
                            (s, m) => s + m.short_liquidation_notional,
                            0,
                          ),
                        )
                      : "—"}
                  </b>
                </div>
                <span>Side attribution follows source fill direction.</span>
              </div>
            </section>
          </div>
          <section className="panel table-panel" id="market-universe">
            <div className="panel-head table-heading">
              <div>
                <h2>Market universe</h2>
                <p>Observed market conditions · venue-aware identifiers</p>
              </div>
              <div className="table-tools">
                <label className="search">
                  <Search size={15} />
                  <input
                    ref={searchRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search markets"
                    aria-label="Search markets"
                  />
                  <kbd aria-hidden="true">⌘ K</kbd>
                </label>
                <select
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  aria-label="Filter by venue"
                >
                  <option value="all">All venues</option>
                  {Array.from(new Set(data?.markets.map((m) => m.dex) || []))
                    .sort()
                    .map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                </select>
                <button
                  className="filter-btn"
                  onClick={() => {
                    setQuery("");
                    setVenue("all");
                  }}
                >
                  <SlidersHorizontal size={14} /> Reset
                </button>
              </div>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>
                      MARKET{" "}
                      <button
                        onClick={() => setSort("volume")}
                        aria-label="Sort by market"
                      >
                        ↕
                      </button>
                    </th>
                    <th>VENUE</th>
                    <th>LAST PRICE</th>
                    <th>
                      24H RETURN{" "}
                      <button
                        onClick={() => setSort("return")}
                        aria-label="Sort by return"
                      >
                        ↕
                      </button>
                    </th>
                    <th>24H REALIZED VOL.</th>
                    <th>
                      LIQ. FILL NOTIONAL · USDC{" "}
                      <button
                        onClick={() => setSort("notional")}
                        aria-label="Sort by liquidation notional"
                      >
                        ↕
                      </button>
                    </th>
                    <th>FILL COUNT</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 15).map((m) => (
                    <tr key={m.market_id}>
                      <td>
                        <div className="asset">
                          <span className="coin-icon">
                            {symbol(m).slice(0, 1)}
                          </span>
                          <b>{symbol(m)}</b>
                          <small>{m.market_id}</small>
                        </div>
                      </td>
                      <td>
                        <span className="venue-tag">{m.dex}</span>
                      </td>
                      <td className="mono">
                        {Number(m.last_observed_price).toLocaleString("en-US", {
                          maximumFractionDigits: 5,
                        })}
                        <small className="observed-time">
                          {new Date(m.last_observed_minute).toLocaleString(
                            "en-US",
                            {
                              month: "short",
                              day: "2-digit",
                              hour: "2-digit",
                              minute: "2-digit",
                              timeZone: "UTC",
                            },
                          )}{" "}
                          UTC
                        </small>
                      </td>
                      <td
                        className={
                          m.return_24h_available_window >= 0
                            ? "positive"
                            : "negative"
                        }
                      >
                        {m.return_24h_available_window >= 0 ? (
                          <ArrowUpRight size={13} />
                        ) : (
                          <ArrowDownRight size={13} />
                        )}{" "}
                        {pct(m.return_24h_available_window)}
                      </td>
                      <td className="mono">
                        {pct(m.realized_volatility_available_window)}
                      </td>
                      <td className="mono">
                        {money(
                          m.liquidation_fill_notional_24h_available_window,
                        )}
                      </td>
                      <td className="mono">
                        {m.liquidation_fills_24h_available_window.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && (
                <div className="empty-table">
                  <Empty
                    title={error || "Local dataset is not loaded"}
                    detail="Use the real-data workflow documented below. No values are fabricated for this view."
                  />
                </div>
              )}
            </div>
            <div className="table-foot">
              <span>
                Showing{" "}
                {rows.length
                  ? `1–${Math.min(15, rows.length)} of ${rows.length}`
                  : "0 markets"}{" "}
                · Local history only
              </span>
              <span>Fill count is not unique position count</span>
            </div>
          </section>
          <div className="bottom-grid">
            <section className="panel model-card" id="model-evaluation">
              <div className="panel-head">
                <div>
                  <h2>Forecast service</h2>
                  <p>Probability outputs require an evaluated local model</p>
                </div>
                <Sparkles size={16} className="muted-icon" />
              </div>
              <div className="model-empty">
                <div className="model-icon">
                  <Gauge size={20} />
                </div>
                <div>
                  <b>Forecast unavailable</b>
                  <span>
                    No validated local inference artifact is installed.
                  </span>
                </div>
              </div>
              <div className="model-meta">
                <span>STATUS</span>
                <b>
                  <i className="gray-dot" /> NOT CONFIGURED
                </b>
                <span>HORIZON</span>
                <b>15 MIN</b>
                <span>MODEL</span>
                <b>—</b>
              </div>
            </section>
            <section className="panel data-card" id="data-observatory">
              <div className="panel-head">
                <div>
                  <h2>Data observatory</h2>
                  <p>Ingestion coverage from local manifest</p>
                </div>
                <Database size={16} className="muted-icon" />
              </div>
              <div className="dataset-list">
                {[
                  ["Minute candles", "candle_files"],
                  ["Liquidation fills", "liquidation_files"],
                  ["Perpetual orderbooks", "orderbook_files"],
                  ["Perpetual fills", "fill_files"],
                ].map(([label, key]) => (
                  <div key={key}>
                    <span>
                      <i
                        className={
                          (data?.coverage as any)?.[key] > 0
                            ? "green-dot"
                            : "gray-dot"
                        }
                      />
                      {label}
                    </span>
                    <b>{(data?.coverage as any)?.[key] ?? 0}</b>
                    <small>files</small>
                  </div>
                ))}
              </div>
              <a
                className="source-link"
                href="https://huggingface.co/datasets/Hydromancer/hyperliquid-reservoir"
              >
                Review source and license <ExternalLink size={13} />
              </a>
            </section>
          </div>
          <footer>
            <span>
              LIQUIDATION INTELLIGENCE <i>v0.1</i>
            </span>
            <span>For research and risk monitoring · Not a trading system</span>
            <span>
              Source attribution: Hydromancer Hyperliquid Reservoir · CC BY 4.0
            </span>
          </footer>
        </div>
      </section>
    </main>
  );
}

function Metric({
  label,
  value,
  note,
  icon,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  icon: React.ReactNode;
  tone: string;
}) {
  return (
    <section className="metric">
      <div className="metric-top">
        <span>{label}</span>
        <i className={`metric-icon ${tone}`}>{icon}</i>
      </div>
      <b className="metric-value">{value}</b>
      <small>{note}</small>
      <div className="metric-rule" />
    </section>
  );
}
function Empty({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="empty">
      <div>
        <Database size={17} />
      </div>
      <b>{title}</b>
      <span>{detail}</span>
    </div>
  );
}
