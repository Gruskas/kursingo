//! Axum server entry point for the Kursingo activity marketplace.

#![recursion_limit = "512"]

mod auth;
mod config;
mod db;
mod dev_store;
mod error;
mod routes;
mod state;

use std::net::SocketAddr;
use std::sync::Arc;

use anyhow::Context;
use axum::{
    Router,
    extract::DefaultBodyLimit,
    routing::{delete, get, post, put},
};
use http::{HeaderValue, Method, header};
use tower_http::{
    compression::CompressionLayer,
    cors::CorsLayer,
    set_header::SetResponseHeaderLayer,
    trace::TraceLayer,
};
use tracing_subscriber::{EnvFilter, fmt};

use crate::config::{AppConfig, AppEnv};
use crate::dev_store::DevStore;
use crate::routes::account as account_routes;
use crate::routes::admin as admin_routes;
use crate::routes::auth as auth_routes;
use crate::routes::avatar as avatar_routes;
use crate::routes::bookings as booking_routes;
use crate::routes::chat as chat_routes;
use crate::routes::engagement as engagement_routes;
use crate::routes::health::{health_check, readiness_check};
use crate::routes::marketplace as marketplace_routes;
use crate::routes::organizer as organizer_routes;
use crate::routes::uploads as upload_routes;
use crate::state::AppState;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // Load local `.env` if present; ignore missing file in production.
    let _ = dotenvy::dotenv();

    init_tracing();

    let app_config = AppConfig::from_env().context("failed to load application config")?;
    let addr: SocketAddr = app_config
        .bind_addr()
        .context("failed to resolve API bind address")?;

    #[cfg(feature = "embedded-db")]
    let mut embedded_pg: Option<db::embedded::EmbeddedPostgres> = None;

    let (pool, dev_store) = match app_config.database_url.as_deref() {
        Some(url) => {
            let pool = db::create_pool(url, app_config.db_max_connections).await?;
            tracing::info!(
                max_connections = app_config.db_max_connections,
                "connected to PostgreSQL"
            );
            if app_config.db_auto_migrate {
                db::run_migrations(&pool).await?;
                tracing::info!("PostgreSQL migrations applied");
            }
            if app_config.db_seed_demo {
                if app_config.env == AppEnv::Dev {
                    db::seed::seed_dev_catalog(&pool, app_config.env).await?;
                    tracing::info!("development marketplace demo catalog seeded");
                } else {
                    tracing::warn!(
                        env = app_config.env.as_str(),
                        "ignoring DB_SEED_DEMO=true outside dev environment"
                    );
                }
            }
            (Some(pool), None)
        }
        None if app_config.env == AppEnv::Dev && app_config.allow_in_memory_db => {
            tracing::warn!(
                "ALLOW_IN_MEMORY_DB=1 set explicitly; starting volatile in-memory dev store without PostgreSQL"
            );
            (None, Some(Arc::new(DevStore::new())))
        }
        None => {
            #[cfg(feature = "embedded-db")]
            {
                let embedded =
                    db::embedded::EmbeddedPostgres::start(app_config.embedded_pg_port).await?;
                let pool =
                    db::create_pool(embedded.database_url(), app_config.db_max_connections).await?;
                tracing::info!(
                    port = embedded.port(),
                    data_dir = %embedded.paths().data_dir.display(),
                    max_connections = app_config.db_max_connections,
                    "connected to project-local embedded PostgreSQL"
                );
                db::run_migrations(&pool).await?;
                tracing::info!("PostgreSQL migrations applied");

                if app_config.db_seed_demo {
                    db::seed::seed_dev_catalog(&pool, app_config.env).await?;
                    tracing::info!("development marketplace demo catalog seeded");
                }

                embedded_pg = Some(embedded);
                (Some(pool), None)
            }

            #[cfg(not(feature = "embedded-db"))]
            {
                anyhow::bail!(
                    "Brak DATABASE_URL w trybie dev, a ta binarka została zbudowana bez feature 'embedded-db'. \
                     Uruchom aplikację przez .\\start.ps1 lub `cargo run -p kurs-server --features embedded-db`, \
                     ustaw DATABASE_URL w .env, albo jawnie włącz ALLOW_IN_MEMORY_DB=1 (tylko do testów)."
                );
            }
        }
    };

    let pool_for_shutdown = pool.clone();

    let (chat_events, _) = tokio::sync::broadcast::channel(512);

    let app_state = AppState {
        config: app_config.clone(),
        db: pool,
        dev_store,
        chat_events,
    };

    let router = build_router(app_state);

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .with_context(|| format!("failed to bind TCP listener on {addr}"))?;

    tracing::info!(
        addr = %addr,
        env = app_config.env.as_str(),
        locale = %app_config.default_locale,
        currency = %app_config.default_currency,
        "kurs-server listening"
    );

    let serve_result = axum::serve(listener, router.into_make_service())
        .with_graceful_shutdown(shutdown_signal())
        .await;

    if let Some(pool) = pool_for_shutdown {
        pool.close().await;
    }

    #[cfg(feature = "embedded-db")]
    if let Some(embedded) = embedded_pg {
        embedded.stop().await;
    }

    serve_result.context("server exited with error")?;

    Ok(())
}

fn build_router(state: AppState) -> Router {
    let is_dev = state.config.env == AppEnv::Dev;
    let cors_allowed_origins = state.config.cors_allowed_origins.clone();
    let router = Router::new()
        .route("/health", get(health_check))
        .route("/health/ready", get(readiness_check))
        .route("/api/v1/auth/register", post(auth_routes::register))
        .route("/api/v1/auth/login", post(auth_routes::login))
        .route("/api/v1/auth/logout", post(auth_routes::logout))
        .route("/api/v1/auth/me", get(auth_routes::me))
        .route("/api/v1/auth/session", get(auth_routes::session_status))
        .route("/api/v1/auth/mode", post(auth_routes::switch_mode))
        .route(
            "/api/v1/categories",
            get(marketplace_routes::list_categories),
        )
        .route(
            "/api/v1/cities",
            get(marketplace_routes::list_cities),
        )
        .route(
            "/api/v1/activities",
            get(marketplace_routes::list_activities),
        )
        .route(
            "/api/v1/activities/{slug}",
            get(marketplace_routes::get_activity),
        )
        .route(
            "/api/v1/activities/{slug}/reviews",
            get(engagement_routes::list_activity_reviews)
                .post(engagement_routes::upsert_activity_review),
        )
        .route(
            "/api/v1/activities/{slug}/reviews/{id}",
            delete(engagement_routes::delete_activity_review),
        )
        .route(
            "/api/v1/organizers/{slug}",
            get(engagement_routes::get_public_organizer),
        )
        .route(
            "/api/v1/favorites",
            get(engagement_routes::list_favorites),
        )
        .route(
            "/api/v1/favorites/ids",
            get(engagement_routes::list_favorite_ids),
        )
        .route(
            "/api/v1/favorites/{activity_id}",
            post(engagement_routes::add_favorite).delete(engagement_routes::remove_favorite),
        )
        .route(
            "/api/v1/waitlist",
            get(engagement_routes::list_waitlist).post(engagement_routes::join_waitlist),
        )
        .route(
            "/api/v1/waitlist/{id}",
            delete(engagement_routes::leave_waitlist),
        )
        .route("/api/v1/reports", post(engagement_routes::create_report))
        .route(
            "/api/v1/bookings",
            get(booking_routes::list_bookings).post(booking_routes::create_booking),
        )
        .route(
            "/api/v1/bookings/{id}/cancel",
            post(booking_routes::cancel_booking),
        )
        .route(
            "/api/v1/chat/events",
            get(chat_routes::chat_events_stream),
        )
        .route(
            "/api/v1/chat/threads",
            get(chat_routes::list_threads),
        )
        .route(
            "/api/v1/chat/unread",
            get(chat_routes::unread_count),
        )
        .route(
            "/api/v1/chat/threads/{id}",
            get(chat_routes::get_thread),
        )
        .route(
            "/api/v1/chat/threads/{id}/messages",
            get(chat_routes::list_messages).post(chat_routes::send_message),
        )
        .route(
            "/api/v1/chat/messages/{id}",
            put(chat_routes::edit_message).delete(chat_routes::delete_message),
        )
        .route(
            "/api/v1/chat/uploads",
            post(upload_routes::upload_chat_image)
                .layer(DefaultBodyLimit::max(upload_routes::MAX_UPLOAD_BYTES + 1024)),
        )
        .route(
            "/api/v1/chat/threads/{id}/read",
            post(chat_routes::mark_read),
        )
        .route(
            "/api/v1/chat/activities/{slug}/thread",
            post(chat_routes::ensure_activity_thread),
        )
        .route(
            "/api/v1/chat/activities/{slug}/direct",
            post(chat_routes::start_direct_thread),
        )
        .route(
            "/api/v1/account/avatar",
            post(avatar_routes::upload_avatar)
                .delete(avatar_routes::delete_avatar)
                .layer(DefaultBodyLimit::max(upload_routes::MAX_UPLOAD_BYTES + 1024)),
        )
        .route(
            "/api/v1/participants",
            get(account_routes::list_participants).post(account_routes::create_participant),
        )
        .route(
            "/api/v1/participants/{id}",
            put(account_routes::update_participant).delete(account_routes::delete_participant),
        )
        .route(
            "/api/v1/organizer/profile",
            get(organizer_routes::get_profile).put(organizer_routes::update_profile),
        )
        .route(
            "/api/v1/organizer/activities",
            get(organizer_routes::list_activities).post(organizer_routes::create_activity),
        )
        .route(
            "/api/v1/organizer/activities/{id}",
            get(organizer_routes::get_activity)
                .put(organizer_routes::update_activity)
                .delete(organizer_routes::delete_activity),
        )
        .route(
            "/api/v1/organizer/activities/{id}/groups",
            post(organizer_routes::create_group),
        )
        .route(
            "/api/v1/organizer/activities/{id}/bookings",
            get(organizer_routes::list_activity_bookings),
        )
        .route(
            "/api/v1/organizer/bookings/{booking_id}/status",
            put(organizer_routes::update_booking_status),
        )
        .route(
            "/api/v1/organizer/groups/{group_id}",
            put(organizer_routes::update_group).delete(organizer_routes::delete_group),
        )
        .route(
            "/api/v1/organizer/groups/{group_id}/sessions",
            post(organizer_routes::create_session),
        )
        .route(
            "/api/v1/organizer/groups/{group_id}/sessions/recurring",
            post(organizer_routes::create_recurring_sessions),
        )
        .route(
            "/api/v1/organizer/sessions/{session_id}",
            put(organizer_routes::update_session).delete(organizer_routes::delete_session),
        )
        .route(
            "/api/v1/organizer/uploads",
            post(upload_routes::upload_activity_image).layer(DefaultBodyLimit::max(
                upload_routes::MAX_UPLOAD_BYTES + 1024,
            )),
        )
        .route("/api/v1/admin/overview", get(admin_routes::overview))
        .route("/api/v1/admin/users", get(admin_routes::list_users))
        .route(
            "/api/v1/admin/users/{id}/active",
            put(admin_routes::set_user_active),
        )
        .route(
            "/api/v1/admin/organizers",
            get(admin_routes::list_organizers),
        )
        .route(
            "/api/v1/admin/organizers/{id}/verify",
            put(admin_routes::set_organizer_verified),
        )
        .route(
            "/api/v1/admin/activities",
            get(admin_routes::list_activities),
        )
        .route(
            "/api/v1/admin/activities/{id}/featured",
            put(admin_routes::set_activity_featured),
        )
        .route(
            "/api/v1/admin/activities/{id}/status",
            put(admin_routes::set_activity_status),
        )
        .route(
            "/api/v1/admin/categories",
            get(admin_routes::list_categories).post(admin_routes::create_category),
        )
        .route(
            "/api/v1/admin/categories/{id}",
            put(admin_routes::update_category),
        )
        .route("/api/v1/admin/reports", get(admin_routes::list_reports))
        .route(
            "/api/v1/admin/reports/{id}",
            put(admin_routes::resolve_report),
        )
        .route(
            "/uploads/{filename}",
            get(upload_routes::serve_uploaded_image),
        )
        .fallback(api_not_found)
        .layer(SetResponseHeaderLayer::if_not_present(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::X_FRAME_OPTIONS,
            HeaderValue::from_static("DENY"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::REFERRER_POLICY,
            HeaderValue::from_static("strict-origin-when-cross-origin"),
        ))
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    let router = if let Some(cors) = build_cors_layer(&cors_allowed_origins) {
        router.layer(cors)
    } else {
        router
    };

    if is_dev {
        router.layer(SetResponseHeaderLayer::if_not_present(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-cache, must-revalidate"),
        ))
    } else {
        router
    }
}

/// JSON `404` for unknown routes (the frontend is served by Next.js).
async fn api_not_found() -> crate::error::AppError {
    crate::error::AppError::NotFound
}

fn build_cors_layer(origins: &[String]) -> Option<CorsLayer> {
    let origins: Vec<HeaderValue> = origins
        .iter()
        .filter_map(|origin| origin.parse::<HeaderValue>().ok())
        .collect();

    if origins.is_empty() {
        return None;
    }

    Some(
        CorsLayer::new()
            .allow_origin(origins)
            .allow_credentials(true)
            .allow_methods([
                Method::GET,
                Method::POST,
                Method::PUT,
                Method::DELETE,
                Method::OPTIONS,
            ])
            .allow_headers([header::CONTENT_TYPE, header::ACCEPT, header::AUTHORIZATION]),
    )
}

fn init_tracing() {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info,kurs_server=debug,tower_http=info"));

    fmt().with_env_filter(filter).with_target(true).init();
}

async fn shutdown_signal() {
    let ctrl_c = async {
        if let Err(err) = tokio::signal::ctrl_c().await {
            tracing::error!(error = ?err, "failed to install Ctrl+C handler");
        }
    };

    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut sig) => {
                sig.recv().await;
            }
            Err(err) => {
                tracing::error!(error = ?err, "failed to install SIGTERM handler");
                std::future::pending::<()>().await;
            }
        }
    };

    #[cfg(windows)]
    let terminate = async {
        let ctrl_break = async {
            match tokio::signal::windows::ctrl_break() {
                Ok(mut sig) => {
                    sig.recv().await;
                }
                Err(err) => {
                    tracing::error!(error = ?err, "failed to install Ctrl+Break handler");
                    std::future::pending::<()>().await;
                }
            }
        };
        let ctrl_close = async {
            match tokio::signal::windows::ctrl_close() {
                Ok(mut sig) => {
                    sig.recv().await;
                }
                Err(err) => {
                    tracing::error!(error = ?err, "failed to install Ctrl+Close handler");
                    std::future::pending::<()>().await;
                }
            }
        };
        tokio::select! {
            () = ctrl_break => {},
            () = ctrl_close => {},
        }
    };

    #[cfg(not(any(unix, windows)))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        () = ctrl_c => {},
        () = terminate => {},
    }

    tracing::info!("shutdown signal received, stopping server");
}
