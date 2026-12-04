# Liquidation Intelligence

Historical liquidation-risk research terminal and data pipeline for venue-aware Hyperliquid perpetual markets.

The system ingests public [Hydromancer Hyperliquid Reservoir](https://huggingface.co/datasets/Hydromancer/hyperliquid-reservoir) Parquet partitions, validates schemas with DuckDB, builds causal 1-minute features and purged chronological baselines in Python, and serves a local historical-observation API (Rust/Axum) alongside a Next.js research terminal. Forecasts remain explicitly unavailable until a separately trained and validated production inference artifact is configured.

![Liquidation Intelligence risk overview terminal](docs/screenshots/risk-command-center-desktop.png)
_Risk overview terminal (`/`): observed 24h liquidation fill notional, 351 tracked perpetual markets, market stress map, liquidation activity breakdown, and explicit no-forecast status._

## Key capabilities

- **Public Parquet discovery & ingestion (`crates/ingestion`)**: Native Rust CLI for planning and downloading daily candles, monthly liquidations, daily perpetual orderbooks, and opt-in daily fills from Hugging Face with bounded concurrency, retries, resumable partial files, and per-file SHA-256 manifests.
- **Validation & causal research (`liquidation_intelligence/`)**: DuckDB Parquet schema validation, local snapshot generation, a causal 1-minute BTC/ETH/SOL/HYPE feature pipeline with backward as-of order-book features, independent `occurrence`/`long`/`short`/`severe` labels, and calibrated logistic-regression baselines with horizon-purged chronological splits.
- **Historical-observation API (`crates/api`)**: Rust Axum service exposing `/health`, `/api/v1/history`, `/api/v1/markets`, `/api/v1/liquidations`, and `/api/v1/forecasts` (returning `503` when no validated production model is configured).
- **Research terminal (`apps/web`)**: Responsive Next.js/TypeScript interface featuring a risk command center, searchable/sortable market risk explorer, observed stress heatmap, venue-aware market detail, searchable liquidation fills explorer with CSV export, source manifest observatory, holdout model reports, and methodology documentation.

Additional research capabilities remain planned: trade-flow and cross-market features, advanced model families, experiment tracking, model explanations, production Rust inference, replay, scenario analysis, and backtesting. See [implementation status](docs/implementation-status.md).

## Architecture

```text
Hydromancer Reservoir (CC BY 4.0)
  ├─ candles_1m ───────────────┐
  ├─ liquidations ─────────────┼─> raw Parquet + SHA-256 manifest
  ├─ orderbooks_perps ─────────┤       ├─ DuckDB validation + observed snapshot
  └─ fills_perp (opt-in) ──────┘       └─ Python causal features / future labels
                                             └─ chronological calibration/evaluation
Rust Axum API <── local historical JSON       └─ sklearn research artifact (not served)
       │
Next.js / TypeScript research terminal (historical observations only)
```

## Visual showcase

### Mobile terminal (`/`)

![Liquidation Intelligence mobile terminal](docs/screenshots/risk-command-center-mobile.png)

### Market risk explorer (`/markets`)

Sortable, filterable market universe with 24h returns, realized volatility, liquidation fill notional, long/short breakdown, and CSV export.

![Liquidation Intelligence market explorer](docs/screenshots/market-risk-explorer-desktop.png)

### Observed market stress heatmap (`/heatmap`)

Venue-aware stress tiles colored by observed 24h return and liquidation fill notional, linking directly to market detail pages.

![Observed market stress heatmap](docs/screenshots/market-stress-heatmap-desktop.png)

### Venue-aware market detail (`/markets/hyperliquid:BTC`)

Per-market observed metrics and recent source liquidation fills, kept separate from forecast status.

![Observed market detail](docs/screenshots/market-detail-desktop.png)

### Data observatory (`/data-health`)

Local ingestion manifest, partition coverage, and SHA-256 verification status.

![Liquidation Intelligence data observatory](docs/screenshots/data-observatory-desktop.png)

### Liquidations explorer (`/liquidations`)

Searchable, filterable source liquidation fill tape with direction, notional, mark/execution prices, and CSV export.

![Liquidation Intelligence liquidation explorer](docs/screenshots/liquidations-explorer-desktop.png)

### Model reports (`/models`)

Chronological holdout metrics (ROC-AUC, PR-AUC, Brier skill, ECE) for local baseline runs, distinct from live serving.

![Liquidation Intelligence model reports](docs/screenshots/model-reports-desktop.png)

### Research methodology (`/methodology`)

![Liquidation Intelligence research methodology](docs/screenshots/research-methodology-desktop.png)

## Requirements and setup

Install current stable Node.js (`>=22.13.0`), `pnpm`, Rust/Cargo, Python 3.11+, and `uv`. Dependency versions and lockfiles are resolved by `pnpm`, `Cargo`, and `uv`.

```bash
pnpm install --frozen-lockfile
UV_CACHE_DIR=/tmp/liquidation-uv-cache uv sync --frozen
```

Set `UV_CACHE_DIR` to any writable cache directory when the default cache location is unavailable.

## Real-data workflow

Start with a plan. The published repository partitions candles and orderbooks by UTC day and liquidations by month. Fills are hundreds of MB per venue/day and therefore require explicit opt-in. This tool uses the public Hugging Face copy and never accesses the separate requester-pays S3 archive.

```bash
cargo run -p ingestion -- plan --start 2026-11-17 --end 2026-11-17
cargo run -p ingestion -- ingest --start 2026-11-17 --end 2026-11-17
cargo run -p ingestion -- validate
uv run liquidation snapshot
```

The raw files contain the source partition's full market universe. `--markets` narrows model research after download; it does not make a monolithic source partition smaller. Include trade fills only after reviewing the plan:

```bash
cargo run -p ingestion -- plan --start 2026-11-17 --end 2026-11-17 --include-fills
cargo run -p ingestion -- ingest --start 2026-11-17 --end 2026-11-17 --include-fills
```

## Research workflow

```bash
uv run liquidation features --horizon 15 --markets BTC ETH SOL HYPE
uv run liquidation train --target occurrence --horizon 15
uv run liquidation train --target long --horizon 15
uv run liquidation train --target short --horizon 15
uv run liquidation train --target severe --horizon 15
uv run liquidation evaluate --target occurrence --horizon 15
```

Build the matching feature horizon (`5`, `15`, `30`, or `60` minutes) before training. Features use completed candles and the latest order-book snapshot available at or before each decision time. Exact-time returns remain missing across candle gaps. Long and short labels are independent binary outcomes and may both be positive. The severe-event notional threshold is estimated from positive training-period targets only. Fit, calibration, and holdout periods are chronological, with horizon purges at boundaries. These are research baselines, not production inference artifacts.

## Services

```bash
pnpm dev       # http://localhost:3100
pnpm api       # http://127.0.0.1:8180
```

Install Chromium with `pnpm exec playwright install chromium`, then run `pnpm test:e2e`. With the services running on port `3100`, `pnpm capture:screenshots` regenerates the desktop and mobile screenshots under `docs/screenshots/`.

The API provides `/health`, `/api/v1/history`, `/api/v1/markets`, `/api/v1/liquidations`, and `/api/v1/forecasts`. The web overview proxies Axum history when available and falls back to the local snapshot; `/markets`, `/liquidations`, and `/data-health` use local derived snapshots. The forecast route returns `503` while no validated Rust-compatible production model is configured. Pages show explicit empty states and never substitute synthetic observations.

## First real-data run results

A bounded ingestion run fetched the 17 Nov 2026 candle partition, November liquidation partition, and 17 Nov orderbook partition (106,469,603 bytes total). DuckDB validated all three Parquet schemas and row counts: 442,517 candles, 509,217 liquidation rows, and 504,493 orderbook snapshots. The one-day feature build for BTC, ETH, SOL, and HYPE produced 5,696 labeled rows for a 15-minute occurrence target (1,267 positive labels); every row had a prior orderbook snapshot. There were 405 long and 925 short positive market-minute windows. This profile did not download fills.

The occurrence baseline's chronological holdout ended at 19:00 UTC on 17 Nov 2026 (3,536 fit rows, 900 calibration rows, 1,140 holdout rows; 24.6% prevalence). It achieved ROC AUC `0.614`, average precision `0.353` (1.44× prevalence), and Brier score `0.1772` versus `0.1860` for the training-prevalence baseline (4.7% Brier skill). At a `0.5` threshold, precision was `0.833` but recall was only `0.054`. These results cover a single day and are not prospective evidence. The severe-event baseline performed below holdout prevalence (ROC AUC `0.275`; average precision `0.071` versus 8.6% prevalence). The long-direction holdout contained no positive examples, so ROC-AUC and average precision are undefined; the short model's Brier skill was negative. Keep all these artifacts out of forecast-serving until broader, stable chronological evaluation supports them.

## Source notes and scientific limits

See [data sources](docs/data-sources.md), [data dictionary](docs/data-dictionary.md), [feature registry](docs/feature-registry.md), [label definition](docs/label-definition.md), [training](docs/training.md), [evaluation](docs/evaluation.md), and [limitations](docs/limitations.md).

- A liquidation row is an observed fill; multiple fills may relate to one liquidation action. Fill counts are not unique positions or accounts.
- The Reservoir card documents counterparties on both sides of `fills_perp`; `crossed=true` is the intended one-trade filter. The baseline does not use fills yet.
- Candle partitions omit no-trade minutes; no rows are synthesized for those times.
- Orderbooks are sampled top-20 snapshots and do not represent continuous or complete order-level liquidity. Depth features remain in source size units and are not represented as quote notional without verified contract multipliers.
- Mark-price/margin mechanics determine liquidation. Market-level features cannot infer account liquidation thresholds or trader losses.
- Local snapshot return and volatility summaries use only available observations in the selected window. They are not live feeds.

## Verification

Run the local checks:

```bash
pnpm typecheck
pnpm build
cargo fmt --all -- --check
cargo test --workspace
UV_CACHE_DIR=/tmp/liquidation-uv-cache uv run python -m unittest discover -s tests
pnpm test:e2e
```

## Attribution

[Hydromancer Hyperliquid Reservoir](https://huggingface.co/datasets/Hydromancer/hyperliquid-reservoir), licensed CC BY 4.0. Retain attribution and link the license when redistributing derived data.

## License & Custom Work

[![Hire me](https://img.shields.io/badge/Open%20to%20work-work%40withrana.com-brightgreen)](mailto:work@withrana.com) [![LinkedIn](https://img.shields.io/badge/LinkedIn-workwithrana-0A66C2?style=flat&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/workwithrana)
[![Upwork](https://img.shields.io/badge/Upwork-Hire%20Me-14A800?style=flat&logo=upwork&logoColor=white)](https://www.upwork.com/freelancers/~01bbcf6edb91a8df5f)
[![Contra](https://img.shields.io/badge/Contra-Hire%20Me-000000?style=flat)](https://contra.com/ranajahanzaib/)

**License:** MIT, see [LICENSE](LICENSE). Free for personal, academic, and commercial use.

**Author:** Rana Jahanzaib

**Need this built for your stack?** Email me what you're working on: work@withrana.com
