# Inference

The Axum API serves materialized historical observations. `/api/v1/forecasts` returns HTTP 503 with `validated_model_unavailable`; the sklearn research artifact is not a production inference artifact. ONNX export, Rust runtime parity validation, feature-contract version checks, batching, and prediction endpoints are not implemented.
