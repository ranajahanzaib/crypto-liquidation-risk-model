# Data dictionary

Canonical market key: `(dex, coin)`; never join markets on ticker alone. Timestamps are treated as UTC. The raw layer preserves upstream Parquet values and names; normalization is currently performed in DuckDB queries rather than persisted as a separate normalized layer.

| Dataset      | Canonical field                          | Source field    | Meaning                                                                       |
| ------------ | ---------------------------------------- | --------------- | ----------------------------------------------------------------------------- |
| Candles      | `event_minute`                           | `minute`        | Start of UTC minute; no row means no candle was emitted, not zero price.      |
| Candles      | `venue`, `market`                        | `dex`, `coin`   | Stable venue-aware market identity components.                                |
| Candles      | `open`, `high`, `low`, `close`, `volume` | same            | Per-minute OHLC and source-reported volume.                                   |
| Liquidations | `event_time`                             | `timestamp`     | UTC timestamp of observed liquidation fill.                                   |
| Liquidations | `venue`, `market`                        | `dex`, `coin`   | Venue-aware market key.                                                       |
| Liquidations | `fill_price`, `fill_size`                | `price`, `size` | Execution price and size; not mark price or account loss.                     |
| Liquidations | `direction`, `is_liquidation`            | same            | Source fill direction and liquidation indicator.                              |
| Order books  | `snapshot_time`                          | `time`          | UTC snapshot time.                                                            |
| Order books  | `bids`, `asks`                           | same            | Top 20 price levels per side; level price/size are text values in the source. |
| Perp fills   | `crossed`                                | same            | Source flag used to select one counterparty representation of a trade.        |

The upstream card reports fills' numeric-like values may be stored as strings in auto-converted schema; all arithmetic casts to numeric explicitly. Contract notionals use `price * size` only where the source semantics support quote-denominated notional. Precision and market-specific contract multipliers are not inferred by the current baseline.
