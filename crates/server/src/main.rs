//! Axum server entry point for the Kursingo activity marketplace.

#![recursion_limit = "512"]

mod auth;
mod config;
mod db;
mod dev_store;
mod error;
mod rate_limit;
mod routes;
mod security;
#[cfg(all(test, feature = "embedded-db"))]
mod commerce_org_qa_tests;
#[cfg(all(test, feature = "embedded-db"))]
mod security_qa_tests;
mod state;
mod traffic;

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use anyhow::Context;
use axum::{
    Router,
    extract::DefaultBodyLimit,
    middleware,
    routing::{delete, get, post, put},
};
use http::{HeaderValue, Method, header};
use tower_http::{
    compression::CompressionLayer, cors::CorsLayer, set_header::SetResponseHeaderLayer,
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
use crate::routes::commerce as commerce_routes;
use crate::routes::engagement as engagement_routes;
use crate::routes::health::{health_check, readiness_check};
use crate::routes::marketplace as marketplace_routes;
use crate::routes::org_team as org_team_routes;
use crate::routes::organizer as organizer_routes;
use crate::routes::schedule as schedule_routes;
use crate::routes::traffic as traffic_routes;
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
                     Uruchom aplikację przez `just dev` (lub `node scripts/dev.mjs`) albo `cargo run -p kursingo-server --features embedded-db`, \
                     ustaw DATABASE_URL w .env, albo jawnie włącz ALLOW_IN_MEMORY_DB=1 (tylko do testów)."
                );
            }
        }
    };

    let pool_for_shutdown = pool.clone();

    let cities_cache = Arc::new(tokio::sync::RwLock::new(None));

    if let Some(cleanup_pool) = pool.clone() {
        spawn_expired_token_cleanup(cleanup_pool.clone());
        spawn_expired_activity_archiver(cleanup_pool, cities_cache.clone());
    }

    let (chat_events, _) = tokio::sync::broadcast::channel(512);
    let (session_revocations, _) = tokio::sync::broadcast::channel(256);

    let app_state = AppState {
        config: app_config.clone(),
        db: pool,
        dev_store,
        chat_events,
        account_auth_limiter: rate_limit::RateLimiter::new(8, Duration::from_secs(900)),
        sse_connections: Arc::new(std::sync::Mutex::new(std::collections::HashMap::new())),
        session_revocations,
        cities_cache,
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
        "kursingo-server listening"
    );

    let serve_result = axum::serve(
        listener,
        router.into_make_service_with_connect_info::<SocketAddr>(),
    )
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

pub(crate) fn build_router(state: AppState) -> Router {
    let is_dev = state.config.env == AppEnv::Dev;
    let cors_allowed_origins = state.config.cors_allowed_origins.clone();
    let csrf_config = security::CsrfConfig::with_proxy_and_origins(
        cors_allowed_origins.clone(),
        state.config.public_origins.clone(),
        state.config.trusted_proxy_cidrs.clone(),
        !is_dev,
    );
    let proxy_hops = state.config.trusted_proxy_hops;
    let proxy_cidrs = state.config.trusted_proxy_cidrs.clone();

    let auth_limiter = rate_limit::RateLimiter::with_trusted_proxies(
        if is_dev { 600 } else { 15 },
        Duration::from_secs(60),
        proxy_hops,
        proxy_cidrs.clone(),
    );
    let upload_limiter = rate_limit::RateLimiter::with_trusted_proxies(
        if is_dev { 600 } else { 20 },
        Duration::from_secs(60),
        proxy_hops,
        proxy_cidrs.clone(),
    );
    let action_limiter = rate_limit::RateLimiter::with_trusted_proxies(
        if is_dev { 600 } else { 30 },
        Duration::from_secs(60),
        proxy_hops,
        proxy_cidrs.clone(),
    );
    let public_read_limiter = rate_limit::RateLimiter::with_trusted_proxies(
        if is_dev { 1200 } else { 120 },
        Duration::from_secs(60),
        proxy_hops,
        proxy_cidrs.clone(),
    );
    let traffic_ingest_limiter = rate_limit::RateLimiter::with_trusted_proxies(
        if is_dev { 1200 } else { 180 },
        Duration::from_secs(60),
        proxy_hops,
        proxy_cidrs.clone(),
    );
    let admin_read_limiter = rate_limit::RateLimiter::with_trusted_proxies(
        120,
        Duration::from_secs(60),
        proxy_hops,
        proxy_cidrs.clone(),
    );
    let admin_write_limiter = rate_limit::RateLimiter::with_trusted_proxies(
        40,
        Duration::from_secs(60),
        proxy_hops,
        proxy_cidrs,
    );

    let router = Router::new()
        .route("/health", get(health_check))
        .route("/health/ready", get(readiness_check))
        .route(
            "/api/v1/traffic/event",
            post(traffic_routes::ingest_event)
                .route_layer(middleware::from_fn_with_state(
                    traffic_ingest_limiter,
                    rate_limit::rate_limit_middleware,
                ))
                .layer(DefaultBodyLimit::max(4096)),
        )
        .route(
            "/api/v1/auth/register",
            post(auth_routes::register).route_layer(middleware::from_fn_with_state(
                auth_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/auth/login",
            post(auth_routes::login).route_layer(middleware::from_fn_with_state(
                auth_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route("/api/v1/auth/logout", post(auth_routes::logout))
        .route("/api/v1/auth/session", get(auth_routes::session_status))
        .route(
            "/api/v1/auth/mode",
            post(auth_routes::switch_mode).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/categories",
            get(marketplace_routes::list_categories),
        )
        .route(
            "/api/v1/cities",
            get(marketplace_routes::list_cities).route_layer(middleware::from_fn_with_state(
                public_read_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route("/api/v1/sitemap", get(marketplace_routes::get_sitemap))
        .route(
            "/api/v1/activities",
            get(marketplace_routes::list_activities).route_layer(middleware::from_fn_with_state(
                public_read_limiter,
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/activities/{slug}",
            get(marketplace_routes::get_activity),
        )
        .route(
            "/api/v1/activities/{slug}/reviews",
            get(engagement_routes::list_activity_reviews),
        )
        .route(
            "/api/v1/activities/{slug}/reviews",
            post(engagement_routes::upsert_activity_review).route_layer(
                middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                ),
            ),
        )
        .route(
            "/api/v1/activities/{slug}/reviews/{id}",
            delete(engagement_routes::delete_activity_review).route_layer(
                middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                ),
            ),
        )
        .route(
            "/api/v1/organizers/{slug}",
            get(engagement_routes::get_public_organizer),
        )
        .route(
            "/api/v1/organizers/{slug}/reviews",
            get(engagement_routes::list_organizer_reviews),
        )
        .route(
            "/api/v1/organizers/{slug}/reviews",
            post(engagement_routes::upsert_organizer_review).route_layer(
                middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                ),
            ),
        )
        .route(
            "/api/v1/organizers/{slug}/reviews/{id}",
            delete(engagement_routes::delete_organizer_review).route_layer(
                middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                ),
            ),
        )
        .route("/api/v1/favorites", get(engagement_routes::list_favorites))
        .route(
            "/api/v1/favorites/ids",
            get(engagement_routes::list_favorite_ids),
        )
        .route(
            "/api/v1/favorites/{activity_id}",
            post(engagement_routes::add_favorite)
                .delete(engagement_routes::remove_favorite)
                .route_layer(middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                )),
        )
        .route("/api/v1/waitlist", get(engagement_routes::list_waitlist))
        .route(
            "/api/v1/waitlist",
            post(engagement_routes::join_waitlist).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/waitlist/{id}",
            delete(engagement_routes::leave_waitlist).route_layer(
                middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                ),
            ),
        )
        .route(
            "/api/v1/reports",
            post(engagement_routes::create_report).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/organizer/reviews/{review_id}/reply",
            put(engagement_routes::reply_to_review).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/organizer/organizer-reviews/{review_id}/reply",
            put(engagement_routes::reply_to_organizer_review).route_layer(
                middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                ),
            ),
        )
        .route("/api/v1/bookings", get(booking_routes::list_bookings))
        .route(
            "/api/v1/bookings",
            post(booking_routes::create_booking).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/bookings/quote",
            post(commerce_routes::quote_checkout).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/bookings/checkout",
            post(booking_routes::checkout_cart).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/bookings/{id}/cancel",
            post(booking_routes::cancel_booking).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/bookings/{id}/archive",
            post(booking_routes::archive_booking).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/bookings/{id}/unarchive",
            post(booking_routes::unarchive_booking).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/bookings/{id}",
            delete(booking_routes::delete_booking).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route("/api/v1/orders", get(booking_routes::list_orders))
        .route("/api/v1/orders/{id}", get(commerce_routes::get_order_detail))
        .route("/api/v1/passes", get(commerce_routes::list_user_passes))
        .route("/api/v1/chat/events", get(chat_routes::chat_events_stream))
        .route("/api/v1/chat/threads", get(chat_routes::list_threads))
        .route("/api/v1/chat/unread", get(chat_routes::unread_count))
        .route("/api/v1/chat/threads/{id}", get(chat_routes::get_thread))
        .route(
            "/api/v1/chat/threads/{id}/messages",
            get(chat_routes::list_messages),
        )
        .route(
            "/api/v1/chat/threads/{id}/messages",
            post(chat_routes::send_message).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/chat/messages/{id}",
            put(chat_routes::edit_message)
                .delete(chat_routes::delete_message)
                .route_layer(middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                )),
        )
        .route(
            "/api/v1/chat/uploads",
            post(upload_routes::upload_chat_image)
                .route_layer(middleware::from_fn_with_state(
                    upload_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                ))
                .layer(DefaultBodyLimit::max(
                    upload_routes::MAX_UPLOAD_BYTES + 1024,
                )),
        )
        .route(
            "/api/v1/chat/uploads/{filename}",
            get(upload_routes::serve_chat_image),
        )
        .route(
            "/api/v1/chat/threads/{id}/read",
            post(chat_routes::mark_read),
        )
        .route(
            "/api/v1/chat/activities/{slug}/direct",
            post(chat_routes::start_direct_thread).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/account",
            delete(account_routes::delete_account).route_layer(middleware::from_fn_with_state(
                auth_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/account/profile",
            put(account_routes::update_account_profile).route_layer(
                middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                ),
            ),
        )
        .route(
            "/api/v1/account/password",
            put(account_routes::change_password).route_layer(middleware::from_fn_with_state(
                auth_limiter,
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/account/avatar",
            post(avatar_routes::upload_avatar)
                .delete(avatar_routes::delete_avatar)
                .route_layer(middleware::from_fn_with_state(
                    upload_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                ))
                .layer(DefaultBodyLimit::max(
                    upload_routes::MAX_UPLOAD_BYTES + 1024,
                )),
        )
        .route(
            "/api/v1/participants",
            get(account_routes::list_participants),
        )
        .route(
            "/api/v1/participants",
            post(account_routes::create_participant).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/participants/{id}",
            put(account_routes::update_participant)
                .delete(account_routes::delete_participant)
                .route_layer(middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                )),
        )
        .route(
            "/api/v1/organizer/workspaces",
            get(org_team_routes::list_workspaces),
        )
        .route(
            "/api/v1/organizer/team",
            get(org_team_routes::list_team),
        )
        .route(
            "/api/v1/organizer/team",
            post(org_team_routes::add_team_member).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/organizer/team/{member_id}",
            put(org_team_routes::update_team_member)
                .delete(org_team_routes::remove_team_member)
                .route_layer(middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                )),
        )
        .route(
            "/api/v1/organizer/schedule",
            get(schedule_routes::get_schedule),
        )
        .route(
            "/api/v1/organizer/sessions/{session_id}/reschedule",
            post(schedule_routes::reschedule_session).route_layer(
                middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                ),
            ),
        )
        .route(
            "/api/v1/organizer/sessions/{session_id}/cancel",
            post(schedule_routes::cancel_session).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/organizer/passes",
            get(commerce_routes::list_organizer_passes),
        )
        .route(
            "/api/v1/organizer/passes",
            post(commerce_routes::create_pass_offer).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/organizer/passes/{id}",
            put(commerce_routes::update_pass_offer)
                .delete(commerce_routes::delete_pass_offer)
                .route_layer(middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                )),
        )
        .route(
            "/api/v1/organizer/promos",
            get(commerce_routes::list_organizer_promos),
        )
        .route(
            "/api/v1/organizer/promos",
            post(commerce_routes::create_promo_code).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/organizer/promos/{id}",
            put(commerce_routes::update_promo_code)
                .delete(commerce_routes::delete_promo_code)
                .route_layer(middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                )),
        )
        .route(
            "/api/v1/organizer/dashboard",
            get(organizer_routes::get_dashboard),
        )
        .route("/api/v1/organizer/profile", get(organizer_routes::get_profile))
        .route(
            "/api/v1/organizer/profile",
            put(organizer_routes::update_profile).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/organizer/activities",
            get(organizer_routes::list_activities),
        )
        .route(
            "/api/v1/organizer/activities",
            post(organizer_routes::create_activity).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/organizer/activities/{id}",
            get(organizer_routes::get_activity),
        )
        .route(
            "/api/v1/organizer/activities/{id}",
            put(organizer_routes::update_activity)
                .delete(organizer_routes::delete_activity)
                .route_layer(middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                )),
        )
        .route(
            "/api/v1/organizer/activities/{id}/groups",
            post(organizer_routes::create_group).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/organizer/activities/{id}/bookings",
            get(organizer_routes::list_activity_bookings),
        )
        .route(
            "/api/v1/organizer/bookings/{booking_id}/status",
            put(organizer_routes::update_booking_status).route_layer(
                middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                ),
            ),
        )
        .route(
            "/api/v1/organizer/groups/{group_id}",
            put(organizer_routes::update_group)
                .delete(organizer_routes::delete_group)
                .route_layer(middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                )),
        )
        .route(
            "/api/v1/organizer/groups/{group_id}/sessions",
            post(organizer_routes::create_session).route_layer(middleware::from_fn_with_state(
                action_limiter.clone(),
                rate_limit::rate_limit_middleware,
            )),
        )
        .route(
            "/api/v1/organizer/groups/{group_id}/sessions/recurring",
            post(organizer_routes::create_recurring_sessions).route_layer(
                middleware::from_fn_with_state(
                    action_limiter.clone(),
                    rate_limit::rate_limit_middleware,
                ),
            ),
        )
        .route(
            "/api/v1/organizer/sessions/{session_id}",
            put(organizer_routes::update_session)
                .delete(organizer_routes::delete_session)
                .route_layer(middleware::from_fn_with_state(
                    action_limiter,
                    rate_limit::rate_limit_middleware,
                )),
        )
        .route(
            "/api/v1/organizer/uploads",
            post(upload_routes::upload_activity_image)
                .route_layer(middleware::from_fn_with_state(
                    upload_limiter,
                    rate_limit::rate_limit_middleware,
                ))
                .layer(DefaultBodyLimit::max(
                    upload_routes::MAX_UPLOAD_BYTES + 1024,
                )),
        )
        .nest(
            "/api/v1/admin",
            admin_routes::router(state.clone(), admin_read_limiter, admin_write_limiter),
        )
        .route(
            "/uploads/{filename}",
            get(upload_routes::serve_uploaded_image),
        )
        .fallback(api_not_found)
        .layer(middleware::from_fn_with_state(
            csrf_config,
            security::csrf_origin_middleware,
        ))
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
        .layer(SetResponseHeaderLayer::if_not_present(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static("default-src 'none'; frame-ancestors 'none'"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::HeaderName::from_static("permissions-policy"),
            HeaderValue::from_static("camera=(), microphone=(), geolocation=()"),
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
            .layer(SetResponseHeaderLayer::if_not_present(
                header::CACHE_CONTROL,
                HeaderValue::from_static("no-store"),
            ))
            .layer(SetResponseHeaderLayer::if_not_present(
                header::PRAGMA,
                HeaderValue::from_static("no-cache"),
            ))
            .layer(SetResponseHeaderLayer::if_not_present(
                header::STRICT_TRANSPORT_SECURITY,
                HeaderValue::from_static("max-age=31536000; includeSubDomains"),
            ))
    }
}

/// Periodically auto-archives expired `one_time` and `fixed_term` published activities.
fn spawn_expired_activity_archiver(
    pool: sqlx::PgPool,
    cities_cache: Arc<tokio::sync::RwLock<Option<state::CitiesCacheEntry>>>,
) {
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(5)).await;
        let mut interval = tokio::time::interval(Duration::from_secs(60));
        loop {
            interval.tick().await;
            match marketplace_routes::archive_expired_activities(&pool).await {
                Ok(archived) if archived > 0 => {
                    tracing::info!(
                        archived,
                        "auto-archived expired one-time and fixed-term activities"
                    );
                    *cities_cache.write().await = None;
                }
                Ok(_) => {}
                Err(err) => {
                    tracing::warn!(error = ?err, "failed to auto-archive expired activities");
                }
            }
        }
    });
}

/// Periodically purges expired sessions and password reset tokens from PostgreSQL.
fn spawn_expired_token_cleanup(pool: sqlx::PgPool) {
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(60)).await;
        let mut interval = tokio::time::interval(Duration::from_secs(3600));
        loop {
            interval.tick().await;
            match sqlx::query("DELETE FROM user_sessions WHERE expires_at < NOW()")
                .execute(&pool)
                .await
            {
                Ok(res) if res.rows_affected() > 0 => {
                    tracing::info!(
                        deleted = res.rows_affected(),
                        "purged expired user sessions"
                    );
                }
                Ok(_) => {}
                Err(err) => {
                    tracing::warn!(error = ?err, "failed to purge expired user sessions");
                }
            }

            match sqlx::query("DELETE FROM password_reset_tokens WHERE expires_at < NOW()")
                .execute(&pool)
                .await
            {
                Ok(res) if res.rows_affected() > 0 => {
                    tracing::info!(
                        deleted = res.rows_affected(),
                        "purged expired password reset tokens"
                    );
                }
                Ok(_) => {}
                Err(err) => {
                    tracing::warn!(error = ?err, "failed to purge expired password reset tokens");
                }
            }

            upload_routes::purge_orphan_uploads(&pool).await;

            match sqlx::query(
                "DELETE FROM traffic_active_sessions WHERE last_seen_at < NOW() - INTERVAL '1 hour'",
            )
            .execute(&pool)
            .await
            {
                Ok(res) if res.rows_affected() > 0 => {
                    tracing::debug!(
                        deleted = res.rows_affected(),
                        "purged stale traffic active sessions"
                    );
                }
                Ok(_) => {}
                Err(err) => {
                    tracing::warn!(error = ?err, "failed to purge stale traffic active sessions");
                }
            }

            match sqlx::query(
                "DELETE FROM traffic_events WHERE occurred_at < NOW() - INTERVAL '90 days'",
            )
            .execute(&pool)
            .await
            {
                Ok(res) if res.rows_affected() > 0 => {
                    tracing::info!(
                        deleted = res.rows_affected(),
                        "purged expired traffic events (>90d)"
                    );
                }
                Ok(_) => {}
                Err(err) => {
                    tracing::warn!(error = ?err, "failed to purge expired traffic events");
                }
            }
        }
    });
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
        .unwrap_or_else(|_| EnvFilter::new("info,kursingo_server=debug,tower_http=info"));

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
