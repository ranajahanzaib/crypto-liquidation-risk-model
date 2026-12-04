# Data sources

Primary source: [Hydromancer/hyperliquid-reservoir](https://huggingface.co/datasets/Hydromancer/hyperliquid-reservoir), CC BY 4.0. Its dataset card describes a dated Hugging Face snapshot, with the displayed covered history ending 17 Nov 2026. The separate complete Reservoir S3 archive is requester-pays; this repository's adapter does not use it.

| Subset             | Use                                                                                  | Partition/source caveat                                                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `candles_1m`       | Perpetual OHLCV and labels/features                                                  | Daily file; no-trade minutes are absent. `minute` is a UTC minute start. `coin` is venue-dependent; `dex` is retained in identifiers.                                                  |
| `liquidations`     | Observed fill labels and aggregate fill notional                                     | Monthly files; source fields include `timestamp`, `coin`, `dex`, `asset_class`, `price`, `size`, `direction`, and `is_liquidation`. A fill is not a unique position.                   |
| `orderbooks_perps` | Top-of-book spread, imbalance, microprice, observed depth, and snapshot age features | Daily snapshot file; begins 15 Dec 2025; `time` is UTC, `bids`/`asks` hold levels with text `px` and `sz`. A backward as-of join prevents future snapshots entering earlier decisions. |
| `fills_perp`       | Available through explicit opt-in ingestion                                          | Daily per venue, very large. Source card says each trade appears twice; `crossed=true` selects one side. Not used by the baseline.                                                     |

Data-source coverage and columns are verified against the upstream dataset card and viewer schema. The local validation CLI inspects downloaded Parquet files before analytics. The ingestion plan lists exact source file names and byte sizes before download. File partitions include markets beyond the selected research universe; market filtering occurs in the feature pipeline.

## Verified local sample

The checked local smoke profile covers 17 Nov 2026 candle and orderbook files and the November 2026 liquidation file. DuckDB read 442,517 candle rows, 504,493 sampled orderbooks, and 509,217 liquidation rows. The sample's perpetual liquidation rows use `quote_symbol=USDC`; the notional summary and baseline labels currently retain only those rows. This observation should not be generalized to other dates or source subsets without running validation again. Raw files and manifests are intentionally excluded from Git.

Retain attribution to Hydromancer and the CC BY 4.0 license when distributing source or derived data.
