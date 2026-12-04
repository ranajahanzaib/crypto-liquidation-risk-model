# Feature registry

Registry output is versioned in `data/features/feature-registry.json` for each feature build.

| Feature                                        | Calculation                                                                                 | Availability                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `ret_1m`, `ret_5m`, `ret_15m`                  | Current completed close divided by exact close at the named prior minute minus one          | Missing if the exact prior minute had no candle.                      |
| `volatility_15m`, `volatility_60m`             | Sample standard deviation of observed 1-minute returns in a time-bounded DuckDB range frame | Does not fill no-trade minutes.                                       |
| `range_bps`                                    | `(high-low)/close * 10,000`                                                                 | Uses the completed bar.                                               |
| `volume_log`                                   | `ln(1+volume)`                                                                              | Uses the completed bar.                                               |
| `volume_z_60m`                                 | Current volume against a trailing 60-minute mean and standard deviation                     | Previous observations only.                                           |
| `prior_liq_notional`, `prior_60m_liq_notional` | Previous minute / trailing 60-minute observed liquidation-fill notional                     | Excludes the current decision minute.                                 |
| `book_age_seconds`                             | Age of latest observed order-book snapshot                                                  | Backward as-of join; never selects a future snapshot.                 |
| `book_spread_bps`                              | `(best_ask-best_bid)/mid * 10,000`                                                          | Snapshot-derived; null when depth is unavailable.                     |
| `book_top{1,5,10,20}_imbalance`                | `(bid_size-ask_size)/(bid_size+ask_size)` for the given levels                              | Uses source-reported size units; it is not USD notional.              |
| `book_microprice_offset_bps`                   | Top-of-book size-weighted microprice relative to midpoint                                   | Snapshot-derived and null when top-level sizes are absent.            |
| `book_depth_{5,25}bps_{bid,ask}`               | Sum of source sizes within the requested bps distance from midpoint                         | No extrapolation outside observed levels; source size units retained. |

Decision rows are one minute apart and timestamped at candle start plus one minute. Liquidation notional uses source rows with `quote_symbol=USDC`, based on verified source partitions. The current baseline uses candle, liquidation, and order-book features. Trade-flow, cross-market, full source-freshness, and data-gap features remain unimplemented. Each generated registry records its configured label horizon and source coverage.
