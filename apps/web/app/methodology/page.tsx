import { ArrowLeft, Clock3, Database, ShieldAlert } from "lucide-react";
import Link from "next/link";

export default function Methodology() {
  return (
    <main className="market-page">
      <header className="market-head">
        <div>
          <Link href="/" className="market-back">
            <ArrowLeft size={14} /> Risk overview
          </Link>
          <div className="market-eyebrow">DATA AND MODEL DEFINITIONS</div>
          <h1>Research methodology</h1>
          <p>
            Definitions and limitations behind the historical observation views
            and local baseline research.
          </p>
        </div>
      </header>
      <section className="methodology-grid">
        <article className="market-panel">
          <div className="health-title">
            <div>
              <h2>Source data</h2>
              <p>
                <Database size={12} /> Public Hydromancer Hyperliquid Reservoir
              </p>
            </div>
          </div>
          <ul>
            <li>
              Daily candle and orderbook partitions; monthly liquidation
              partitions; optional, large daily perpetual-fill partitions.
            </li>
            <li>
              Market identity is the pair `(dex, coin)`. Similar tickers at
              different venues are not joined together.
            </li>
            <li>
              Observed liquidation rows are fills. A fill count is not a unique
              position or account count.
            </li>
            <li>
              Sampled orderbook snapshots contain at most the source top-20
              levels and are not continuous full-depth books.
            </li>
          </ul>
          <a
            className="source-link"
            href="https://huggingface.co/datasets/Hydromancer/hyperliquid-reservoir"
          >
            Dataset card and attribution ↗
          </a>
        </article>
        <article className="market-panel">
          <div className="health-title">
            <div>
              <h2>Decision-time features</h2>
              <p>
                <Clock3 size={12} /> Point-in-time availability
              </p>
            </div>
          </div>
          <ul>
            <li>
              A candle labeled at minute start becomes usable at its end minute.
            </li>
            <li>
              Exact-time returns remain missing when the required earlier candle
              is absent.
            </li>
            <li>
              Orderbook values use the latest sampled snapshot at or before the
              decision time.
            </li>
            <li>
              Rolling liquidation features exclude the current decision minute.
              Mark prices from future liquidation events are not predictors.
            </li>
          </ul>
        </article>
        <article className="market-panel">
          <div className="health-title">
            <div>
              <h2>Targets and evaluation</h2>
              <p>Future window `(t, t + H]` · 5, 15, 30, 60 minutes</p>
            </div>
          </div>
          <ul>
            <li>
              Occurrence means one or more observed liquidation fills for the
              same venue-aware market during the future window.
            </li>
            <li>
              Long and short occurrence are separate binary labels; they may
              both be positive.
            </li>
            <li>
              Severe-event notional threshold is the 90th percentile of positive
              training-period window notionals only.
            </li>
            <li>
              Fit, calibration, and holdout are chronological and purged by the
              forecast horizon.
            </li>
          </ul>
          <Link className="source-link" href="/models">
            View local holdout reports →
          </Link>
        </article>
        <article className="market-panel">
          <div className="health-title">
            <div>
              <h2>Risk interpretation</h2>
              <p>
                <ShieldAlert size={12} /> Market activity is not account-level
                risk
              </p>
            </div>
          </div>
          <ul>
            <li>
              Predicted market-level event probability is not an individual
              account's liquidation probability.
            </li>
            <li>
              Executed notional is not collateral loss, realized PnL, or
              liquidated position value.
            </li>
            <li>
              Hyperliquid liquidations are governed by mark-price and margin
              rules. Public market data alone cannot recover account margin
              thresholds.
            </li>
            <li>
              Scenario sensitivity and model explanations are not causal
              forecasts; production inference remains disabled.
            </li>
          </ul>
        </article>
      </section>
      <p className="market-footnote">
        Attribution: Hydromancer Hyperliquid Reservoir, CC BY 4.0. Retain
        attribution and license information when redistributing source or
        derived data.
      </p>
    </main>
  );
}
