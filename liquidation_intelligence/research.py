from __future__ import annotations

import json
import datetime as dt
from pathlib import Path

import duckdb
import numpy as np
import polars as pl
from joblib import dump, load
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (average_precision_score, brier_score_loss, f1_score,
                             log_loss, matthews_corrcoef, mean_absolute_error,
                             mean_pinball_loss, median_absolute_error,
                             precision_score, recall_score, roc_auc_score,
                             root_mean_squared_error)
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
FEATURES = [
    "ret_1m", "ret_5m", "ret_15m", "volatility_15m", "volatility_60m",
    "range_bps", "volume_log", "volume_z_60m", "prior_liq_notional",
    "prior_60m_liq_notional", "book_age_seconds", "book_spread_bps",
    "book_top1_imbalance", "book_top5_imbalance", "book_top10_imbalance",
    "book_top20_imbalance", "book_microprice_offset_bps", "book_bid_levels",
    "book_ask_levels", "book_depth_5bps_bid", "book_depth_5bps_ask",
    "book_depth_25bps_bid", "book_depth_25bps_ask",
]


def _paths(folder): return sorted((DATA / "raw" / folder).glob("*.parquet"))


def build_features(horizon=15, markets=("BTC", "ETH", "SOL", "HYPE")):
    candles = _paths("candles_1m")
    liqs = _paths("liquidations")
    books = _paths("orderbooks_perps")
    if not candles or not liqs: raise FileNotFoundError("Ingest at least candles_1m and liquidations first; run `liquidation plan` before ingesting.")
    candle_days = [dt.date.fromisoformat(p.stem.rsplit("_", 1)[-1]) for p in candles]
    coverage_end = dt.datetime.combine(max(candle_days), dt.time.max)
    cfiles = "[" + ",".join("'" + p.as_posix().replace("'", "''") + "'" for p in candles) + "]"
    lfiles = "[" + ",".join("'" + p.as_posix().replace("'", "''") + "'" for p in liqs) + "]"
    bfiles = "[" + ",".join("'" + p.as_posix().replace("'", "''") + "'" for p in books) + "]" if books else None
    book_cte = f""", books AS (
        SELECT time::TIMESTAMP AS snapshot_time, coin, dex,
               list_element(bids, 1).px::DOUBLE bid_px,
               list_element(asks, 1).px::DOUBLE ask_px,
               list_element(bids, 1).sz::DOUBLE bid_sz1,
               list_element(asks, 1).sz::DOUBLE ask_sz1,
               len(bids)::INTEGER book_bid_levels, len(asks)::INTEGER book_ask_levels,
               list_sum(list_transform(list_slice(bids, 1, 5), lambda x: x.sz::DOUBLE)) book_bid5,
               list_sum(list_transform(list_slice(asks, 1, 5), lambda x: x.sz::DOUBLE)) book_ask5,
               list_sum(list_transform(list_slice(bids, 1, 10), lambda x: x.sz::DOUBLE)) book_bid10,
               list_sum(list_transform(list_slice(asks, 1, 10), lambda x: x.sz::DOUBLE)) book_ask10,
               list_sum(list_transform(bids, lambda x: x.sz::DOUBLE)) book_bid20,
               list_sum(list_transform(asks, lambda x: x.sz::DOUBLE)) book_ask20,
               list_sum(list_transform(list_filter(bids, lambda x: x.px::DOUBLE >=
                   ((list_element(bids, 1).px::DOUBLE + list_element(asks, 1).px::DOUBLE) / 2) * (1-5/10000)),
                   lambda x: x.sz::DOUBLE)) book_bid_5bps,
               list_sum(list_transform(list_filter(asks, lambda x: x.px::DOUBLE <=
                   ((list_element(bids, 1).px::DOUBLE + list_element(asks, 1).px::DOUBLE) / 2) * (1+5/10000)),
                   lambda x: x.sz::DOUBLE)) book_ask_5bps,
               list_sum(list_transform(list_filter(bids, lambda x: x.px::DOUBLE >=
                   ((list_element(bids, 1).px::DOUBLE + list_element(asks, 1).px::DOUBLE) / 2) * (1-25/10000)),
                   lambda x: x.sz::DOUBLE)) book_bid_25bps,
               list_sum(list_transform(list_filter(asks, lambda x: x.px::DOUBLE <=
                   ((list_element(bids, 1).px::DOUBLE + list_element(asks, 1).px::DOUBLE) / 2) * (1+25/10000)),
                   lambda x: x.sz::DOUBLE)) book_ask_25bps
        FROM read_parquet({bfiles}, union_by_name=true)
        WHERE coin IN ({','.join(repr(m) for m in markets)}) AND dex='hyperliquid'
          AND len(bids)>0 AND len(asks)>0
    )""" if books else """, books AS (
        SELECT NULL::TIMESTAMP snapshot_time, NULL::VARCHAR coin, NULL::VARCHAR dex,
               NULL::DOUBLE book_bid_px, NULL::DOUBLE book_ask_px,
               NULL::DOUBLE book_bid_sz1, NULL::DOUBLE book_ask_sz1,
               NULL::INTEGER book_bid_levels, NULL::INTEGER book_ask_levels,
               NULL::DOUBLE book_bid5, NULL::DOUBLE book_ask5,
               NULL::DOUBLE book_bid10, NULL::DOUBLE book_ask10,
               NULL::DOUBLE book_bid20, NULL::DOUBLE book_ask20,
               NULL::DOUBLE book_bid_5bps, NULL::DOUBLE book_ask_5bps,
               NULL::DOUBLE book_bid_25bps, NULL::DOUBLE book_ask_25bps
        WHERE FALSE
    )"""
    con = duckdb.connect()
    con.execute("SET TimeZone='UTC'")
    # Causal features use only completed minute bars at decision_at. Missing no-trade minutes
    # remain absent; the dataset explicitly documents them as no trades, so they aren't zero-filled.
    arrow_result = con.sql(f"""
      WITH c AS (
        SELECT minute::TIMESTAMP AS minute, coin, dex, asset_class,
               open::DOUBLE open, high::DOUBLE high, low::DOUBLE low,
               close::DOUBLE close, volume::DOUBLE volume
        FROM read_parquet({cfiles}, union_by_name=true)
        WHERE asset_class='perp' AND coin NOT LIKE '#%' AND close > 0 AND dex='hyperliquid' AND coin IN ({','.join(repr(m) for m in markets)})
      ), l AS (
        SELECT timestamp::TIMESTAMP AS ts, coin, dex, price::DOUBLE price, size::DOUBLE size,
               direction, address
        FROM read_parquet({lfiles}, union_by_name=true)
        WHERE is_liquidation=true AND asset_class='perp' AND quote_symbol='USDC'
      ){book_cte}, la AS (
        SELECT date_trunc('minute', ts) AS minute, coin, dex,
               sum(abs(price*size)) AS liq_notional, count(*) AS liq_fills,
               sum(CASE WHEN direction ILIKE '%long%' THEN abs(price*size) ELSE 0 END) AS long_notional,
               sum(CASE WHEN direction ILIKE '%short%' THEN abs(price*size) ELSE 0 END) AS short_notional
        FROM l GROUP BY 1,2,3
      ), joined AS (
        SELECT c.*, coalesce(la.liq_notional, 0) liq_notional,
               coalesce(la.liq_fills, 0) liq_fills,
               coalesce(la.long_notional, 0) long_notional,
               coalesce(la.short_notional, 0) short_notional
        FROM c LEFT JOIN la USING (minute, coin, dex)
      ), lagged AS (
        SELECT *, minute + INTERVAL 1 MINUTE decision_at,
          close / first_value(close) OVER (PARTITION BY coin,dex ORDER BY minute RANGE BETWEEN INTERVAL 1 MINUTE PRECEDING AND INTERVAL 1 MINUTE PRECEDING) - 1 ret_1m,
          close / first_value(close) OVER (PARTITION BY coin,dex ORDER BY minute RANGE BETWEEN INTERVAL 5 MINUTE PRECEDING AND INTERVAL 5 MINUTE PRECEDING) - 1 ret_5m,
          close / first_value(close) OVER (PARTITION BY coin,dex ORDER BY minute RANGE BETWEEN INTERVAL 15 MINUTE PRECEDING AND INTERVAL 15 MINUTE PRECEDING) - 1 ret_15m,
          (high-low)/close*10000 range_bps, ln(1+volume) volume_log
        FROM joined WINDOW w AS (PARTITION BY coin,dex ORDER BY minute)
      ), book_joined AS (
        SELECT f.*, b.snapshot_time,
          b.bid_px AS book_bid_px, b.ask_px AS book_ask_px,
          b.bid_sz1 AS book_bid_sz1, b.ask_sz1 AS book_ask_sz1,
          b.book_bid_levels, b.book_ask_levels, b.book_bid5, b.book_ask5,
          b.book_bid10, b.book_ask10, b.book_bid20, b.book_ask20,
          b.book_bid_5bps, b.book_ask_5bps, b.book_bid_25bps, b.book_ask_25bps
        FROM lagged f ASOF LEFT JOIN books b
          ON f.coin=b.coin AND f.dex=b.dex AND f.decision_at>=b.snapshot_time
      ),
      orderbook_features AS (
        SELECT *,
          date_diff('millisecond', snapshot_time, decision_at)/1000.0 AS book_age_seconds,
          10000.0*(book_ask_px-book_bid_px)/nullif((book_ask_px+book_bid_px)/2,0) AS book_spread_bps,
          (book_bid_sz1-book_ask_sz1)/nullif(book_bid_sz1+book_ask_sz1,0) AS book_top1_imbalance,
          (book_bid5-book_ask5)/nullif(book_bid5+book_ask5,0) AS book_top5_imbalance,
          (book_bid10-book_ask10)/nullif(book_bid10+book_ask10,0) AS book_top10_imbalance,
          (book_bid20-book_ask20)/nullif(book_bid20+book_ask20,0) AS book_top20_imbalance,
          10000.0*((book_ask_px*book_bid_sz1+book_bid_px*book_ask_sz1)/
            nullif(book_bid_sz1+book_ask_sz1,0) - (book_ask_px+book_bid_px)/2)/
            nullif((book_ask_px+book_bid_px)/2,0) AS book_microprice_offset_bps,
          book_bid_5bps AS book_depth_5bps_bid,
          book_ask_5bps AS book_depth_5bps_ask,
          book_bid_25bps AS book_depth_25bps_bid, book_ask_25bps AS book_depth_25bps_ask
        FROM book_joined
      ), features AS (
        SELECT *,
          stddev_samp(ret_1m) OVER (PARTITION BY coin,dex ORDER BY minute RANGE BETWEEN INTERVAL 15 MINUTE PRECEDING AND CURRENT ROW) volatility_15m,
          stddev_samp(ret_1m) OVER (PARTITION BY coin,dex ORDER BY minute RANGE BETWEEN INTERVAL 60 MINUTE PRECEDING AND CURRENT ROW) volatility_60m,
          (volume-avg(volume) OVER (PARTITION BY coin,dex ORDER BY minute RANGE BETWEEN INTERVAL 60 MINUTE PRECEDING AND INTERVAL 1 MINUTE PRECEDING)) /
             nullif(stddev_samp(volume) OVER (PARTITION BY coin,dex ORDER BY minute RANGE BETWEEN INTERVAL 60 MINUTE PRECEDING AND INTERVAL 1 MINUTE PRECEDING),0) volume_z_60m,
          first_value(liq_notional) OVER (PARTITION BY coin,dex ORDER BY minute RANGE BETWEEN INTERVAL 1 MINUTE PRECEDING AND INTERVAL 1 MINUTE PRECEDING) AS prior_liq_notional,
          sum(liq_notional) OVER (PARTITION BY coin,dex ORDER BY minute RANGE BETWEEN INTERVAL 60 MINUTE PRECEDING AND INTERVAL 1 MINUTE PRECEDING) AS prior_60m_liq_notional
        FROM orderbook_features WINDOW w AS (PARTITION BY coin,dex ORDER BY minute)
      ), labels AS (
        SELECT f.*,
          EXISTS (SELECT 1 FROM l WHERE l.coin=f.coin AND l.dex=f.dex
                  AND l.ts > f.decision_at AND l.ts <= f.decision_at + INTERVAL '{horizon} MINUTES')::INTEGER AS target_occurrence,
          (SELECT coalesce(sum(abs(l.price*l.size)),0) FROM l WHERE l.coin=f.coin AND l.dex=f.dex
                  AND l.ts > f.decision_at AND l.ts <= f.decision_at + INTERVAL '{horizon} MINUTES') AS target_notional,
          (SELECT coalesce(sum(CASE WHEN l.direction ILIKE '%long%' THEN abs(l.price*l.size) ELSE 0 END),0) FROM l WHERE l.coin=f.coin AND l.dex=f.dex
                  AND l.ts > f.decision_at AND l.ts <= f.decision_at + INTERVAL '{horizon} MINUTES') AS target_long_notional,
          (SELECT coalesce(sum(CASE WHEN l.direction ILIKE '%short%' THEN abs(l.price*l.size) ELSE 0 END),0) FROM l WHERE l.coin=f.coin AND l.dex=f.dex
                  AND l.ts > f.decision_at AND l.ts <= f.decision_at + INTERVAL '{horizon} MINUTES') AS target_short_notional,
          EXISTS (SELECT 1 FROM l WHERE l.coin=f.coin AND l.dex=f.dex
                  AND l.ts > f.decision_at AND l.ts <= f.decision_at + INTERVAL '{horizon} MINUTES'
                  AND l.direction ILIKE '%long%')::INTEGER AS target_long_occurrence,
          EXISTS (SELECT 1 FROM l WHERE l.coin=f.coin AND l.dex=f.dex
                  AND l.ts > f.decision_at AND l.ts <= f.decision_at + INTERVAL '{horizon} MINUTES'
                  AND l.direction ILIKE '%short%')::INTEGER AS target_short_occurrence,
          ln(1 + (SELECT coalesce(sum(abs(l.price*l.size)),0) FROM l WHERE l.coin=f.coin AND l.dex=f.dex
                  AND l.ts > f.decision_at AND l.ts <= f.decision_at + INTERVAL '{horizon} MINUTES')) AS target_log_notional,
          (SELECT count(*)::INTEGER FROM l WHERE l.coin=f.coin AND l.dex=f.dex
                  AND l.ts > f.decision_at AND l.ts <= f.decision_at + INTERVAL '{horizon} MINUTES') AS target_liq_fill_count,
          (SELECT count(DISTINCT date_trunc('minute', l.ts))::INTEGER FROM l WHERE l.coin=f.coin AND l.dex=f.dex
                  AND l.ts > f.decision_at AND l.ts <= f.decision_at + INTERVAL '{horizon} MINUTES') AS target_liq_active_minutes
        FROM features f
      ) SELECT * FROM labels
        WHERE decision_at + INTERVAL '{horizon} MINUTES' <= TIMESTAMP '{coverage_end.isoformat(sep=' ')}'
        ORDER BY dex, coin, decision_at
    """).to_arrow_table()
    df = pl.from_arrow(arrow_result)
    out = DATA / "features"; out.mkdir(parents=True, exist_ok=True)
    path = out / f"risk_h{horizon}m.parquet"; df.write_parquet(path)
    registry = {"version": "2", "decision_frequency": "1m", "decision_at": "candle start + 1 minute (completed bar)", "feature_availability": "Each orderbook value comes from the latest snapshot at or before decision_at; missing depth is null, not extrapolated.", "label_window": f"(decision_at, decision_at + {horizon} minutes]", "label_coverage_end_utc": coverage_end.isoformat()+"Z", "feature_markets": list(markets), "features": FEATURES, "targets": ["target_occurrence", "target_long_occurrence", "target_short_occurrence", "target_notional", "target_log_notional", "target_long_notional", "target_short_notional", "target_liq_fill_count", "target_liq_active_minutes"], "limitations": ["Fill aggregation is not unique position or account event count.", "Only observed liquidation fills are labeled.", "No-trade minutes are missing candles, not synthetic zero-price observations.", "Book depth features use source-reported size units and are not converted to USD notional without verified contract multipliers.", "Perp trade-flow features await explicit fill ingestion and schema validation."]}
    (out / "feature-registry.json").write_text(json.dumps(registry, indent=2))
    return {"features": len(df), "markets": df.select(["dex", "coin"]).unique().height, "positive_targets": int(df["target_occurrence"].sum()), "long_target_rows": int(df["target_long_occurrence"].sum()), "short_target_rows": int(df["target_short_occurrence"].sum()), "book_coverage_rows": int(df["book_age_seconds"].is_not_null().sum()), "horizon_minutes": horizon, "path": str(path.relative_to(DATA)), "columns": df.columns}


def _dataset(horizon=15):
    path = DATA / "features" / f"risk_h{horizon}m.parquet"
    if not path.exists(): raise FileNotFoundError(f"Build features first with `liquidation features --horizon {horizon}`.")
    df = pl.read_parquet(path).sort("decision_at")
    df = df.drop_nulls(subset=["target_occurrence"])
    return df


def _chronological_splits(df, horizon):
    if df.height < 100:
        raise ValueError(f"Need at least 100 labeled rows; found {df.height}.")
    split = int(df.height * .8)
    if split < 50 or df.height - split < 20:
        raise ValueError("Not enough rows after chronological holdout split.")
    cutoff = df["decision_at"][split]
    pre_holdout = [i for i, t in enumerate(df["decision_at"][:split]) if t < cutoff - dt.timedelta(minutes=horizon)]
    if len(pre_holdout) < 50:
        raise ValueError("Not enough pre-holdout rows after label-horizon purge.")
    calibration_boundary = df["decision_at"][pre_holdout[int(len(pre_holdout) * .8)]]
    train_idx = [i for i in pre_holdout if df["decision_at"][i] < calibration_boundary - dt.timedelta(minutes=horizon)]
    calibration_idx = [i for i in pre_holdout if df["decision_at"][i] >= calibration_boundary]
    return split, cutoff, train_idx, calibration_idx


def _fit_calibrated_classifier(train_x, train_y, calib_x, calib_y):
    if len(np.unique(train_y)) != 2 or len(np.unique(calib_y)) != 2:
        raise ValueError("Training or calibration period contains one target class; broaden the date range.")
    base = make_pipeline(
        SimpleImputer(strategy="median", add_indicator=True, keep_empty_features=True),
        StandardScaler(),
        LogisticRegression(max_iter=3000, class_weight="balanced"),
    )
    base.fit(train_x, train_y)
    from sklearn.frozen import FrozenEstimator
    return CalibratedClassifierCV(FrozenEstimator(base), method="sigmoid").fit(calib_x, calib_y)


def _fit_training_notional_threshold(all_notional, train_idx, quantile, label):
    positive_train_notional = all_notional[train_idx]
    positive_train_notional = positive_train_notional[positive_train_notional > 0]
    if len(positive_train_notional) < 10:
        raise ValueError(f"{label} threshold needs at least 10 positive training-window notionals.")
    return float(np.quantile(positive_train_notional, quantile))


def _train_severity(df, X, split, cutoff, train_idx, calibration_idx, horizon):
    all_notional = df["target_notional"].to_numpy().astype(float)
    all_occur = df["target_occurrence"].to_numpy().astype(int)
    train_x, train_occur = X[train_idx], all_occur[train_idx]
    calib_x, calib_occur = X[calibration_idx], all_occur[calibration_idx]
    test_x, test_notional = X[split:], all_notional[split:]
    test_occur = all_occur[split:]

    occur_model = _fit_calibrated_classifier(train_x, train_occur, calib_x, calib_occur)
    p_occur = occur_model.predict_proba(test_x)[:, 1]

    pos_train_idx = [i for i in train_idx if all_notional[i] > 0]
    if len(pos_train_idx) < 10:
        raise ValueError("Severity regression needs at least 10 positive training-window notionals.")
    pos_x = X[pos_train_idx]
    pos_log_y = np.log1p(all_notional[pos_train_idx])

    cond_mean_model = make_pipeline(
        SimpleImputer(strategy="median", add_indicator=True, keep_empty_features=True),
        HistGradientBoostingRegressor(loss="squared_error", max_iter=100, random_state=42),
    ).fit(pos_x, pos_log_y)

    quantiles = (0.10, 0.50, 0.90, 0.95)
    quantile_models = {}
    for q in quantiles:
        quantile_models[q] = make_pipeline(
            SimpleImputer(strategy="median", add_indicator=True, keep_empty_features=True),
            HistGradientBoostingRegressor(loss="quantile", quantile=q, max_iter=100, random_state=42),
        ).fit(pos_x, pos_log_y)

    cond_pred_notional = np.expm1(np.clip(cond_mean_model.predict(test_x), 0.0, 25.0))
    expected_notional = p_occur * cond_pred_notional
    cond_quantile_preds = {
        q: np.expm1(np.clip(m.predict(test_x), 0.0, 25.0))
        for q, m in quantile_models.items()
    }
    hurdle_quantile_preds = {q: p_occur * vals for q, vals in cond_quantile_preds.items()}

    artifacts = ROOT / "artifacts" / "models"
    artifacts.mkdir(parents=True, exist_ok=True)
    artifact_name = f"baseline_severity_h{horizon}m.joblib"
    dump(
        {
            "occurrence_model": occur_model,
            "conditional_mean_model": cond_mean_model,
            "conditional_quantile_models": quantile_models,
            "features": FEATURES,
            "horizon_minutes": horizon,
            "target": "severity",
            "split_cutoff": str(cutoff),
            "training_rows": len(train_idx),
            "positive_training_rows": len(pos_train_idx),
            "calibration_rows": len(calibration_idx),
            "holdout_rows": len(test_notional),
        },
        artifacts / artifact_name,
    )

    pos_mask = test_notional > 0
    severe_threshold = _fit_training_notional_threshold(all_notional, train_idx, 0.90, "Severe-event")
    severe_mask = test_notional >= severe_threshold
    pinball_losses = {
        f"q{int(q * 100)}": float(mean_pinball_loss(test_notional, hurdle_quantile_preds[q], alpha=q))
        for q in quantiles
    }
    cond_pinball_losses = (
        {
            f"q{int(q * 100)}": float(mean_pinball_loss(test_notional[pos_mask], cond_quantile_preds[q][pos_mask], alpha=q))
            for q in quantiles
        }
        if pos_mask.any()
        else None
    )
    interval_coverage_80 = (
        float(((test_notional[pos_mask] >= cond_quantile_preds[0.10][pos_mask]) & (test_notional[pos_mask] <= cond_quantile_preds[0.90][pos_mask])).mean())
        if pos_mask.any()
        else None
    )

    report = {
        "model": "two_stage_hurdle_severity",
        "target": "severity",
        "horizon_minutes": horizon,
        "split": f"chronological fit/calibration/holdout with a {horizon}-minute purge",
        "cutoff": str(cutoff),
        "train_rows": len(train_idx),
        "positive_train_rows": len(pos_train_idx),
        "calibration_rows": len(calibration_idx),
        "holdout_rows": len(test_notional),
        "positive_holdout_rows": int(test_occur.sum()),
        "mae": float(mean_absolute_error(test_notional, expected_notional)),
        "rmse": float(root_mean_squared_error(test_notional, expected_notional)),
        "median_absolute_error": float(median_absolute_error(test_notional, expected_notional)),
        "log_scale_mae": float(mean_absolute_error(np.log1p(test_notional), np.log1p(expected_notional))),
        "log_scale_rmse": float(root_mean_squared_error(np.log1p(test_notional), np.log1p(expected_notional))),
        "quantile_pinball_loss": pinball_losses,
        "conditional_quantile_pinball_loss": cond_pinball_losses,
        "prediction_interval_80_coverage_given_occurrence": interval_coverage_80,
        "conditional_mae_given_occurrence": float(mean_absolute_error(test_notional[pos_mask], cond_pred_notional[pos_mask])) if pos_mask.any() else None,
        "conditional_rmse_given_occurrence": float(root_mean_squared_error(test_notional[pos_mask], cond_pred_notional[pos_mask])) if pos_mask.any() else None,
        "severe_notional_threshold_training_only": severe_threshold,
        "severe_event_magnitude_mae": float(mean_absolute_error(test_notional[severe_mask], expected_notional[severe_mask])) if severe_mask.any() else None,
        "artifact": f"artifacts/models/{artifact_name}",
        "warning": "Metrics describe this historical holdout only; they are not evidence of prospective performance.",
    }
    path = ROOT / "artifacts" / "evaluations" / f"baseline_severity_h{horizon}m.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, indent=2))
    return report


def train(target="occurrence", horizon=15):
    if target not in {"occurrence", "long", "short", "severe", "severity", "cluster"}:
        raise ValueError("target must be one of occurrence, long, short, severe, severity, cluster")
    df = _dataset(horizon)
    split, cutoff, train_idx, calibration_idx = _chronological_splits(df, horizon)
    X = df.select(FEATURES).to_numpy()
    if target == "severity":
        return _train_severity(df, X, split, cutoff, train_idx, calibration_idx, horizon)

    threshold = None
    min_active_minutes = None
    if target == "occurrence":
        y = df["target_occurrence"].to_numpy().astype(int)
    elif target == "long":
        y = df["target_long_occurrence"].to_numpy().astype(int)
    elif target == "short":
        y = df["target_short_occurrence"].to_numpy().astype(int)
    elif target == "severe":
        all_notional = df["target_notional"].to_numpy()
        threshold = _fit_training_notional_threshold(all_notional, train_idx, 0.90, "Severe-event")
        y = ((all_notional >= threshold) & (all_notional > 0)).astype(int)
    else:
        all_notional = df["target_notional"].to_numpy()
        active_minutes = df["target_liq_active_minutes"].to_numpy() if "target_liq_active_minutes" in df.columns else df["target_occurrence"].to_numpy()
        min_active_minutes = 2
        threshold = _fit_training_notional_threshold(all_notional, train_idx, 0.75, "Cluster-event")
        y = ((all_notional >= threshold) & (active_minutes >= min_active_minutes)).astype(int)

    train_x, train_y = X[train_idx], y[train_idx]
    calib_x, calib_y = X[calibration_idx], y[calibration_idx]
    test_x, test_y = X[split:], y[split:]
    model = _fit_calibrated_classifier(train_x, train_y, calib_x, calib_y)
    pred = model.predict_proba(test_x)[:, 1]
    artifacts = ROOT / "artifacts" / "models"; artifacts.mkdir(parents=True, exist_ok=True)
    artifact_name = f"baseline_{target}_h{horizon}m.joblib"
    dump({"model": model, "features": FEATURES, "horizon_minutes": horizon, "target": target, "severe_notional_threshold_training_only": threshold if target == "severe" else None, "cluster_notional_threshold_training_only": threshold if target == "cluster" else None, "cluster_min_active_minutes": min_active_minutes, "split_cutoff": str(cutoff), "training_rows": len(train_y), "calibration_rows": len(calib_y), "holdout_rows": len(test_y)}, artifacts / artifact_name)
    has_both_holdout_classes = len(np.unique(test_y)) == 2
    ap = float(average_precision_score(test_y, pred)) if has_both_holdout_classes else None
    brier = float(brier_score_loss(test_y, pred))
    reference_brier = float(brier_score_loss(test_y, np.full(len(test_y), train_y.mean())))
    alert = pred >= .5
    ece = 0.0
    for lower in np.linspace(0, .9, 10):
        mask = (pred >= lower) & (pred < lower + .1 if lower < .9 else pred <= 1)
        if mask.any(): ece += float(mask.mean() * abs(pred[mask].mean() - test_y[mask].mean()))
    alert_budget = max(1, int(np.ceil(len(test_y) * .05)))
    top_k = np.argsort(-pred)[:alert_budget]
    report = {"model": "calibrated_logistic_regression", "target": target, "severe_notional_threshold_training_only": threshold if target == "severe" else None, "cluster_notional_threshold_training_only": threshold if target == "cluster" else None, "cluster_min_active_minutes": min_active_minutes, "cluster_disclaimer": "Observed clustering reflects temporal concentration and historical intensity thresholds; it does not prove a causal liquidation cascade." if target == "cluster" else None, "horizon_minutes": horizon, "split": f"chronological fit/calibration/holdout with a {horizon}-minute purge", "cutoff": str(cutoff), "train_rows": len(train_y), "calibration_rows": len(calib_y), "holdout_rows": len(test_y), "positive_rate": float(test_y.mean()), "roc_auc": _metric(roc_auc_score, test_y, pred), "average_precision": ap, "average_precision_over_prevalence": ap / float(test_y.mean()) if has_both_holdout_classes and test_y.mean() else None, "precision_at_5_percent_alert_budget": float(test_y[top_k].mean()), "recall_at_5_percent_alert_budget": float(test_y[top_k].sum()/test_y.sum()) if test_y.sum() else None, "precision_at_0_5": float(precision_score(test_y, alert, zero_division=0)), "recall_at_0_5": float(recall_score(test_y, alert, zero_division=0)), "f1_at_0_5": float(f1_score(test_y, alert, zero_division=0)), "matthews_correlation_at_0_5": float(matthews_corrcoef(test_y, alert)), "expected_calibration_error_10_bins": ece, "brier_score": brier, "training_prevalence_brier": reference_brier, "brier_skill_vs_training_prevalence": 1-brier/reference_brier if reference_brier else None, "log_loss": float(log_loss(test_y,pred,labels=[0,1])), "artifact": f"artifacts/models/{artifact_name}", "undefined_metrics_note": None if has_both_holdout_classes else "ROC-AUC and average precision are undefined for a single-class holdout.", "warning": "Metrics describe this historical holdout only; they are not evidence of prospective performance."}
    path = ROOT / "artifacts" / "evaluations" / f"baseline_{target}_h{horizon}m.json"; path.parent.mkdir(parents=True, exist_ok=True); path.write_text(json.dumps(report, indent=2))
    return report


def _metric(fn, y, p):
    if fn is roc_auc_score and len(np.unique(y)) < 2: return None
    try:
        value = float(fn(y,p))
        return value if np.isfinite(value) else None
    except ValueError: return None


def evaluate(target="occurrence", horizon=15):
    path = ROOT / "artifacts" / "evaluations" / f"baseline_{target}_h{horizon}m.json"
    if not path.exists(): raise FileNotFoundError("Train a model first.")
    return json.loads(path.read_text())


def snapshot():
    candles, liqs = _paths("candles_1m"), _paths("liquidations")
    if not candles: raise FileNotFoundError("No local candle data. Use `liquidation plan` then `liquidation ingest`.")
    cp = "[" + ",".join("'" + p.as_posix().replace("'", "''") + "'" for p in candles) + "]"
    lp = "[" + ",".join("'" + p.as_posix().replace("'", "''") + "'" for p in liqs) + "]"
    liq_sql = f"""SELECT coin, dex, sum(abs(price::DOUBLE*size::DOUBLE)) notional, count(*) fills,
                    sum(CASE WHEN direction ILIKE '%long%' THEN abs(price::DOUBLE*size::DOUBLE) ELSE 0 END) long_notional,
                    sum(CASE WHEN direction ILIKE '%short%' THEN abs(price::DOUBLE*size::DOUBLE) ELSE 0 END) short_notional
             FROM read_parquet({lp}, union_by_name=true) WHERE timestamp >= ? AND timestamp <= ?
               AND asset_class='perp' AND quote_symbol='USDC' AND is_liquidation=true GROUP BY 1,2""" if liqs else ""
    con = duckdb.connect()
    con.execute("SET TimeZone='UTC'")
    latest = con.execute(f"SELECT max(minute)::TIMESTAMP FROM read_parquet({cp},union_by_name=true) WHERE asset_class='perp'").fetchone()[0]
    if latest is None: raise ValueError("No perpetual candles in selected files.")
    # Window is bounded to available local history. This endpoint only serves observed history.
    marks = con.execute(f"""WITH c AS (SELECT minute::TIMESTAMP AS minute, coin, dex, close::DOUBLE AS close, volume::DOUBLE AS volume
                    FROM read_parquet({cp},union_by_name=true) WHERE asset_class='perp' AND close>0)
         SELECT coin,dex, arg_max(close,minute) price, arg_max(volume,minute) volume,
                arg_max(minute,minute) market_minute,
                arg_max(close,minute)/arg_min(close,minute) - 1 return_window,
                sqrt(sum(CASE WHEN minute-lag_minute=INTERVAL 1 MINUTE THEN pow(close/lag_close-1,2) ELSE 0 END)) volatility
         FROM (SELECT *, lag(close) OVER w lag_close, lag(minute) OVER w lag_minute
               FROM c WHERE minute >= ? AND minute <= ? WINDOW w AS (PARTITION BY coin,dex ORDER BY minute))
         GROUP BY coin,dex ORDER BY volume DESC""", [latest-dt.timedelta(hours=24), latest]).fetchall()
    liq_map = {}
    if liqs:
        for row in con.execute(liq_sql, [latest-dt.timedelta(hours=24), latest]).fetchall(): liq_map[(row[0],row[1])] = row[2:]
    markets = []
    for coin,dex,price,volume,market_minute,ret,vol in marks:
        l = liq_map.get((coin,dex),(0,0,0,0))
        market_id = coin if coin.startswith(f"{dex}:") else f"{dex}:{coin}"
        markets.append({"coin":coin,"dex":dex,"market_id":market_id,"last_observed_price":price,"last_observed_minute":market_minute.isoformat()+"Z","observed_volume_latest_minute":volume,"return_24h_available_window":ret,"realized_volatility_available_window":vol,"liquidation_fill_notional_24h_available_window":l[0],"liquidation_fills_24h_available_window":l[1],"long_liquidation_notional":l[2],"short_liquidation_notional":l[3]})
    books, fills = _paths("orderbooks_perps"), _paths("fills_perp")
    result = {"product":"Liquidation Intelligence","mode":"historical_observations","as_of":latest.isoformat()+"Z","window_hours":24,"coverage":{"candle_files":len(candles),"liquidation_files":len(liqs),"orderbook_files":len(books),"fill_files":len(fills),"market_rows":len(markets),"local_history_only":True},"markets":markets,"forecast_status":"unavailable","disclaimer":"These are observed historical source records from local files. They are not live market data or forecasts. Missing candles represent minutes without trades in the source and are not imputed."}
    target=DATA/"derived"/"dashboard.json"; target.parent.mkdir(parents=True,exist_ok=True); target.write_text(json.dumps(result,indent=2))
    event_rows = []
    if liqs:
        events = con.execute(f"""SELECT timestamp::TIMESTAMP AS timestamp, coin, dex, direction, side,
                price::DOUBLE AS execution_price, size::DOUBLE AS size,
                liquidation_mark_px::DOUBLE AS liquidation_mark_price,
                liquidation_method, tx_hash, order_id, trade_id,
                abs(price::DOUBLE*size::DOUBLE) AS fill_notional_usdc
            FROM read_parquet({lp}, union_by_name=true)
            WHERE timestamp > ? AND timestamp <= ? AND asset_class='perp'
              AND quote_symbol='USDC' AND is_liquidation=true
            ORDER BY timestamp DESC LIMIT 50000""", [latest-dt.timedelta(hours=24), latest]).fetchall()
        columns = ["timestamp", "coin", "dex", "direction", "side", "execution_price", "size", "liquidation_mark_price", "liquidation_method", "tx_hash", "order_id", "trade_id", "fill_notional_usdc"]
        event_rows = [{key:(value.isoformat()+"Z" if isinstance(value,dt.datetime) else value) for key,value in zip(columns,row)} for row in events]
    events_path=DATA/"derived"/"liquidations.json"
    events_path.write_text(json.dumps({"as_of":result["as_of"],"window_start":(latest-dt.timedelta(hours=24)).isoformat()+"Z","events":event_rows},indent=2))
    return {"path":str(target.relative_to(ROOT)),"liquidations_path":str(events_path.relative_to(ROOT)),"events":len(event_rows),"as_of":result["as_of"],"markets":len(markets),"forecast_status":"unavailable"}
