//! Lightweight in-memory sliding-window rate limiter keyed by client IP address.

use std::{
    collections::{HashMap, VecDeque},
    net::{IpAddr, SocketAddr},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use axum::{
    body::Body,
    extract::{ConnectInfo, Request, State},
    http::HeaderMap,
    middleware::Next,
    response::{IntoResponse, Response},
};

use crate::error::AppError;

const MAX_TRACKED_KEYS: usize = 4096;

#[derive(Clone, Debug)]
pub struct RateLimiter {
    max_requests: usize,
    window: Duration,
    buckets: Arc<Mutex<HashMap<String, VecDeque<Instant>>>>,
}

impl RateLimiter {
    pub fn new(max_requests: usize, window: Duration) -> Self {
        Self {
            max_requests,
            window,
            buckets: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Records a hit for `key`. Returns `Ok(())` if allowed, or `Err(retry_after_secs)` when exceeded.
    pub fn check(&self, key: &str, now: Instant) -> Result<(), u64> {
        let mut guard = self
            .buckets
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        if guard.len() > MAX_TRACKED_KEYS {
            let cutoff = now.checked_sub(self.window).unwrap_or(now);
            guard.retain(|_, deque| {
                while deque.front().is_some_and(|&ts| ts <= cutoff) {
                    deque.pop_front();
                }
                !deque.is_empty()
            });
        }

        let cutoff = now.checked_sub(self.window).unwrap_or(now);
        let deque = guard.entry(key.to_string()).or_default();
        while deque.front().is_some_and(|&ts| ts <= cutoff) {
            deque.pop_front();
        }

        if deque.len() >= self.max_requests {
            let oldest = deque.front().copied().unwrap_or(now);
            let elapsed = now.saturating_duration_since(oldest);
            let remaining = self.window.saturating_sub(elapsed);
            let retry_after = remaining.as_secs().max(1);
            return Err(retry_after);
        }

        deque.push_back(now);
        Ok(())
    }
}

/// Extracts the client IP from `X-Forwarded-For` (first valid IP), falling back to `ConnectInfo`.
pub fn extract_client_ip(headers: &HeaderMap, connect_info: Option<SocketAddr>) -> String {
    if let Some(raw) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok())
        && let Some(first) = raw.split(',').next()
    {
        let candidate = first.trim();
        if candidate.parse::<IpAddr>().is_ok() {
            return candidate.to_string();
        }
    }
    if let Some(addr) = connect_info {
        return addr.ip().to_string();
    }
    "local".to_string()
}

pub async fn rate_limit_middleware(
    State(limiter): State<RateLimiter>,
    request: Request<Body>,
    next: Next,
) -> Response {
    let connect_info = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ci| ci.0);
    let key = extract_client_ip(request.headers(), connect_info);

    if let Err(retry_after_secs) = limiter.check(&key, Instant::now()) {
        return AppError::TooManyRequests {
            message: format!(
                "Zbyt wiele żądań. Spróbuj ponownie za {retry_after_secs} s."
            ),
            retry_after_secs,
        }
        .into_response();
    }

    next.run(request).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn allows_up_to_limit_and_recovers_after_window() {
        let limiter = RateLimiter::new(2, Duration::from_secs(60));
        let start = Instant::now();

        assert!(limiter.check("127.0.0.1", start).is_ok());
        assert!(limiter.check("127.0.0.1", start + Duration::from_secs(10)).is_ok());

        let err = limiter
            .check("127.0.0.1", start + Duration::from_secs(20))
            .expect_err("third request must be rate-limited");
        assert_eq!(err, 40);

        // Other IPs are independent.
        assert!(limiter.check("10.0.0.1", start + Duration::from_secs(20)).is_ok());

        // After the window passes, quota recovers.
        assert!(limiter.check("127.0.0.1", start + Duration::from_secs(61)).is_ok());
    }

    #[test]
    fn extracts_first_valid_forwarded_ip() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("203.0.113.10, 10.0.0.1"),
        );
        assert_eq!(extract_client_ip(&headers, None), "203.0.113.10");

        headers.insert("x-forwarded-for", HeaderValue::from_static("not-an-ip"));
        let addr: SocketAddr = "127.0.0.1:4000".parse().unwrap();
        assert_eq!(extract_client_ip(&headers, Some(addr)), "127.0.0.1");
        assert_eq!(extract_client_ip(&HeaderMap::new(), None), "local");
    }
}
