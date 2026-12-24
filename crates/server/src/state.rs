//! Shared Axum application state.

use std::sync::Arc;

use sqlx::PgPool;
use tokio::sync::broadcast;
use uuid::Uuid;

use crate::{config::AppConfig, dev_store::DevStore};

/// Lightweight internal broadcast event fanned out to SSE subscribers.
#[derive(Clone, Debug)]
pub struct ChatBroadcast {
    pub thread_id: Uuid,
    pub kind: String,
    pub message_id: Option<Uuid>,
    pub recipient_user_ids: Arc<Vec<Uuid>>,
}

#[derive(Clone, Debug)]
pub struct AppState {
    pub config: AppConfig,
    pub db: Option<PgPool>,
    pub dev_store: Option<Arc<DevStore>>,
    pub chat_events: broadcast::Sender<ChatBroadcast>,
}
