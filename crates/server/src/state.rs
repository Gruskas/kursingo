//! Shared Axum application state.

use std::sync::Arc;

use sqlx::PgPool;

use crate::{config::AppConfig, dev_store::DevStore};

#[derive(Clone, Debug)]
pub struct AppState {
    pub config: AppConfig,
    pub db: Option<PgPool>,
    pub dev_store: Option<Arc<DevStore>>,
}
