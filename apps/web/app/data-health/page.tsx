"use client";

import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Database,
  FileWarning,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

type Partition = {
  source_path?: string;
  path?: string;
  local_path?: string;
  local?: string;
  expected_bytes?: number;
  size?: number;
  sha256?: string;
  status?: string;
  oid?: string;
};
type Manifest = {
  dataset?: string;
  license?: string;
  start?: string;
  end?: string;
  ingested_at_utc?: string;
  files?: Partition[];
};
const bytes = (n: number) =>
  n >= 1e9
    ? `${(n / 1e9).toFixed(2)} GB`
    : n >= 1e6
      ? `${(n / 1e6).toFixed(1)} MB`
      : `${(n / 1e3).toFixed(0)} KB`;

export default function DataHealth() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  useEffect(() => {
    fetch("/api/data/manifest")
      .then((r) => r.json())
      .then(setManifest)
      .catch(() => setManifest({ files: [] }));
  }, []);
  const files = manifest?.files ?? [];
  const total = files.reduce(
    (sum, file) => sum + (file.expected_bytes ?? file.size ?? 0),
    0,
  );
  const present = (name: string) =>
    files.some((file) =>
      (file.source_path ?? file.path ?? "").startsWith(`${name}/`),
    );
  return (
    <main className="market-page data-health-page">
      <header className="market-head">
        <div>
          <Link href="/" className="market-back">
            <ArrowLeft size={14} /> Risk overview
          </Link>
          <div className="market-eyebrow">
            <Database size={13} /> LOCAL SOURCE INSPECTION
          </div>
          <h1>Data observatory</h1>
          <p>
            Coverage and integrity information from the local ingestion
            manifest. Missing partitions remain distinguishable from zero market
            activity.
          </p>
        </div>
      </header>
      <section className="market-summary">
        <article>
          <span>MANIFEST PARTITIONS</span>
          <b>{files.length}</b>
        </article>
        <article>
          <span>RECORDED SOURCE SIZE</span>
          <b>{bytes(total)}</b>
        </article>
        <article>
          <span>DATE RANGE IN MANIFEST</span>
          <b>
            {manifest?.start && manifest?.end
              ? `${manifest.start} → ${manifest.end}`
              : "Not recorded"}
          </b>
        </article>
        <article>
          <span>LAST INGESTION</span>
          <b>
            {manifest?.ingested_at_utc
              ? new Date(manifest.ingested_at_utc)
                  .toISOString()
                  .replace("T", " ")
                  .slice(0, 16) + " UTC"
              : "Not recorded"}
          </b>
        </article>
      </section>
      <div className="health-grid">
        <section className="market-panel">
          <div className="health-title">
            <div>
              <h2>Dataset partition coverage</h2>
              <p>Files in the current local ingestion manifest</p>
            </div>
            <ShieldCheck size={18} />
          </div>
          {[
            ["candles_1m", "Minute candles"],
            ["liquidations", "Liquidation fills"],
            ["orderbooks_perps", "Perpetual orderbooks"],
            ["fills_perp", "Perpetual trades"],
          ].map(([key, title]) => (
            <div className="coverage-row" key={key}>
              <span
                className={present(key) ? "coverage-check" : "coverage-missing"}
              >
                {present(key) ? (
                  <CheckCircle2 size={17} />
                ) : (
                  <FileWarning size={17} />
                )}
              </span>
              <div>
                <b>{title}</b>
                <small>
                  {present(key)
                    ? "At least one local partition is recorded"
                    : "Not present in this manifest; no coverage is inferred"}
                </small>
              </div>
              <strong>
                {
                  files.filter((file) =>
                    (file.source_path ?? file.path ?? "").startsWith(`${key}/`),
                  ).length
                }{" "}
                files
              </strong>
            </div>
          ))}
        </section>
        <section className="market-panel">
          <div className="health-title">
            <div>
              <h2>Data quality status</h2>
              <p>What the manifest verifies</p>
            </div>
            <Activity size={18} />
          </div>
          <div className="quality-note">
            <b>Local checksums recorded</b>
            <span>
              {files.filter((f) => f.sha256).length} of {files.length} files
              include a SHA-256 digest. The ingest command checks cached files
              against the prior manifest and quarantines mismatches.
            </span>
          </div>
          <div className="quality-note">
            <b>Parquet validation is separate</b>
            <span>
              Run <code>cargo run -p ingestion -- validate</code> to inspect
              local schemas, row counts, and timestamp ranges.
            </span>
          </div>
          <div className="quality-note">
            <b>Current source coverage</b>
            <span>
              Coverage dates describe downloaded partitions. They do not prove
              continuous market activity or indicate that an absent market had
              zero trades.
            </span>
          </div>
        </section>
      </div>
      <section className="market-panel manifest-table">
        <div className="health-title">
          <div>
            <h2>Ingestion manifest</h2>
            <p>
              {manifest?.dataset ?? "Dataset source not recorded"} ·{" "}
              {manifest?.license ?? "License not recorded"}
            </p>
          </div>
        </div>
        <div
          className="market-table-wrap"
          role="region"
          aria-label="Ingestion manifest files"
          tabIndex={0}
        >
          <table className="market-table">
            <thead>
              <tr>
                <th>Remote partition</th>
                <th>Local file</th>
                <th>Size</th>
                <th>Status</th>
                <th>SHA-256</th>
              </tr>
            </thead>
            <tbody>
              {files.map((file, index) => (
                <tr key={`${file.source_path ?? file.path}-${index}`}>
                  <td>
                    <code>{file.source_path ?? file.path ?? "Unknown"}</code>
                  </td>
                  <td>
                    <code>{file.local_path ?? file.local ?? "—"}</code>
                  </td>
                  <td>{bytes(file.expected_bytes ?? file.size ?? 0)}</td>
                  <td>{file.status ?? "Recorded"}</td>
                  <td>
                    <code>{file.sha256 ?? "Not recorded"}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {files.length === 0 && (
            <div className="market-empty">
              No ingestion manifest is available. Use the documented real-data
              plan and ingestion commands to populate this view.
            </div>
          )}
        </div>
      </section>
      <p className="market-footnote">
        Source files partition markets and dates differently. The currently
        ingested sample is not a comprehensive history. Retain dataset
        attribution and the source license when redistributing data.
      </p>
    </main>
  );
}
