# API

Run `pnpm api` for the local Axum service on `127.0.0.1:8180` (`LIQUIDATION_API_ADDR` can override the bind address).

| Method and path                                                                          | Behavior                                                                                                                                 |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                                                                            | Service health and historical-only mode.                                                                                                 |
| `GET /api/v1/history`                                                                    | Materialized local observed-data snapshot; 503 when absent.                                                                              |
| `GET /api/v1/markets?q=BTC&venue=hyperliquid&limit=20`                                   | Filtered market observations. Limit is clamped to 1–500.                                                                                 |
| `GET /api/v1/liquidations?market=BTC&direction=long&min_notional=1000&limit=50&offset=0` | Filtered observed liquidation fills from the materialized local 24-hour source window. Limit is clamped to 1–200 and offset to 0–50,000. |
| `GET /api/v1/forecasts`                                                                  | 503 until a validated production inference runtime exists.                                                                               |

The Next.js app also serves `/api/liquidations` from the same materialized file. It supports venue-aware text filtering, direction, date range, minimum fill notional, bounded pagination, and filtered CSV export. `uv run liquidation snapshot` creates both the market and liquidation-event snapshots.

The machine-readable OpenAPI contract is in [openapi.yaml](openapi.yaml). The API does not serve account-level risk, trading execution, or live forecasts.
