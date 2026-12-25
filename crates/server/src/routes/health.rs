//! Liveness (`GET /health`) and readiness (`GET /health/ready`) endpoints.

use axum::{Json, extract::State, http::StatusCode};
use kursingo_shared::{HealthResponse, ReadinessResponse};

use crate::{db, state::AppState};

pub async fn health_check(State(state): State<AppState>) -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok".to_string(),
        service: env!("CARGO_PKG_NAME").to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        environment: state.config.env.as_str().to_string(),
    })
}

pub async fn readiness_check(
    State(state): State<AppState>,
) -> (StatusCode, Json<ReadinessResponse>) {
    match state.db.as_ref() {
        Some(pool) => match db::ping(pool).await {
            Ok(()) => (
                StatusCode::OK,
                Json(ReadinessResponse {
                    status: "ready".to_string(),
                    database: "connected".to_string(),
                }),
            ),
            Err(err) => {
                tracing::error!(error = ?err, "database readiness ping failed");
                (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(ReadinessResponse {
                        status: "unavailable".to_string(),
                        database: "unreachable".to_string(),
                    }),
                )
            }
        },
        None if state.dev_store.is_some() => (
            StatusCode::OK,
            Json(ReadinessResponse {
                status: "ready".to_string(),
                database: "in_memory_dev".to_string(),
            }),
        ),
        None => (
            StatusCode::OK,
            Json(ReadinessResponse {
                status: "ready".to_string(),
                database: "not_configured".to_string(),
            }),
        ),
    }
}
