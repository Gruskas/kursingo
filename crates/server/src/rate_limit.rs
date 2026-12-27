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

use crate::{config::IpCidr, error::AppError};

const MAX_TRACKED_KEYS: usize = 4096;
const EVICT_BATCH_SIZE: usize = 64;

#[derive(Debug)]
struct LimiterState {
    buckets: HashMap<String, VecDeque<Instant>>,
}

#[derive(Clone, Debug)]
pub struct RateLimiter {
    max_requests: usize,
    window: Duration,
    trusted_proxy_hops: usize,
    trusted_proxy_cidrs: Arc<Vec<IpCidr>>,
    state: Arc<Mutex<LimiterState>>,
}

impl RateLimiter {
    pub fn new(max_requests: usize, window: Duration) -> Self {
        Self::with_trusted_proxies(
            max_requests,
            window,
            0,
            IpCidr::default_trusted_proxies(),
        )
    }

    pub fn with_trusted_proxies(
        max_requests: usize,
        window: Duration,
        trusted_proxy_hops: usize,
        trusted_proxy_cidrs: Vec<IpCidr>,
    ) -> Self {
        Self {
            max_requests,
            window,
            trusted_proxy_hops,
            trusted_proxy_cidrs: Arc::new(trusted_proxy_cidrs),
            state: Arc::new(Mutex::new(LimiterState {
                buckets: HashMap::new(),
            })),
        }
    }

    /// Checks whether `key` is currently rate-limited without recording a new hit.
    pub fn check_without_recording(&self, key: &str, now: Instant) -> Result<(), u64> {
        let mut guard = self
            .state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let cutoff = now.checked_sub(self.window).unwrap_or(now);
        if let Some(deque) = guard.buckets.get_mut(key) {
            while deque.front().is_some_and(|&ts| ts <= cutoff) {
                deque.pop_front();
            }
            if deque.len() >= self.max_requests {
                let oldest = deque.front().copied().unwrap_or(now);
                let elapsed = now.saturating_duration_since(oldest);
                let remaining = self.window.saturating_sub(elapsed);
                return Err(remaining.as_secs().max(1));
            }
        }
        Ok(())
    }

    /// Clears recorded hits for `key` (e.g., after a successful login).
    pub fn reset(&self, key: &str) {
        let mut guard = self
            .state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.buckets.remove(key);
    }

    /// Records a hit for `key`. Returns `Ok(())` if allowed, or `Err(retry_after_secs)` when exceeded.
    pub fn check(&self, key: &str, now: Instant) -> Result<(), u64> {
        let mut guard = self
            .state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        let cutoff = now.checked_sub(self.window).unwrap_or(now);

        if guard.buckets.len() >= MAX_TRACKED_KEYS && !guard.buckets.contains_key(key) {
            // Always prune expired entries first so inactive keys never evict active rate-limited buckets.
            guard.buckets.retain(|_, deque| {
                while deque.front().is_some_and(|&ts| ts <= cutoff) {
                    deque.pop_front();
                }
                !deque.is_empty()
            });

            // Hard upper bound against spoofed-key floods: evict a small batch of oldest keys.
            if guard.buckets.len() >= MAX_TRACKED_KEYS {
                let mut candidates: Vec<(String, Instant)> = guard
                    .buckets
                    .iter()
                    .take(EVICT_BATCH_SIZE * 4)
                    .map(|(k, dq)| (k.clone(), dq.back().copied().unwrap_or(now)))
                    .collect();
                candidates.sort_by_key(|(_, ts)| *ts);
                for (old_key, _) in candidates.into_iter().take(EVICT_BATCH_SIZE) {
                    guard.buckets.remove(&old_key);
                }
            }
        }

        let deque = guard.buckets.entry(key.to_string()).or_default();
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

/// Extracts the client IP. Trusts `X-Forwarded-For` only when the peer matches one of
/// `trusted_proxy_cidrs` AND `trusted_proxy_hops > 0`, selecting the address from the right
/// side of the chain (`ips[ips.len().saturating_sub(trusted_proxy_hops)]`) so client-prepended
/// spoofed entries cannot bypass rate limiting. Direct remote peers always use their socket IP.
pub fn extract_client_ip_with_cidrs(
    headers: &HeaderMap,
    connect_info: Option<SocketAddr>,
    trusted_proxy_hops: usize,
    trusted_proxy_cidrs: &[IpCidr],
) -> String {
    let trust_forwarded = trusted_proxy_hops > 0
        && match connect_info {
            None => true,
            Some(addr) => trusted_proxy_cidrs
                .iter()
                .any(|cidr| cidr.contains(addr.ip())),
        };

    if trust_forwarded
        && let Some(raw) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok())
    {
        let valid_ips: Vec<&str> = raw
            .split(',')
            .map(str::trim)
            .filter(|candidate| candidate.parse::<IpAddr>().is_ok())
            .collect();
        if !valid_ips.is_empty() {
            let idx = valid_ips.len().saturating_sub(trusted_proxy_hops);
            return valid_ips[idx].to_string();
        }
    }
    if let Some(addr) = connect_info {
        return addr.ip().to_string();
    }
    "local".to_string()
}

/// Convenience helper using default loopback trusted proxies (`127.0.0.1/32`, `::1/128`).
#[cfg_attr(not(test), allow(dead_code))]
pub fn extract_client_ip(
    headers: &HeaderMap,
    connect_info: Option<SocketAddr>,
    trusted_proxy_hops: usize,
) -> String {
    let loopback = [IpCidr::loopback_v4(), IpCidr::loopback_v6()];
    extract_client_ip_with_cidrs(headers, connect_info, trusted_proxy_hops, &loopback)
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
    let key = extract_client_ip_with_cidrs(
        request.headers(),
        connect_info,
        limiter.trusted_proxy_hops,
        &limiter.trusted_proxy_cidrs,
    );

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
    fn extracts_rightmost_trusted_forwarded_ip() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("198.51.100.1, 203.0.113.10"),
        );
        // With 1 trusted edge hop, spoofed leftmost IP is ignored and real client IP is picked.
        assert_eq!(extract_client_ip(&headers, None, 1), "203.0.113.10");
        // With 0 trusted hops, X-Forwarded-For is ignored completely.
        let addr: SocketAddr = "127.0.0.1:4000".parse().unwrap();
        assert_eq!(extract_client_ip(&headers, Some(addr), 0), "127.0.0.1");

        headers.insert("x-forwarded-for", HeaderValue::from_static("not-an-ip"));
        assert_eq!(extract_client_ip(&headers, Some(addr), 1), "127.0.0.1");
        assert_eq!(extract_client_ip(&HeaderMap::new(), None, 1), "local");

        // Direct remote peers cannot spoof X-Forwarded-For even when trusted_proxy_hops > 0.
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("198.51.100.77"),
        );
        let remote: SocketAddr = "203.0.113.55:51234".parse().unwrap();
        assert_eq!(extract_client_ip(&headers, Some(remote), 1), "203.0.113.55");

        // Trusted internal reverse proxy CIDR (e.g. Docker bridge) honors rightmost hop.
        let docker_proxy: SocketAddr = "172.18.0.2:41234".parse().unwrap();
        let cidrs = vec![IpCidr::parse("172.16.0.0/12").unwrap()];
        assert_eq!(
            extract_client_ip_with_cidrs(&headers, Some(docker_proxy), 1, &cidrs),
            "198.51.100.77"
        );
        assert_eq!(
            extract_client_ip_with_cidrs(&headers, Some(remote), 1, &cidrs),
            "203.0.113.55"
        );
    }

    #[test]
    fn bounds_tracked_keys_under_flood() {
        let limiter = RateLimiter::new(5, Duration::from_secs(60));
        let now = Instant::now();
        for i in 0..(MAX_TRACKED_KEYS + 200) {
            let _ = limiter.check(&format!("198.51.100.{i}"), now);
        }
        let guard = limiter.state.lock().unwrap();
        assert!(guard.buckets.len() <= MAX_TRACKED_KEYS);
    }
}
