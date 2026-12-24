//! CSRF Origin/Referer protection middleware for cookie-authenticated mutating API requests.

use std::sync::Arc;

use axum::{
    body::Body,
    extract::{Request, State},
    http::{HeaderMap, Method, header},
    middleware::Next,
    response::{IntoResponse, Response},
};

use crate::{auth::session::extract_session_token, error::AppError};

#[derive(Clone, Debug)]
pub struct CsrfConfig {
    pub allowed_origins: Arc<Vec<String>>,
}

impl CsrfConfig {
    pub fn new(allowed_origins: Vec<String>) -> Self {
        let normalized = allowed_origins
            .into_iter()
            .map(|origin| origin.trim().trim_end_matches('/').to_ascii_lowercase())
            .filter(|origin| !origin.is_empty())
            .collect();
        Self {
            allowed_origins: Arc::new(normalized),
        }
    }
}

fn is_mutating_method(method: &Method) -> bool {
    matches!(
        *method,
        Method::POST | Method::PUT | Method::PATCH | Method::DELETE
    )
}

/// Extracts lowercase `scheme://host[:port]` and `host[:port]` from an `Origin` or `Referer` URL.
fn parse_origin_and_host(raw: &str) -> Option<(String, String)> {
    let trimmed = raw.trim();
    let (scheme, rest) = trimmed.split_once("://")?;
    let scheme_lc = scheme.to_ascii_lowercase();
    if scheme_lc != "http" && scheme_lc != "https" {
        return None;
    }
    let authority = rest.split(['/', '?', '#']).next()?;
    let host = authority.trim().to_ascii_lowercase();
    if host.is_empty() {
        return None;
    }
    Some((format!("{scheme_lc}://{host}"), host))
}

fn request_host(headers: &HeaderMap) -> Option<String> {
    let forwarded = headers
        .get("x-forwarded-host")
        .and_then(|v| v.to_str().ok())
        .and_then(|raw| raw.split(',').next())
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let host = forwarded.or_else(|| {
        headers
            .get(header::HOST)
            .and_then(|v| v.to_str().ok())
            .map(str::trim)
            .filter(|s| !s.is_empty())
    })?;

    Some(host.to_ascii_lowercase())
}

fn is_origin_allowed(headers: &HeaderMap, allowed_origins: &[String]) -> bool {
    let raw_source = headers
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .or_else(|| headers.get(header::REFERER).and_then(|v| v.to_str().ok()));

    // Allow non-browser / direct API calls without Origin or Referer.
    let Some(source) = raw_source else {
        return true;
    };

    if source.trim().eq_ignore_ascii_case("null") {
        return false;
    }

    let Some((origin, host)) = parse_origin_and_host(source) else {
        return false;
    };

    if let Some(expected_host) = request_host(headers)
        && host == expected_host
    {
        return true;
    }

    allowed_origins.iter().any(|allowed| allowed == &origin)
}

pub async fn csrf_origin_middleware(
    State(csrf): State<CsrfConfig>,
    request: Request<Body>,
    next: Next,
) -> Response {
    if is_mutating_method(request.method())
        && extract_session_token(request.headers()).is_some()
        && !is_origin_allowed(request.headers(), &csrf.allowed_origins)
    {
        return AppError::Forbidden(
            "Żądanie odrzucone ze względów bezpieczeństwa (nieprawidłowe źródło Origin)."
                .to_string(),
        )
        .into_response();
    }

    next.run(request).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn validates_same_origin_and_allowed_cors_origins() {
        let allowed = vec!["https://app.kursingo.pl".to_string()];

        let mut same = HeaderMap::new();
        same.insert(header::HOST, HeaderValue::from_static("127.0.0.1:8080"));
        same.insert(
            "x-forwarded-host",
            HeaderValue::from_static("127.0.0.1:3000"),
        );
        same.insert(
            header::ORIGIN,
            HeaderValue::from_static("http://127.0.0.1:3000"),
        );
        assert!(is_origin_allowed(&same, &allowed));

        let mut cors = HeaderMap::new();
        cors.insert(header::HOST, HeaderValue::from_static("api.kursingo.pl"));
        cors.insert(
            header::ORIGIN,
            HeaderValue::from_static("https://app.kursingo.pl"),
        );
        assert!(is_origin_allowed(&cors, &allowed));

        let mut cross = HeaderMap::new();
        cross.insert(header::HOST, HeaderValue::from_static("kursingo.pl"));
        cross.insert(
            header::ORIGIN,
            HeaderValue::from_static("https://evil.example"),
        );
        assert!(!is_origin_allowed(&cross, &allowed));

        let mut null_origin = HeaderMap::new();
        null_origin.insert(header::HOST, HeaderValue::from_static("kursingo.pl"));
        null_origin.insert(header::ORIGIN, HeaderValue::from_static("null"));
        assert!(!is_origin_allowed(&null_origin, &allowed));

        // Direct API call without Origin or Referer is allowed.
        assert!(is_origin_allowed(&HeaderMap::new(), &allowed));
    }

    #[test]
    fn validates_referer_fallback() {
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, HeaderValue::from_static("kursingo.pl"));
        headers.insert(
            header::REFERER,
            HeaderValue::from_static("https://kursingo.pl/konto?tab=profile"),
        );
        assert!(is_origin_allowed(&headers, &[]));

        headers.insert(
            header::REFERER,
            HeaderValue::from_static("https://attacker.example/csrf"),
        );
        assert!(!is_origin_allowed(&headers, &[]));
    }
}
