//! Shared domain contracts, DTOs, and locale primitives used by both
//! the Axum server and the Leptos WebAssembly frontend.

pub mod admin;
pub mod auth;
pub mod booking;
pub mod chat;
pub mod cities;
pub mod marketplace;
pub mod organizer;
pub mod participants;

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

/// Supported UI locales. Polish (`Pl`) is the initial launch market.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Locale {
    #[default]
    Pl,
}

impl Locale {
    /// Returns the BCP 47 / ISO 639-1 language tag.
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Pl => "pl",
        }
    }

    /// Parses a locale code, falling back to `None` if unsupported.
    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "pl" | "pl-pl" => Some(Self::Pl),
            _ => None,
        }
    }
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
    fn locale_default_is_polish() {
        assert_eq!(Locale::default(), Locale::Pl);
        assert_eq!(Locale::default().as_str(), "pl");
    }

    #[test]
    fn locale_parse_handles_variants() {
        assert_eq!(Locale::parse("pl"), Some(Locale::Pl));
        assert_eq!(Locale::parse("PL-PL"), Some(Locale::Pl));
        assert_eq!(Locale::parse("en"), None);
    }

    #[test]
    fn health_response_round_trips_json() {
        let payload = HealthResponse {
            status: "ok".to_string(),
            service: "kurs-server".to_string(),
            version: "0.1.0".to_string(),
            environment: "dev".to_string(),
        };
        let json = serde_json::to_string(&payload).expect("serialize health response");
        let parsed: HealthResponse =
            serde_json::from_str(&json).expect("deserialize health response");
        assert_eq!(parsed, payload);
    }
}
