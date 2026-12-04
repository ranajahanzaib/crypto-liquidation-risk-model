# Implementation status

Liquidation Intelligence is a local historical-data research application. The current release provides data ingestion, leakage-aware baseline experiments, source-backed market observations, and an Axum/Next.js interface. Forecast serving remains disabled because current evaluation is limited to a single day and does not establish prospective performance.

## Available capabilities

| Area                   | Current implementation                                                                                                                                                                                                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Data ingestion         | Rust discovers public partitions and downloads with bounded concurrency, retries, resumable partial files, SHA-256 manifests, cached-file comparison, and quarantine. Python/DuckDB validates Parquet schemas. All four source subsets are supported; large fills are opt-in. |
| Features               | Completed-candle price features, exact backward returns, lagged liquidation summaries, and backward as-of top-20 order-book spread, depth, imbalance, microprice, and snapshot age.                                                                                           |
| Targets and evaluation | Occurrence and independent long/short labels for 5, 15, 30, and 60-minute horizons; severe-event threshold estimated from training rows; chronological fit/calibration/holdout with horizon purges.                                                                           |
| Baselines              | Calibrated logistic-regression models with ROC/PR, threshold, calibration, Brier-skill, and alert-budget metrics. Reports are local research artifacts and are not served as predictions.                                                                                     |
| Application            | `/`, `/markets`, `/markets/[id]`, `/heatmap`, `/liquidations`, `/models`, `/data-health`, and `/methodology`. Market details and the heatmap show observed values, not predictive risk.                                                                                       |
| API                    | Axum history, market, liquidation-fill, and unavailable-forecast routes; OpenAPI contract in `docs/openapi.yaml`.                                                                                                                                                             |
| Continuous integration | GitHub Actions runs Rust formatting/checks/tests, TypeScript checks, the web build, Playwright browser tests, and Python tests.                                                                                                                                               |

## Remaining work

- Rust Parquet normalization, duplicate detection, partition-quality reports, disk-space estimates, and ingestion profiles.
- Additional price, trade-flow, cross-market, freshness, and data-gap features; expected-notional regression and liquidation-cluster labels.
- LightGBM, CatBoost, PyTorch, Optuna, MLflow, SHAP, registry/promotion lifecycle, walk-forward folds, confidence intervals, and unseen-market evaluation.
- Validated Rust model inference, artifact parity checks, forecast-serving, account-level risk, and live feeds.
- Scenario sensitivity, historical replay, event-level backtesting, and analytical views for those capabilities.
- Docker Compose, performance benchmarks, and full workflow integration tests.

## Data and evaluation boundary

The verified local sample contains one day of candles and orderbooks plus one monthly liquidation partition: 442,517 candle rows, 504,493 orderbook snapshots, and 509,217 liquidation rows. Research features cover BTC, ETH, SOL, and HYPE on that day. Occurrence performance was modestly better than its training-prevalence Brier baseline; severe-event performance was below prevalence, and the long-direction holdout had no positive cases. This evidence is insufficient for production forecasts. Broader historical coverage and stable out-of-sample results are needed before model promotion. Large fills downloads are optional for the current application.
