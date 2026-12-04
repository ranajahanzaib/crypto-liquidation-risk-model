"use client";

import { ArrowLeft, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

type Report = {
  model: string;
  target: string;
  horizon_minutes: number;
  cutoff: string;
  train_rows: number;
  calibration_rows: number;
  holdout_rows: number;
  positive_rate: number;
  roc_auc: number | null;
  average_precision: number | null;
  average_precision_over_prevalence: number | null;
  brier_score: number;
  training_prevalence_brier: number;
  brier_skill_vs_training_prevalence: number;
  expected_calibration_error_10_bins: number;
  severe_notional_threshold_training_only: number | null;
  undefined_metrics_note?: string;
  warning: string;
};
const n = (v: number | null | undefined, digits = 3) =>
  v == null ? "—" : v.toFixed(digits);
const pct = (v: number | null | undefined) =>
  v == null ? "—" : `${(v * 100).toFixed(1)}%`;

export default function ModelReports() {
  const [reports, setReports] = useState<Report[]>([]);
  useEffect(() => {
    fetch("/api/models")
      .then((r) => r.json())
      .then((data) => setReports(data.reports ?? []))
      .catch(() => setReports([]));
  }, []);
  const ordered = [...reports].sort(
    (a, b) =>
      a.horizon_minutes - b.horizon_minutes || a.target.localeCompare(b.target),
  );
  return (
    <main className="market-page">
      <header className="market-head">
        <div>
          <Link href="/" className="market-back">
            <ArrowLeft size={14} /> Risk overview
          </Link>
          <div className="market-eyebrow">RESEARCH ARTIFACTS · LOCAL ONLY</div>
          <h1>Model reports</h1>
          <p>
            Chronological holdout measurements from local research runs. These
            artifacts are not production models and do not generate forecasts.
          </p>
        </div>
      </header>
      <div className="model-warning">
        <ShieldAlert size={17} />
        <span>
          <b>Forecast serving remains disabled.</b> Single-day results, weak
          severe-event performance, and direction-specific holdout gaps do not
          meet a production validation bar.
        </span>
      </div>
      <section className="market-panel">
        <div className="health-title">
          <div>
            <h2>Calibrated logistic baselines</h2>
            <p>Reports include fit, calibration, and purged holdout periods</p>
          </div>
        </div>
        <div
          className="market-table-wrap"
          role="region"
          aria-label="Local model evaluation reports"
          tabIndex={0}
        >
          <table className="market-table model-report-table">
            <thead>
              <tr>
                <th>Target</th>
                <th>Horizon</th>
                <th>Train / calibration / holdout</th>
                <th>Holdout prevalence</th>
                <th>ROC-AUC</th>
                <th>PR-AUC</th>
                <th>PR-AUC / prevalence</th>
                <th>Brier skill</th>
                <th>ECE · 10 bins</th>
                <th>Research cutoff</th>
              </tr>
            </thead>
            <tbody>
              {ordered.map((report, index) => (
                <tr key={`${report.target}-${report.horizon_minutes}-${index}`}>
                  <td>
                    <b>{report.target}</b>
                    {report.target === "severe" && (
                      <small>
                        Train-only p90:{" "}
                        {report.severe_notional_threshold_training_only == null
                          ? "—"
                          : `$${report.severe_notional_threshold_training_only.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}
                      </small>
                    )}
                  </td>
                  <td>{report.horizon_minutes} min</td>
                  <td>
                    {report.train_rows.toLocaleString()} /{" "}
                    {report.calibration_rows.toLocaleString()} /{" "}
                    {report.holdout_rows.toLocaleString()}
                  </td>
                  <td>{pct(report.positive_rate)}</td>
                  <td>{n(report.roc_auc)}</td>
                  <td>{n(report.average_precision)}</td>
                  <td>{n(report.average_precision_over_prevalence)}</td>
                  <td
                    className={
                      report.brier_skill_vs_training_prevalence > 0
                        ? "positive"
                        : "negative"
                    }
                  >
                    {pct(report.brier_skill_vs_training_prevalence)}
                  </td>
                  <td>{pct(report.expected_calibration_error_10_bins)}</td>
                  <td>
                    {report.cutoff
                      .replace("T", " ")
                      .replace(/:\d{2}(?:\.\d+)?$/, "")}{" "}
                    UTC
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {ordered.length === 0 && (
            <div className="market-empty">
              No local training reports are present. Run a documented feature
              and training workflow to create real holdout reports.
            </div>
          )}
        </div>
      </section>
      {ordered.some((report) => report.undefined_metrics_note) && (
        <div className="quality-note model-note">
          <b>Undefined metrics are shown as —</b>
          <span>
            {
              ordered.find((report) => report.undefined_metrics_note)
                ?.undefined_metrics_note
            }{" "}
            A single-class test period cannot measure discrimination.
          </span>
        </div>
      )}
      <p className="market-footnote">
        Rows are local artifacts and may cover different samples. A high metric
        in one horizon or target is not a deployment recommendation. Metrics
        describe this historical holdout only; they are not evidence of
        prospective performance.
      </p>
    </main>
  );
}
