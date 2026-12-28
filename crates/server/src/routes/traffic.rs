//! Lightweight telemetry ingestion endpoint (`POST /api/v1/traffic/event`).

use std::net::SocketAddr;

use axum::{
    Json,
    extract::{FromRequestParts, State},
    http::{HeaderMap, StatusCode, header, request::Parts},
};
use kursingo_shared::traffic::{TrafficEventKind, TrafficEventRequest, TrafficEventSource};
use uuid::Uuid;

use crate::{
    auth::extractors::resolve_optional_user,
    error::AppError,
    rate_limit::extract_client_ip_with_cidrs,
    state::AppState,
    traffic::{
        classify_visitor, compute_visitor_hash, extract_external_referrer_host,
        normalize_tracked_path, sanitize_user_agent_short, sanitize_visitor_id,
    },
};

/// Safely extracts `ConnectInfo<SocketAddr>` when available (falls back to `None` in unit tests).
pub struct OptionalConnectInfo(pub Option<SocketAddr>);

impl<S: Send + Sync> FromRequestParts<S> for OptionalConnectInfo {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let addr = parts
            .extensions
            .get::<axum::extract::ConnectInfo<SocketAddr>>()
            .map(|ci| ci.0);
        Ok(Self(addr))
    }
}

fn collect_own_hosts(headers: &HeaderMap, state: &AppState) -> Vec<String> {
    let mut hosts = Vec::new();
    for header_name in ["x-forwarded-host", "host"] {
        if let Some(raw) = headers.get(header_name).and_then(|v| v.to_str().ok()) {
            for part in raw.split(',') {
                let trimmed = part.trim();
                if !trimmed.is_empty() {
                    hosts.push(trimmed.to_string());
                }
            }
        }
    }
    for origin in &state.config.public_origins {
        if let Some((_, rest)) = origin.split_once("://")
            && let Some(host) = rest.split('/').next()
            && !host.is_empty()
        {
            hosts.push(host.to_string());
        }
    }
    hosts
}

fn is_trusted_proxy_peer(connect_info: Option<SocketAddr>, state: &AppState) -> bool {
    match connect_info {
        None => true,
        Some(addr) => state
            .config
            .trusted_proxy_cidrs
            .iter()
            .any(|cidr| cidr.contains(addr.ip())),
    }
}

/// `POST /api/v1/traffic/event`
///
/// Records a pageview or active-browsing heartbeat. Always responds with `204 No Content`.
/// Excludes `/admin/*`, `/api/*`, and static assets automatically.
pub async fn ingest_event(
    State(state): State<AppState>,
    OptionalConnectInfo(connect_info): OptionalConnectInfo,
    headers: HeaderMap,
    Json(payload): Json<TrafficEventRequest>,
) -> Result<StatusCode, AppError> {
    let Some(pool) = state.db.as_ref() else {
        return Ok(StatusCode::NO_CONTENT);
    };

    let Some(path) = normalize_tracked_path(&payload.path) else {
        return Ok(StatusCode::NO_CONTENT);
    };

    let trusted_peer = is_trusted_proxy_peer(connect_info, &state);
    let source = match payload.source {
        TrafficEventSource::Server if trusted_peer => TrafficEventSource::Server,
        _ => TrafficEventSource::Client,
    };

    let raw_ua = headers
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok());

    let suspected_bot = payload.suspected_bot && trusted_peer;
    let classification = classify_visitor(
        raw_ua,
        payload.is_webdriver,
        suspected_bot,
        payload.viewport_width,
    );

    // Resolve authenticated user only for non-bot client traffic.
    let user_id: Option<Uuid> = if !classification.is_bot && source == TrafficEventSource::Client {
        match resolve_optional_user(&headers, &state).await {
            Ok(Some(user)) => Uuid::parse_str(&user.id).ok(),
            _ => None,
        }
    } else {
        None
    };

    let visitor_kind = if classification.is_bot {
        "bot"
    } else if user_id.is_some() {
        "user"
    } else {
        "guest"
    };

    let client_ip = extract_client_ip_with_cidrs(
        &headers,
        connect_info,
        state.config.trusted_proxy_hops,
        &state.config.trusted_proxy_cidrs,
    );

    let visitor_id = sanitize_visitor_id(payload.visitor_id.as_deref());
    let visitor_hash = compute_visitor_hash(
        &client_ip,
        visitor_id,
        raw_ua,
        classification.is_bot,
        classification.bot_name.as_deref(),
    );
    let session_key = visitor_hash.clone();

    let own_hosts = collect_own_hosts(&headers, &state);
    let referrer_host = extract_external_referrer_host(payload.referrer.as_deref(), &own_hosts);
    let user_agent_short = sanitize_user_agent_short(raw_ua);
    let source_str = match source {
        TrafficEventSource::Client => "client",
        TrafficEventSource::Server => "server",
    };

    let pageview_inc: i32 = match payload.kind {
        TrafficEventKind::Pageview => 1,
        TrafficEventKind::Heartbeat => 0,
    };

    // Always upsert live browsing presence (used for "currently browsing right now").
    sqlx::query(
        "INSERT INTO traffic_active_sessions (
            session_key,
            visitor_hash,
            user_id,
            visitor_kind,
            is_bot,
            bot_name,
            bot_category,
            current_path,
            device_type,
            browser_family,
            os_family,
            first_seen_at,
            last_seen_at,
            pageview_count
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW(), $12)
        ON CONFLICT (session_key) DO UPDATE SET
            user_id = EXCLUDED.user_id,
            visitor_kind = EXCLUDED.visitor_kind,
            is_bot = EXCLUDED.is_bot,
            bot_name = EXCLUDED.bot_name,
            bot_category = EXCLUDED.bot_category,
            current_path = EXCLUDED.current_path,
            device_type = EXCLUDED.device_type,
            browser_family = EXCLUDED.browser_family,
            os_family = EXCLUDED.os_family,
            last_seen_at = NOW(),
            pageview_count = traffic_active_sessions.pageview_count + $12",
    )
    .bind(&session_key)
    .bind(&visitor_hash)
    .bind(user_id)
    .bind(visitor_kind)
    .bind(classification.is_bot)
    .bind(&classification.bot_name)
    .bind(classification.bot_category)
    .bind(&path)
    .bind(classification.device_type)
    .bind(classification.browser_family)
    .bind(classification.os_family)
    .bind(pageview_inc)
    .execute(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    // Only insert historical event rows for pageviews (not heartbeats),
    // deduplicated within a 5-second window per (session_key, path) to prevent React StrictMode
    // or JS-rendering bot double-counting.
    if payload.kind == TrafficEventKind::Pageview {
        sqlx::query(
            "INSERT INTO traffic_events (
                visitor_hash,
                session_key,
                user_id,
                visitor_kind,
                is_bot,
                bot_name,
                bot_category,
                path,
                referrer_host,
                device_type,
                browser_family,
                os_family,
                source,
                user_agent_short
            )
            SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14
            WHERE NOT EXISTS (
                SELECT 1
                FROM traffic_events te
                WHERE te.session_key = $2
                  AND te.path = $8
                  AND te.occurred_at >= NOW() - INTERVAL '5 seconds'
            )",
        )
        .bind(&visitor_hash)
        .bind(&session_key)
        .bind(user_id)
        .bind(visitor_kind)
        .bind(classification.is_bot)
        .bind(&classification.bot_name)
        .bind(classification.bot_category)
        .bind(&path)
        .bind(&referrer_host)
        .bind(classification.device_type)
        .bind(classification.browser_family)
        .bind(classification.os_family)
        .bind(source_str)
        .bind(&user_agent_short)
        .execute(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    Ok(StatusCode::NO_CONTENT)
}
