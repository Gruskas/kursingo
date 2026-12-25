//! Admin organizer management & structured verification workflow.

use anyhow::anyhow;
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use chrono::{DateTime, Utc};
use kursingo_shared::{
    admin::{
        AdminOrganizerActivitySummary, AdminOrganizerDetailResponse, AdminOrganizerRow,
        AdminOrganizerVerificationRequest, AdminPageResponse, AdminToggleRequest,
        OrganizerVerificationStatus, clamp_page_params, validate_optional_note,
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
        invalidate_catalog_cache, parse_uuid, record_audit, require_pg,
    },
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct OrganizersListQuery {
    pub verification_status: Option<String>,
    pub q: Option<String>,
    pub page: Option<u32>,
    pub page_size: Option<u32>,
}

#[derive(sqlx::FromRow)]
struct OrganizerDbRow {
    id: Uuid,
    user_id: Uuid,
    slug: String,
    display_name: String,
    email: String,
    city: Option<String>,
    verified: bool,
    verification_status: String,
    verification_note: Option<String>,
    activities_count: i64,
    published_activities_count: i64,
    created_at: DateTime<Utc>,
}

fn push_organizer_filters(
    qb: &mut QueryBuilder<Postgres>,
    query: &OrganizersListQuery,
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
        .verification_status
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("all"))
        && let Some(parsed) = OrganizerVerificationStatus::parse(status)
    {
        push_cond(qb);
        qb.push("o.verification_status = ");
        qb.push_bind(parsed.as_str().to_string());
    }

    if let Some(q) = query.q.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = format!("%{}%", escape_like_pattern(q));
        push_cond(qb);
        qb.push("(o.display_name ILIKE ");
        qb.push_bind(pattern.clone());
        qb.push(" ESCAPE '\\' OR u.email ILIKE ");
        qb.push_bind(pattern.clone());
        qb.push(" ESCAPE '\\' OR COALESCE(o.city, '') ILIKE ");
        qb.push_bind(pattern.clone());
        qb.push(" ESCAPE '\\' OR o.slug ILIKE ");
        qb.push_bind(pattern);
        qb.push(" ESCAPE '\\')");
    }
}

/// `GET /api/v1/admin/organizers` — pending & needs_info queue ordered oldest-first, then others.
pub async fn list_organizers(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
    Query(query): Query<OrganizersListQuery>,
) -> Result<Json<AdminPageResponse<AdminOrganizerRow>>, AppError> {
    let pool = require_pg(&state)?;
    let (page, page_size) = clamp_page_params(query.page, query.page_size);
    let offset = i64::from(page - 1) * i64::from(page_size);

    let mut count_qb = QueryBuilder::<Postgres>::new(
        "SELECT COUNT(*)::BIGINT
         FROM organizer_profiles o
         INNER JOIN users u ON u.id = o.user_id",
    );
    push_organizer_filters(&mut count_qb, &query);
    let total: i64 = count_qb
        .build_query_scalar()
        .fetch_one(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let mut list_qb = QueryBuilder::<Postgres>::new(
        "SELECT
            o.id,
            o.user_id,
            o.slug,
            o.display_name,
            u.email,
            o.city,
            (o.verified_at IS NOT NULL) AS verified,
            o.verification_status,
            o.verification_note,
            (SELECT COUNT(*)::BIGINT FROM activities a WHERE a.organizer_id = o.id) AS activities_count,
            (SELECT COUNT(*)::BIGINT FROM activities a WHERE a.organizer_id = o.id AND a.status = 'published') AS published_activities_count,
            o.created_at
         FROM organizer_profiles o
         INNER JOIN users u ON u.id = o.user_id",
    );
    push_organizer_filters(&mut list_qb, &query);
    list_qb.push(
        " ORDER BY
            CASE o.verification_status
                WHEN 'pending' THEN 0
                WHEN 'needs_info' THEN 1
                WHEN 'suspended' THEN 2
                WHEN 'rejected' THEN 3
                ELSE 4
            END ASC,
            o.created_at DESC
          LIMIT ",
    );
    list_qb.push_bind(i64::from(page_size));
    list_qb.push(" OFFSET ");
    list_qb.push_bind(offset);

    let rows = list_qb
        .build_query_as::<OrganizerDbRow>()
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        let verification_status = OrganizerVerificationStatus::parse(&row.verification_status)
            .unwrap_or(if row.verified {
                OrganizerVerificationStatus::Verified
            } else {
                OrganizerVerificationStatus::Pending
            });
        items.push(AdminOrganizerRow {
            id: row.id.to_string(),
            user_id: row.user_id.to_string(),
            slug: row.slug,
            display_name: row.display_name,
            email: row.email,
            city: row.city,
            verified: row.verified,
            verification_status,
            verification_note: row.verification_note,
            activities_count: row.activities_count,
            published_activities_count: row.published_activities_count,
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

/// `GET /api/v1/admin/organizers/{id}` — organizer details, completeness fields, listings, and audit log.
pub async fn get_organizer_detail(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
    Path(organizer_id): Path<String>,
) -> Result<Json<AdminOrganizerDetailResponse>, AppError> {
    let pool = require_pg(&state)?;
    let organizer_id = parse_uuid(&organizer_id, "organizatora")?;

    #[derive(sqlx::FromRow)]
    struct OrgDetailRow {
        id: Uuid,
        user_id: Uuid,
        slug: String,
        display_name: String,
        email: String,
        city: Option<String>,
        verified: bool,
        verification_status: String,
        verification_note: Option<String>,
        bio: Option<String>,
        website_url: Option<String>,
        contact_email: Option<String>,
        phone: Option<String>,
        avatar_url: Option<String>,
        commission_bps: i32,
        activities_count: i64,
        published_activities_count: i64,
        reviews_count: i64,
        average_rating: Option<f64>,
        created_at: DateTime<Utc>,
    }

    let row = sqlx::query_as::<_, OrgDetailRow>(
        "SELECT
            o.id,
            o.user_id,
            o.slug,
            o.display_name,
            u.email,
            o.city,
            (o.verified_at IS NOT NULL) AS verified,
            o.verification_status,
            o.verification_note,
            o.bio,
            o.website_url,
            o.contact_email,
            o.phone,
            u.avatar_url,
            o.commission_bps,
            (SELECT COUNT(*)::BIGINT FROM activities a WHERE a.organizer_id = o.id) AS activities_count,
            (SELECT COUNT(*)::BIGINT FROM activities a WHERE a.organizer_id = o.id AND a.status = 'published') AS published_activities_count,
            (SELECT COUNT(*)::BIGINT FROM organizer_reviews r WHERE r.organizer_id = o.id) AS reviews_count,
            (SELECT AVG(r.rating)::DOUBLE PRECISION FROM organizer_reviews r WHERE r.organizer_id = o.id) AS average_rating,
            o.created_at
         FROM organizer_profiles o
         INNER JOIN users u ON u.id = o.user_id
         WHERE o.id = $1",
    )
    .bind(organizer_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    #[derive(sqlx::FromRow)]
    struct ActSummaryRow {
        id: Uuid,
        slug: String,
        title: String,
        status: String,
        is_featured: bool,
        bookings_count: i64,
        created_at: DateTime<Utc>,
    }

    let act_rows = sqlx::query_as::<_, ActSummaryRow>(
        "SELECT
            a.id,
            a.slug,
            a.title,
            a.status,
            a.is_featured,
            (SELECT COUNT(*)::BIGINT FROM bookings b WHERE b.activity_id = a.id) AS bookings_count,
            a.created_at
         FROM activities a
         WHERE a.organizer_id = $1
         ORDER BY a.created_at DESC
         LIMIT 50",
    )
    .bind(organizer_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let mut activities = Vec::with_capacity(act_rows.len());
    for act in act_rows {
        let status = ActivityStatusDto::parse(&act.status)
            .ok_or_else(|| AppError::Internal(anyhow!("invalid activity status")))?;
        activities.push(AdminOrganizerActivitySummary {
            id: act.id.to_string(),
            slug: act.slug,
            title: act.title,
            status,
            is_featured: act.is_featured,
            bookings_count: act.bookings_count,
            created_at: act.created_at.to_rfc3339(),
        });
    }

    let verification_status = OrganizerVerificationStatus::parse(&row.verification_status)
        .unwrap_or(if row.verified {
            OrganizerVerificationStatus::Verified
        } else {
            OrganizerVerificationStatus::Pending
        });

    let recent_audit = fetch_recent_audit_for_target(pool, "organizer", organizer_id, 15).await?;

    Ok(Json(AdminOrganizerDetailResponse {
        organizer: AdminOrganizerRow {
            id: row.id.to_string(),
            user_id: row.user_id.to_string(),
            slug: row.slug,
            display_name: row.display_name,
            email: row.email,
            city: row.city,
            verified: row.verified,
            verification_status,
            verification_note: row.verification_note,
            activities_count: row.activities_count,
            published_activities_count: row.published_activities_count,
            created_at: row.created_at.to_rfc3339(),
        },
        bio: row.bio,
        website_url: row.website_url,
        contact_email: row.contact_email,
        contact_phone: row.phone,
        avatar_url: row.avatar_url,
        commission_bps: row.commission_bps,
        reviews_count: row.reviews_count,
        average_rating: row.average_rating,
        activities,
        recent_audit,
    }))
}

async fn apply_verification_update(
    state: &AppState,
    ctx: &AuditContext,
    organizer_id: Uuid,
    status: OrganizerVerificationStatus,
    note: Option<String>,
) -> Result<(), AppError> {
    let pool = require_pg(state)?;

    if matches!(
        status,
        OrganizerVerificationStatus::Rejected
            | OrganizerVerificationStatus::NeedsInfo
            | OrganizerVerificationStatus::Suspended
    ) && note.as_deref().is_none_or(|n| n.chars().count() < 3)
    {
        return Err(AppError::BadRequest(
            "Odrzucenie, prośba o uzupełnienie lub zawieszenie weryfikacji wymaga podania uzasadnienia (min. 3 znaki)."
                .to_string(),
        ));
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    #[derive(sqlx::FromRow)]
    struct PrevRow {
        user_id: Uuid,
        verification_status: String,
        verification_note: Option<String>,
        verified_at: Option<DateTime<Utc>>,
    }

    let prev = sqlx::query_as::<_, PrevRow>(
        "SELECT user_id, verification_status, verification_note, verified_at
         FROM organizer_profiles
         WHERE id = $1
         FOR UPDATE",
    )
    .bind(organizer_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let is_verified = status == OrganizerVerificationStatus::Verified;

    sqlx::query(
        "UPDATE organizer_profiles
         SET verification_status = $2,
             verification_note = $3,
             verified_by = $4,
             verified_at = CASE WHEN $5 THEN COALESCE(verified_at, NOW()) ELSE NULL END
         WHERE id = $1",
    )
    .bind(organizer_id)
    .bind(status.as_str())
    .bind(&note)
    .bind(ctx.actor_id)
    .bind(is_verified)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    record_audit(
        &mut tx,
        ctx,
        "admin.organizer.verification.update",
        "organizer",
        Some(organizer_id),
        note.as_deref(),
        Some(json!({
            "verification_status": prev.verification_status,
            "verified": prev.verified_at.is_some(),
            "verification_note": prev.verification_note,
        })),
        Some(json!({
            "verification_status": status.as_str(),
            "verified": is_verified,
            "verification_note": note,
        })),
    )
    .await?;

    enqueue_notification(
        &mut tx,
        prev.user_id,
        "organizer.verification.updated",
        json!({
            "organizer_id": organizer_id,
            "status": status.as_str(),
            "note": note,
        }),
    )
    .await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    invalidate_catalog_cache(state).await;
    Ok(())
}

/// `PUT /api/v1/admin/organizers/{id}/verification`
pub async fn set_organizer_verification(
    ctx: AuditContext,
    State(state): State<AppState>,
    Path(organizer_id): Path<String>,
    Json(payload): Json<AdminOrganizerVerificationRequest>,
) -> Result<StatusCode, AppError> {
    let organizer_id = parse_uuid(&organizer_id, "organizatora")?;
    let note = validate_optional_note(payload.note, 2000)
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    apply_verification_update(&state, &ctx, organizer_id, payload.status, note).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Legacy `PUT /api/v1/admin/organizers/{id}/verify` kept audited and synced with `verification_status`.
pub async fn legacy_set_organizer_verified(
    ctx: AuditContext,
    State(state): State<AppState>,
    Path(organizer_id): Path<String>,
    Json(payload): Json<AdminToggleRequest>,
) -> Result<StatusCode, AppError> {
    let organizer_id = parse_uuid(&organizer_id, "organizatora")?;
    let (status, note) = if payload.value {
        (OrganizerVerificationStatus::Verified, None)
    } else {
        (
            OrganizerVerificationStatus::Suspended,
            Some("Cofnięcie weryfikacji przez administratora.".to_string()),
        )
    };
    apply_verification_update(&state, &ctx, organizer_id, status, note).await?;
    Ok(StatusCode::NO_CONTENT)
}
