use axum::{Json, Router, extract::Query, http::StatusCode, response::IntoResponse, routing::get};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{env, fs, net::SocketAddr, path::PathBuf};
use tower_http::{cors::CorsLayer, trace::TraceLayer};

#[derive(Clone)]
struct App {
    snapshot: PathBuf,
    liquidations: PathBuf,
}

#[derive(Deserialize)]
struct MarketQuery {
    q: Option<String>,
    venue: Option<String>,
    limit: Option<usize>,
}

#[derive(Deserialize)]
struct LiquidationQuery {
    market: Option<String>,
    venue: Option<String>,
    direction: Option<String>,
    min_notional: Option<f64>,
    limit: Option<usize>,
    offset: Option<usize>,
}

fn read_snapshot(path: &PathBuf) -> Result<Value, (StatusCode, String)> {
    let raw = fs::read_to_string(path).map_err(|_| {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            "No local historical snapshot. Run `liquidation snapshot` after ingesting source data."
                .to_owned(),
        )
    })?;
    serde_json::from_str(&raw).map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            "Local snapshot JSON is invalid.".to_owned(),
        )
    })
}

async fn health() -> Json<Value> {
    Json(json!({"status":"ok","service":"liquidation-intelligence-api","mode":"historical-only"}))
}

async fn history(
    axum::extract::State(app): axum::extract::State<App>,
) -> Result<Json<Value>, (StatusCode, String)> {
    read_snapshot(&app.snapshot).map(Json)
}

async fn markets(
    axum::extract::State(app): axum::extract::State<App>,
    Query(query): Query<MarketQuery>,
) -> Result<Json<Value>, (StatusCode, String)> {
    let mut data = read_snapshot(&app.snapshot)?;
    let as_of = data.get("as_of").cloned();
    let rows = data
        .get_mut("markets")
        .and_then(Value::as_array_mut)
        .ok_or((
            StatusCode::INTERNAL_SERVER_ERROR,
            "Snapshot has no market rows.".to_owned(),
        ))?;
    rows.retain(|row| {
        let coin = row.get("coin").and_then(Value::as_str).unwrap_or("");
        let venue = row.get("dex").and_then(Value::as_str).unwrap_or("");
        query
            .q
            .as_ref()
            .is_none_or(|q| coin.to_lowercase().contains(&q.to_lowercase()))
            && query
                .venue
                .as_ref()
                .is_none_or(|v| venue.eq_ignore_ascii_case(v))
    });
    rows.truncate(query.limit.unwrap_or(100).clamp(1, 500));
    Ok(Json(
        json!({"as_of":as_of,"mode":"historical_observations","markets":rows,"forecast_status":"unavailable"}),
    ))
}

async fn forecast_unavailable() -> impl IntoResponse {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(
            json!({"error":"validated_model_unavailable","message":"No validated production inference artifact is configured. No forecast is being generated."}),
        ),
    )
}

async fn liquidations(
    axum::extract::State(app): axum::extract::State<App>,
    Query(query): Query<LiquidationQuery>,
) -> Result<Json<Value>, (StatusCode, String)> {
    if query
        .min_notional
        .is_some_and(|value| !value.is_finite() || value < 0.0)
    {
        return Err((
            StatusCode::BAD_REQUEST,
            "min_notional must be a finite non-negative number".into(),
        ));
    }
    let raw = fs::read_to_string(&app.liquidations).map_err(|_| {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            "No local liquidation event snapshot. Run `liquidation snapshot` after ingesting source data.".to_owned(),
        )
    })?;
    let mut data: Value = serde_json::from_str(&raw).map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            "Local liquidation event JSON is invalid.".to_owned(),
        )
    })?;
    let as_of = data.get("as_of").cloned();
    let window_start = data.get("window_start").cloned();
    let rows = data
        .get_mut("events")
        .and_then(Value::as_array_mut)
        .ok_or((
            StatusCode::INTERNAL_SERVER_ERROR,
            "Liquidation snapshot has no events array.".to_owned(),
        ))?;
    rows.retain(|row| {
        let coin = row
            .get("coin")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_lowercase();
        let venue = row
            .get("dex")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_lowercase();
        let direction = row
            .get("direction")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_lowercase();
        let notional = row
            .get("fill_notional_usdc")
            .and_then(Value::as_f64)
            .unwrap_or(0.0);
        query.market.as_ref().is_none_or(|q| {
            coin.contains(&q.to_lowercase())
                || format!("{venue}:{coin}").contains(&q.to_lowercase())
        }) && query
            .venue
            .as_ref()
            .is_none_or(|v| venue == v.to_lowercase())
            && query
                .direction
                .as_ref()
                .is_none_or(|d| direction.contains(&d.to_lowercase()))
            && query.min_notional.is_none_or(|n| notional >= n)
    });
    let total = rows.len();
    let offset = query.offset.unwrap_or(0).min(50_000);
    let limit = query.limit.unwrap_or(50).clamp(1, 200);
    let paged = rows
        .iter()
        .skip(offset)
        .take(limit)
        .cloned()
        .collect::<Vec<_>>();
    Ok(Json(
        json!({"as_of":as_of,"window_start":window_start,"total":total,"limit":limit,"offset":offset,"events":paged}),
    ))
}

#[tokio::main]
async fn main() {
    let path = env::var_os("LIQUIDATION_SNAPSHOT")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("data/derived/dashboard.json"));
    let liquidations_path = env::var_os("LIQUIDATION_EVENTS_SNAPSHOT")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("data/derived/liquidations.json"));
    let app = Router::new()
        .route("/health", get(health))
        .route("/api/v1/history", get(history))
        .route("/api/v1/markets", get(markets))
        .route("/api/v1/forecasts", get(forecast_unavailable))
        .route("/api/v1/liquidations", get(liquidations))
        .with_state(App {
            snapshot: path,
            liquidations: liquidations_path,
        })
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http());
    let addr: SocketAddr = env::var("LIQUIDATION_API_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:8180".to_owned())
        .parse()
        .expect("LIQUIDATION_API_ADDR must be a socket address");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("bind API listener");
    println!("Liquidation Intelligence API listening on http://{addr}");
    axum::serve(listener, app).await.expect("serve API");
}
