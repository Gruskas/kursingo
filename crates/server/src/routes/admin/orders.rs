//! Strictly read-only admin view over `orders` and linked bookings.
//! Refunds are intentionally NOT implemented as raw DB updates until provider webhooks exist.

use axum::{
    Json,
    extract::{Path, Query, State},
};
use chrono::{DateTime, Utc};
use kursingo_shared::admin::{
    AdminOrderBookingItem, AdminOrderDetailResponse, AdminOrderRow, AdminPageResponse,
    clamp_page_params,
};
use serde::Deserialize;
use sqlx::{Postgres, QueryBuilder};
use uuid::Uuid;

use crate::{
    auth::extractors::AdminUser,
    error::AppError,
    routes::admin::common::{escape_like_pattern, parse_uuid, require_pg},
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct OrdersListQuery {
    pub status: Option<String>,
    pub method: Option<String>,
    pub provider: Option<String>,
    pub q: Option<String>,
    pub page: Option<u32>,
    pub page_size: Option<u32>,
}

#[derive(sqlx::FromRow)]
struct OrderDbRow {
    id: Uuid,
    order_number: String,
    user_id: Uuid,
    user_email: String,
    user_name: String,
    total_minor: i64,
    currency: String,
    payment_method: String,
    payment_provider: String,
    payment_status: String,
    external_payment_id: Option<String>,
    bookings_count: i64,
    paid_at: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
}

impl OrderDbRow {
    fn into_dto(self) -> AdminOrderRow {
        AdminOrderRow {
            id: self.id.to_string(),
            order_number: self.order_number,
            user_id: self.user_id.to_string(),
            user_email: self.user_email,
            user_name: self.user_name,
            total_minor: self.total_minor,
            currency: self.currency,
            payment_method: self.payment_method,
            payment_provider: self.payment_provider,
            payment_status: self.payment_status,
            external_payment_id: self.external_payment_id,
            bookings_count: self.bookings_count,
            paid_at: self.paid_at.map(|ts| ts.to_rfc3339()),
            created_at: self.created_at.to_rfc3339(),
        }
    }
}

fn push_order_filters(qb: &mut QueryBuilder<Postgres>, query: &OrdersListQuery) {
    let mut has_where = false;
    let mut push_cond = |qb: &mut QueryBuilder<Postgres>| {
        if has_where {
            qb.push(" AND ");
        } else {
            qb.push(" WHERE ");
            has_where = true;
        }
    };

    if let Some(status) = query
        .status
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("all"))
    {
        push_cond(qb);
        qb.push("ord.payment_status = ");
        qb.push_bind(status.to_ascii_lowercase());
    }

    if let Some(method) = query
        .method
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("all"))
    {
        push_cond(qb);
        qb.push("ord.payment_method = ");
        qb.push_bind(method.to_ascii_lowercase());
    }

    if let Some(provider) = query
        .provider
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("all"))
    {
        push_cond(qb);
        qb.push("ord.payment_provider = ");
        qb.push_bind(provider.to_ascii_lowercase());
    }

    if let Some(q) = query.q.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = format!("%{}%", escape_like_pattern(q));
        push_cond(qb);
        qb.push("(ord.order_number ILIKE ");
        qb.push_bind(pattern.clone());
        qb.push(" ESCAPE '\\' OR u.email ILIKE ");
        qb.push_bind(pattern.clone());
        qb.push(" ESCAPE '\\' OR u.display_name ILIKE ");
        qb.push_bind(pattern.clone());
        qb.push(" ESCAPE '\\' OR COALESCE(ord.external_payment_id, '') ILIKE ");
        qb.push_bind(pattern);
        qb.push(" ESCAPE '\\')");
    }
}

/// `GET /api/v1/admin/orders` (read-only)
pub async fn list_orders(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
    Query(query): Query<OrdersListQuery>,
) -> Result<Json<AdminPageResponse<AdminOrderRow>>, AppError> {
    let pool = require_pg(&state)?;
    let (page, page_size) = clamp_page_params(query.page, query.page_size);
    let offset = i64::from(page - 1) * i64::from(page_size);

    let mut count_qb = QueryBuilder::<Postgres>::new(
        "SELECT COUNT(*)::BIGINT
         FROM orders ord
         INNER JOIN users u ON u.id = ord.user_id",
    );
    push_order_filters(&mut count_qb, &query);
    let total: i64 = count_qb
        .build_query_scalar()
        .fetch_one(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let mut list_qb = QueryBuilder::<Postgres>::new(
        "SELECT
            ord.id,
            ord.order_number,
            ord.user_id,
            u.email AS user_email,
            u.display_name AS user_name,
            ord.total_minor,
            ord.currency,
            ord.payment_method,
            ord.payment_provider,
            ord.payment_status,
            ord.external_payment_id,
            (SELECT COUNT(*)::BIGINT FROM bookings b WHERE b.order_id = ord.id) AS bookings_count,
            ord.paid_at,
            ord.created_at
         FROM orders ord
         INNER JOIN users u ON u.id = ord.user_id",
    );
    push_order_filters(&mut list_qb, &query);
    list_qb.push(" ORDER BY ord.created_at DESC LIMIT ");
    list_qb.push_bind(i64::from(page_size));
    list_qb.push(" OFFSET ");
    list_qb.push_bind(offset);

    let rows = list_qb
        .build_query_as::<OrderDbRow>()
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(AdminPageResponse {
        items: rows.into_iter().map(OrderDbRow::into_dto).collect(),
        total,
        page,
        page_size,
    }))
}

/// `GET /api/v1/admin/orders/{id}` (read-only detail without child participant PII)
pub async fn get_order_detail(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
    Path(order_id): Path<String>,
) -> Result<Json<AdminOrderDetailResponse>, AppError> {
    let pool = require_pg(&state)?;
    let order_id = parse_uuid(&order_id, "zamówienia")?;

    let row = sqlx::query_as::<_, OrderDbRow>(
        "SELECT
            ord.id,
            ord.order_number,
            ord.user_id,
            u.email AS user_email,
            u.display_name AS user_name,
            ord.total_minor,
            ord.currency,
            ord.payment_method,
            ord.payment_provider,
            ord.payment_status,
            ord.external_payment_id,
            (SELECT COUNT(*)::BIGINT FROM bookings b WHERE b.order_id = ord.id) AS bookings_count,
            ord.paid_at,
            ord.created_at
         FROM orders ord
         INNER JOIN users u ON u.id = ord.user_id
         WHERE ord.id = $1",
    )
    .bind(order_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    #[derive(sqlx::FromRow)]
    struct ItemRow {
        booking_id: Uuid,
        activity_title: String,
        activity_slug: String,
        group_name: String,
        session_starts_at: DateTime<Utc>,
        status: String,
        payment_status: String,
        price_minor: i64,
        currency: String,
    }

    let items = sqlx::query_as::<_, ItemRow>(
        "SELECT
            b.id AS booking_id,
            a.title AS activity_title,
            a.slug AS activity_slug,
            g.name AS group_name,
            s.starts_at AS session_starts_at,
            b.status,
            b.payment_status,
            b.price_minor,
            b.currency
         FROM bookings b
         INNER JOIN activities a ON a.id = b.activity_id
         INNER JOIN activity_sessions s ON s.id = b.session_id
         INNER JOIN activity_groups g ON g.id = s.group_id
         WHERE b.order_id = $1
         ORDER BY s.starts_at ASC",
    )
    .bind(order_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .into_iter()
    .map(|r| AdminOrderBookingItem {
        booking_id: r.booking_id.to_string(),
        activity_title: r.activity_title,
        activity_slug: r.activity_slug,
        group_name: r.group_name,
        session_starts_at: r.session_starts_at.to_rfc3339(),
        status: r.status,
        payment_status: r.payment_status,
        price_minor: r.price_minor,
        currency: r.currency,
    })
    .collect();

    let is_sandbox = row.payment_provider == "sandbox_upay";

    Ok(Json(AdminOrderDetailResponse {
        order: row.into_dto(),
        is_sandbox,
        items,
    }))
}
