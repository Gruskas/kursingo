//! Admin activity moderation: paginated listing (using CTE + LATERAL aggregations to avoid
//! full-table scans), detail view with quality warnings, and audited status/featured updates.

use anyhow::anyhow;
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use chrono::{DateTime, Utc};
use kursingo_shared::{
    admin::{
        AdminActivityDetailResponse, AdminActivityFeaturedRequest, AdminActivityRow,
        AdminActivityStatusRequest, AdminPageResponse, clamp_page_params, validate_optional_note,
    },
    organizer::ActivityStatusDto,
};
use serde::Deserialize;
use serde_json::json;
use sqlx::{Postgres, QueryBuilder};
use uuid::Uuid;

use crate::{
    auth::extractors::AdminUser,
    error::AppError,
    routes::admin::common::{
        AuditContext, enqueue_notification, escape_like_pattern, fetch_recent_audit_for_target,
        invalidate_catalog_cache, parse_uuid, record_audit, require_pg, validate_reason,
    },
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct ActivitiesListQuery {
    pub status: Option<String>,
    pub category: Option<String>,
    pub featured: Option<String>,
    pub reported: Option<String>,
    pub organizer_id: Option<String>,
    pub q: Option<String>,
    pub page: Option<u32>,
    pub page_size: Option<u32>,
}

#[derive(sqlx::FromRow)]
struct ActivityDbRow {
    id: Uuid,
    slug: String,
    title: String,
    organizer_id: Uuid,
    organizer_name: String,
    category_name: String,
    status: String,
    is_featured: bool,
    city: Option<String>,
    delivery_mode: String,
    price_minor: i64,
    currency: String,
    bookings_count: i64,
    reviews_count: i64,
    open_reports_count: i64,
    created_at: DateTime<Utc>,
}

fn push_activity_filters(
    qb: &mut QueryBuilder<Postgres>,
    query: &ActivitiesListQuery,
    organizer_uuid: Option<Uuid>,
) {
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
        && let Some(parsed) = ActivityStatusDto::parse(status)
    {
        push_cond(qb);
        qb.push("a.status = ");
        qb.push_bind(parsed.as_str().to_string());
    }

    if let Some(category) = query
        .category
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("all"))
    {
        push_cond(qb);
        qb.push("c.slug = ");
        qb.push_bind(category.to_ascii_lowercase());
    }

    if let Some(featured) = query
        .featured
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("all"))
    {
        match featured.to_ascii_lowercase().as_str() {
            "true" | "1" => {
                push_cond(qb);
                qb.push("a.is_featured = TRUE");
            }
            "false" | "0" => {
                push_cond(qb);
                qb.push("a.is_featured = FALSE");
            }
            _ => {}
        }
    }

    if let Some(reported) = query
        .reported
        .as_deref()
        .map(str::trim)
        .filter(|s| s.eq_ignore_ascii_case("true") || *s == "1")
    {
        let _ = reported;
        push_cond(qb);
        qb.push("EXISTS (SELECT 1 FROM moderation_reports mr WHERE mr.target_type = 'activity' AND mr.target_id = a.id AND mr.status = 'open')");
    }

    if let Some(org_id) = organizer_uuid {
        push_cond(qb);
        qb.push("a.organizer_id = ");
        qb.push_bind(org_id);
    }

    if let Some(q) = query.q.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = format!("%{}%", escape_like_pattern(q));
        push_cond(qb);
        qb.push("(a.title ILIKE ");
        qb.push_bind(pattern.clone());
        qb.push(" ESCAPE '\\' OR o.display_name ILIKE ");
        qb.push_bind(pattern.clone());
        qb.push(" ESCAPE '\\' OR COALESCE(a.city, '') ILIKE ");
        qb.push_bind(pattern.clone());
        qb.push(" ESCAPE '\\' OR a.slug ILIKE ");
        qb.push_bind(pattern);
        qb.push(" ESCAPE '\\')");
    }
}

/// `GET /api/v1/admin/activities` — paginates first inside CTE, then computes per-row LATERAL counts.
pub async fn list_activities(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
    Query(query): Query<ActivitiesListQuery>,
) -> Result<Json<AdminPageResponse<AdminActivityRow>>, AppError> {
    let pool = require_pg(&state)?;
    let (page, page_size) = clamp_page_params(query.page, query.page_size);
    let offset = i64::from(page - 1) * i64::from(page_size);

    let organizer_uuid = match query
        .organizer_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw) => Some(parse_uuid(raw, "organizatora")?),
        None => None,
    };

    let mut count_qb = QueryBuilder::<Postgres>::new(
        "SELECT COUNT(*)::BIGINT
         FROM activities a
         INNER JOIN organizer_profiles o ON o.id = a.organizer_id
         INNER JOIN categories c ON c.id = a.category_id",
    );
    push_activity_filters(&mut count_qb, &query, organizer_uuid);
    let total: i64 = count_qb
        .build_query_scalar()
        .fetch_one(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let mut list_qb = QueryBuilder::<Postgres>::new(
        "WITH paged AS (
            SELECT
                a.id,
                a.slug,
                a.title,
                a.organizer_id,
                o.display_name AS organizer_name,
                COALESCE(t.name, c.slug) AS category_name,
                a.status,
                a.is_featured,
                a.city,
                a.delivery_mode,
                a.price_minor,
                a.currency,
                a.created_at
            FROM activities a
            INNER JOIN organizer_profiles o ON o.id = a.organizer_id
            INNER JOIN categories c ON c.id = a.category_id
            LEFT JOIN category_translations t ON t.category_id = c.id AND t.locale = 'pl'",
    );
    push_activity_filters(&mut list_qb, &query, organizer_uuid);
    list_qb.push(" ORDER BY a.is_featured DESC, a.created_at DESC LIMIT ");
    list_qb.push_bind(i64::from(page_size));
    list_qb.push(" OFFSET ");
    list_qb.push_bind(offset);
    list_qb.push(
        ")
        SELECT
            p.id,
            p.slug,
            p.title,
            p.organizer_id,
            p.organizer_name,
            p.category_name,
            p.status,
            p.is_featured,
            p.city,
            p.delivery_mode,
            p.price_minor,
            p.currency,
            COALESCE(b_agg.cnt, 0)::BIGINT AS bookings_count,
            COALESCE(r_agg.cnt, 0)::BIGINT AS reviews_count,
            COALESCE(mr_agg.cnt, 0)::BIGINT AS open_reports_count,
            p.created_at
        FROM paged p
        LEFT JOIN LATERAL (
            SELECT COUNT(*)::BIGINT AS cnt FROM bookings b WHERE b.activity_id = p.id
        ) b_agg ON TRUE
        LEFT JOIN LATERAL (
            SELECT COUNT(*)::BIGINT AS cnt FROM activity_reviews r WHERE r.activity_id = p.id
        ) r_agg ON TRUE
        LEFT JOIN LATERAL (
            SELECT COUNT(*)::BIGINT AS cnt FROM moderation_reports mr
            WHERE mr.target_type = 'activity' AND mr.target_id = p.id AND mr.status = 'open'
        ) mr_agg ON TRUE
        ORDER BY p.is_featured DESC, p.created_at DESC",
    );

    let rows = list_qb
        .build_query_as::<ActivityDbRow>()
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        let status = ActivityStatusDto::parse(&row.status)
            .ok_or_else(|| AppError::Internal(anyhow!("invalid activity status")))?;
        items.push(AdminActivityRow {
            id: row.id.to_string(),
            slug: row.slug,
            title: row.title,
            organizer_id: row.organizer_id.to_string(),
            organizer_name: row.organizer_name,
            category_name: row.category_name,
            status,
            is_featured: row.is_featured,
            city: row.city,
            delivery_mode: row.delivery_mode,
            price_minor: row.price_minor,
            currency: row.currency,
            bookings_count: row.bookings_count,
            reviews_count: row.reviews_count,
            open_reports_count: row.open_reports_count,
            created_at: row.created_at.to_rfc3339(),
        });
    }

    Ok(Json(AdminPageResponse {
        items,
        total,
        page,
        page_size,
    }))
}

/// `GET /api/v1/admin/activities/{id}` — activity detail with non-blocking quality warnings.
pub async fn get_activity_detail(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
    Path(activity_id): Path<String>,
) -> Result<Json<AdminActivityDetailResponse>, AppError> {
    let pool = require_pg(&state)?;
    let activity_id = parse_uuid(&activity_id, "zajęć")?;

    #[derive(sqlx::FromRow)]
    struct DetailRow {
        id: Uuid,
        slug: String,
        title: String,
        summary: String,
        description_len: i32,
        organizer_id: Uuid,
        organizer_slug: String,
        organizer_name: String,
        category_name: String,
        status: String,
        is_featured: bool,
        city: Option<String>,
        delivery_mode: String,
        price_minor: i64,
        currency: String,
        cover_image_url: Option<String>,
        groups_count: i64,
        upcoming_sessions_count: i64,
        bookings_count: i64,
        active_bookings_count: i64,
        reviews_count: i64,
        open_reports_count: i64,
        created_at: DateTime<Utc>,
    }

    let row = sqlx::query_as::<_, DetailRow>(
        "SELECT
            a.id,
            a.slug,
            a.title,
            a.summary,
            char_length(btrim(a.description))::INT AS description_len,
            a.organizer_id,
            o.slug AS organizer_slug,
            o.display_name AS organizer_name,
            COALESCE(t.name, c.slug) AS category_name,
            a.status,
            a.is_featured,
            a.city,
            a.delivery_mode,
            a.price_minor,
            a.currency,
            a.cover_image_url,
            (SELECT COUNT(*)::BIGINT FROM activity_groups g WHERE g.activity_id = a.id AND g.is_active = TRUE) AS groups_count,
            (SELECT COUNT(*)::BIGINT FROM activity_sessions s
             INNER JOIN activity_groups g ON g.id = s.group_id
             WHERE g.activity_id = a.id AND s.status = 'scheduled' AND s.starts_at > NOW()) AS upcoming_sessions_count,
            (SELECT COUNT(*)::BIGINT FROM bookings b WHERE b.activity_id = a.id) AS bookings_count,
            (SELECT COUNT(*)::BIGINT FROM bookings b
             INNER JOIN activity_sessions s ON s.id = b.session_id
             WHERE b.activity_id = a.id AND b.status = 'confirmed' AND s.starts_at > NOW()) AS active_bookings_count,
            (SELECT COUNT(*)::BIGINT FROM activity_reviews r WHERE r.activity_id = a.id) AS reviews_count,
            (SELECT COUNT(*)::BIGINT FROM moderation_reports mr
             WHERE mr.target_type = 'activity' AND mr.target_id = a.id AND mr.status = 'open') AS open_reports_count,
            a.created_at
         FROM activities a
         INNER JOIN organizer_profiles o ON o.id = a.organizer_id
         INNER JOIN categories c ON c.id = a.category_id
         LEFT JOIN category_translations t ON t.category_id = c.id AND t.locale = 'pl'
         WHERE a.id = $1",
    )
    .bind(activity_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let status = ActivityStatusDto::parse(&row.status)
        .ok_or_else(|| AppError::Internal(anyhow!("invalid activity status")))?;

    let mut warnings = Vec::new();
    if row.cover_image_url.as_deref().is_none_or(|s| s.trim().is_empty()) {
        warnings.push("Brak zdjęcia okładki".to_string());
    }
    if row.groups_count == 0 {
        warnings.push("Brak aktywnych grup zajęciowych".to_string());
    }
    if row.upcoming_sessions_count == 0 {
        warnings.push("Brak zaplanowanych przyszłych terminów".to_string());
    }
    if row.price_minor == 0 {
        warnings.push("Cena wynosi 0 (zajęcia bezpłatne)".to_string());
    }
    if row.description_len < 40 {
        warnings.push("Bardzo krótki opis oferty (< 40 znaków)".to_string());
    }
    if row.open_reports_count > 0 {
        warnings.push(format!("Otwarte zgłoszenia moderacyjne: {}", row.open_reports_count));
    }

    let recent_audit = fetch_recent_audit_for_target(pool, "activity", activity_id, 15).await?;

    Ok(Json(AdminActivityDetailResponse {
        activity: AdminActivityRow {
            id: row.id.to_string(),
            slug: row.slug,
            title: row.title,
            organizer_id: row.organizer_id.to_string(),
            organizer_name: row.organizer_name,
            category_name: row.category_name,
            status,
            is_featured: row.is_featured,
            city: row.city,
            delivery_mode: row.delivery_mode,
            price_minor: row.price_minor,
            currency: row.currency,
            bookings_count: row.bookings_count,
            reviews_count: row.reviews_count,
            open_reports_count: row.open_reports_count,
            created_at: row.created_at.to_rfc3339(),
        },
        organizer_slug: row.organizer_slug,
        summary: row.summary,
        cover_image_url: row.cover_image_url,
        groups_count: row.groups_count,
        upcoming_sessions_count: row.upcoming_sessions_count,
        active_bookings_count: row.active_bookings_count,
        warnings,
        recent_audit,
    }))
}

/// `PUT /api/v1/admin/activities/{id}/featured`
pub async fn set_activity_featured(
    ctx: AuditContext,
    State(state): State<AppState>,
    Path(activity_id): Path<String>,
    Json(payload): Json<AdminActivityFeaturedRequest>,
) -> Result<StatusCode, AppError> {
    let pool = require_pg(&state)?;
    let activity_id = parse_uuid(&activity_id, "zajęć")?;
    let reason = validate_optional_note(payload.reason, 500)
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let prev_featured: Option<bool> =
        sqlx::query_scalar("SELECT is_featured FROM activities WHERE id = $1 FOR UPDATE")
            .bind(activity_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    let Some(prev_featured) = prev_featured else {
        return Err(AppError::NotFound);
    };

    sqlx::query("UPDATE activities SET is_featured = $2 WHERE id = $1")
        .bind(activity_id)
        .bind(payload.value)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    record_audit(
        &mut tx,
        &ctx,
        "admin.activity.featured.update",
        "activity",
        Some(activity_id),
        reason.as_deref(),
        Some(json!({ "is_featured": prev_featured })),
        Some(json!({ "is_featured": payload.value })),
    )
    .await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    invalidate_catalog_cache(&state).await;
    Ok(StatusCode::NO_CONTENT)
}

/// `PUT /api/v1/admin/activities/{id}/status` — audited status change with organizer notification
/// and catalog cache invalidation. Never silently cancels existing bookings.
pub async fn set_activity_status(
    ctx: AuditContext,
    State(state): State<AppState>,
    Path(activity_id): Path<String>,
    Json(payload): Json<AdminActivityStatusRequest>,
) -> Result<StatusCode, AppError> {
    let pool = require_pg(&state)?;
    let activity_id = parse_uuid(&activity_id, "zajęć")?;
    let reason = validate_reason(&payload.reason)?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    #[derive(sqlx::FromRow)]
    struct PrevActRow {
        status: String,
        title: String,
        owner_user_id: Uuid,
    }

    let prev = sqlx::query_as::<_, PrevActRow>(
        "SELECT a.status, a.title, o.user_id AS owner_user_id
         FROM activities a
         INNER JOIN organizer_profiles o ON o.id = a.organizer_id
         WHERE a.id = $1
         FOR UPDATE OF a",
    )
    .bind(activity_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let next_status = payload.status.as_str();

    sqlx::query(
        "UPDATE activities
         SET status = $2,
             published_at = CASE WHEN $2 = 'published' AND published_at IS NULL THEN NOW() ELSE published_at END,
             moderation_locked_at = CASE WHEN $2 = 'published' THEN NULL ELSE NOW() END,
             moderation_lock_reason = CASE WHEN $2 = 'published' THEN NULL ELSE $3 END
         WHERE id = $1",
    )
    .bind(activity_id)
    .bind(next_status)
    .bind(&reason)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    record_audit(
        &mut tx,
        &ctx,
        "admin.activity.status.update",
        "activity",
        Some(activity_id),
        Some(&reason),
        Some(json!({ "status": prev.status })),
        Some(json!({ "status": next_status })),
    )
    .await?;

    enqueue_notification(
        &mut tx,
        prev.owner_user_id,
        "activity.status.changed_by_admin",
        json!({
            "activity_id": activity_id,
            "activity_title": prev.title,
            "previous_status": prev.status,
            "new_status": next_status,
            "reason": reason,
        }),
    )
    .await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    invalidate_catalog_cache(&state).await;
    Ok(StatusCode::NO_CONTENT)
}
