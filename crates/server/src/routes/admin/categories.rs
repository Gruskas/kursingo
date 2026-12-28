//! Admin category management with bilingual (PL + EN) translations, safe atomic deletion
//! (blocking or reassigning linked activities), audit logging, and catalog cache invalidation.

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use kursingo_shared::{
    admin::{AdminCategoryRow, AdminCategoryUpsertRequest, AdminDeleteCategoryRequest},
    marketplace::is_valid_slug,
};
use serde_json::json;
use uuid::Uuid;

use crate::{
    auth::extractors::AdminUser,
    error::AppError,
    routes::admin::common::{
        AuditContext, invalidate_catalog_cache, parse_uuid, record_audit, require_pg,
        validate_reason, verify_admin_step_up_password,
    },
    state::AppState,
};

async fn fetch_categories(pool: &sqlx::PgPool) -> Result<Vec<AdminCategoryRow>, AppError> {
    #[derive(sqlx::FromRow)]
    struct Row {
        id: Uuid,
        slug: String,
        icon_key: String,
        sort_order: i16,
        is_active: bool,
        name: String,
        description: Option<String>,
        name_en: Option<String>,
        description_en: Option<String>,
        activity_count: i64,
    }

    let rows = sqlx::query_as::<_, Row>(
        "SELECT
            c.id,
            c.slug,
            c.icon_key,
            c.sort_order,
            c.is_active,
            COALESCE(t_pl.name, c.slug) AS name,
            t_pl.description,
            t_en.name AS name_en,
            t_en.description AS description_en,
            (SELECT COUNT(*)::BIGINT FROM activities a WHERE a.category_id = c.id) AS activity_count
         FROM categories c
         LEFT JOIN category_translations t_pl ON t_pl.category_id = c.id AND t_pl.locale = 'pl'
         LEFT JOIN category_translations t_en ON t_en.category_id = c.id AND t_en.locale = 'en'
         ORDER BY c.sort_order ASC, c.slug ASC",
    )
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(rows
        .into_iter()
        .map(|row| AdminCategoryRow {
            id: row.id.to_string(),
            slug: row.slug,
            icon_key: row.icon_key,
            sort_order: row.sort_order,
            is_active: row.is_active,
            name: row.name,
            description: row.description,
            name_en: row.name_en,
            description_en: row.description_en,
            activity_count: row.activity_count,
        })
        .collect())
}

struct NormalizedCategoryInput {
    slug: String,
    icon_key: String,
    sort_order: i16,
    is_active: bool,
    name_pl: String,
    description_pl: Option<String>,
    name_en: Option<String>,
    description_en: Option<String>,
}

fn normalize_category_input(
    payload: AdminCategoryUpsertRequest,
) -> Result<NormalizedCategoryInput, AppError> {
    let slug = payload.slug.trim().to_ascii_lowercase();
    if !is_valid_slug(&slug) {
        return Err(AppError::BadRequest(
            "Slug kategorii może zawierać tylko małe litery, cyfry i myślniki.".to_string(),
        ));
    }
    let name_pl = payload.name.trim().to_string();
    if name_pl.is_empty() || name_pl.chars().count() > 80 {
        return Err(AppError::BadRequest(
            "Nazwa kategorii (PL) jest wymagana (maks. 80 znaków).".to_string(),
        ));
    }
    let icon_key = payload.icon_key.trim().to_ascii_lowercase();
    let icon_key = if icon_key.is_empty() {
        "grid".to_string()
    } else if icon_key.chars().count() > 40 {
        return Err(AppError::BadRequest(
            "Klucz ikony może mieć maksymalnie 40 znaków.".to_string(),
        ));
    } else {
        icon_key
    };
    let description_pl = payload
        .description
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if description_pl
        .as_ref()
        .is_some_and(|d| d.chars().count() > 2000)
    {
        return Err(AppError::BadRequest(
            "Opis kategorii (PL) może mieć maksymalnie 2000 znaków.".to_string(),
        ));
    }
    let name_en = payload
        .name_en
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if name_en.as_ref().is_some_and(|n| n.chars().count() > 80) {
        return Err(AppError::BadRequest(
            "Nazwa kategorii (EN) może mieć maksymalnie 80 znaków.".to_string(),
        ));
    }
    let description_en = payload
        .description_en
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if description_en
        .as_ref()
        .is_some_and(|d| d.chars().count() > 2000)
    {
        return Err(AppError::BadRequest(
            "Opis kategorii (EN) może mieć maksymalnie 2000 znaków.".to_string(),
        ));
    }

    Ok(NormalizedCategoryInput {
        slug,
        icon_key,
        sort_order: payload.sort_order,
        is_active: payload.is_active,
        name_pl,
        description_pl,
        name_en,
        description_en,
    })
}

/// `GET /api/v1/admin/categories`
pub async fn list_categories(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<AdminCategoryRow>>, AppError> {
    let pool = require_pg(&state)?;
    Ok(Json(fetch_categories(pool).await?))
}

/// `POST /api/v1/admin/categories`
pub async fn create_category(
    ctx: AuditContext,
    State(state): State<AppState>,
    Json(payload): Json<AdminCategoryUpsertRequest>,
) -> Result<(StatusCode, Json<Vec<AdminCategoryRow>>), AppError> {
    let pool = require_pg(&state)?;
    let input = normalize_category_input(payload)?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let inserted = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO categories (slug, icon_key, sort_order, is_active)
         VALUES ($1, $2, $3, $4)
         RETURNING id",
    )
    .bind(&input.slug)
    .bind(&input.icon_key)
    .bind(input.sort_order)
    .bind(input.is_active)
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
    .bind(&input.name_pl)
    .bind(&input.description_pl)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if let Some(ref name_en) = input.name_en {
        sqlx::query(
            "INSERT INTO category_translations (category_id, locale, name, description)
             VALUES ($1, 'en', $2, $3)",
        )
        .bind(category_id)
        .bind(name_en)
        .bind(&input.description_en)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    record_audit(
        &mut tx,
        &ctx,
        "admin.category.create",
        "category",
        Some(category_id),
        None,
        None,
        Some(json!({
            "slug": input.slug,
            "name_pl": input.name_pl,
            "name_en": input.name_en,
            "is_active": input.is_active,
            "sort_order": input.sort_order,
        })),
    )
    .await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    invalidate_catalog_cache(&state).await;
    Ok((StatusCode::CREATED, Json(fetch_categories(pool).await?)))
}

/// `PUT /api/v1/admin/categories/{id}`
pub async fn update_category(
    ctx: AuditContext,
    State(state): State<AppState>,
    Path(category_id): Path<String>,
    Json(payload): Json<AdminCategoryUpsertRequest>,
) -> Result<Json<Vec<AdminCategoryRow>>, AppError> {
    let pool = require_pg(&state)?;
    let category_id = parse_uuid(&category_id, "kategorii")?;
    let input = normalize_category_input(payload)?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    #[derive(sqlx::FromRow)]
    struct PrevCat {
        slug: String,
        is_active: bool,
        sort_order: i16,
    }

    let prev = sqlx::query_as::<_, PrevCat>(
        "SELECT slug, is_active, sort_order FROM categories WHERE id = $1 FOR UPDATE",
    )
    .bind(category_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    match sqlx::query(
        "UPDATE categories
         SET slug = $2, icon_key = $3, sort_order = $4, is_active = $5
         WHERE id = $1",
    )
    .bind(category_id)
    .bind(&input.slug)
    .bind(&input.icon_key)
    .bind(input.sort_order)
    .bind(input.is_active)
    .execute(&mut *tx)
    .await
    {
        Ok(_) => {}
        Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23505") => {
            return Err(AppError::Conflict(
                "Kategoria z tym slugiem już istnieje.".to_string(),
            ));
        }
        Err(err) => return Err(AppError::Internal(err.into())),
    }

    sqlx::query(
        "INSERT INTO category_translations (category_id, locale, name, description)
         VALUES ($1, 'pl', $2, $3)
         ON CONFLICT (category_id, locale)
         DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description",
    )
    .bind(category_id)
    .bind(&input.name_pl)
    .bind(&input.description_pl)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if let Some(ref name_en) = input.name_en {
        sqlx::query(
            "INSERT INTO category_translations (category_id, locale, name, description)
             VALUES ($1, 'en', $2, $3)
             ON CONFLICT (category_id, locale)
             DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description",
        )
        .bind(category_id)
        .bind(name_en)
        .bind(&input.description_en)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    } else {
        sqlx::query("DELETE FROM category_translations WHERE category_id = $1 AND locale = 'en'")
            .bind(category_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    }

    record_audit(
        &mut tx,
        &ctx,
        "admin.category.update",
        "category",
        Some(category_id),
        None,
        Some(json!({
            "slug": prev.slug,
            "is_active": prev.is_active,
            "sort_order": prev.sort_order,
        })),
        Some(json!({
            "slug": input.slug,
            "name_pl": input.name_pl,
            "name_en": input.name_en,
            "is_active": input.is_active,
            "sort_order": input.sort_order,
        })),
    )
    .await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    invalidate_catalog_cache(&state).await;
    Ok(Json(fetch_categories(pool).await?))
}

/// `DELETE /api/v1/admin/categories/{id}` — blocks deletion if linked activities exist unless a
/// valid `reassign_to_category_id` is supplied, in which case reassignment + deletion is atomic.
pub async fn delete_category(
    ctx: AuditContext,
    State(state): State<AppState>,
    Path(category_id): Path<String>,
    Json(payload): Json<AdminDeleteCategoryRequest>,
) -> Result<Json<Vec<AdminCategoryRow>>, AppError> {
    let pool = require_pg(&state)?;
    let category_id = parse_uuid(&category_id, "kategorii")?;
    let reason = validate_reason(&payload.reason)?;
    verify_admin_step_up_password(pool, &state, ctx.actor_id, &payload.current_password).await?;
    let reassign_to = match payload
        .reassign_to_category_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw) => Some(parse_uuid(raw, "docelowej kategorii")?),
        None => None,
    };

    if reassign_to == Some(category_id) {
        return Err(AppError::BadRequest(
            "Docelowa kategoria przeniesienia musi być inna niż usuwana.".to_string(),
        ));
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let prev_slug: Option<String> =
        sqlx::query_scalar("SELECT slug FROM categories WHERE id = $1 FOR UPDATE")
            .bind(category_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    let Some(prev_slug) = prev_slug else {
        return Err(AppError::NotFound);
    };

    let activities_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*)::BIGINT FROM activities WHERE category_id = $1")
            .bind(category_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    let mut reassigned_count: u64 = 0;
    if activities_count > 0 {
        let Some(target_cat) = reassign_to else {
            return Err(AppError::Conflict(format!(
                "Kategoria posiada przypisane zajęcia ({activities_count}). Wskaż kategorię docelową do przeniesienia ofert."
            )));
        };

        let target_exists: bool =
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM categories WHERE id = $1)")
                .bind(target_cat)
                .fetch_one(&mut *tx)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;

        if !target_exists {
            return Err(AppError::BadRequest(
                "Wybrana docelowa kategoria nie istnieje.".to_string(),
            ));
        }

        let updated = sqlx::query("UPDATE activities SET category_id = $2 WHERE category_id = $1")
            .bind(category_id)
            .bind(target_cat)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
        reassigned_count = updated.rows_affected();
    }

    sqlx::query("DELETE FROM categories WHERE id = $1")
        .bind(category_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    record_audit(
        &mut tx,
        &ctx,
        "admin.category.delete",
        "category",
        Some(category_id),
        Some(&reason),
        Some(json!({ "slug": prev_slug, "activities_count": activities_count })),
        Some(json!({
            "deleted": true,
            "reassigned_to": reassign_to,
            "reassigned_activities": reassigned_count,
        })),
    )
    .await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    invalidate_catalog_cache(&state).await;
    Ok(Json(fetch_categories(pool).await?))
}
