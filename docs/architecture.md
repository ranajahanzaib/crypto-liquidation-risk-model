# Architecture

The system keeps downloaded observations, research-derived features/labels, evaluation artifacts, and dashboard summaries in separate directories. Python and DuckDB own the local Parquet research workflow; Rust Axum only serves a materialized historical snapshot in the current implementation; Next.js renders that snapshot without creating predictions.

```mermaid
flowchart LR
  H[Reservoir files] --> I[Rust async source downloader]
  I --> R[data/raw Parquet + SHA-256 manifest]
  R --> V[DuckDB validation]
  R --> S[Historical snapshot]
  R --> L[Historical liquidation fills snapshot]
  R --> F[Point-in-time features + future labels]
  F --> M[Chronological sklearn research]
  M --> E[Holdout metrics + local artifact]
  S --> A[Axum API]
  L --> A
  A --> W[Next.js terminal]
```

The Rust ingestion executable discovers source partitions and performs bounded resumable downloads; Python/DuckDB validates Parquet schemas and runs research. The API does not load the sklearn artifacts. Neither Rust inference nor a live market feed is implemented.
