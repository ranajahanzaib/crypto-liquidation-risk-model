# Model cards

## Calibrated logistic-regression baseline

- **Status:** local research implementation; not loaded by the API or presented as a live forecast.
- **Target:** observed liquidation-fill occurrence in a configured future horizon.
- **Inputs:** causal candle, prior liquidation, and backward as-of order-book features for selected markets.
- **Evaluation:** chronological fit/calibration/holdout split with horizon purges.
- **Known limits:** observed fills are not unique position events; market-level features cannot infer account liquidation thresholds; perp-fill trade-flow inputs are not included; no prospective results are available.
- **Intended use:** research comparison after a reproducible real-data run, not trading or account-level risk advice.
