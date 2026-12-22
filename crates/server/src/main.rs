//! Axum server entry point for the Kurs activity marketplace.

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
    routing::{get, post},
};
use http::{HeaderValue, header};
use kurs_web::app::{App, shell};
use leptos::config::get_configuration;
use leptos_axum::{LeptosRoutes, generate_route_list};
use tower_http::{
    compression::CompressionLayer, set_header::SetResponseHeaderLayer, trace::TraceLayer,
};
use tracing_subscriber::{EnvFilter, fmt};

use crate::config::{AppConfig, AppEnv};
use crate::dev_store::DevStore;
use crate::routes::auth as auth_routes;
use crate::routes::health::{health_check, readiness_check};
use crate::routes::marketplace as marketplace_routes;
use crate::state::AppState;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // Load local `.env` if present; ignore missing file in production.
    let _ = dotenvy::dotenv();

    init_tracing();

    let app_config = AppConfig::from_env().context("failed to load application config")?;
    let conf = get_configuration(None).context("failed to load Leptos configuration")?;
    let mut leptos_options = conf.leptos_options;
    // Ensure WASM hydration always resolves `/pkg/kurs.js` and `/pkg/kurs_bg.wasm`
    // even when running the server directly without `cargo-leptos`.
    if leptos_options.output_name.is_empty() {
        leptos_options.output_name = "kurs".into();
    }
    if std::env::var("LEPTOS_SITE_ADDR")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .is_none()
        && let (Ok(host), Ok(port)) = (std::env::var("HOST"), std::env::var("PORT"))
        && let Ok(parsed) = format!("{}:{}", host.trim(), port.trim()).parse::<SocketAddr>()
    {
        leptos_options.site_addr = parsed;
    }
    let addr: SocketAddr = leptos_options.site_addr;

    let pool = match app_config.database_url.as_deref() {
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
            Some(pool)
        }
        None => {
            tracing::warn!(
                "DATABASE_URL is not set; starting in dev mode without PostgreSQL connection"
            );
            None
        }
    };

    let dev_store = if pool.is_none() && app_config.env == AppEnv::Dev {
        tracing::info!(
            "starting in-memory dev store (Argon2id auth + seeded Polish catalog) because DATABASE_URL is not set"
        );
        Some(Arc::new(DevStore::new()))
    } else {
        None
    };

    let app_state = AppState {
        leptos_options: leptos_options.clone(),
        config: app_config.clone(),
        db: pool,
        dev_store,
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

    axum::serve(listener, router.into_make_service())
        .with_graceful_shutdown(shutdown_signal())
        .await
        .context("server exited with error")?;

    Ok(())
}

fn build_router(state: AppState) -> Router {
    let routes = generate_route_list(App);
    let leptos_options = state.leptos_options.clone();

    let is_dev = state.config.env == AppEnv::Dev;
    let router = Router::new()
        .route("/health", get(health_check))
        .route("/health/ready", get(readiness_check))
        .route("/api/v1/auth/register", post(auth_routes::register))
        .route("/api/v1/auth/login", post(auth_routes::login))
        .route("/api/v1/auth/logout", post(auth_routes::logout))
        .route("/api/v1/auth/me", get(auth_routes::me))
        .route(
            "/api/v1/categories",
            get(marketplace_routes::list_categories),
        )
        .route(
            "/api/v1/activities",
            get(marketplace_routes::list_activities),
        )
        .route(
            "/api/v1/activities/{slug}",
            get(marketplace_routes::get_activity),
        )
        .leptos_routes(&state, routes, {
            let leptos_options = leptos_options.clone();
            move || shell(leptos_options.clone())
        })
        .fallback(leptos_axum::file_and_error_handler::<AppState, _>(shell))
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

    if is_dev {
        router.layer(SetResponseHeaderLayer::if_not_present(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-cache, must-revalidate"),
        ))
    } else {
        router
    }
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

    ctrl_c.await;
    tracing::info!("shutdown signal received, stopping server");
}
