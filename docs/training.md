# Training

Build one of the supported targets with `uv run liquidation features --horizon 15 --markets BTC ETH SOL HYPE`, then train with `uv run liquidation train --target occurrence --horizon 15`. Targets are `occurrence`, `long`, `short`, and `severe`; long and short are independent binary outcomes. Repeat feature generation for 5, 30, or 60 minutes before training those horizons. Reports and model artifacts are saved locally and ignored by Git.

The severe-event target threshold is the 90th percentile of positive target notionals in the training slice only. Feature median imputation and standardization are fit only on the training slice. The fit, calibration, and holdout slices are ordered by decision time; the target horizon is purged before calibration and holdout boundaries. Training requires both classes in fit and calibration. Holdout metrics that are undefined for a single-class period are stored as JSON `null`.

Evaluation reports include ROC-AUC, average precision, precision/recall/F1 and Matthews correlation at 0.5, top-5%-alert-budget precision and recall, ten-bin expected calibration error, Brier skill versus a training-prevalence baseline, and log loss. These are single chronological holdouts, not walk-forward confidence intervals.

The implementation has not yet added LightGBM, CatBoost, PyTorch, Optuna, or MLflow tracking.
