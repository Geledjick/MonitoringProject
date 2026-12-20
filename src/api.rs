use axum::{
    extract::{State, Query},
    http::StatusCode, routing::get,
    Json, Router,
};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use tower_http::{
    compression::CompressionLayer,
    cors::CorsLayer,
    services::{ServeDir, ServeFile},
};

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool, // shared link
}

#[derive(Serialize, sqlx::FromRow)]
struct Source {
    id: i32,
    name: String,
    is_active: bool,
}

#[derive(Serialize, sqlx::FromRow)]
struct Metric {
    id: i32,
    name: String,
    unit: String,
}

type ApiResult<T> = Result<Json<T>, (StatusCode, String)>;

fn db_err(e: sqlx::Error) -> (StatusCode, String) {
    tracing::error!(error = %e, "database error");
    (StatusCode::INTERNAL_SERVER_ERROR, "database error".to_string())
}

pub fn router(state: AppState, static_dir: &str) -> Router {
    let files = ServeDir::new(static_dir)
        .not_found_service(ServeFile::new(format!("{static_dir}/index.html")));
    
    Router::new()
        .route("/api/health", get(health))
        .route("/api/sources", get(list_sources))
        .route("/api/metrics", get(list_metrics))
        .route("/api/measurements", get(list_measurements))
        .route("/api/aggregates", get(get_aggregates))
        .fallback_service(files)
        .with_state(state)
        .layer(CompressionLayer::new())
        .layer(CorsLayer::permissive())
}

async fn health() -> &'static str {
    "ok"
}

async fn list_sources(State(state): State<AppState>) -> ApiResult<Vec<Source>> {
    let rows = sqlx::query_as::<_, Source>("SELECT id, name, is_active FROM sources ORDER BY id")
        .fetch_all(&state.pool)
        .await
        .map_err(db_err)?;
    Ok(Json(rows))
}

async fn list_metrics(State(state): State<AppState>) -> ApiResult<Vec<Metric>> {
    let rows = sqlx::query_as::<_, Metric>("SELECT id, name, unit FROM metrics ORDER BY id")
        .fetch_all(&state.pool)
        .await
        .map_err(db_err)?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
struct RangeParams {
    from: Option<DateTime<Utc>>,
    to: Option<DateTime<Utc>>,
    source: i32,
    metric: i32,
}

fn resolve_range(p: &RangeParams) -> (DateTime<Utc>, DateTime<Utc>) {
    let to = p.to.unwrap_or_else(Utc::now);
    let from = p.from.unwrap_or(to - Duration::hours(24));
    (from, to)
}

#[derive(Serialize, sqlx::FromRow)]
struct Point {
    measured_at: DateTime<Utc>,
    value: f64,
}

async fn list_measurements(
    State(state): State<AppState>,
    Query(p): Query<RangeParams>,
) -> ApiResult<Vec<Point>> {
    let (from, to) = resolve_range(&p);
    let rows = sqlx::query_as::<_, Point>(
        "SELECT measured_at, value FROM measurements
         WHERE source_id = $1 AND metric_id = $2
           AND measured_at >= $3 AND measured_at <= $4
         ORDER BY measured_at
         LIMIT 10000",
    ).bind(p.source)
    .bind(p.metric)
    .bind(from)
    .bind(to)
    .fetch_all(&state.pool)
    .await
    .map_err(db_err)?;

    Ok(Json(rows))
}

#[derive(Serialize, sqlx::FromRow)]
struct Aggregates {
    count: i64,
    avg: Option<f64>,
    min: Option<f64>,
    max: Option<f64>,
    slope: Option<f64>,
    #[serde(skip_serializing)]
    span_secs: Option<f64>, // real time covered by the data
}

#[derive(Serialize)]
struct AggregatesResponse {
    #[serde(flatten)]
    agg: Aggregates,
    trend: &'static str,
}

async fn get_aggregates(
    State(state): State<AppState>,
    Query(p): Query<RangeParams>,
) -> ApiResult<AggregatesResponse> {
    let (from, to) = resolve_range(&p);
    let agg = sqlx::query_as::<_, Aggregates>(
        "SELECT count(*) AS count,
                avg(value) AS avg,
                min(value) AS min,
                max(value) AS max,
                regr_slope(value, extract(epoch FROM measured_at)::float8) AS slope,
                extract(epoch FROM (max(measured_at) - min(measured_at)))::float8 AS span_secs
         FROM measurements
         WHERE source_id = $1 AND metric_id = $2
           AND measured_at >= $3 AND measured_at <= $4",
    ).bind(p.source)
    .bind(p.metric)
    .bind(from)
    .bind(to)
    .fetch_one(&state.pool)
    .await
    .map_err(db_err)?;

    let trend = match (agg.slope, agg.avg, agg.span_secs) {
        (Some(s), Some(a), Some(span)) if a != 0.0 => {
            let pct = s * span / a * 100.0;
            if pct > 0.1 {
                "up"
            } else if pct < -0.1 {
                "down"
            } else {
                "flat"
            }
        }

        _ => "flat",
    };

    Ok(Json(AggregatesResponse { agg, trend }))
}