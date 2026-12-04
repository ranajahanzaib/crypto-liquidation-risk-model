# Label definition

For a decision at `t`, the binary occurrence label is one if one or more source liquidation rows for the same `(dex, coin)` have event timestamps in `(t, t + H]`. Supported feature horizons are 5, 15, 30, and 60 minutes. The interval excludes a liquidation exactly at the decision timestamp and includes one exactly at its end.

`target_long_notional` and `target_short_notional` are separate future sums derived from source `direction`; both may be positive. `target_long_occurrence` and `target_short_occurrence` independently indicate whether one or more matching source fills occurred in the future window. The CLI can train occurrence, long, short, and severe-event classifiers. Severe-event thresholds are fit as the 90th percentile of positive target notional in the training partition only. Aggregate fill notional is not unique-position liquidation size, trader losses, or proof of a cascade. Temporal cluster labels and severity regression remain unimplemented.
