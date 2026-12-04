from __future__ import annotations

import datetime as dt
import hashlib
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
REPO = "https://huggingface.co/datasets/Hydromancer/hyperliquid-reservoir/resolve/main/"
API = "https://huggingface.co/api/datasets/Hydromancer/hyperliquid-reservoir/tree/main/"


def _days(start: str, end: str):
    a, b = dt.date.fromisoformat(start), dt.date.fromisoformat(end)
    if b < a: raise ValueError("end must be on or after start")
    while a <= b:
        yield a
        a += dt.timedelta(days=1)


def _list(path: str):
    url = API + path + "?recursive=true&expand=false"
    with urllib.request.urlopen(url, timeout=45) as response: return json.load(response)


def _files(start, end, markets, include_fills):
    dates = list(_days(start, end)); names = {f"{d:%Y-%m-%d}" for d in dates}; months = {f"{d:%Y-%m}" for d in dates}
    specs = [
        ("candles_1m", "candles_1m/", lambda p: any(f"candles_1m_{d}.parquet" in p for d in names)),
        ("liquidations", "liquidations/", lambda p: any(f"liquidations_{m}.parquet" in p for m in months)),
        ("orderbooks_perps", "orderbooks_perps/", lambda p: any(f"orderbooks_perps_{d}.parquet" in p for d in names)),
    ]
    if include_fills:
        specs.append(("fills_perp/hyperliquid", "fills_perp/hyperliquid/", lambda p: any(f"fills_perp_hyperliquid_{d}.parquet" in p for d in names)))
    output = []
    for folder, local, pred in specs:
        for entry in _list(folder):
            if entry.get("type") == "file" and entry["path"].endswith(".parquet") and pred(entry["path"]):
                output.append({"path": entry["path"], "size": entry["size"], "local": local + entry["path"].split("/")[-1], "oid": entry["oid"]})
    return output


def plan(start, end, markets, include_fills=False):
    files = _files(start, end, markets, include_fills)
    return {"source": "Hydromancer/hyperliquid-reservoir", "license": "CC-BY-4.0", "dates": [start, end], "requested_markets": markets, "files": len(files), "estimated_bytes": sum(x["size"] for x in files), "fills_included": include_fills, "note": "The Hugging Face candles, liquidations, and orderbooks are daily/monthly partitions and include other markets; market filtering is applied in research. Perp fills are opt-in because source files are hundreds of MB per day. The separate S3 archive is requester-pays and is never used.", "manifest_preview": files}


def ingest(start, end, markets, include_fills=False):
    files = _files(start, end, markets, include_fills); records = []
    for item in files:
        path = DATA / "raw" / item["local"]; path.parent.mkdir(parents=True, exist_ok=True)
        if path.exists() and path.stat().st_size == item["size"]:
            records.append({**item, "status": "cached", "sha256": _hash(path)}); continue
        path.with_suffix(path.suffix + ".partial").unlink(missing_ok=True)
        request = urllib.request.Request(REPO + item["path"] + "?download=true", headers={"User-Agent": "LiquidationIntelligence/0.1"})
        tmp = path.with_suffix(path.suffix + ".partial")
        try:
            with urllib.request.urlopen(request, timeout=180) as response, tmp.open("wb") as out:
                while chunk := response.read(1024 * 1024): out.write(chunk)
            if tmp.stat().st_size != item["size"]: raise IOError(f"size mismatch for {item['path']}")
            tmp.replace(path); records.append({**item, "status": "downloaded", "sha256": _hash(path)})
        except Exception:
            tmp.unlink(missing_ok=True); raise
    manifest = {"dataset": "Hydromancer/hyperliquid-reservoir", "license": "CC-BY-4.0", "start": start, "end": end, "markets_requested": markets, "fills_included": include_fills, "files": records}
    target = DATA / "manifests" / "ingestion.json"; target.parent.mkdir(parents=True, exist_ok=True); target.write_text(json.dumps(manifest, indent=2))
    return {"manifest": str(target.relative_to(ROOT)), "downloaded": sum(r["status"] == "downloaded" for r in records), "cached": sum(r["status"] == "cached" for r in records), "bytes": sum(r["size"] for r in records)}


def _hash(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""): h.update(block)
    return h.hexdigest()


def validate():
    import duckdb
    files = list((DATA / "raw").rglob("*.parquet")); results = []
    con = duckdb.connect(); con.execute("SET TimeZone='UTC'")
    for path in files:
        try:
            schema = con.execute(f"DESCRIBE SELECT * FROM read_parquet('{path.as_posix()}')").fetchall()
            count = con.execute(f"SELECT count(*) FROM read_parquet('{path.as_posix()}')").fetchone()[0]
            result = {"file": str(path.relative_to(ROOT)), "valid": True, "columns": [{"name": r[0], "type": r[1]} for r in schema], "rows": count}
            time_col = next((r[0] for r in schema if r[0] in {"timestamp", "minute", "time"}), None)
            if time_col:
                quoted = '"' + time_col + '"'
                bounds = con.execute(f"SELECT min({quoted}), max({quoted}) FROM read_parquet('{path.as_posix()}')").fetchone()
                result["timestamp_column"] = time_col; result["timestamp_min_utc"] = str(bounds[0]); result["timestamp_max_utc"] = str(bounds[1])
            results.append(result)
        except Exception as exc: results.append({"file": str(path.relative_to(ROOT)), "valid": False, "error": str(exc)})
    manifest = DATA / "manifests" / "ingestion.json"
    return {"files": len(results), "valid": all(r["valid"] for r in results), "results": results, "manifest_present": manifest.exists()}
