//! Admin panel API (`/api/v1/admin/*`).
//! Strictly restricted to authenticated users holding `AccountRole::Admin`.

use anyhow::anyhow;
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use chrono::{DateTime, Utc};
use kurs_shared::{
    admin::{
        AdminActivityRow, AdminActivityStatusRequest, AdminCategoryRow, AdminCategoryUpsertRequest,
        AdminOrganizerRow, AdminOverviewResponse, AdminToggleRequest, AdminUserRow,
        ModerationReportDto, ResolveModerationReportRequest,
    },
    auth::AccountRole,
    marketplace::is_valid_slug,
    organizer::ActivityStatusDto,
};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    auth::extractors::{AuthenticatedUser, parse_role_strings, require_role},
    error::AppError,
    state::AppState,
};

fn require_pg(state: &AppState) -> Result<&PgPool, AppError> {
    state.db.as_ref().ok_or_else(|| {
        AppError::ServiceUnavailable("Panel administratora wymaga bazy PostgreSQL.".to_string())
    })
}

fn parse_uuid(raw: &str, label: &str) -> Result<Uuid, AppError> {
    Uuid::parse_str(raw.trim())
        .map_err(|_| AppError::BadRequest(format!("Nieprawidłowy identyfikator {label}.")))
}

/// `GET /api/v1/admin/overview`
pub async fn overview(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<AdminOverviewResponse>, AppError> {
    require_role(&user, AccountRole::Admin)?;
    let pool = require_pg(&state)?;

    #[derive(sqlx::FromRow)]
    struct CountsRow {
        users_count: i64,
        active_users_count: i64,
        organizers_count: i64,
        verified_organizers_count: i64,
        published_activities_count: i64,
        draft_activities_count: i64,
        bookings_count: i64,
        reviews_count: i64,
        open_reports_count: i64,
    }

    let row = sqlx::query_as::<_, CountsRow>(
        "SELECT
            (SELECT COUNT(*)::BIGINT FROM users) AS users_count,
            (SELECT COUNT(*)::BIGINT FROM users WHERE is_active = TRUE) AS active_users_count,
            (SELECT COUNT(*)::BIGINT FROM organizer_profiles) AS organizers_count,
            (SELECT COUNT(*)::BIGINT FROM organizer_profiles WHERE verified_at IS NOT NULL) AS verified_organizers_count,
            (SELECT COUNT(*)::BIGINT FROM activities WHERE status = 'published') AS published_activities_count,
            (SELECT COUNT(*)::BIGINT FROM activities WHERE status = 'draft') AS draft_activities_count,
            (SELECT COUNT(*)::BIGINT FROM bookings) AS bookings_count,
            (SELECT COUNT(*)::BIGINT FROM activity_reviews) AS reviews_count,
            (SELECT COUNT(*)::BIGINT FROM moderation_reports WHERE status = 'open') AS open_reports_count",
    )
    .fetch_one(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(AdminOverviewResponse {
        users_count: row.users_count,
        active_users_count: row.active_users_count,
        organizers_count: row.organizers_count,
        verified_organizers_count: row.verified_organizers_count,
        published_activities_count: row.published_activities_count,
        draft_activities_count: row.draft_activities_count,
        bookings_count: row.bookings_count,
        reviews_count: row.reviews_count,
        open_reports_count: row.open_reports_count,
    }))
}

/// `GET /api/v1/admin/users`
pub async fn list_users(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<AdminUserRow>>, AppError> {
    require_role(&user, AccountRole::Admin)?;
    let pool = require_pg(&state)?;

    #[derive(sqlx::FromRow)]
    struct Row {
        id: Uuid,
        email: String,
        display_name: String,
        is_active: bool,
        created_at: DateTime<Utc>,
        roles: Vec<String>,
    }

    let rows = sqlx::query_as::<_, Row>(
        "SELECT
            u.id,
            u.email,
            u.display_name,
            u.is_active,
            u.created_at,
            ARRAY(
                SELECT ur.role
                FROM user_roles ur
                WHERE ur.user_id = u.id
                ORDER BY ur.role ASC
            ) AS roles
         FROM users u
         ORDER BY u.created_at DESC
         LIMIT 200",
    )
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let roles = parse_role_strings(row.roles)?;
        out.push(AdminUserRow {
            id: row.id.to_string(),
            email: row.email,
            display_name: row.display_name,
            is_active: row.is_active,
            roles,
            created_at: row.created_at.to_rfc3339(),
        });
    }

    Ok(Json(out))
}

/// `PUT /api/v1/admin/users/{id}/active`
pub async fn set_user_active(
    AuthenticatedUser(admin): AuthenticatedUser,
    State(state): State<AppState>,
    Path(target_id): Path<String>,
    Json(payload): Json<AdminToggleRequest>,
) -> Result<StatusCode, AppError> {
    require_role(&admin, AccountRole::Admin)?;
    let pool = require_pg(&state)?;
    let admin_id = parse_uuid(&admin.id, "administratora")?;
    let target_id = parse_uuid(&target_id, "użytkownika")?;

    if target_id == admin_id && !payload.value {
        return Err(AppError::Conflict(
            "Nie możesz zablokować własnego konta administratora.".to_string(),
        ));
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let updated = sqlx::query("UPDATE users SET is_active = $2 WHERE id = $1")
        .bind(target_id)
        .bind(payload.value)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if updated.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    if !payload.value {
        sqlx::query(
            "UPDATE user_sessions SET revoked_at = NOW()
             WHERE user_id = $1 AND revoked_at IS NULL",
        )
        .bind(target_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if !payload.value {
        let _ = state.session_revocations.send(target_id);
    }
    *state.cities_cache.write().await = None;

    Ok(StatusCode::NO_CONTENT)
}

/// `GET /api/v1/admin/organizers`
pub async fn list_organizers(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<AdminOrganizerRow>>, AppError> {
    require_role(&user, AccountRole::Admin)?;
    let pool = require_pg(&state)?;

    #[derive(sqlx::FromRow)]
    struct Row {
        id: Uuid,
        user_id: Uuid,
        slug: String,
        display_name: String,
        email: String,
        city: Option<String>,
        verified: bool,
        activities_count: i64,
        created_at: DateTime<Utc>,
    }

    let rows = sqlx::query_as::<_, Row>(
        "SELECT
            o.id,
            o.user_id,
            o.slug,
            o.display_name,
            u.email,
            o.city,
            (o.verified_at IS NOT NULL) AS verified,
            (SELECT COUNT(*)::BIGINT FROM activities a WHERE a.organizer_id = o.id) AS activities_count,
            o.created_at
         FROM organizer_profiles o
         INNER JOIN users u ON u.id = o.user_id
         ORDER BY (o.verified_at IS NULL) DESC, o.created_at DESC
         LIMIT 200",
    )
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let out = rows
        .into_iter()
        .map(|row| AdminOrganizerRow {
            id: row.id.to_string(),
            user_id: row.user_id.to_string(),
            slug: row.slug,
            display_name: row.display_name,
            email: row.email,
            city: row.city,
            verified: row.verified,
            activities_count: row.activities_count,
            created_at: row.created_at.to_rfc3339(),
        })
        .collect();

    Ok(Json(out))
}

/// `PUT /api/v1/admin/organizers/{id}/verify`
pub async fn set_organizer_verified(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(organizer_id): Path<String>,
    Json(payload): Json<AdminToggleRequest>,
) -> Result<StatusCode, AppError> {
    require_role(&user, AccountRole::Admin)?;
    let pool = require_pg(&state)?;
    let organizer_id = parse_uuid(&organizer_id, "organizatora")?;

    let updated = sqlx::query(
        "UPDATE organizer_profiles
         SET verified_at = CASE WHEN $2 THEN COALESCE(verified_at, NOW()) ELSE NULL END
         WHERE id = $1",
    )
    .bind(organizer_id)
    .bind(payload.value)
    .execute(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if updated.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    Ok(StatusCode::NO_CONTENT)
}

/// `GET /api/v1/admin/activities`
pub async fn list_activities(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<AdminActivityRow>>, AppError> {
    require_role(&user, AccountRole::Admin)?;
    let pool = require_pg(&state)?;

    #[derive(sqlx::FromRow)]
    struct Row {
        id: Uuid,
        slug: String,
        title: String,
        organizer_name: String,
        category_name: String,
        status: String,
        is_featured: bool,
        bookings_count: i64,
        reviews_count: i64,
        created_at: DateTime<Utc>,
    }

    let rows = sqlx::query_as::<_, Row>(
        "SELECT
            a.id,
            a.slug,
            a.title,
            o.display_name AS organizer_name,
            COALESCE(t.name, c.slug) AS category_name,
            a.status,
            a.is_featured,
            COALESCE(b_agg.bookings_count, 0)::BIGINT AS bookings_count,
            COALESCE(r_agg.reviews_count, 0)::BIGINT AS reviews_count,
            a.created_at
         FROM activities a
         INNER JOIN organizer_profiles o ON o.id = a.organizer_id
         INNER JOIN categories c ON c.id = a.category_id
         LEFT JOIN category_translations t ON t.category_id = c.id AND t.locale = 'pl'
         LEFT JOIN (
             SELECT activity_id, COUNT(*)::BIGINT AS bookings_count
             FROM bookings
             GROUP BY activity_id
         ) b_agg ON b_agg.activity_id = a.id
         LEFT JOIN (
             SELECT activity_id, COUNT(*)::BIGINT AS reviews_count
             FROM activity_reviews
             GROUP BY activity_id
         ) r_agg ON r_agg.activity_id = a.id
         ORDER BY a.is_featured DESC, a.created_at DESC
         LIMIT 200",
    )
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let status = ActivityStatusDto::parse(&row.status)
            .ok_or_else(|| AppError::Internal(anyhow!("invalid activity status")))?;
        out.push(AdminActivityRow {
            id: row.id.to_string(),
            slug: row.slug,
            title: row.title,
            organizer_name: row.organizer_name,
            category_name: row.category_name,
            status,
            is_featured: row.is_featured,
            bookings_count: row.bookings_count,
            reviews_count: row.reviews_count,
            created_at: row.created_at.to_rfc3339(),
        });
    }

    Ok(Json(out))
}

/// `PUT /api/v1/admin/activities/{id}/featured`
pub async fn set_activity_featured(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(activity_id): Path<String>,
    Json(payload): Json<AdminToggleRequest>,
) -> Result<StatusCode, AppError> {
    require_role(&user, AccountRole::Admin)?;
    let pool = require_pg(&state)?;
    let activity_id = parse_uuid(&activity_id, "zajęć")?;

    let updated = sqlx::query("UPDATE activities SET is_featured = $2 WHERE id = $1")
        .bind(activity_id)
        .bind(payload.value)
        .execute(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if updated.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    Ok(StatusCode::NO_CONTENT)
}

/// `PUT /api/v1/admin/activities/{id}/status`
pub async fn set_activity_status(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(activity_id): Path<String>,
    Json(payload): Json<AdminActivityStatusRequest>,
) -> Result<StatusCode, AppError> {
    require_role(&user, AccountRole::Admin)?;
    let pool = require_pg(&state)?;
    let activity_id = parse_uuid(&activity_id, "zajęć")?;

    let updated = sqlx::query(
        "UPDATE activities
         SET status = $2,
             published_at = CASE WHEN $2 = 'published' AND published_at IS NULL THEN NOW() ELSE published_at END
         WHERE id = $1",
    )
    .bind(activity_id)
    .bind(payload.status.as_str())
    .execute(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if updated.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    Ok(StatusCode::NO_CONTENT)
}

/// `GET /api/v1/admin/categories`
pub async fn list_categories(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<AdminCategoryRow>>, AppError> {
    require_role(&user, AccountRole::Admin)?;
    let pool = require_pg(&state)?;

    #[derive(sqlx::FromRow)]
    struct Row {
        id: Uuid,
        slug: String,
        icon_key: String,
        sort_order: i16,
        is_active: bool,
        name: String,
        description: Option<String>,
        activity_count: i64,
    }

    let rows = sqlx::query_as::<_, Row>(
        "SELECT
            c.id,
            c.slug,
            c.icon_key,
            c.sort_order,
            c.is_active,
            COALESCE(t.name, c.slug) AS name,
            t.description,
            (SELECT COUNT(*)::BIGINT FROM activities a WHERE a.category_id = c.id) AS activity_count
         FROM categories c
         LEFT JOIN category_translations t ON t.category_id = c.id AND t.locale = 'pl'
         ORDER BY c.sort_order ASC, c.slug ASC",
    )
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(
        rows.into_iter()
            .map(|row| AdminCategoryRow {
                id: row.id.to_string(),
                slug: row.slug,
                icon_key: row.icon_key,
                sort_order: row.sort_order,
                is_active: row.is_active,
                name: row.name,
                description: row.description,
                activity_count: row.activity_count,
            })
            .collect(),
    ))
}

/// `POST /api/v1/admin/categories`
pub async fn create_category(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Json(payload): Json<AdminCategoryUpsertRequest>,
) -> Result<(StatusCode, Json<Vec<AdminCategoryRow>>), AppError> {
    require_role(&user, AccountRole::Admin)?;
    let pool = require_pg(&state)?;

    let slug = payload.slug.trim().to_ascii_lowercase();
    if !is_valid_slug(&slug) {
        return Err(AppError::BadRequest(
            "Slug kategorii może zawierać tylko małe litery, cyfry i myślniki.".to_string(),
        ));
    }
    let name = payload.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 80 {
        return Err(AppError::BadRequest(
            "Nazwa kategorii jest wymagana (maks. 80 znaków).".to_string(),
        ));
    }
    let icon_key = payload.icon_key.trim().to_ascii_lowercase();
    let icon_key = if icon_key.is_empty() {
        "grid".to_string()
    } else {
        icon_key
    };
    let description = payload
        .description
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if description.as_ref().is_some_and(|d| d.chars().count() > 2000) {
        return Err(AppError::BadRequest(
            "Opis kategorii może mieć maksymalnie 2000 znaków.".to_string(),
        ));
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let inserted = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO categories (slug, icon_key, sort_order, is_active)
         VALUES ($1, $2, $3, $4)
         RETURNING id",
    )
    .bind(&slug)
    .bind(&icon_key)
    .bind(payload.sort_order)
    .bind(payload.is_active)
    .fetch_one(&mut *tx)
    .await;

    let category_id = match inserted {
        Ok(id) => id,
        Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23505") => {
            return Err(AppError::Conflict(
                "Kategoria z tym slugiem już istnieje.".to_string(),
            ));
        }
        Err(err) => return Err(AppError::Internal(err.into())),
    };

    sqlx::query(
        "INSERT INTO category_translations (category_id, locale, name, description)
         VALUES ($1, 'pl', $2, $3)",
    )
    .bind(category_id)
    .bind(&name)
    .bind(&description)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let Json(list) = list_categories(AuthenticatedUser(user), State(state)).await?;
    Ok((StatusCode::CREATED, Json(list)))
}

/// `PUT /api/v1/admin/categories/{id}`
pub async fn update_category(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(category_id): Path<String>,
    Json(payload): Json<AdminCategoryUpsertRequest>,
) -> Result<Json<Vec<AdminCategoryRow>>, AppError> {
    require_role(&user, AccountRole::Admin)?;
    let pool = require_pg(&state)?;
    let category_id = parse_uuid(&category_id, "kategorii")?;

    let slug = payload.slug.trim().to_ascii_lowercase();
    if !is_valid_slug(&slug) {
        return Err(AppError::BadRequest(
            "Slug kategorii może zawierać tylko małe litery, cyfry i myślniki.".to_string(),
        ));
    }
    let name = payload.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 80 {
        return Err(AppError::BadRequest(
            "Nazwa kategorii jest wymagana (maks. 80 znaków).".to_string(),
        ));
    }
    let icon_key = payload.icon_key.trim().to_ascii_lowercase();
    let description = payload
        .description
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if description.as_ref().is_some_and(|d| d.chars().count() > 2000) {
        return Err(AppError::BadRequest(
            "Opis kategorii może mieć maksymalnie 2000 znaków.".to_string(),
        ));
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let updated = match sqlx::query(
        "UPDATE categories
         SET slug = $2, icon_key = $3, sort_order = $4, is_active = $5
         WHERE id = $1",
    )
    .bind(category_id)
    .bind(&slug)
    .bind(if icon_key.is_empty() {
        "grid"
    } else {
        &icon_key
    })
    .bind(payload.sort_order)
    .bind(payload.is_active)
    .execute(&mut *tx)
    .await
    {
        Ok(res) => res,
        Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23505") => {
            return Err(AppError::Conflict(
                "Kategoria z tym slugiem już istnieje.".to_string(),
            ));
        }
        Err(err) => return Err(AppError::Internal(err.into())),
    };

    if updated.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    sqlx::query(
        "INSERT INTO category_translations (category_id, locale, name, description)
         VALUES ($1, 'pl', $2, $3)
         ON CONFLICT (category_id, locale)
         DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description",
    )
    .bind(category_id)
    .bind(&name)
    .bind(&description)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    list_categories(AuthenticatedUser(user), State(state)).await
}

/// `GET /api/v1/admin/reports`
pub async fn list_reports(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<ModerationReportDto>>, AppError> {
    require_role(&user, AccountRole::Admin)?;
    let pool = require_pg(&state)?;

    #[derive(sqlx::FromRow)]
    struct Row {
        id: Uuid,
        reporter_name: String,
        reporter_email: String,
        target_type: String,
        target_id: Uuid,
        target_preview: Option<String>,
        reason: String,
        status: String,
        resolution_note: Option<String>,
        created_at: DateTime<Utc>,
        resolved_at: Option<DateTime<Utc>>,
    }

    let rows = sqlx::query_as::<_, Row>(
        "SELECT
            mr.id,
            ru.display_name AS reporter_name,
            ru.email AS reporter_email,
            mr.target_type,
            mr.target_id,
            CASE mr.target_type
                WHEN 'chat_message' THEN (SELECT LEFT(cm.body, 160) FROM chat_messages cm WHERE cm.id = mr.target_id)
                WHEN 'activity' THEN (SELECT a.title FROM activities a WHERE a.id = mr.target_id)
                WHEN 'user' THEN (SELECT u.email FROM users u WHERE u.id = mr.target_id)
                ELSE NULL
            END AS target_preview,
            mr.reason,
            mr.status,
            mr.resolution_note,
            mr.created_at,
            mr.resolved_at
         FROM moderation_reports mr
         INNER JOIN users ru ON ru.id = mr.reporter_user_id
         ORDER BY CASE WHEN mr.status = 'open' THEN 0 ELSE 1 END, mr.created_at DESC
         LIMIT 200",
    )
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(
        rows.into_iter()
            .map(|r| ModerationReportDto {
                id: r.id.to_string(),
                reporter_name: r.reporter_name,
                reporter_email: r.reporter_email,
                target_type: r.target_type,
                target_id: r.target_id.to_string(),
                target_preview: r.target_preview,
                reason: r.reason,
                status: r.status,
                resolution_note: r.resolution_note,
                created_at: r.created_at.to_rfc3339(),
                resolved_at: r.resolved_at.map(|ts| ts.to_rfc3339()),
            })
            .collect(),
    ))
}

/// `PUT /api/v1/admin/reports/{id}`
pub async fn resolve_report(
    AuthenticatedUser(admin): AuthenticatedUser,
    State(state): State<AppState>,
    Path(report_id): Path<String>,
    Json(payload): Json<ResolveModerationReportRequest>,
) -> Result<StatusCode, AppError> {
    require_role(&admin, AccountRole::Admin)?;
    let pool = require_pg(&state)?;
    let admin_id = parse_uuid(&admin.id, "administratora")?;
    let report_id = parse_uuid(&report_id, "zgłoszenia")?;

    let status = payload.status.trim().to_ascii_lowercase();
    if !matches!(status.as_str(), "open" | "resolved" | "dismissed") {
        return Err(AppError::BadRequest(
            "Nieprawidłowy status zgłoszenia.".to_string(),
        ));
    }
    let note = payload
        .resolution_note
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if note.as_ref().is_some_and(|n| n.chars().count() > 2000) {
        return Err(AppError::BadRequest(
            "Notatka moderacyjna może mieć maksymalnie 2000 znaków.".to_string(),
        ));
    }

    let updated = sqlx::query(
        "UPDATE moderation_reports
         SET status = $2,
             resolution_note = $3,
             resolved_by = CASE WHEN $2 = 'open' THEN NULL ELSE $4 END,
             resolved_at = CASE WHEN $2 = 'open' THEN NULL ELSE NOW() END
         WHERE id = $1",
    )
    .bind(report_id)
    .bind(&status)
    .bind(&note)
    .bind(admin_id)
    .execute(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if updated.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    Ok(StatusCode::NO_CONTENT)
}
