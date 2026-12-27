//! CSRF Origin/Referer protection middleware for cookie-authenticated and auth mutating API requests.

use std::{net::SocketAddr, sync::Arc};

use axum::{
    body::Body,
    extract::{ConnectInfo, Request, State},
    http::{HeaderMap, Method, header},
    middleware::Next,
    response::{IntoResponse, Response},
};

use crate::{auth::session::extract_session_token, config::IpCidr, error::AppError};

#[derive(Clone, Debug)]
pub struct CsrfConfig {
    pub allowed_origins: Arc<Vec<String>>,
    pub public_origins: Arc<Vec<String>>,
    pub trusted_proxy_cidrs: Arc<Vec<IpCidr>>,
    /// In `Staging`/`Prod`, require `Origin` or `Referer` on protected mutating requests.
    pub require_origin_header: bool,
}

impl CsrfConfig {
    #[cfg_attr(not(test), allow(dead_code))]
    pub fn new(allowed_origins: Vec<String>, require_origin_header: bool) -> Self {
        Self::with_proxy_and_origins(
            allowed_origins,
            Vec::new(),
            IpCidr::default_trusted_proxies(),
            require_origin_header,
        )
    }

    pub fn with_proxy_and_origins(
        allowed_origins: Vec<String>,
        public_origins: Vec<String>,
        trusted_proxy_cidrs: Vec<IpCidr>,
        require_origin_header: bool,
    ) -> Self {
        let normalize = |items: Vec<String>| -> Vec<String> {
            items
                .into_iter()
                .map(|origin| origin.trim().trim_end_matches('/').to_ascii_lowercase())
                .filter(|origin| !origin.is_empty())
                .collect()
        };
        Self {
            allowed_origins: Arc::new(normalize(allowed_origins)),
            public_origins: Arc::new(normalize(public_origins)),
            trusted_proxy_cidrs: Arc::new(trusted_proxy_cidrs),
            require_origin_header,
        }
    }
}

fn is_mutating_method(method: &Method) -> bool {
    matches!(
        *method,
        Method::POST | Method::PUT | Method::PATCH | Method::DELETE
    )
}

fn is_auth_entry_path(path: &str) -> bool {
    matches!(path, "/api/v1/auth/login" | "/api/v1/auth/register")
}

/// Extracts lowercase `scheme://host[:port]` from an `Origin` or `Referer` URL.
fn parse_origin(raw: &str) -> Option<String> {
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
    Some(format!("{scheme_lc}://{host}"))
}

fn trust_proxy_headers(
    connect_info: Option<SocketAddr>,
    trusted_proxy_cidrs: &[IpCidr],
) -> bool {
    match connect_info {
        None => true,
        Some(addr) => trusted_proxy_cidrs
            .iter()
            .any(|cidr| cidr.contains(addr.ip())),
    }
}

fn expected_request_origin(
    headers: &HeaderMap,
    connect_info: Option<SocketAddr>,
    trusted_proxy_cidrs: &[IpCidr],
    default_https: bool,
) -> Option<String> {
    let trust_forwarded = trust_proxy_headers(connect_info, trusted_proxy_cidrs);

    let forwarded_host = if trust_forwarded {
        headers
            .get("x-forwarded-host")
            .and_then(|v| v.to_str().ok())
            .and_then(|raw| raw.split(',').next_back())
            .map(str::trim)
            .filter(|s| !s.is_empty())
    } else {
        None
    };

    let host = forwarded_host.or_else(|| {
        headers
            .get(header::HOST)
            .and_then(|v| v.to_str().ok())
            .map(str::trim)
            .filter(|s| !s.is_empty())
    })?;

    let forwarded_proto = if trust_forwarded {
        headers
            .get("x-forwarded-proto")
            .and_then(|v| v.to_str().ok())
            .and_then(|raw| raw.split(',').next_back())
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| s == "http" || s == "https")
    } else {
        None
    };

    let scheme = forwarded_proto.unwrap_or_else(|| {
        if default_https {
            "https".to_string()
        } else {
            "http".to_string()
        }
    });

    Some(format!("{scheme}://{}", host.to_ascii_lowercase()))
}

fn is_origin_allowed(
    headers: &HeaderMap,
    connect_info: Option<SocketAddr>,
    config: &CsrfConfig,
) -> bool {
    let raw_source = headers
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .or_else(|| headers.get(header::REFERER).and_then(|v| v.to_str().ok()));

    let sec_fetch_site = headers
        .get("sec-fetch-site")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_ascii_lowercase());

    if sec_fetch_site.as_deref() == Some("cross-site") {
        // Only permit cross-site requests when Origin explicitly matches CORS allowlist.
        return raw_source
            .and_then(parse_origin)
            .is_some_and(|origin| config.allowed_origins.iter().any(|a| a == &origin));
    }

    let Some(source) = raw_source else {
        if config.require_origin_header && sec_fetch_site.as_deref() != Some("same-origin") {
            return false;
        }
        return true;
    };

    if source.trim().eq_ignore_ascii_case("null") {
        return false;
    }

    let Some(origin) = parse_origin(source) else {
        return false;
    };

    if config.public_origins.iter().any(|allowed| allowed == &origin) {
        return true;
    }

    if config.allowed_origins.iter().any(|allowed| allowed == &origin) {
        return true;
    }

    // When explicit PUBLIC_APP_ORIGINS is configured in staging/prod, never fall back to
    // dynamic X-Forwarded-Host / Host matching.
    if config.require_origin_header && !config.public_origins.is_empty() {
        return false;
    }

    if let Some(expected_origin) = expected_request_origin(
        headers,
        connect_info,
        &config.trusted_proxy_cidrs,
        config.require_origin_header,
    ) && origin == expected_origin
    {
        return true;
    }

    false
}

pub async fn csrf_origin_middleware(
    State(csrf): State<CsrfConfig>,
    request: Request<Body>,
    next: Next,
) -> Response {
    let needs_check = is_mutating_method(request.method())
        && (extract_session_token(request.headers()).is_some()
            || is_auth_entry_path(request.uri().path()));

    if needs_check {
        let connect_info = request
            .extensions()
            .get::<ConnectInfo<SocketAddr>>()
            .map(|ci| ci.0);
        if !is_origin_allowed(request.headers(), connect_info, &csrf) {
            return AppError::Forbidden(
                "Żądanie odrzucone ze względów bezpieczeństwa (nieprawidłowe źródło Origin)."
                    .to_string(),
            )
            .into_response();
        }
    }

    next.run(request).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn validates_same_origin_scheme_and_allowed_cors_origins() {
        let dev_cfg = CsrfConfig::new(vec!["https://app.kursingo.pl".to_string()], false);
        let prod_cfg = CsrfConfig::new(vec!["https://app.kursingo.pl".to_string()], true);

        let mut same = HeaderMap::new();
        same.insert(header::HOST, HeaderValue::from_static("127.0.0.1:8080"));
        same.insert(
            "x-forwarded-host",
            HeaderValue::from_static("127.0.0.1:3000"),
        );
        same.insert("x-forwarded-proto", HeaderValue::from_static("http"));
        same.insert(
            header::ORIGIN,
            HeaderValue::from_static("http://127.0.0.1:3000"),
        );
        assert!(is_origin_allowed(&same, None, &dev_cfg));

        // Scheme downgrade (http -> https) must be rejected.
        let mut downgrade = HeaderMap::new();
        downgrade.insert(header::HOST, HeaderValue::from_static("kursingo.pl"));
        downgrade.insert("x-forwarded-proto", HeaderValue::from_static("https"));
        downgrade.insert(
            header::ORIGIN,
            HeaderValue::from_static("http://kursingo.pl"),
        );
        assert!(!is_origin_allowed(&downgrade, None, &prod_cfg));

        // Spoofed x-forwarded-host from a non-loopback peer must be ignored.
        let remote: SocketAddr = "203.0.113.44:50000".parse().unwrap();
        let mut spoofed = HeaderMap::new();
        spoofed.insert(header::HOST, HeaderValue::from_static("kursingo.pl"));
        spoofed.insert(
            "x-forwarded-host",
            HeaderValue::from_static("evil.example"),
        );
        spoofed.insert(
            header::ORIGIN,
            HeaderValue::from_static("https://evil.example"),
        );
        assert!(!is_origin_allowed(&spoofed, Some(remote), &prod_cfg));

        // Sec-Fetch-Site: cross-site is rejected unless explicitly in allowed_origins.
        let mut cross_fetch = HeaderMap::new();
        cross_fetch.insert(header::HOST, HeaderValue::from_static("kursingo.pl"));
        cross_fetch.insert("sec-fetch-site", HeaderValue::from_static("cross-site"));
        cross_fetch.insert(
            header::ORIGIN,
            HeaderValue::from_static("https://evil.example"),
        );
        assert!(!is_origin_allowed(&cross_fetch, None, &prod_cfg));

        let mut cors = HeaderMap::new();
        cors.insert(header::HOST, HeaderValue::from_static("api.kursingo.pl"));
        cors.insert(
            header::ORIGIN,
            HeaderValue::from_static("https://app.kursingo.pl"),
        );
        assert!(is_origin_allowed(&cors, None, &prod_cfg));

        let mut null_origin = HeaderMap::new();
        null_origin.insert(header::HOST, HeaderValue::from_static("kursingo.pl"));
        null_origin.insert(header::ORIGIN, HeaderValue::from_static("null"));
        assert!(!is_origin_allowed(&null_origin, None, &prod_cfg));

        // Missing Origin/Referer: allowed in dev, rejected in prod.
        assert!(is_origin_allowed(&HeaderMap::new(), None, &dev_cfg));
        assert!(!is_origin_allowed(&HeaderMap::new(), None, &prod_cfg));
    }

    #[test]
    fn validates_referer_fallback() {
        let prod_cfg = CsrfConfig::new(vec![], true);
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, HeaderValue::from_static("kursingo.pl"));
        headers.insert(
            header::REFERER,
            HeaderValue::from_static("https://kursingo.pl/konto?tab=profile"),
        );
        assert!(is_origin_allowed(&headers, None, &prod_cfg));

        headers.insert(
            header::REFERER,
            HeaderValue::from_static("https://attacker.example/csrf"),
        );
        assert!(!is_origin_allowed(&headers, None, &prod_cfg));
    }

    #[test]
    fn enforces_explicit_public_origins_and_trusted_proxy_cidrs() {
        let strict_cfg = CsrfConfig::with_proxy_and_origins(
            vec![],
            vec!["https://kursingo.pl".to_string()],
            vec![IpCidr::parse("172.16.0.0/12").unwrap()],
            true,
        );

        let proxy_peer: SocketAddr = "172.18.0.3:45000".parse().unwrap();
        let mut spoofed_host = HeaderMap::new();
        spoofed_host.insert(header::HOST, HeaderValue::from_static("evil.example"));
        spoofed_host.insert("x-forwarded-host", HeaderValue::from_static("evil.example"));
        spoofed_host.insert("x-forwarded-proto", HeaderValue::from_static("https"));
        spoofed_host.insert(header::ORIGIN, HeaderValue::from_static("https://evil.example"));
        assert!(!is_origin_allowed(&spoofed_host, Some(proxy_peer), &strict_cfg));

        let mut valid_origin = HeaderMap::new();
        valid_origin.insert(header::HOST, HeaderValue::from_static("internal-api:8080"));
        valid_origin.insert(header::ORIGIN, HeaderValue::from_static("https://kursingo.pl"));
        assert!(is_origin_allowed(&valid_origin, Some(proxy_peer), &strict_cfg));
    }
}
