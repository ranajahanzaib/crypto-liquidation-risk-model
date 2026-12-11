from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .data import plan, ingest, validate
from .research import build_features, train, evaluate, snapshot


def main() -> None:
    parser = argparse.ArgumentParser(prog="liquidation", description="Real-data research CLI")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("plan", help="Estimate selected public Hugging Face files")
    p.add_argument("--start", required=True, help="UTC date YYYY-MM-DD")
    p.add_argument("--end", required=True, help="UTC date YYYY-MM-DD (inclusive)")
    p.add_argument("--markets", nargs="+", default=["BTC", "ETH", "SOL", "HYPE"])
    p.add_argument("--include-fills", action="store_true", help="Include very large daily fills files")
    p = sub.add_parser("ingest", help="Download a selected real-data profile")
    p.add_argument("--start", required=True); p.add_argument("--end", required=True)
    p.add_argument("--markets", nargs="+", default=["BTC", "ETH", "SOL", "HYPE"])
    p.add_argument("--include-fills", action="store_true")
    sub.add_parser("validate", help="Validate local Parquet files and source manifest")
    sub.add_parser("snapshot", help="Materialize an observed-data dashboard snapshot")
    p = sub.add_parser("features", help="Build causal features and future labels")
    p.add_argument("--horizon", type=int, choices=[5, 15, 30, 60], default=15)
    p.add_argument("--markets", nargs="+", default=["BTC", "ETH", "SOL", "HYPE"])
    p = sub.add_parser("train", help="Fit a leakage-purged chronological baseline model")
    p.add_argument("--target", choices=["occurrence", "long", "short", "severe", "severity", "cluster"], default="occurrence")
    p.add_argument("--horizon", type=int, choices=[5, 15, 30, 60], default=15)
    p = sub.add_parser("evaluate", help="Read a saved chronological holdout report")
    p.add_argument("--target", choices=["occurrence", "long", "short", "severe", "severity", "cluster"], default="occurrence")
    p.add_argument("--horizon", type=int, choices=[5, 15, 30, 60], default=15)
    args = parser.parse_args()
    if args.command == "plan": print(json.dumps(plan(args.start, args.end, args.markets, args.include_fills), indent=2))
    elif args.command == "ingest": print(json.dumps(ingest(args.start, args.end, args.markets, args.include_fills), indent=2))
    elif args.command == "validate": print(json.dumps(validate(), indent=2))
    elif args.command == "snapshot": print(json.dumps(snapshot(), indent=2))
    elif args.command == "features": print(json.dumps(build_features(args.horizon, args.markets), indent=2))
    elif args.command == "train": print(json.dumps(train(args.target, args.horizon), indent=2))
    elif args.command == "evaluate": print(json.dumps(evaluate(args.target, args.horizon), indent=2))


if __name__ == "__main__": main()
