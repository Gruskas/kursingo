//! Marketplace trust & engagement routes:
//! - Public organizer profile (`GET /api/v1/organizers/{slug}`)
//! - Activity reviews (`GET/POST /api/v1/activities/{slug}/reviews`, `DELETE /api/v1/activities/{slug}/reviews/{id}`)
//! - Favorites / wishlist (`GET /api/v1/favorites`, `GET /api/v1/favorites/ids`, `POST/DELETE /api/v1/favorites/{activity_id}`)
//! - Waitlist (`GET/POST /api/v1/waitlist`, `DELETE /api/v1/waitlist/{id}`)
//! - Moderation reports (`POST /api/v1/reports`)

use anyhow::anyhow;
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use chrono::{DateTime, Utc};
use kursingo_shared::{
    admin::CreateModerationReportRequest,
    auth::AccountRole,
    marketplace::{
        ActivityReviewDto, ActivityReviewsResponse, ActivitySummary, DeliveryModeDto,
        FavoriteIdsResponse, FavoriteListResponse, OrganizerReviewDto, OrganizerReviewsResponse,
        PriceUnitDto, PublicOrganizerProfile, PublicOrganizerReview, PublicOrganizerSession,
        ReplyReviewRequest, UpsertReviewRequest, WaitlistEntryDto, WaitlistJoinRequest,
        WaitlistListResponse, is_valid_slug,
    },
};
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    auth::extractors::{AuthenticatedUser, resolve_optional_user},
    config::AppEnv,
    error::AppError,
    routes::marketplace::{LocaleQuery, resolve_locale},
    state::AppState,
};

fn require_pg(state: &AppState) -> Result<&PgPool, AppError> {
    if let Some(pool) = state.db.as_ref() {
        Ok(pool)
    } else if state.dev_store.is_some() {
        Err(AppError::ServiceUnavailable(
            "Ta funkcja wymaga bazy PostgreSQL — tryb pamięci nie obsługuje tej operacji."
                .to_string(),
        ))
    } else {
        Err(AppError::ServiceUnavailable(
            "Baza danych nie jest obecnie skonfigurowana.".to_string(),
        ))
    }
}

fn parse_uuid(raw: &str, label: &str) -> Result<Uuid, AppError> {
    Uuid::parse_str(raw.trim())
        .map_err(|_| AppError::BadRequest(format!("Nieprawidłowy identyfikator {label}.")))
}

#[derive(sqlx::FromRow)]
struct ActivityCardRow {
    id: Uuid,
    slug: String,
    title: String,
    summary: String,
    category_slug: String,
    category_name: String,
    organizer_slug: String,
    organizer_name: String,
    organizer_verified: bool,
    delivery_mode: String,
    currency: String,
    price_minor: i64,
    price_unit: String,
    min_age_years: Option<i16>,
    max_age_years: Option<i16>,
    city: Option<String>,
    cover_image_url: Option<String>,
    is_featured: bool,
    next_schedule_label: Option<String>,
    active_group_count: i64,
    total_capacity: i64,
    average_rating: Option<f64>,
    reviews_count: i64,
    organizer_average_rating: Option<f64>,
    organizer_reviews_count: i64,
}

fn map_card_row(row: ActivityCardRow) -> Result<ActivitySummary, AppError> {
    let delivery_mode = DeliveryModeDto::parse(&row.delivery_mode)
        .ok_or_else(|| AppError::Internal(anyhow!("invalid delivery_mode in DB")))?;
    let price_unit = PriceUnitDto::parse(&row.price_unit)
        .ok_or_else(|| AppError::Internal(anyhow!("invalid price_unit in DB")))?;
    Ok(ActivitySummary {
        id: row.id.to_string(),
        slug: row.slug,
        title: row.title,
        summary: row.summary,
        category_slug: row.category_slug,
        category_name: row.category_name,
        organizer_slug: row.organizer_slug,
        organizer_name: row.organizer_name,
        organizer_verified: row.organizer_verified,
        organizer_average_rating: row.organizer_average_rating,
        organizer_reviews_count: row.organizer_reviews_count,
        delivery_mode,
        currency: row.currency,
        price_minor: row.price_minor,
        price_unit,
        min_age_years: row.min_age_years,
        max_age_years: row.max_age_years,
        city: row.city,
        cover_image_url: row.cover_image_url,
        is_featured: row.is_featured,
        next_schedule_label: row.next_schedule_label,
        active_group_count: row.active_group_count,
        total_capacity: row.total_capacity,
        average_rating: row.average_rating,
        reviews_count: row.reviews_count,
        distance_km: None,
    })
}

const CARD_SELECT_PREFIX: &str = "\
SELECT
    a.id,
    a.slug,
    COALESCE(at_req.title, a.title) AS title,
    COALESCE(at_req.summary, a.summary) AS summary,
    c.slug AS category_slug,
    COALESCE(t_req.name, t_pl.name, c.slug) AS category_name,
    o.slug AS organizer_slug,
    o.display_name AS organizer_name,
    (o.verified_at IS NOT NULL) AS organizer_verified,
    a.delivery_mode,
    a.currency,
    a.price_minor,
    a.price_unit,
    a.min_age_years,
    a.max_age_years,
    a.city,
    a.cover_image_url,
    a.is_featured,
    COALESCE(g_agg.next_schedule_label, NULL) AS next_schedule_label,
    COALESCE(g_agg.active_group_count, 0)::BIGINT AS active_group_count,
    COALESCE(g_agg.total_capacity, 0)::BIGINT AS total_capacity,
    r_agg.average_rating,
    COALESCE(r_agg.reviews_count, 0)::BIGINT AS reviews_count,
    org_r_agg.organizer_average_rating,
    COALESCE(org_r_agg.organizer_reviews_count, 0)::BIGINT AS organizer_reviews_count
FROM activities a
INNER JOIN categories c ON c.id = a.category_id
INNER JOIN organizer_profiles o ON o.id = a.organizer_id
LEFT JOIN activity_translations at_req
    ON at_req.activity_id = a.id AND at_req.locale = $2
LEFT JOIN category_translations t_req
    ON t_req.category_id = c.id AND t_req.locale = $2
LEFT JOIN category_translations t_pl
    ON t_pl.category_id = c.id AND t_pl.locale = 'pl'
LEFT JOIN LATERAL (
    SELECT
        COUNT(*)::BIGINT AS active_group_count,
        COALESCE(SUM(g.capacity), 0)::BIGINT AS total_capacity,
        (
            SELECT g2.schedule_label
            FROM activity_groups g2
            WHERE g2.activity_id = a.id
              AND g2.is_active = TRUE
              AND g2.schedule_label IS NOT NULL
            ORDER BY g2.created_at ASC
            LIMIT 1
        ) AS next_schedule_label
    FROM activity_groups g
    WHERE g.activity_id = a.id AND g.is_active = TRUE
) g_agg ON TRUE
LEFT JOIN LATERAL (
    SELECT
        AVG(ar.rating)::DOUBLE PRECISION AS average_rating,
        COUNT(*)::BIGINT AS reviews_count
    FROM activity_reviews ar
    WHERE ar.activity_id = a.id
) r_agg ON TRUE
LEFT JOIN LATERAL (
    SELECT
        AVG(combined.rating)::DOUBLE PRECISION AS organizer_average_rating,
        COUNT(*)::BIGINT AS organizer_reviews_count
    FROM (
        SELECT ar2.rating
        FROM activity_reviews ar2
        INNER JOIN activities a2 ON a2.id = ar2.activity_id
        WHERE a2.organizer_id = o.id AND a2.status = 'published'
        UNION ALL
        SELECT orv.rating
        FROM organizer_reviews orv
        WHERE orv.organizer_id = o.id
    ) combined
) org_r_agg ON TRUE";

// ---------------------------------------------------------------------------
// Public organizer profile
// ---------------------------------------------------------------------------

#[derive(sqlx::FromRow)]
struct PublicOrganizerRow {
    id: Uuid,
    user_id: Uuid,
    slug: String,
    display_name: String,
    tagline: Option<String>,
    bio: Option<String>,
    website_url: Option<String>,
    city: Option<String>,
    banner_image_url: Option<String>,
    phone: Option<String>,
    contact_email: Option<String>,
    instagram_url: Option<String>,
    facebook_url: Option<String>,
    verified: bool,
    avatar_url: Option<String>,
    average_rating: Option<f64>,
    reviews_count: i64,
    created_at: DateTime<Utc>,
}

#[derive(sqlx::FromRow)]
struct PublicOrganizerSessionRow {
    activity_slug: String,
    activity_title: String,
    cover_image_url: Option<String>,
    group_name: String,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    spots_left: i64,
}

#[derive(sqlx::FromRow)]
struct PublicOrganizerReviewRow {
    id: Uuid,
    author_name: String,
    author_avatar_url: Option<String>,
    rating: i16,
    comment: Option<String>,
    created_at: DateTime<Utc>,
    activity_slug: String,
    activity_title: String,
}

/// `GET /api/v1/organizers/{slug}` — public organizer profile and published activities.
pub async fn get_public_organizer(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    Query(params): Query<LocaleQuery>,
) -> Result<Response, AppError> {
    if !is_valid_slug(&slug) {
        return Err(AppError::NotFound);
    }
    let pool = require_pg(&state)?;
    let locale = resolve_locale(params.locale.as_deref(), &state.config.default_locale);

    let org = sqlx::query_as::<_, PublicOrganizerRow>(
        "SELECT
            o.id,
            o.user_id,
            o.slug,
            o.display_name,
            o.tagline,
            o.bio,
            o.website_url,
            o.city,
            o.banner_image_url,
            o.phone,
            o.contact_email,
            o.instagram_url,
            o.facebook_url,
            (o.verified_at IS NOT NULL) AS verified,
            u.avatar_url,
            r_agg.average_rating,
            COALESCE(r_agg.reviews_count, 0)::BIGINT AS reviews_count,
            o.created_at
         FROM organizer_profiles o
         INNER JOIN users u ON u.id = o.user_id
         LEFT JOIN LATERAL (
            SELECT
                AVG(combined.rating)::DOUBLE PRECISION AS average_rating,
                COUNT(*)::BIGINT AS reviews_count
            FROM (
                SELECT ar.rating
                FROM activity_reviews ar
                INNER JOIN activities a ON a.id = ar.activity_id
                WHERE a.organizer_id = o.id AND a.status = 'published'
                UNION ALL
                SELECT orv.rating
                FROM organizer_reviews orv
                WHERE orv.organizer_id = o.id
            ) combined
         ) r_agg ON TRUE
         WHERE o.slug = $1
           AND u.is_active = TRUE
           AND o.verification_status NOT IN ('suspended', 'rejected')",
    )
    .bind(&slug)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let sql = format!(
        "{CARD_SELECT_PREFIX}
         WHERE a.organizer_id = $1 AND a.status = 'published'
         ORDER BY a.is_featured DESC, a.published_at DESC NULLS LAST, a.created_at DESC"
    );

    let (rows, participants_count, session_rows, review_rows) = tokio::try_join!(
        async {
            sqlx::query_as::<_, ActivityCardRow>(sqlx::AssertSqlSafe(sql))
                .bind(org.id)
                .bind(&locale)
                .fetch_all(pool)
                .await
                .map_err(|err| AppError::Internal(err.into()))
        },
        async {
            sqlx::query_scalar::<_, i64>(
                "SELECT COUNT(DISTINCT b.participant_id)::BIGINT
                 FROM bookings b
                 INNER JOIN activities a ON a.id = b.activity_id
                 WHERE a.organizer_id = $1 AND b.status IN ('confirmed', 'attended')",
            )
            .bind(org.id)
            .fetch_one(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
        async {
            sqlx::query_as::<_, PublicOrganizerSessionRow>(
                "SELECT
                    a.slug AS activity_slug,
                    COALESCE(at_req.title, a.title) AS activity_title,
                    a.cover_image_url,
                    g.name AS group_name,
                    s.starts_at,
                    s.ends_at,
                    GREATEST(
                        COALESCE(s.capacity_override, g.capacity) - (
                            SELECT COUNT(*)
                            FROM bookings b
                            WHERE b.session_id = s.id AND b.status IN ('confirmed', 'attended')
                        ),
                        0
                    )::BIGINT AS spots_left
                 FROM activity_sessions s
                 INNER JOIN activity_groups g ON g.id = s.group_id
                 INNER JOIN activities a ON a.id = g.activity_id
                 LEFT JOIN activity_translations at_req
                    ON at_req.activity_id = a.id AND at_req.locale = $2
                 WHERE a.organizer_id = $1
                   AND a.status = 'published'
                   AND g.is_active = TRUE
                   AND s.status = 'scheduled'
                   AND s.starts_at > NOW()
                 ORDER BY s.starts_at ASC
                 LIMIT 6",
            )
            .bind(org.id)
            .bind(&locale)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
        async {
            sqlx::query_as::<_, PublicOrganizerReviewRow>(
                "SELECT
                    ar.id,
                    u.display_name AS author_name,
                    u.avatar_url AS author_avatar_url,
                    ar.rating,
                    ar.comment,
                    ar.created_at,
                    a.slug AS activity_slug,
                    COALESCE(at_req.title, a.title) AS activity_title
                 FROM activity_reviews ar
                 INNER JOIN activities a ON a.id = ar.activity_id
                 LEFT JOIN activity_translations at_req
                    ON at_req.activity_id = a.id AND at_req.locale = $2
                 INNER JOIN users u ON u.id = ar.user_id
                 WHERE a.organizer_id = $1 AND a.status = 'published'
                 ORDER BY ar.created_at DESC
                 LIMIT 6",
            )
            .bind(org.id)
            .bind(&locale)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
    )?;

    let mut activities = Vec::with_capacity(rows.len());
    for row in rows {
        activities.push(map_card_row(row)?);
    }

    let upcoming_sessions = session_rows
        .into_iter()
        .map(|row| PublicOrganizerSession {
            activity_slug: row.activity_slug,
            activity_title: row.activity_title,
            cover_image_url: row.cover_image_url,
            group_name: row.group_name,
            starts_at: row.starts_at.to_rfc3339(),
            ends_at: row.ends_at.to_rfc3339(),
            spots_left: row.spots_left,
        })
        .collect();

    let recent_reviews = review_rows
        .into_iter()
        .map(|row| PublicOrganizerReview {
            id: row.id.to_string(),
            author_name: row.author_name,
            author_avatar_url: row.author_avatar_url,
            rating: row.rating,
            comment: row.comment,
            created_at: row.created_at.to_rfc3339(),
            activity_slug: row.activity_slug,
            activity_title: row.activity_title,
        })
        .collect();

    let mut resp = Json(PublicOrganizerProfile {
        slug: org.slug,
        display_name: org.display_name,
        tagline: org.tagline,
        bio: org.bio,
        website_url: org.website_url,
        city: org.city,
        banner_image_url: org.banner_image_url,
        phone: org.phone,
        contact_email: org.contact_email,
        instagram_url: org.instagram_url,
        facebook_url: org.facebook_url,
        verified: org.verified,
        avatar_url: org.avatar_url,
        average_rating: org.average_rating,
        reviews_count: org.reviews_count,
        activities,
        user_id: Some(org.user_id.to_string()),
        member_since: Some(org.created_at.to_rfc3339()),
        participants_count,
        upcoming_sessions,
        recent_reviews,
    })
    .into_response();
    if state.config.env != AppEnv::Dev {
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=30, stale-while-revalidate=120"),
        );
    }
    Ok(resp)
}

// ---------------------------------------------------------------------------
// Activity reviews
// ---------------------------------------------------------------------------

#[derive(sqlx::FromRow)]
struct ReviewRow {
    id: Uuid,
    activity_id: Uuid,
    user_id: Uuid,
    author_name: String,
    author_avatar_url: Option<String>,
    rating: i16,
    comment: Option<String>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    verified_attendance: bool,
    organizer_reply: Option<String>,
    organizer_replied_at: Option<DateTime<Utc>>,
}

async fn user_can_review_activity(
    pool: &PgPool,
    activity_id: Uuid,
    user_id: Uuid,
) -> Result<bool, AppError> {
    // Eligible only after attending OR after a confirmed session has already ended.
    sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(
            SELECT 1
            FROM bookings b
            INNER JOIN activity_sessions s ON s.id = b.session_id
            INNER JOIN activities a ON a.id = b.activity_id
            INNER JOIN organizer_profiles op ON op.id = a.organizer_id
            WHERE b.activity_id = $1
              AND b.user_id = $2
              AND op.user_id <> $2
              AND (b.status = 'attended' OR (b.status = 'confirmed' AND s.ends_at <= NOW()))
         )",
    )
    .bind(activity_id)
    .bind(user_id)
    .fetch_one(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))
}

async fn load_reviews_response(
    pool: &PgPool,
    activity_id: Uuid,
    viewer_user_id: Option<Uuid>,
) -> Result<ActivityReviewsResponse, AppError> {
    let rows = sqlx::query_as::<_, ReviewRow>(
        "SELECT
            r.id,
            r.activity_id,
            r.user_id,
            u.display_name AS author_name,
            u.avatar_url AS author_avatar_url,
            r.rating,
            r.comment,
            r.created_at,
            r.updated_at,
            EXISTS(
                SELECT 1
                FROM bookings b
                INNER JOIN activity_sessions s ON s.id = b.session_id
                WHERE b.activity_id = r.activity_id
                  AND b.user_id = r.user_id
                  AND (b.status = 'attended' OR (b.status = 'confirmed' AND s.ends_at <= NOW()))
            ) AS verified_attendance,
            r.organizer_reply,
            r.organizer_replied_at
         FROM activity_reviews r
         INNER JOIN users u ON u.id = r.user_id
         WHERE r.activity_id = $1
         ORDER BY r.updated_at DESC, r.created_at DESC
         LIMIT 200",
    )
    .bind(activity_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let (reviews_count, average_rating): (i64, Option<f64>) = sqlx::query_as(
        "SELECT COUNT(*)::BIGINT, AVG(rating)::DOUBLE PRECISION
         FROM activity_reviews
         WHERE activity_id = $1",
    )
    .bind(activity_id)
    .fetch_one(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let (can_review, can_reply_as_organizer) = match viewer_user_id {
        Some(uid) => {
            let can_rev = user_can_review_activity(pool, activity_id, uid).await?;
            let is_owner = sqlx::query_scalar::<_, bool>(
                "SELECT EXISTS(
                    SELECT 1
                    FROM activities a
                    INNER JOIN organizer_profiles op ON op.id = a.organizer_id
                    WHERE a.id = $1 AND op.user_id = $2
                )",
            )
            .bind(activity_id)
            .bind(uid)
            .fetch_one(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
            (can_rev, is_owner)
        }
        None => (false, false),
    };

    let items = rows
        .into_iter()
        .map(|r| ActivityReviewDto {
            id: r.id.to_string(),
            activity_id: r.activity_id.to_string(),
            user_id: r.user_id.to_string(),
            author_name: r.author_name,
            author_avatar_url: r.author_avatar_url,
            rating: r.rating,
            comment: r.comment,
            created_at: r.created_at.to_rfc3339(),
            updated_at: r.updated_at.to_rfc3339(),
            is_own: viewer_user_id == Some(r.user_id),
            verified_attendance: r.verified_attendance,
            organizer_reply: r.organizer_reply,
            organizer_replied_at: r.organizer_replied_at.map(|ts| ts.to_rfc3339()),
        })
        .collect();

    Ok(ActivityReviewsResponse {
        average_rating,
        reviews_count,
        can_review,
        can_reply_as_organizer,
        items,
    })
}

/// `GET /api/v1/activities/{slug}/reviews`
pub async fn list_activity_reviews(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
) -> Result<Json<ActivityReviewsResponse>, AppError> {
    if !is_valid_slug(&slug) {
        return Err(AppError::NotFound);
    }
    let pool = require_pg(&state)?;
    let viewer = resolve_optional_user(&headers, &state).await?;
    let viewer_id = viewer.as_ref().and_then(|u| Uuid::parse_str(&u.id).ok());

    let activity_id = sqlx::query_scalar::<_, Uuid>(
        "SELECT a.id
         FROM activities a
         INNER JOIN organizer_profiles op ON op.id = a.organizer_id
         INNER JOIN users u ON u.id = op.user_id AND u.is_active = TRUE
         WHERE a.slug = $1
           AND a.status = 'published'
           AND op.verification_status NOT IN ('suspended', 'rejected')",
    )
    .bind(&slug)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    Ok(Json(
        load_reviews_response(pool, activity_id, viewer_id).await?,
    ))
}

/// `POST /api/v1/activities/{slug}/reviews` — create or update caller's review.
pub async fn upsert_activity_review(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(slug): Path<String>,
    Json(payload): Json<UpsertReviewRequest>,
) -> Result<Json<ActivityReviewsResponse>, AppError> {
    if !is_valid_slug(&slug) {
        return Err(AppError::NotFound);
    }
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let (rating, comment) = payload
        .normalize()
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    let activity_id = sqlx::query_scalar::<_, Uuid>(
        "SELECT a.id
         FROM activities a
         INNER JOIN organizer_profiles op ON op.id = a.organizer_id
         INNER JOIN users u ON u.id = op.user_id AND u.is_active = TRUE
         WHERE a.slug = $1
           AND a.status = 'published'
           AND op.verification_status NOT IN ('suspended', 'rejected')",
    )
    .bind(&slug)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    if !user_can_review_activity(pool, activity_id, user_id).await? {
        return Err(AppError::Forbidden(
            "Opinię można wystawić dopiero po odbyciu się zarezerwowanych zajęć.".to_string(),
        ));
    }

    sqlx::query(
        "INSERT INTO activity_reviews (activity_id, user_id, rating, comment)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (activity_id, user_id)
         DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment, updated_at = NOW()",
    )
    .bind(activity_id)
    .bind(user_id)
    .bind(rating)
    .bind(comment)
    .execute(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(
        load_reviews_response(pool, activity_id, Some(user_id)).await?,
    ))
}

/// `DELETE /api/v1/activities/{slug}/reviews/{review_id}` — remove own review (or admin moderation).
pub async fn delete_activity_review(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path((slug, review_id)): Path<(String, String)>,
) -> Result<Json<ActivityReviewsResponse>, AppError> {
    if !is_valid_slug(&slug) {
        return Err(AppError::NotFound);
    }
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let review_id = parse_uuid(&review_id, "opinii")?;
    let is_admin = user.roles.contains(&AccountRole::Admin);

    let activity_id = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM activities WHERE slug = $1 AND status = 'published'",
    )
    .bind(&slug)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let deleted_owner: Option<(Uuid, i16)> = if is_admin {
        sqlx::query_as(
            "DELETE FROM activity_reviews
             WHERE id = $1 AND activity_id = $2
             RETURNING user_id, rating",
        )
        .bind(review_id)
        .bind(activity_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
    } else {
        sqlx::query_as(
            "DELETE FROM activity_reviews
             WHERE id = $1 AND activity_id = $2 AND user_id = $3
             RETURNING user_id, rating",
        )
        .bind(review_id)
        .bind(activity_id)
        .bind(user_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
    };

    let Some((author_uid, rating)) = deleted_owner else {
        return Err(AppError::NotFound);
    };

    if is_admin && author_uid != user_id {
        sqlx::query(
            "INSERT INTO admin_audit_log (
                actor_user_id, actor_email, action, target_type, target_id, reason, before_state, after_state
             ) VALUES ($1, $2, 'admin.activity_review.delete', 'activity_review', $3, 'Usunięcie opinii o zajęciach przez administratora', $4, $5)",
        )
        .bind(user_id)
        .bind(&user.email)
        .bind(review_id)
        .bind(json!({ "activity_id": activity_id, "author_user_id": author_uid, "rating": rating }))
        .bind(json!({ "deleted": true }))
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(
        load_reviews_response(pool, activity_id, Some(user_id)).await?,
    ))
}

/// `PUT /api/v1/organizer/reviews/{review_id}/reply` — post, update, or clear an organizer reply.
pub async fn reply_to_review(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(review_id): Path<String>,
    Json(payload): Json<ReplyReviewRequest>,
) -> Result<Json<ActivityReviewsResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let review_id = parse_uuid(&review_id, "opinii")?;
    let reply = payload
        .normalize()
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;
    let is_admin = user.roles.contains(&AccountRole::Admin);

    let meta = sqlx::query_as::<_, (Uuid, Uuid)>(
        "SELECT r.activity_id, op.user_id
         FROM activity_reviews r
         INNER JOIN activities a ON a.id = r.activity_id
         INNER JOIN organizer_profiles op ON op.id = a.organizer_id
         WHERE r.id = $1",
    )
    .bind(review_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let (activity_id, organizer_user_id) = meta;
    if !is_admin && organizer_user_id != user_id {
        return Err(AppError::Forbidden(
            "Tylko organizator tych zajęć może odpowiedzieć na opinię.".to_string(),
        ));
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    sqlx::query(
        "UPDATE activity_reviews
         SET organizer_reply = $2,
             organizer_replied_at = CASE WHEN $2 IS NULL THEN NULL ELSE NOW() END
         WHERE id = $1",
    )
    .bind(review_id)
    .bind(&reply)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if is_admin && organizer_user_id != user_id {
        sqlx::query(
            "INSERT INTO admin_audit_log (
                actor_user_id, actor_email, action, target_type, target_id, reason, after_state
             ) VALUES ($1, $2, 'admin.activity_review.reply', 'activity_review', $3, 'Moderacja odpowiedzi na opinię o zajęciach przez administratora', $4)",
        )
        .bind(user_id)
        .bind(&user.email)
        .bind(review_id)
        .bind(json!({ "activity_id": activity_id, "reply_cleared": reply.is_none() }))
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(
        load_reviews_response(pool, activity_id, Some(user_id)).await?,
    ))
}

// ---------------------------------------------------------------------------
// Direct organizer reviews
// ---------------------------------------------------------------------------

#[derive(sqlx::FromRow)]
struct OrganizerReviewRow {
    id: Uuid,
    organizer_id: Uuid,
    user_id: Uuid,
    author_name: String,
    author_avatar_url: Option<String>,
    rating: i16,
    comment: Option<String>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    verified_attendance: bool,
    organizer_reply: Option<String>,
    organizer_replied_at: Option<DateTime<Utc>>,
}

async fn user_can_review_organizer(
    pool: &PgPool,
    organizer_id: Uuid,
    organizer_user_id: Uuid,
    user_id: Uuid,
) -> Result<bool, AppError> {
    if organizer_user_id == user_id {
        return Ok(false);
    }
    sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(
            SELECT 1
            FROM bookings b
            INNER JOIN activities a ON a.id = b.activity_id
            INNER JOIN activity_sessions s ON s.id = b.session_id
            WHERE a.organizer_id = $1
              AND b.user_id = $2
              AND (b.status = 'attended' OR (b.status = 'confirmed' AND s.ends_at <= NOW()))
         )",
    )
    .bind(organizer_id)
    .bind(user_id)
    .fetch_one(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))
}

async fn load_organizer_reviews_response(
    pool: &PgPool,
    organizer_id: Uuid,
    organizer_user_id: Uuid,
    viewer_user_id: Option<Uuid>,
) -> Result<OrganizerReviewsResponse, AppError> {
    let rows = sqlx::query_as::<_, OrganizerReviewRow>(
        "SELECT
            r.id,
            r.organizer_id,
            r.user_id,
            u.display_name AS author_name,
            u.avatar_url AS author_avatar_url,
            r.rating,
            r.comment,
            r.created_at,
            r.updated_at,
            EXISTS(
                SELECT 1
                FROM bookings b
                INNER JOIN activities a ON a.id = b.activity_id
                INNER JOIN activity_sessions s ON s.id = b.session_id
                WHERE a.organizer_id = r.organizer_id
                  AND b.user_id = r.user_id
                  AND (b.status = 'attended' OR (b.status = 'confirmed' AND s.ends_at <= NOW()))
            ) AS verified_attendance,
            r.organizer_reply,
            r.organizer_replied_at
         FROM organizer_reviews r
         INNER JOIN users u ON u.id = r.user_id
         WHERE r.organizer_id = $1
         ORDER BY r.updated_at DESC, r.created_at DESC
         LIMIT 200",
    )
    .bind(organizer_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let (reviews_count, average_rating): (i64, Option<f64>) = sqlx::query_as(
        "SELECT COUNT(*)::BIGINT, AVG(rating)::DOUBLE PRECISION
         FROM organizer_reviews
         WHERE organizer_id = $1",
    )
    .bind(organizer_id)
    .fetch_one(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let (can_review, can_reply_as_organizer) = match viewer_user_id {
        Some(uid) => {
            let can_rev =
                user_can_review_organizer(pool, organizer_id, organizer_user_id, uid).await?;
            let is_owner = organizer_user_id == uid;
            (can_rev, is_owner)
        }
        None => (false, false),
    };

    let items = rows
        .into_iter()
        .map(|r| OrganizerReviewDto {
            id: r.id.to_string(),
            organizer_id: r.organizer_id.to_string(),
            user_id: r.user_id.to_string(),
            author_name: r.author_name,
            author_avatar_url: r.author_avatar_url,
            rating: r.rating,
            comment: r.comment,
            created_at: r.created_at.to_rfc3339(),
            updated_at: r.updated_at.to_rfc3339(),
            is_own: viewer_user_id == Some(r.user_id),
            verified_attendance: r.verified_attendance,
            organizer_reply: r.organizer_reply,
            organizer_replied_at: r.organizer_replied_at.map(|ts| ts.to_rfc3339()),
        })
        .collect();

    Ok(OrganizerReviewsResponse {
        average_rating,
        reviews_count,
        can_review,
        can_reply_as_organizer,
        items,
    })
}

async fn resolve_active_organizer_by_slug(
    pool: &PgPool,
    slug: &str,
) -> Result<(Uuid, Uuid), AppError> {
    if !is_valid_slug(slug) {
        return Err(AppError::NotFound);
    }
    sqlx::query_as::<_, (Uuid, Uuid)>(
        "SELECT o.id, o.user_id
         FROM organizer_profiles o
         INNER JOIN users u ON u.id = o.user_id
         WHERE o.slug = $1
           AND u.is_active = TRUE
           AND o.verification_status NOT IN ('suspended', 'rejected')",
    )
    .bind(slug)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)
}

/// `GET /api/v1/organizers/{slug}/reviews`
pub async fn list_organizer_reviews(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
) -> Result<Json<OrganizerReviewsResponse>, AppError> {
    let pool = require_pg(&state)?;
    let (organizer_id, organizer_user_id) = resolve_active_organizer_by_slug(pool, &slug).await?;
    let viewer = resolve_optional_user(&headers, &state).await?;
    let viewer_id = viewer.as_ref().and_then(|u| Uuid::parse_str(&u.id).ok());

    Ok(Json(
        load_organizer_reviews_response(pool, organizer_id, organizer_user_id, viewer_id).await?,
    ))
}

/// `POST /api/v1/organizers/{slug}/reviews` — create or update caller's direct organizer review.
pub async fn upsert_organizer_review(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(slug): Path<String>,
    Json(payload): Json<UpsertReviewRequest>,
) -> Result<Json<OrganizerReviewsResponse>, AppError> {
    let pool = require_pg(&state)?;
    let (organizer_id, organizer_user_id) = resolve_active_organizer_by_slug(pool, &slug).await?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let (rating, comment) = payload
        .normalize()
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    if !user_can_review_organizer(pool, organizer_id, organizer_user_id, user_id).await? {
        return Err(AppError::Forbidden(
            "Opinię o organizatorze można wystawić po odbyciu się zarezerwowanych u niego zajęć."
                .to_string(),
        ));
    }

    sqlx::query(
        "INSERT INTO organizer_reviews (organizer_id, user_id, rating, comment)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (organizer_id, user_id)
         DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment, updated_at = NOW()",
    )
    .bind(organizer_id)
    .bind(user_id)
    .bind(rating)
    .bind(comment)
    .execute(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(
        load_organizer_reviews_response(pool, organizer_id, organizer_user_id, Some(user_id))
            .await?,
    ))
}

/// `DELETE /api/v1/organizers/{slug}/reviews/{review_id}` — remove own review (or admin moderation).
pub async fn delete_organizer_review(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path((slug, review_id)): Path<(String, String)>,
) -> Result<Json<OrganizerReviewsResponse>, AppError> {
    let pool = require_pg(&state)?;
    let (organizer_id, organizer_user_id) = resolve_active_organizer_by_slug(pool, &slug).await?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let review_id = parse_uuid(&review_id, "opinii")?;
    let is_admin = user.roles.contains(&AccountRole::Admin);

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let deleted_owner: Option<(Uuid, i16)> = if is_admin {
        sqlx::query_as(
            "DELETE FROM organizer_reviews
             WHERE id = $1 AND organizer_id = $2
             RETURNING user_id, rating",
        )
        .bind(review_id)
        .bind(organizer_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
    } else {
        sqlx::query_as(
            "DELETE FROM organizer_reviews
             WHERE id = $1 AND organizer_id = $2 AND user_id = $3
             RETURNING user_id, rating",
        )
        .bind(review_id)
        .bind(organizer_id)
        .bind(user_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
    };

    let Some((author_uid, rating)) = deleted_owner else {
        return Err(AppError::NotFound);
    };

    if is_admin && author_uid != user_id {
        sqlx::query(
            "INSERT INTO admin_audit_log (
                actor_user_id, actor_email, action, target_type, target_id, reason, before_state, after_state
             ) VALUES ($1, $2, 'admin.organizer_review.delete', 'organizer_review', $3, 'Usunięcie opinii o organizatorze przez administratora', $4, $5)",
        )
        .bind(user_id)
        .bind(&user.email)
        .bind(review_id)
        .bind(json!({ "organizer_id": organizer_id, "author_user_id": author_uid, "rating": rating }))
        .bind(json!({ "deleted": true }))
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(
        load_organizer_reviews_response(pool, organizer_id, organizer_user_id, Some(user_id))
            .await?,
    ))
}

/// `PUT /api/v1/organizer/organizer-reviews/{review_id}/reply` — post, update, or clear an organizer reply.
pub async fn reply_to_organizer_review(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(review_id): Path<String>,
    Json(payload): Json<ReplyReviewRequest>,
) -> Result<Json<OrganizerReviewsResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let review_id = parse_uuid(&review_id, "opinii")?;
    let reply = payload
        .normalize()
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;
    let is_admin = user.roles.contains(&AccountRole::Admin);

    let meta = sqlx::query_as::<_, (Uuid, Uuid)>(
        "SELECT r.organizer_id, op.user_id
         FROM organizer_reviews r
         INNER JOIN organizer_profiles op ON op.id = r.organizer_id
         WHERE r.id = $1",
    )
    .bind(review_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let (organizer_id, organizer_user_id) = meta;
    if !is_admin && organizer_user_id != user_id {
        return Err(AppError::Forbidden(
            "Tylko oceniany organizator może odpowiedzieć na tę opinię.".to_string(),
        ));
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    sqlx::query(
        "UPDATE organizer_reviews
         SET organizer_reply = $2,
             organizer_replied_at = CASE WHEN $2 IS NULL THEN NULL ELSE NOW() END
         WHERE id = $1",
    )
    .bind(review_id)
    .bind(&reply)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if is_admin && organizer_user_id != user_id {
        sqlx::query(
            "INSERT INTO admin_audit_log (
                actor_user_id, actor_email, action, target_type, target_id, reason, after_state
             ) VALUES ($1, $2, 'admin.organizer_review.reply', 'organizer_review', $3, 'Moderacja odpowiedzi na opinię o organizatorze przez administratora', $4)",
        )
        .bind(user_id)
        .bind(&user.email)
        .bind(review_id)
        .bind(json!({ "organizer_id": organizer_id, "reply_cleared": reply.is_none() }))
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(
        load_organizer_reviews_response(pool, organizer_id, organizer_user_id, Some(user_id))
            .await?,
    ))
}
// ---------------------------------------------------------------------------

/// `GET /api/v1/favorites/ids`
pub async fn list_favorite_ids(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<FavoriteIdsResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    let ids: Vec<Uuid> = sqlx::query_scalar(
        "SELECT f.activity_id
         FROM user_favorites f
         INNER JOIN activities a ON a.id = f.activity_id
         INNER JOIN organizer_profiles o ON o.id = a.organizer_id
         INNER JOIN users ou ON ou.id = o.user_id AND ou.is_active = TRUE
         WHERE f.user_id = $1
           AND a.status = 'published'
           AND o.verification_status NOT IN ('suspended', 'rejected')
         ORDER BY f.created_at DESC",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(FavoriteIdsResponse {
        activity_ids: ids.into_iter().map(|id| id.to_string()).collect(),
    }))
}

/// `GET /api/v1/favorites`
pub async fn list_favorites(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Query(params): Query<LocaleQuery>,
) -> Result<Json<FavoriteListResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let locale = resolve_locale(params.locale.as_deref(), &state.config.default_locale);

    let sql = format!(
        "{CARD_SELECT_PREFIX}
         INNER JOIN user_favorites uf ON uf.activity_id = a.id
         INNER JOIN users ou ON ou.id = o.user_id AND ou.is_active = TRUE
         WHERE uf.user_id = $1
           AND a.status = 'published'
           AND o.verification_status NOT IN ('suspended', 'rejected')
         ORDER BY uf.created_at DESC
         LIMIT 200"
    );
    let rows = sqlx::query_as::<_, ActivityCardRow>(sqlx::AssertSqlSafe(sql))
        .bind(user_id)
        .bind(&locale)
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        items.push(map_card_row(row)?);
    }

    Ok(Json(FavoriteListResponse { items }))
}

/// `POST /api/v1/favorites/{activity_id}`
pub async fn add_favorite(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(activity_id): Path<String>,
) -> Result<StatusCode, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let activity_id = parse_uuid(&activity_id, "zajęć")?;

    let exists = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(
            SELECT 1
            FROM activities a
            INNER JOIN organizer_profiles o ON o.id = a.organizer_id
            INNER JOIN users ou ON ou.id = o.user_id AND ou.is_active = TRUE
            WHERE a.id = $1
              AND a.status = 'published'
              AND o.verification_status NOT IN ('suspended', 'rejected')
        )",
    )
    .bind(activity_id)
    .fetch_one(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if !exists {
        return Err(AppError::NotFound);
    }

    sqlx::query(
        "INSERT INTO user_favorites (user_id, activity_id)
         VALUES ($1, $2)
         ON CONFLICT (user_id, activity_id) DO NOTHING",
    )
    .bind(user_id)
    .bind(activity_id)
    .execute(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(StatusCode::NO_CONTENT)
}

/// `DELETE /api/v1/favorites/{activity_id}`
pub async fn remove_favorite(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(activity_id): Path<String>,
) -> Result<StatusCode, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let activity_id = parse_uuid(&activity_id, "zajęć")?;

    sqlx::query("DELETE FROM user_favorites WHERE user_id = $1 AND activity_id = $2")
        .bind(user_id)
        .bind(activity_id)
        .execute(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------
// Waitlist
// ---------------------------------------------------------------------------

#[derive(sqlx::FromRow)]
struct WaitlistRow {
    id: Uuid,
    activity_id: Uuid,
    activity_slug: String,
    activity_title: String,
    organizer_name: String,
    group_name: String,
    session_id: Uuid,
    session_starts_at: DateTime<Utc>,
    session_ends_at: DateTime<Utc>,
    participant_id: Uuid,
    participant_name: String,
    capacity: i32,
    booked_count: i32,
    created_at: DateTime<Utc>,
    notified_at: Option<DateTime<Utc>>,
    queue_position: i64,
}

/// Promotes the earliest unnotified waitlist entry for `session_id` when a seat opens up.
/// Returns `Ok(true)` if an entry was promoted, `Ok(false)` otherwise.
/// Must be called inside the booking cancellation / deletion / capacity-increase transaction.
pub(crate) async fn promote_next_waitlist_entry(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    session_id: Uuid,
) -> Result<bool, AppError> {
    let session_seats = sqlx::query_as::<_, (i32, i64)>(
        "SELECT
            COALESCE(s.capacity_override, g.capacity) AS capacity,
            (
                SELECT COUNT(*)::BIGINT
                FROM bookings b
                WHERE b.session_id = s.id AND b.status IN ('confirmed', 'attended')
            ) AS booked_count
         FROM activity_sessions s
         INNER JOIN activity_groups g ON g.id = s.group_id
         WHERE s.id = $1 AND s.status = 'scheduled' AND s.starts_at > NOW()",
    )
    .bind(session_id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let Some((capacity, booked_count)) = session_seats else {
        return Ok(false);
    };
    if booked_count >= i64::from(capacity) {
        return Ok(false);
    }

    let next_entry_id = sqlx::query_scalar::<_, Uuid>(
        "SELECT id
         FROM session_waitlist
         WHERE session_id = $1 AND notified_at IS NULL
         ORDER BY created_at ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED",
    )
    .bind(session_id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if let Some(entry_id) = next_entry_id {
        sqlx::query("UPDATE session_waitlist SET notified_at = NOW() WHERE id = $1")
            .bind(entry_id)
            .execute(&mut **tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
        return Ok(true);
    }

    Ok(false)
}

/// `GET /api/v1/waitlist`
pub async fn list_waitlist(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<WaitlistListResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    let rows = sqlx::query_as::<_, WaitlistRow>(
        "SELECT
            w.id,
            a.id AS activity_id,
            a.slug AS activity_slug,
            a.title AS activity_title,
            op.display_name AS organizer_name,
            g.name AS group_name,
            s.id AS session_id,
            s.starts_at AS session_starts_at,
            s.ends_at AS session_ends_at,
            w.participant_id,
            TRIM(CONCAT_WS(' ', p.first_name, p.last_name)) AS participant_name,
            COALESCE(s.capacity_override, g.capacity) AS capacity,
            (
                SELECT COUNT(*)::INT
                FROM bookings b
                WHERE b.session_id = s.id AND b.status IN ('confirmed', 'attended')
            ) AS booked_count,
            w.created_at,
            w.notified_at,
            (
                SELECT COUNT(*)::BIGINT
                FROM session_waitlist w2
                WHERE w2.session_id = w.session_id AND w2.created_at <= w.created_at
            ) AS queue_position
         FROM session_waitlist w
         INNER JOIN activity_sessions s ON s.id = w.session_id
         INNER JOIN activity_groups g ON g.id = s.group_id
         INNER JOIN activities a ON a.id = g.activity_id
         INNER JOIN organizer_profiles op ON op.id = a.organizer_id
         INNER JOIN users ou ON ou.id = op.user_id AND ou.is_active = TRUE
         INNER JOIN participants p ON p.id = w.participant_id
         WHERE w.user_id = $1
           AND s.status = 'scheduled'
           AND s.starts_at > NOW()
           AND op.verification_status NOT IN ('suspended', 'rejected')
         ORDER BY s.starts_at ASC, w.created_at ASC
         LIMIT 100",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let items = rows
        .into_iter()
        .map(|row| WaitlistEntryDto {
            id: row.id.to_string(),
            activity_id: row.activity_id.to_string(),
            activity_slug: row.activity_slug,
            activity_title: row.activity_title,
            organizer_name: row.organizer_name,
            group_name: row.group_name,
            session_id: row.session_id.to_string(),
            session_starts_at: row.session_starts_at.to_rfc3339(),
            session_ends_at: row.session_ends_at.to_rfc3339(),
            participant_id: row.participant_id.to_string(),
            participant_name: row.participant_name,
            seats_left: (row.capacity - row.booked_count).max(0),
            created_at: row.created_at.to_rfc3339(),
            notified_at: row.notified_at.map(|ts| ts.to_rfc3339()),
            queue_position: row.queue_position.max(1),
        })
        .collect();

    Ok(Json(WaitlistListResponse { items }))
}

/// `POST /api/v1/waitlist` — add participant to a full session's waitlist.
pub async fn join_waitlist(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Json(payload): Json<WaitlistJoinRequest>,
) -> Result<(StatusCode, Json<WaitlistListResponse>), AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let session_id = parse_uuid(&payload.session_id, "terminu")?;
    let participant_id = parse_uuid(&payload.participant_id, "uczestnika")?;

    let owner =
        sqlx::query_scalar::<_, Uuid>("SELECT owner_user_id FROM participants WHERE id = $1")
            .bind(participant_id)
            .fetch_optional(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    if owner != Some(user_id) {
        return Err(AppError::NotFound);
    }

    let session_capacity = sqlx::query_as::<_, (i32, i64)>(
        "SELECT
            COALESCE(s.capacity_override, g.capacity) AS capacity,
            (
                SELECT COUNT(*)::BIGINT
                FROM bookings b
                WHERE b.session_id = s.id AND b.status IN ('confirmed', 'attended')
            ) AS booked_count
         FROM activity_sessions s
         INNER JOIN activity_groups g ON g.id = s.group_id
         INNER JOIN activities a ON a.id = g.activity_id
         INNER JOIN organizer_profiles op ON op.id = a.organizer_id
         INNER JOIN users ou ON ou.id = op.user_id AND ou.is_active = TRUE
         WHERE s.id = $1
           AND s.status = 'scheduled'
           AND s.starts_at > NOW()
           AND g.is_active = TRUE
           AND a.status = 'published'
           AND op.verification_status NOT IN ('suspended', 'rejected')",
    )
    .bind(session_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let Some((capacity, booked_count)) = session_capacity else {
        return Err(AppError::Conflict(
            "Ten termin nie jest dostępny dla listy rezerwowej.".to_string(),
        ));
    };

    if booked_count < i64::from(capacity) {
        return Err(AppError::Conflict(
            "Na ten termin są jeszcze wolne miejsca — możesz zapisać się bezpośrednio."
                .to_string(),
        ));
    }

    let already_booked = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(
            SELECT 1 FROM bookings
            WHERE session_id = $1 AND participant_id = $2 AND status IN ('confirmed', 'attended')
         )",
    )
    .bind(session_id)
    .bind(participant_id)
    .fetch_one(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if already_booked {
        return Err(AppError::Conflict(
            "Ten uczestnik ma już potwierdzoną rezerwację na ten termin.".to_string(),
        ));
    }

    let inserted = sqlx::query(
        "INSERT INTO session_waitlist (user_id, session_id, participant_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (session_id, participant_id) DO NOTHING",
    )
    .bind(user_id)
    .bind(session_id)
    .bind(participant_id)
    .execute(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if inserted.rows_affected() == 0 {
        return Err(AppError::Conflict(
            "Ten uczestnik jest już na liście rezerwowej dla wybranego terminu.".to_string(),
        ));
    }

    let Json(list) = list_waitlist(AuthenticatedUser(user), State(state)).await?;
    Ok((StatusCode::CREATED, Json(list)))
}

/// `DELETE /api/v1/waitlist/{id}`
pub async fn leave_waitlist(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(entry_id): Path<String>,
) -> Result<StatusCode, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let entry_id = parse_uuid(&entry_id, "wpisu")?;

    let deleted = sqlx::query("DELETE FROM session_waitlist WHERE id = $1 AND user_id = $2")
        .bind(entry_id)
        .bind(user_id)
        .execute(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if deleted.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------
// User moderation reports
// ---------------------------------------------------------------------------

/// `POST /api/v1/reports` — submit a moderation report for a chat message, activity, or user.
pub async fn create_report(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Json(payload): Json<CreateModerationReportRequest>,
) -> Result<StatusCode, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let (target_type, raw_target_id, reason) = payload
        .normalize()
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;
    let target_id = parse_uuid(&raw_target_id, "zgłaszanego zasobu")?;

    let target_exists = match target_type.as_str() {
        "activity" => sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM activities WHERE id = $1)",
        )
        .bind(target_id)
        .fetch_one(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?,
        "user" => sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM users WHERE id = $1 AND is_active = TRUE)",
        )
        .bind(target_id)
        .fetch_one(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?,
        "chat_message" => sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(
                SELECT 1
                FROM chat_messages cm
                INNER JOIN chat_thread_members m ON m.thread_id = cm.thread_id
                WHERE cm.id = $1
                  AND cm.deleted_at IS NULL
                  AND m.user_id = $2
            )",
        )
        .bind(target_id)
        .bind(user_id)
        .fetch_one(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?,
        _ => false,
    };

    if !target_exists {
        return Err(AppError::NotFound);
    }

    let insert_result = sqlx::query(
        "INSERT INTO moderation_reports (reporter_user_id, target_type, target_id, reason)
         VALUES ($1, $2, $3, $4)",
    )
    .bind(user_id)
    .bind(&target_type)
    .bind(target_id)
    .bind(&reason)
    .execute(pool)
    .await;

    match insert_result {
        Ok(_) => Ok(StatusCode::CREATED),
        Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23505") => {
            Err(AppError::Conflict(
                "Zgłoszenie dla tego zasobu zostało już przez Ciebie wysłane i oczekuje na rozpatrzenie."
                    .to_string(),
            ))
        }
        Err(err) => Err(AppError::Internal(err.into())),
    }
}
