//! Shared domain contracts and DTOs for the Kursingo Axum server.

pub mod admin;
pub mod auth;
pub mod booking;
pub mod chat;
pub mod cities;
pub mod commerce;
pub mod marketplace;
pub mod organizer;
pub mod participants;
pub mod traffic;

use serde::{Deserialize, Serialize};

/// Health-check payload returned by `GET /health` (liveness).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HealthResponse {
    pub status: String,
    pub service: String,
    pub version: String,
    pub environment: String,
}

/// Readiness payload returned by `GET /health/ready` (includes DB status).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReadinessResponse {
    pub status: String,
    pub database: String,
}

/// Standard JSON error payload returned by HTTP API endpoints.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApiErrorBody {
    pub code: String,
    pub message: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn health_response_round_trips_json() {
        let payload = HealthResponse {
            status: "ok".to_string(),
            service: "kursingo-server".to_string(),
            version: "0.1.0".to_string(),
            environment: "dev".to_string(),
        };
        let json = serde_json::to_string(&payload).expect("serialize health response");
        let parsed: HealthResponse =
            serde_json::from_str(&json).expect("deserialize health response");
        assert_eq!(parsed, payload);
    }
}
