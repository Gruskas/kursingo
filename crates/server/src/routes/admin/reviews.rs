//! Admin moderation for both `activity_reviews` and `organizer_reviews` with mandatory reason
//! and audit logging.

use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use chrono::{DateTime, Utc};
use kursingo_shared::admin::{
    AdminDeleteReviewRequest, AdminPageResponse, AdminReviewKind, AdminReviewRow,
    clamp_page_params,
};
use serde::Deserialize;
use serde_json::json;
use sqlx::{Postgres, QueryBuilder};
use uuid::Uuid;

use crate::{
    auth::extractors::AdminUser,
    error::AppError,
    routes::admin::common::{
        AuditContext, enqueue_notification, escape_like_pattern, parse_uuid, record_audit,
        require_pg, validate_reason,
    },
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct ReviewsListQuery {
    pub kind: Option<String>,
    pub rating: Option<i16>,
    pub q: Option<String>,
    pub page: Option<u32>,
    pub page_size: Option<u32>,
}

#[derive(sqlx::FromRow)]
struct ReviewDbRow {
    id: Uuid,
    author_user_id: Uuid,
    author_name: String,
    author_email: String,
    target_id: Uuid,
    target_slug: String,
    target_title: String,
    rating: i16,
    comment: Option<String>,
    organizer_reply: Option<String>,
    created_at: DateTime<Utc>,
}

/// `GET /api/v1/admin/reviews?kind=activity|organizer`
pub async fn list_reviews(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
    Query(query): Query<ReviewsListQuery>,
) -> Result<Json<AdminPageResponse<AdminReviewRow>>, AppError> {
    let pool = require_pg(&state)?;
    let (page, page_size) = clamp_page_params(query.page, query.page_size);
    let offset = i64::from(page - 1) * i64::from(page_size);
    let kind = query
        .kind
        .as_deref()
        .and_then(AdminReviewKind::parse)
        .unwrap_or(AdminReviewKind::Activity);
    let rating = query.rating.filter(|r| (1..=5).contains(r));
    let search = query
        .q
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{}%", escape_like_pattern(s)));

    let (total, rows) = match kind {
        AdminReviewKind::Activity => {
            let mut count_qb = QueryBuilder::<Postgres>::new(
                "SELECT COUNT(*)::BIGINT
                 FROM activity_reviews r
                 INNER JOIN users u ON u.id = r.user_id
                 INNER JOIN activities a ON a.id = r.activity_id",
            );
            let mut has_where = false;
            if let Some(r) = rating {
                count_qb.push(" WHERE r.rating = ");
                count_qb.push_bind(r);
                has_where = true;
            }
            if let Some(ref pat) = search {
                count_qb.push(if has_where { " AND " } else { " WHERE " });
                count_qb.push("(COALESCE(r.comment, '') ILIKE ");
                count_qb.push_bind(pat.clone());
                count_qb.push(" ESCAPE '\\' OR u.email ILIKE ");
                count_qb.push_bind(pat.clone());
                count_qb.push(" ESCAPE '\\' OR a.title ILIKE ");
                count_qb.push_bind(pat.clone());
                count_qb.push(" ESCAPE '\\')");
            }
            let total: i64 = count_qb
                .build_query_scalar()
                .fetch_one(pool)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;

            let mut list_qb = QueryBuilder::<Postgres>::new(
                "SELECT
                    r.id,
                    r.user_id AS author_user_id,
                    u.display_name AS author_name,
                    u.email AS author_email,
                    a.id AS target_id,
                    a.slug AS target_slug,
                    a.title AS target_title,
                    r.rating,
                    r.comment,
                    r.organizer_reply,
                    r.created_at
                 FROM activity_reviews r
                 INNER JOIN users u ON u.id = r.user_id
                 INNER JOIN activities a ON a.id = r.activity_id",
            );
            let mut has_where = false;
            if let Some(r) = rating {
                list_qb.push(" WHERE r.rating = ");
                list_qb.push_bind(r);
                has_where = true;
            }
            if let Some(ref pat) = search {
                list_qb.push(if has_where { " AND " } else { " WHERE " });
                list_qb.push("(COALESCE(r.comment, '') ILIKE ");
                list_qb.push_bind(pat.clone());
                list_qb.push(" ESCAPE '\\' OR u.email ILIKE ");
                list_qb.push_bind(pat.clone());
                list_qb.push(" ESCAPE '\\' OR a.title ILIKE ");
                list_qb.push_bind(pat.clone());
                list_qb.push(" ESCAPE '\\')");
            }
            list_qb.push(" ORDER BY r.created_at DESC LIMIT ");
            list_qb.push_bind(i64::from(page_size));
            list_qb.push(" OFFSET ");
            list_qb.push_bind(offset);

            let rows = list_qb
                .build_query_as::<ReviewDbRow>()
                .fetch_all(pool)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;
            (total, rows)
        }
        AdminReviewKind::Organizer => {
            let mut count_qb = QueryBuilder::<Postgres>::new(
                "SELECT COUNT(*)::BIGINT
                 FROM organizer_reviews r
                 INNER JOIN users u ON u.id = r.user_id
                 INNER JOIN organizer_profiles o ON o.id = r.organizer_id",
            );
            let mut has_where = false;
            if let Some(r) = rating {
                count_qb.push(" WHERE r.rating = ");
                count_qb.push_bind(r);
                has_where = true;
            }
            if let Some(ref pat) = search {
                count_qb.push(if has_where { " AND " } else { " WHERE " });
                count_qb.push("(COALESCE(r.comment, '') ILIKE ");
                count_qb.push_bind(pat.clone());
                count_qb.push(" ESCAPE '\\' OR u.email ILIKE ");
                count_qb.push_bind(pat.clone());
                count_qb.push(" ESCAPE '\\' OR o.display_name ILIKE ");
                count_qb.push_bind(pat.clone());
                count_qb.push(" ESCAPE '\\')");
            }
            let total: i64 = count_qb
                .build_query_scalar()
                .fetch_one(pool)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;

            let mut list_qb = QueryBuilder::<Postgres>::new(
                "SELECT
                    r.id,
                    r.user_id AS author_user_id,
                    u.display_name AS author_name,
                    u.email AS author_email,
                    o.id AS target_id,
                    o.slug AS target_slug,
                    o.display_name AS target_title,
                    r.rating,
                    r.comment,
                    r.organizer_reply,
                    r.created_at
                 FROM organizer_reviews r
                 INNER JOIN users u ON u.id = r.user_id
                 INNER JOIN organizer_profiles o ON o.id = r.organizer_id",
            );
            let mut has_where = false;
            if let Some(r) = rating {
                list_qb.push(" WHERE r.rating = ");
                list_qb.push_bind(r);
                has_where = true;
            }
            if let Some(ref pat) = search {
                list_qb.push(if has_where { " AND " } else { " WHERE " });
                list_qb.push("(COALESCE(r.comment, '') ILIKE ");
                list_qb.push_bind(pat.clone());
                list_qb.push(" ESCAPE '\\' OR u.email ILIKE ");
                list_qb.push_bind(pat.clone());
                list_qb.push(" ESCAPE '\\' OR o.display_name ILIKE ");
                list_qb.push_bind(pat.clone());
                list_qb.push(" ESCAPE '\\')");
            }
            list_qb.push(" ORDER BY r.created_at DESC LIMIT ");
            list_qb.push_bind(i64::from(page_size));
            list_qb.push(" OFFSET ");
            list_qb.push_bind(offset);

            let rows = list_qb
                .build_query_as::<ReviewDbRow>()
                .fetch_all(pool)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;
            (total, rows)
        }
    };

    let items = rows
        .into_iter()
        .map(|r| AdminReviewRow {
            id: r.id.to_string(),
            kind,
            author_user_id: r.author_user_id.to_string(),
            author_name: r.author_name,
            author_email: r.author_email,
            target_id: r.target_id.to_string(),
            target_slug: r.target_slug,
            target_title: r.target_title,
            rating: r.rating,
            comment: r.comment,
            organizer_reply: r.organizer_reply,
            created_at: r.created_at.to_rfc3339(),
        })
        .collect();

    Ok(Json(AdminPageResponse {
        items,
        total,
        page,
        page_size,
    }))
}

/// `DELETE /api/v1/admin/reviews/{kind}/{id}` — audited deletion of an activity or organizer review.
pub async fn delete_review(
    ctx: AuditContext,
    State(state): State<AppState>,
    Path((kind_raw, review_id)): Path<(String, String)>,
    Json(payload): Json<AdminDeleteReviewRequest>,
) -> Result<StatusCode, AppError> {
    let pool = require_pg(&state)?;
    let kind = AdminReviewKind::parse(&kind_raw).ok_or_else(|| {
        AppError::BadRequest("Typ opinii musi wynosić 'activity' lub 'organizer'.".to_string())
    })?;
    let review_id = parse_uuid(&review_id, "opinii")?;
    let reason = validate_reason(&payload.reason)?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    #[derive(sqlx::FromRow)]
    struct DeletedMeta {
        user_id: Uuid,
        target_id: Uuid,
        rating: i16,
    }

    let deleted: Option<DeletedMeta> = match kind {
        AdminReviewKind::Activity => sqlx::query_as::<_, DeletedMeta>(
            "DELETE FROM activity_reviews
             WHERE id = $1
             RETURNING user_id, activity_id AS target_id, rating",
        )
        .bind(review_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?,
        AdminReviewKind::Organizer => sqlx::query_as::<_, DeletedMeta>(
            "DELETE FROM organizer_reviews
             WHERE id = $1
             RETURNING user_id, organizer_id AS target_id, rating",
        )
        .bind(review_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?,
    };

    let Some(meta) = deleted else {
        return Err(AppError::NotFound);
    };

    record_audit(
        &mut tx,
        &ctx,
        "admin.review.delete",
        "review",
        Some(review_id),
        Some(&reason),
        Some(json!({
            "kind": kind.as_str(),
            "author_user_id": meta.user_id,
            "target_id": meta.target_id,
            "rating": meta.rating,
        })),
        Some(json!({ "deleted": true })),
    )
    .await?;

    enqueue_notification(
        &mut tx,
        meta.user_id,
        "review.deleted_by_admin",
        json!({
            "kind": kind.as_str(),
            "review_id": review_id,
            "reason": reason,
        }),
    )
    .await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(StatusCode::NO_CONTENT)
}
