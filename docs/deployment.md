# Local deployment

The supported local development services are Next.js (`pnpm dev`) and the Axum API (`pnpm api`). Ingest, validation, feature generation, and training commands run through `uv run liquidation ...`.

There is no production deployment or Docker Compose configuration yet. The application binds the API to loopback by default and serves local data artifacts; configure a separate deployment design, secrets policy, storage retention, service authentication, and observability before exposing it beyond a development machine.
