//! Shared Axum application state.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Instant,
};

use kursingo_shared::chat::ChatMessageDto;
use sqlx::PgPool;
use tokio::sync::{RwLock, broadcast};
use uuid::Uuid;

use crate::{config::AppConfig, dev_store::DevStore, rate_limit::RateLimiter};

/// Lightweight internal broadcast event fanned out to SSE subscribers.
#[derive(Clone, Debug)]
pub struct ChatBroadcast {
    pub thread_id: Uuid,
    pub kind: String,
    pub message_id: Option<Uuid>,
    pub message: Option<ChatMessageDto>,
    pub recipient_user_ids: Arc<Vec<Uuid>>,
}

/// Cached published city summary (used to avoid repeated full scans on `/api/v1/activities` and `/api/v1/cities`).
#[derive(Clone, Debug)]
pub struct PublishedCityCount {
    pub norm_city: String,
    pub display_city: String,
    pub activity_count: i64,
}

#[derive(Clone, Debug)]
pub struct CitiesCacheEntry {
    pub fetched_at: Instant,
    pub available_cities: Vec<String>,
    pub published_counts: Vec<PublishedCityCount>,
}

#[derive(Clone, Debug)]
pub struct AppState {
    pub config: AppConfig,
    pub db: Option<PgPool>,
    pub dev_store: Option<Arc<DevStore>>,
    pub chat_events: broadcast::Sender<ChatBroadcast>,
    /// Per-email / per-user failed-auth rate limiter (independent of client IP).
    pub account_auth_limiter: RateLimiter,
    /// Active SSE stream count per user (`SEC-04` connection cap).
    pub sse_connections: Arc<Mutex<HashMap<Uuid, usize>>>,
    /// Broadcasts user IDs whose sessions were revoked (logout / deactivation / account delete).
    pub session_revocations: broadcast::Sender<Uuid>,
    /// Short-TTL cache for published city lists and counts (`PERF-02`).
    pub cities_cache: Arc<RwLock<Option<CitiesCacheEntry>>>,
}
