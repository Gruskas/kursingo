//! Hardened admin console API (`/api/v1/admin/*`).
//!
//! Security guarantees applied at the router level:
//! 1. Every route sits behind `require_admin_middleware` AND extracts `AdminUser`.
//! 2. Separate sliding-window rate limiters guard read (GET) and write (POST/PUT/DELETE) routes.
//! 3. All responses carry `Cache-Control: no-store, max-age=0` and `Pragma: no-cache`.
//! 4. Every state-changing action records an immutable row in `admin_audit_log` inside the same DB transaction.

pub mod activities;
pub mod audit;
pub mod categories;
pub mod common;
pub mod orders;
pub mod organizers;
pub mod overview;
pub mod reports;
pub mod reviews;
pub mod traffic;
pub mod users;

#[cfg(test)]
mod tests;

use axum::{
    Router, middleware,
    routing::{delete, get, post, put},
};
use http::{HeaderValue, header};
use tower_http::set_header::SetResponseHeaderLayer;

use crate::{
    auth::extractors::require_admin_middleware,
    rate_limit::{RateLimiter, rate_limit_middleware},
    state::AppState,
};

/// Mounts all `/api/v1/admin/*` endpoints behind a single admin gate, split read/write rate
/// limiters, and strict `no-store` cache headers.
pub fn router(
    state: AppState,
    read_limiter: RateLimiter,
    write_limiter: RateLimiter,
) -> Router<AppState> {
    let read_routes = Router::new()
        .route("/overview", get(overview::overview))
        .route("/traffic", get(traffic::get_traffic))
        .route("/users", get(users::list_users))
        .route("/users/{id}", get(users::get_user_detail))
        .route("/organizers", get(organizers::list_organizers))
        .route("/organizers/{id}", get(organizers::get_organizer_detail))
        .route("/activities", get(activities::list_activities))
        .route("/activities/{id}", get(activities::get_activity_detail))
        .route("/orders", get(orders::list_orders))
        .route("/orders/{id}", get(orders::get_order_detail))
        .route("/reviews", get(reviews::list_reviews))
        .route("/categories", get(categories::list_categories))
        .route("/reports", get(reports::list_reports))
        .route("/reports/{id}", get(reports::get_report_detail))
        .route("/audit", get(audit::list_audit_log))
        .route_layer(middleware::from_fn_with_state(
            read_limiter,
            rate_limit_middleware,
        ));

    let write_routes = Router::new()
        .route("/users/{id}/active", put(users::set_user_active))
        .route("/users/{id}/roles", put(users::set_user_roles))
        .route(
            "/users/{id}/sessions/revoke",
            post(users::revoke_user_sessions),
        )
        .route(
            "/organizers/{id}/verification",
            put(organizers::set_organizer_verification),
        )
        .route(
            "/organizers/{id}/verify",
            put(organizers::legacy_set_organizer_verified),
        )
        .route(
            "/activities/{id}/featured",
            put(activities::set_activity_featured),
        )
        .route(
            "/activities/{id}/status",
            put(activities::set_activity_status),
        )
        .route("/reviews/{kind}/{id}", delete(reviews::delete_review))
        .route("/categories", post(categories::create_category))
        .route(
            "/categories/{id}",
            put(categories::update_category).delete(categories::delete_category),
        )
        .route("/reports/{id}", put(reports::resolve_report))
        .route("/reports/{id}/resolve", post(reports::resolve_report))
        .route("/reports/{id}/assign", put(reports::assign_report))
        .route_layer(middleware::from_fn_with_state(
            write_limiter,
            rate_limit_middleware,
        ));

    read_routes
        .merge(write_routes)
        .route_layer(middleware::from_fn_with_state(
            state,
            require_admin_middleware,
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-store, max-age=0"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::PRAGMA,
            HeaderValue::from_static("no-cache"),
        ))
}
