import datetime as dt
import tempfile
import unittest
from pathlib import Path

import polars as pl
import duckdb

from liquidation_intelligence import data, research


class SourcePlanningTests(unittest.TestCase):
    def test_dates_are_inclusive(self):
        self.assertEqual(len(list(data._days("2026-01-01", "2026-01-03"))), 3)

    def test_reversed_date_range_rejected(self):
        with self.assertRaises(ValueError): list(data._days("2026-01-04", "2026-01-03"))


class TemporalLabelTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_data = research.DATA
        research.DATA = Path(self.tmp.name)
        self.start = dt.datetime(2026, 1, 1)
        candles = pl.DataFrame({
            "minute": [self.start + dt.timedelta(minutes=i) for i in range(150) if i != 2],
            "coin": ["BTC"] * 149, "dex": ["hyperliquid"] * 149, "asset_class": ["perp"] * 149,
            "open": [100.0 + i * .01 for i in range(150) if i != 2], "high": [101.0 + i * .01 for i in range(150) if i != 2],
            "low": [99.0 + i * .01 for i in range(150) if i != 2], "close": [100.0 + i * .01 for i in range(150) if i != 2],
            "volume": [10.0 + i for i in range(150) if i != 2],
        })
        liqs = pl.DataFrame({
            "timestamp": [self.start + dt.timedelta(minutes=16)] * 2 + [self.start + dt.timedelta(minutes=20)],
            "coin": ["BTC"] * 3, "dex": ["hyperliquid"] * 3, "asset_class": ["perp"] * 3, "quote_symbol": ["USDC"] * 3,
            "price": [100.0] * 3, "size": [2.0, 3.0, 1.0],
            "direction": ["Close Long", "Close Short", "Close Long"],
            "side": ["A", "B", "A"], "address": ["0x1", "0x1", "0x2"], "is_liquidation": [True] * 3,
            "liquidation_mark_px": [99.0, 101.0, 100.5], "liquidation_method": ["market"] * 3,
            "tx_hash": ["0xaa", "0xbb", "0xcc"], "order_id": [11, 12, 13], "trade_id": [21, 22, 23],
        })
        (research.DATA / "raw" / "candles_1m").mkdir(parents=True)
        (research.DATA / "raw" / "liquidations").mkdir(parents=True)
        (research.DATA / "raw" / "orderbooks_perps").mkdir(parents=True)
        candles.write_parquet(research.DATA / "raw" / "candles_1m" / "candles_1m_2026-01-01.parquet")
        liqs.write_parquet(research.DATA / "raw" / "liquidations" / "fixture.parquet")
        books = duckdb.connect()
        books.execute("CREATE TABLE books(time TIMESTAMP, coin VARCHAR, dex VARCHAR, bids STRUCT(px VARCHAR, sz VARCHAR, n UINTEGER)[], asks STRUCT(px VARCHAR, sz VARCHAR, n UINTEGER)[])")
        books.execute("INSERT INTO books VALUES ('2026-01-01 00:00:30', 'BTC', 'hyperliquid', [{'px':'99','sz':'3','n':1}], [{'px':'101','sz':'1','n':1}]), ('2026-01-01 00:03:00', 'BTC', 'hyperliquid', [{'px':'199','sz':'1','n':1}], [{'px':'201','sz':'3','n':1}])")
        books.execute("COPY books TO ? (FORMAT PARQUET)", [str(research.DATA / "raw" / "orderbooks_perps" / "orderbooks_perps_2026-01-01.parquet")])
        books.close()

    def tearDown(self):
        research.DATA = self.old_data
        self.tmp.cleanup()

    def test_labels_use_completed_bar_and_strict_future_window(self):
        research.build_features(horizon=15, markets=("BTC",))
        frame = pl.read_parquet(research.DATA / "features" / "risk_h15m.parquet")
        at_zero = frame.filter(pl.col("minute") == self.start).row(0, named=True)
        at_nineteen = frame.filter(pl.col("minute") == self.start + dt.timedelta(minutes=19)).row(0, named=True)
        self.assertEqual(at_zero["decision_at"], self.start + dt.timedelta(minutes=1))
        self.assertEqual(at_zero["target_occurrence"], 1)
        self.assertEqual(at_nineteen["target_occurrence"], 0)

    def test_opposite_directions_can_cooccur(self):
        research.build_features(horizon=15, markets=("BTC",))
        frame = pl.read_parquet(research.DATA / "features" / "risk_h15m.parquet")
        row = frame.filter(pl.col("minute") == self.start).row(0, named=True)
        self.assertEqual(row["target_long_notional"], 200.0)
        self.assertEqual(row["target_short_notional"], 300.0)

    def test_gap_does_not_create_an_exact_one_minute_return(self):
        research.build_features(horizon=15, markets=("BTC",))
        frame = pl.read_parquet(research.DATA / "features" / "risk_h15m.parquet")
        after_gap = frame.filter(pl.col("minute") == self.start + dt.timedelta(minutes=3)).row(0, named=True)
        self.assertIsNone(after_gap["ret_1m"])

    def test_orderbook_asof_join_never_uses_a_future_snapshot(self):
        research.build_features(horizon=15, markets=("BTC",))
        frame = pl.read_parquet(research.DATA / "features" / "risk_h15m.parquet")
        first = frame.filter(pl.col("minute") == self.start).row(0, named=True)
        before_future_book = frame.filter(pl.col("minute") == self.start + dt.timedelta(minutes=1)).row(0, named=True)
        at_future_book = frame.filter(pl.col("minute") == self.start + dt.timedelta(minutes=3)).row(0, named=True)
        self.assertEqual(first["book_bid_px"], 99.0)
        self.assertEqual(first["book_age_seconds"], 30.0)
        self.assertEqual(before_future_book["book_bid_px"], 99.0)
        self.assertEqual(at_future_book["book_bid_px"], 199.0)

    def test_directional_targets_are_binary_and_can_cooccur(self):
        research.build_features(horizon=15, markets=("BTC",))
        frame = pl.read_parquet(research.DATA / "features" / "risk_h15m.parquet")
        row = frame.filter(pl.col("minute") == self.start).row(0, named=True)
        self.assertEqual(row["target_long_occurrence"], 1)
        self.assertEqual(row["target_short_occurrence"], 1)

    def test_snapshot_exports_source_liquidation_fills_not_collapsed_positions(self):
        old_root=research.ROOT
        research.ROOT=Path(self.tmp.name)
        try:
            result=research.snapshot()
            self.assertEqual(result["events"],3)
            events=__import__("json").loads((research.DATA/"derived"/"liquidations.json").read_text())["events"]
            self.assertEqual(len(events),3)
            self.assertEqual(events[0]["fill_notional_usdc"],100.0)
            self.assertEqual(events[0]["liquidation_mark_price"],100.5)
        finally:
            research.ROOT=old_root

    def test_chronological_training_writes_loadable_calibrated_model(self):
        old_root = research.ROOT
        research.ROOT = Path(self.tmp.name) / "repo"
        try:
            times = [self.start + dt.timedelta(minutes=i) for i in range(1000)]
            candles = pl.DataFrame({"minute":times,"coin":["BTC"]*1000,"dex":["hyperliquid"]*1000,"asset_class":["perp"]*1000,"open":[100+i*.01 for i in range(1000)],"high":[101+i*.01 for i in range(1000)],"low":[99+i*.01 for i in range(1000)],"close":[100+i*.01 for i in range(1000)],"volume":[10+i%20 for i in range(1000)]})
            event_times = [self.start + dt.timedelta(minutes=i, seconds=20) for i in range(20, 980, 20)]
            liqs = pl.DataFrame({"timestamp":event_times,"coin":["BTC"]*len(event_times),"dex":["hyperliquid"]*len(event_times),"asset_class":["perp"]*len(event_times),"quote_symbol":["USDC"]*len(event_times),"price":[100.0]*len(event_times),"size":[1.0]*len(event_times),"direction":["Close Long" if i%2 else "Close Short" for i in range(len(event_times))],"address":[f"0x{i}" for i in range(len(event_times))],"is_liquidation":[True]*len(event_times)})
            candles.write_parquet(research.DATA / "raw" / "candles_1m" / "candles_1m_2026-01-01.parquet")
            liqs.write_parquet(research.DATA / "raw" / "liquidations" / "fixture.parquet")
            research.build_features(horizon=15, markets=("BTC",))
            report = research.train()
            self.assertGreater(report["holdout_rows"], 0)
            self.assertTrue((research.ROOT / report["artifact"]).is_file())
        finally:
            research.ROOT = old_root

    def test_severe_threshold_is_fitted_on_training_period_only(self):
        old_root = research.ROOT
        research.ROOT = Path(self.tmp.name) / "repo"
        try:
            times = [self.start + dt.timedelta(minutes=i) for i in range(1000)]
            candles = pl.DataFrame({"minute":times,"coin":["BTC"]*1000,"dex":["hyperliquid"]*1000,"asset_class":["perp"]*1000,"open":[100+i*.01 for i in range(1000)],"high":[101+i*.01 for i in range(1000)],"low":[99+i*.01 for i in range(1000)],"close":[100+i*.01 for i in range(1000)],"volume":[10+i%20 for i in range(1000)]})
            event_times = [self.start + dt.timedelta(minutes=i, seconds=20) for i in range(20, 980, 20)]
            liqs = pl.DataFrame({"timestamp":event_times,"coin":["BTC"]*len(event_times),"dex":["hyperliquid"]*len(event_times),"asset_class":["perp"]*len(event_times),"quote_symbol":["USDC"]*len(event_times),"price":[100.0]*len(event_times),"size":[1.0]*len(event_times),"direction":["Close Long" if i%2 else "Close Short" for i in range(len(event_times))],"address":[f"0x{i}" for i in range(len(event_times))],"is_liquidation":[True]*len(event_times)})
            candles.write_parquet(research.DATA / "raw" / "candles_1m" / "candles_1m_2026-01-01.parquet")
            liqs.write_parquet(research.DATA / "raw" / "liquidations" / "fixture.parquet")
            research.build_features(horizon=15, markets=("BTC",))
            features_path = research.DATA / "features" / "risk_h15m.parquet"
            frame = pl.read_parquet(features_path).sort("decision_at")
            split = int(frame.height * .8)
            frame = frame.with_columns(
                pl.when(pl.int_range(pl.len()) >= split).then(1_000_000_000.0)
                  .otherwise(pl.col("target_notional")).alias("target_notional")
            )
            frame.write_parquet(features_path)
            report = research.train("severe", 15)
            self.assertEqual(report["severe_notional_threshold_training_only"], 100.0)
        finally:
            research.ROOT = old_root

    def test_build_features_computes_log_notional_fill_count_and_active_minutes(self):
        research.build_features(horizon=15, markets=("BTC",))
        frame = pl.read_parquet(research.DATA / "features" / "risk_h15m.parquet")
        at_zero = frame.filter(pl.col("minute") == self.start).row(0, named=True)
        self.assertEqual(at_zero["target_liq_fill_count"], 2)
        self.assertEqual(at_zero["target_liq_active_minutes"], 1)
        self.assertAlmostEqual(at_zero["target_log_notional"], __import__("math").log1p(500.0), places=6)

    def test_severity_hurdle_training_writes_model_and_regression_metrics(self):
        old_root = research.ROOT
        research.ROOT = Path(self.tmp.name) / "repo"
        try:
            times = [self.start + dt.timedelta(minutes=i) for i in range(1000)]
            candles = pl.DataFrame({"minute":times,"coin":["BTC"]*1000,"dex":["hyperliquid"]*1000,"asset_class":["perp"]*1000,"open":[100+i*.01 for i in range(1000)],"high":[101+i*.01 for i in range(1000)],"low":[99+i*.01 for i in range(1000)],"close":[100+i*.01 for i in range(1000)],"volume":[10+i%20 for i in range(1000)]})
            event_times = [self.start + dt.timedelta(minutes=i, seconds=20) for i in range(20, 980, 20)]
            liqs = pl.DataFrame({"timestamp":event_times,"coin":["BTC"]*len(event_times),"dex":["hyperliquid"]*len(event_times),"asset_class":["perp"]*len(event_times),"quote_symbol":["USDC"]*len(event_times),"price":[100.0]*len(event_times),"size":[1.0 + (i % 5) for i in range(len(event_times))],"direction":["Close Long" if i%2 else "Close Short" for i in range(len(event_times))],"address":[f"0x{i}" for i in range(len(event_times))],"is_liquidation":[True]*len(event_times)})
            candles.write_parquet(research.DATA / "raw" / "candles_1m" / "candles_1m_2026-01-01.parquet")
            liqs.write_parquet(research.DATA / "raw" / "liquidations" / "fixture.parquet")
            research.build_features(horizon=15, markets=("BTC",))
            report = research.train("severity", 15)
            self.assertEqual(report["model"], "two_stage_hurdle_severity")
            self.assertIn("mae", report)
            self.assertIn("rmse", report)
            self.assertIn("median_absolute_error", report)
            self.assertIn("log_scale_mae", report)
            self.assertIn("quantile_pinball_loss", report)
            self.assertIn("prediction_interval_80_coverage_given_occurrence", report)
            self.assertTrue((research.ROOT / report["artifact"]).is_file())
            self.assertEqual(research.evaluate("severity", 15)["target"], "severity")
        finally:
            research.ROOT = old_root

    def test_cluster_target_uses_training_only_intensity_and_temporal_proximity(self):
        old_root = research.ROOT
        research.ROOT = Path(self.tmp.name) / "repo"
        try:
            times = [self.start + dt.timedelta(minutes=i) for i in range(1000)]
            candles = pl.DataFrame({"minute":times,"coin":["BTC"]*1000,"dex":["hyperliquid"]*1000,"asset_class":["perp"]*1000,"open":[100+i*.01 for i in range(1000)],"high":[101+i*.01 for i in range(1000)],"low":[99+i*.01 for i in range(1000)],"close":[100+i*.01 for i in range(1000)],"volume":[10+i%20 for i in range(1000)]})
            # Pair consecutive-minute liquidations every 30 minutes so active_minutes >= 2 occurs in train & calibration
            event_times = []
            for base_min in range(20, 960, 30):
                event_times.append(self.start + dt.timedelta(minutes=base_min, seconds=20))
                event_times.append(self.start + dt.timedelta(minutes=base_min + 1, seconds=20))
            liqs = pl.DataFrame({"timestamp":event_times,"coin":["BTC"]*len(event_times),"dex":["hyperliquid"]*len(event_times),"asset_class":["perp"]*len(event_times),"quote_symbol":["USDC"]*len(event_times),"price":[100.0]*len(event_times),"size":[1.0 + (i % 4) for i in range(len(event_times))],"direction":["Close Long" if i%2 else "Close Short" for i in range(len(event_times))],"address":[f"0x{i}" for i in range(len(event_times))],"is_liquidation":[True]*len(event_times)})
            candles.write_parquet(research.DATA / "raw" / "candles_1m" / "candles_1m_2026-01-01.parquet")
            liqs.write_parquet(research.DATA / "raw" / "liquidations" / "fixture.parquet")
            research.build_features(horizon=15, markets=("BTC",))
            features_path = research.DATA / "features" / "risk_h15m.parquet"
            frame = pl.read_parquet(features_path).sort("decision_at")
            split = int(frame.height * .8)
            # Inject extreme future notional into holdout; training-only cluster threshold must ignore it
            frame = frame.with_columns(
                pl.when(pl.int_range(pl.len()) >= split).then(1_000_000_000.0)
                  .otherwise(pl.col("target_notional")).alias("target_notional")
            )
            frame.write_parquet(features_path)
            report = research.train("cluster", 15)
            self.assertEqual(report["target"], "cluster")
            self.assertEqual(report["cluster_min_active_minutes"], 2)
            self.assertLess(report["cluster_notional_threshold_training_only"], 10_000.0)
            self.assertIsNotNone(report["cluster_disclaimer"])
            self.assertTrue((research.ROOT / report["artifact"]).is_file())
        finally:
            research.ROOT = old_root


if __name__ == "__main__": unittest.main()
