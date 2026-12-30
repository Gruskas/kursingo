//! Commerce APIs: activity pass offers, user passes & ledger, promo codes & gift vouchers,
//! authoritative checkout pricing quotes, and full order/invoice details.

use std::collections::{BTreeMap, HashMap, HashSet};

use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Datelike, Utc};
use kursingo_shared::{
    booking::{OrderSummary, PaymentMethod, PaymentStatus},
    commerce::{
        CheckoutQuoteLineDto, CheckoutQuoteRequest, CheckoutQuoteResponse, InvoiceDetailsDto,
        OrderDetailResponse, OrderLineItemDto, PassKindDto, PassLedgerEntryDto, PassOfferDto,
        PassOfferListResponse, PassOfferUpsertRequest, PromoCodeDto, PromoCodeKindDto,
        PromoCodeListResponse, PromoCodeUpsertRequest, UserPassDto, UserPassListResponse,
        UserPassStatusDto, normalize_promo_code,
    },
};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    auth::extractors::AuthenticatedUser,
    error::AppError,
    routes::org_team::{require_db, resolve_organizer_access},
    state::AppState,
};

const MAX_PASS_OFFERS_PER_ORGANIZER: i64 = 100;
const MAX_PROMO_CODES_PER_ORGANIZER: i64 = 200;

fn parse_uuid(raw: &str, label: &str) -> Result<Uuid, AppError> {
    Uuid::parse_str(raw.trim())
        .map_err(|_| AppError::BadRequest(format!("Nieprawidłowy identyfikator {label}.")))
}

fn trim_opt(raw: Option<String>) -> Option<String> {
    raw.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn parse_opt_timestamp(raw: Option<&str>, label: &str) -> Result<Option<DateTime<Utc>>, AppError> {
    let Some(trimmed) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return Ok(Some(dt.with_timezone(&Utc)));
    }
    if let Ok(date) = chrono::NaiveDate::parse_from_str(trimmed, "%Y-%m-%d") {
        let dt = date
            .and_hms_opt(23, 59, 59)
            .expect("valid time")
            .and_utc();
        return Ok(Some(dt));
    }
    Err(AppError::BadRequest(format!(
        "Nieprawidłowy format daty dla pola {label}."
    )))
}

// ---------------------------------------------------------------------------
// 1. Pass Offers (Organizer CRUD + Public Loading)
// ---------------------------------------------------------------------------

#[derive(sqlx::FromRow)]
pub(crate) struct PassOfferRow {
    pub id: Uuid,
    pub organizer_id: Uuid,
    pub organizer_slug: String,
    pub organizer_name: String,
    pub activity_id: Option<Uuid>,
    pub activity_slug: Option<String>,
    pub activity_title: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub pass_kind: String,
    pub total_credits: Option<i32>,
    pub validity_days: i32,
    pub price_minor: i64,
    pub currency: String,
    pub is_active: bool,
    pub sold_count: i64,
    pub created_at: DateTime<Utc>,
}

pub(crate) fn map_pass_offer_row(row: PassOfferRow) -> PassOfferDto {
    PassOfferDto {
        id: row.id.to_string(),
        organizer_id: row.organizer_id.to_string(),
        organizer_slug: row.organizer_slug,
        organizer_name: row.organizer_name,
        activity_id: row.activity_id.map(|id| id.to_string()),
        activity_slug: row.activity_slug,
        activity_title: row.activity_title,
        name: row.name,
        description: row.description,
        pass_kind: PassKindDto::parse(&row.pass_kind).unwrap_or(PassKindDto::Pack),
        total_credits: row.total_credits,
        validity_days: row.validity_days,
        price_minor: row.price_minor,
        currency: row.currency.trim().to_string(),
        is_active: row.is_active,
        sold_count: row.sold_count,
        created_at: row.created_at.to_rfc3339(),
    }
}

pub(crate) async fn load_public_pass_offers_for_activity(
    pool: &PgPool,
    organizer_id: Uuid,
    activity_id: Uuid,
) -> Result<Vec<PassOfferDto>, AppError> {
    let rows = sqlx::query_as::<_, PassOfferRow>(
        "SELECT
            po.id,
            po.organizer_id,
            op.slug AS organizer_slug,
            op.display_name AS organizer_name,
            po.activity_id,
            a.slug AS activity_slug,
            a.title AS activity_title,
            po.name,
            po.description,
            po.pass_kind,
            po.total_credits,
            po.validity_days,
            po.price_minor,
            po.currency,
            po.is_active,
            0::BIGINT AS sold_count,
            po.created_at
         FROM pass_offers po
         INNER JOIN organizer_profiles op ON op.id = po.organizer_id
         LEFT JOIN activities a ON a.id = po.activity_id
         WHERE po.organizer_id = $1
           AND po.is_active = TRUE
           AND (po.activity_id IS NULL OR po.activity_id = $2)
         ORDER BY (po.activity_id IS NOT NULL) DESC, po.price_minor ASC, po.created_at ASC
         LIMIT 20",
    )
    .bind(organizer_id)
    .bind(activity_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(rows.into_iter().map(map_pass_offer_row).collect())
}

pub(crate) async fn load_public_pass_offers_for_organizer(
    pool: &PgPool,
    organizer_id: Uuid,
) -> Result<Vec<PassOfferDto>, AppError> {
    let rows = sqlx::query_as::<_, PassOfferRow>(
        "SELECT
            po.id,
            po.organizer_id,
            op.slug AS organizer_slug,
            op.display_name AS organizer_name,
            po.activity_id,
            a.slug AS activity_slug,
            a.title AS activity_title,
            po.name,
            po.description,
            po.pass_kind,
            po.total_credits,
            po.validity_days,
            po.price_minor,
            po.currency,
            po.is_active,
            0::BIGINT AS sold_count,
            po.created_at
         FROM pass_offers po
         INNER JOIN organizer_profiles op ON op.id = po.organizer_id
         LEFT JOIN activities a ON a.id = po.activity_id
         WHERE po.organizer_id = $1
           AND po.is_active = TRUE
           AND (po.activity_id IS NULL OR a.status = 'published')
         ORDER BY (po.activity_id IS NULL) DESC, po.price_minor ASC, po.created_at ASC
         LIMIT 30",
    )
    .bind(organizer_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(rows.into_iter().map(map_pass_offer_row).collect())
}

async fn load_organizer_pass_offers(
    pool: &PgPool,
    organizer_id: Uuid,
) -> Result<Vec<PassOfferDto>, AppError> {
    let rows = sqlx::query_as::<_, PassOfferRow>(
        "SELECT
            po.id,
            po.organizer_id,
            op.slug AS organizer_slug,
            op.display_name AS organizer_name,
            po.activity_id,
            a.slug AS activity_slug,
            a.title AS activity_title,
            po.name,
            po.description,
            po.pass_kind,
            po.total_credits,
            po.validity_days,
            po.price_minor,
            po.currency,
            po.is_active,
            (
                SELECT COUNT(*)::BIGINT
                FROM user_passes up
                WHERE up.pass_offer_id = po.id
            ) AS sold_count,
            po.created_at
         FROM pass_offers po
         INNER JOIN organizer_profiles op ON op.id = po.organizer_id
         LEFT JOIN activities a ON a.id = po.activity_id
         WHERE po.organizer_id = $1
         ORDER BY po.is_active DESC, po.created_at DESC
         LIMIT 100",
    )
    .bind(organizer_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(rows.into_iter().map(map_pass_offer_row).collect())
}

/// `GET /api/v1/organizer/passes`
pub async fn list_organizer_passes(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<PassOfferListResponse>, AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;
    let items = load_organizer_pass_offers(pool, access.profile.id).await?;
    Ok(Json(PassOfferListResponse { items }))
}

/// `POST /api/v1/organizer/passes`
pub async fn create_pass_offer(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<PassOfferUpsertRequest>,
) -> Result<(StatusCode, Json<PassOfferListResponse>), AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;
    access.require_not_suspended()?;
    access.require_manage_catalog()?;
    payload
        .validate()
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    let activity_id = match trim_opt(payload.activity_id) {
        Some(raw) => {
            let aid = parse_uuid(&raw, "zajęć")?;
            let owned: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM activities WHERE id = $1 AND organizer_id = $2)",
            )
            .bind(aid)
            .bind(access.profile.id)
            .fetch_one(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
            if !owned {
                return Err(AppError::NotFound);
            }
            Some(aid)
        }
        None => None,
    };

    let count: i64 =
        sqlx::query_scalar("SELECT COUNT(*)::BIGINT FROM pass_offers WHERE organizer_id = $1")
            .bind(access.profile.id)
            .fetch_one(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    if count >= MAX_PASS_OFFERS_PER_ORGANIZER {
        return Err(AppError::Conflict(format!(
            "Osiągnięto limit {MAX_PASS_OFFERS_PER_ORGANIZER} ofert karnetów."
        )));
    }

    let total_credits = match payload.pass_kind {
        PassKindDto::Pack => payload.total_credits,
        PassKindDto::Unlimited => None,
    };

    sqlx::query(
        "INSERT INTO pass_offers
            (organizer_id, activity_id, name, description, pass_kind, total_credits, validity_days, price_minor, currency, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
    )
    .bind(access.profile.id)
    .bind(activity_id)
    .bind(payload.name.trim())
    .bind(trim_opt(payload.description))
    .bind(payload.pass_kind.as_str())
    .bind(total_credits)
    .bind(payload.validity_days)
    .bind(payload.price_minor)
    .bind(access.profile.default_currency.trim())
    .bind(payload.is_active)
    .execute(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let items = load_organizer_pass_offers(pool, access.profile.id).await?;
    Ok((StatusCode::CREATED, Json(PassOfferListResponse { items })))
}

/// `PUT /api/v1/organizer/passes/{id}`
pub async fn update_pass_offer(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(pass_offer_id): Path<String>,
    Json(payload): Json<PassOfferUpsertRequest>,
) -> Result<Json<PassOfferListResponse>, AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;
    access.require_not_suspended()?;
    access.require_manage_catalog()?;
    payload
        .validate()
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    let pass_offer_id = parse_uuid(&pass_offer_id, "karnetu")?;
    let activity_id = match trim_opt(payload.activity_id) {
        Some(raw) => {
            let aid = parse_uuid(&raw, "zajęć")?;
            let owned: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM activities WHERE id = $1 AND organizer_id = $2)",
            )
            .bind(aid)
            .bind(access.profile.id)
            .fetch_one(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
            if !owned {
                return Err(AppError::NotFound);
            }
            Some(aid)
        }
        None => None,
    };

    let total_credits = match payload.pass_kind {
        PassKindDto::Pack => payload.total_credits,
        PassKindDto::Unlimited => None,
    };

    let res = sqlx::query(
        "UPDATE pass_offers
         SET activity_id = $3,
             name = $4,
             description = $5,
             pass_kind = $6,
             total_credits = $7,
             validity_days = $8,
             price_minor = $9,
             is_active = $10
         WHERE id = $1 AND organizer_id = $2",
    )
    .bind(pass_offer_id)
    .bind(access.profile.id)
    .bind(activity_id)
    .bind(payload.name.trim())
    .bind(trim_opt(payload.description))
    .bind(payload.pass_kind.as_str())
    .bind(total_credits)
    .bind(payload.validity_days)
    .bind(payload.price_minor)
    .bind(payload.is_active)
    .execute(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    let items = load_organizer_pass_offers(pool, access.profile.id).await?;
    Ok(Json(PassOfferListResponse { items }))
}

/// `DELETE /api/v1/organizer/passes/{id}` — deletes if never sold, otherwise deactivates safely.
pub async fn delete_pass_offer(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(pass_offer_id): Path<String>,
) -> Result<Json<PassOfferListResponse>, AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;
    access.require_not_suspended()?;
    access.require_manage_catalog()?;

    let pass_offer_id = parse_uuid(&pass_offer_id, "karnetu")?;
    let sold_count: Option<i64> = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*)::BIGINT FROM user_passes WHERE pass_offer_id = po.id)
         FROM pass_offers po
         WHERE po.id = $1 AND po.organizer_id = $2",
    )
    .bind(pass_offer_id)
    .bind(access.profile.id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let Some(sold_count) = sold_count else {
        return Err(AppError::NotFound);
    };

    if sold_count > 0 {
        sqlx::query("UPDATE pass_offers SET is_active = FALSE WHERE id = $1 AND organizer_id = $2")
            .bind(pass_offer_id)
            .bind(access.profile.id)
            .execute(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    } else {
        sqlx::query("DELETE FROM pass_offers WHERE id = $1 AND organizer_id = $2")
            .bind(pass_offer_id)
            .bind(access.profile.id)
            .execute(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    }

    let items = load_organizer_pass_offers(pool, access.profile.id).await?;
    Ok(Json(PassOfferListResponse { items }))
}

// ---------------------------------------------------------------------------
// 2. Customer Purchased Passes (`GET /api/v1/passes`)
// ---------------------------------------------------------------------------

#[derive(sqlx::FromRow)]
struct UserPassRow {
    id: Uuid,
    pass_offer_id: Uuid,
    organizer_id: Uuid,
    organizer_slug: String,
    organizer_name: String,
    activity_id: Option<Uuid>,
    activity_slug: Option<String>,
    activity_title: Option<String>,
    participant_id: Option<Uuid>,
    participant_name: Option<String>,
    order_id: Option<Uuid>,
    name: String,
    pass_kind: String,
    total_credits: Option<i32>,
    remaining_credits: Option<i32>,
    starts_at: DateTime<Utc>,
    expires_at: DateTime<Utc>,
    price_minor: i64,
    currency: String,
    status: String,
    created_at: DateTime<Utc>,
}

#[derive(sqlx::FromRow)]
struct LedgerRow {
    id: Uuid,
    user_pass_id: Uuid,
    booking_id: Option<Uuid>,
    delta: i32,
    reason: String,
    note: Option<String>,
    created_at: DateTime<Utc>,
}

pub(crate) async fn load_user_passes_by_ids(
    pool: &PgPool,
    user_id: Uuid,
    only_ids: Option<&[Uuid]>,
) -> Result<Vec<UserPassDto>, AppError> {
    // Normalize naturally expired passes first.
    let _ = sqlx::query(
        "UPDATE user_passes
         SET status = 'expired'
         WHERE user_id = $1 AND status = 'active' AND expires_at <= NOW()",
    )
    .bind(user_id)
    .execute(pool)
    .await;

    let rows = if let Some(ids) = only_ids {
        sqlx::query_as::<_, UserPassRow>(
            "SELECT
                up.id,
                up.pass_offer_id,
                up.organizer_id,
                op.slug AS organizer_slug,
                op.display_name AS organizer_name,
                up.activity_id,
                a.slug AS activity_slug,
                a.title AS activity_title,
                up.participant_id,
                CASE
                    WHEN p.id IS NOT NULL THEN TRIM(CONCAT_WS(' ', p.first_name, p.last_name))
                    ELSE NULL
                END AS participant_name,
                up.order_id,
                up.name,
                up.pass_kind,
                up.total_credits,
                up.remaining_credits,
                up.starts_at,
                up.expires_at,
                up.price_minor,
                up.currency,
                up.status,
                up.created_at
             FROM user_passes up
             INNER JOIN organizer_profiles op ON op.id = up.organizer_id
             LEFT JOIN activities a ON a.id = up.activity_id
             LEFT JOIN participants p ON p.id = up.participant_id
             WHERE up.user_id = $1 AND up.id = ANY($2)
             ORDER BY up.created_at DESC",
        )
        .bind(user_id)
        .bind(ids)
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
    } else {
        sqlx::query_as::<_, UserPassRow>(
            "SELECT
                up.id,
                up.pass_offer_id,
                up.organizer_id,
                op.slug AS organizer_slug,
                op.display_name AS organizer_name,
                up.activity_id,
                a.slug AS activity_slug,
                a.title AS activity_title,
                up.participant_id,
                CASE
                    WHEN p.id IS NOT NULL THEN TRIM(CONCAT_WS(' ', p.first_name, p.last_name))
                    ELSE NULL
                END AS participant_name,
                up.order_id,
                up.name,
                up.pass_kind,
                up.total_credits,
                up.remaining_credits,
                up.starts_at,
                up.expires_at,
                up.price_minor,
                up.currency,
                up.status,
                up.created_at
             FROM user_passes up
             INNER JOIN organizer_profiles op ON op.id = up.organizer_id
             LEFT JOIN activities a ON a.id = up.activity_id
             LEFT JOIN participants p ON p.id = up.participant_id
             WHERE up.user_id = $1
             ORDER BY
                 CASE up.status WHEN 'active' THEN 0 WHEN 'exhausted' THEN 1 ELSE 2 END ASC,
                 up.expires_at DESC
             LIMIT 100",
        )
        .bind(user_id)
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
    };

    let pass_ids: Vec<Uuid> = rows.iter().map(|r| r.id).collect();
    let mut ledger_by_pass: HashMap<Uuid, Vec<PassLedgerEntryDto>> = HashMap::new();
    if !pass_ids.is_empty() {
        let ledger_rows = sqlx::query_as::<_, LedgerRow>(
            "SELECT id, user_pass_id, booking_id, delta, reason, note, created_at
             FROM pass_ledger
             WHERE user_pass_id = ANY($1)
             ORDER BY created_at DESC",
        )
        .bind(&pass_ids)
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        for entry in ledger_rows {
            ledger_by_pass
                .entry(entry.user_pass_id)
                .or_default()
                .push(PassLedgerEntryDto {
                    id: entry.id.to_string(),
                    booking_id: entry.booking_id.map(|id| id.to_string()),
                    delta: entry.delta,
                    reason: entry.reason,
                    note: entry.note,
                    created_at: entry.created_at.to_rfc3339(),
                });
        }
    }

    let now = Utc::now();
    Ok(rows
        .into_iter()
        .map(|row| {
            let pass_kind = PassKindDto::parse(&row.pass_kind).unwrap_or(PassKindDto::Pack);
            let mut status =
                UserPassStatusDto::parse(&row.status).unwrap_or(UserPassStatusDto::Active);
            if status == UserPassStatusDto::Active && row.expires_at <= now {
                status = UserPassStatusDto::Expired;
            }
            let usable_now = status == UserPassStatusDto::Active
                && row.expires_at > now
                && (pass_kind == PassKindDto::Unlimited || row.remaining_credits.unwrap_or(0) > 0);
            UserPassDto {
                id: row.id.to_string(),
                pass_offer_id: row.pass_offer_id.to_string(),
                organizer_id: row.organizer_id.to_string(),
                organizer_slug: row.organizer_slug,
                organizer_name: row.organizer_name,
                activity_id: row.activity_id.map(|id| id.to_string()),
                activity_slug: row.activity_slug,
                activity_title: row.activity_title,
                participant_id: row.participant_id.map(|id| id.to_string()),
                participant_name: row.participant_name,
                order_id: row.order_id.map(|id| id.to_string()),
                name: row.name,
                pass_kind,
                total_credits: row.total_credits,
                remaining_credits: row.remaining_credits,
                starts_at: row.starts_at.to_rfc3339(),
                expires_at: row.expires_at.to_rfc3339(),
                price_minor: row.price_minor,
                currency: row.currency.trim().to_string(),
                status,
                usable_now,
                ledger: ledger_by_pass.remove(&row.id).unwrap_or_default(),
                created_at: row.created_at.to_rfc3339(),
            }
        })
        .collect())
}

/// `GET /api/v1/passes` — lists passes owned by the logged-in user.
pub async fn list_user_passes(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<UserPassListResponse>, AppError> {
    let pool = require_db(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let items = load_user_passes_by_ids(pool, user_id, None).await?;
    Ok(Json(UserPassListResponse { items }))
}

// ---------------------------------------------------------------------------
// 3. Promo Codes & Gift Vouchers (Organizer CRUD)
// ---------------------------------------------------------------------------

#[derive(sqlx::FromRow)]
struct PromoRow {
    id: Uuid,
    organizer_id: Option<Uuid>,
    activity_id: Option<Uuid>,
    activity_title: Option<String>,
    code: String,
    kind: String,
    discount_percent: Option<i16>,
    discount_minor: Option<i64>,
    initial_balance_minor: Option<i64>,
    remaining_balance_minor: Option<i64>,
    currency: String,
    min_order_minor: i64,
    max_uses: Option<i32>,
    used_count: i32,
    valid_from: Option<DateTime<Utc>>,
    valid_until: Option<DateTime<Utc>>,
    is_active: bool,
    note: Option<String>,
    created_at: DateTime<Utc>,
}

fn map_promo_row(row: PromoRow) -> PromoCodeDto {
    PromoCodeDto {
        id: row.id.to_string(),
        organizer_id: row.organizer_id.map(|id| id.to_string()),
        activity_id: row.activity_id.map(|id| id.to_string()),
        activity_title: row.activity_title,
        code: row.code,
        kind: PromoCodeKindDto::parse(&row.kind).unwrap_or(PromoCodeKindDto::PromoPercent),
        discount_percent: row.discount_percent,
        discount_minor: row.discount_minor,
        initial_balance_minor: row.initial_balance_minor,
        remaining_balance_minor: row.remaining_balance_minor,
        currency: row.currency.trim().to_string(),
        min_order_minor: row.min_order_minor,
        max_uses: row.max_uses,
        used_count: row.used_count,
        valid_from: row.valid_from.map(|ts| ts.to_rfc3339()),
        valid_until: row.valid_until.map(|ts| ts.to_rfc3339()),
        is_active: row.is_active,
        note: row.note,
        created_at: row.created_at.to_rfc3339(),
    }
}

async fn load_organizer_promos(
    pool: &PgPool,
    organizer_id: Uuid,
) -> Result<Vec<PromoCodeDto>, AppError> {
    let rows = sqlx::query_as::<_, PromoRow>(
        "SELECT
            pc.id,
            pc.organizer_id,
            pc.activity_id,
            a.title AS activity_title,
            pc.code,
            pc.kind,
            pc.discount_percent,
            pc.discount_minor,
            pc.initial_balance_minor,
            pc.remaining_balance_minor,
            pc.currency,
            pc.min_order_minor,
            pc.max_uses,
            pc.used_count,
            pc.valid_from,
            pc.valid_until,
            pc.is_active,
            pc.note,
            pc.created_at
         FROM promo_codes pc
         LEFT JOIN activities a ON a.id = pc.activity_id
         WHERE pc.organizer_id = $1
         ORDER BY pc.is_active DESC, pc.created_at DESC
         LIMIT 200",
    )
    .bind(organizer_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(rows.into_iter().map(map_promo_row).collect())
}

/// `GET /api/v1/organizer/promos`
pub async fn list_organizer_promos(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<PromoCodeListResponse>, AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;
    let items = load_organizer_promos(pool, access.profile.id).await?;
    Ok(Json(PromoCodeListResponse { items }))
}

/// `POST /api/v1/organizer/promos`
pub async fn create_promo_code(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<PromoCodeUpsertRequest>,
) -> Result<(StatusCode, Json<PromoCodeListResponse>), AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;
    access.require_not_suspended()?;
    access.require_manage_catalog()?;

    let code = payload
        .validate()
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    let valid_from = parse_opt_timestamp(payload.valid_from.as_deref(), "valid_from")?;
    let valid_until = parse_opt_timestamp(payload.valid_until.as_deref(), "valid_until")?;
    if let (Some(from), Some(until)) = (valid_from, valid_until)
        && until < from
    {
        return Err(AppError::BadRequest(
            "Data końcowa ważności kodu nie może być wcześniejsza niż początkowa.".to_string(),
        ));
    }

    let activity_id = match trim_opt(payload.activity_id) {
        Some(raw) => {
            let aid = parse_uuid(&raw, "zajęć")?;
            let owned: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM activities WHERE id = $1 AND organizer_id = $2)",
            )
            .bind(aid)
            .bind(access.profile.id)
            .fetch_one(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
            if !owned {
                return Err(AppError::NotFound);
            }
            Some(aid)
        }
        None => None,
    };

    let count: i64 =
        sqlx::query_scalar("SELECT COUNT(*)::BIGINT FROM promo_codes WHERE organizer_id = $1")
            .bind(access.profile.id)
            .fetch_one(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    if count >= MAX_PROMO_CODES_PER_ORGANIZER {
        return Err(AppError::Conflict(format!(
            "Osiągnięto limit {MAX_PROMO_CODES_PER_ORGANIZER} kodów rabatowych i voucherów."
        )));
    }

    let (discount_percent, discount_minor, initial_balance_minor, remaining_balance_minor) =
        match payload.kind {
            PromoCodeKindDto::PromoPercent => (payload.discount_percent, None, None, None),
            PromoCodeKindDto::PromoFixed => (None, payload.discount_minor, None, None),
            PromoCodeKindDto::GiftVoucher => (
                None,
                None,
                payload.initial_balance_minor,
                payload.initial_balance_minor,
            ),
        };

    let res = sqlx::query(
        "INSERT INTO promo_codes
            (organizer_id, activity_id, code, kind, discount_percent, discount_minor,
             initial_balance_minor, remaining_balance_minor, currency, min_order_minor,
             max_uses, valid_from, valid_until, is_active, note, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)",
    )
    .bind(access.profile.id)
    .bind(activity_id)
    .bind(&code)
    .bind(payload.kind.as_str())
    .bind(discount_percent)
    .bind(discount_minor)
    .bind(initial_balance_minor)
    .bind(remaining_balance_minor)
    .bind(access.profile.default_currency.trim())
    .bind(payload.min_order_minor)
    .bind(payload.max_uses)
    .bind(valid_from)
    .bind(valid_until)
    .bind(payload.is_active)
    .bind(trim_opt(payload.note))
    .bind(user_id)
    .execute(pool)
    .await;

    if let Err(err) = res {
        return match err {
            sqlx::Error::Database(db_err) if db_err.code().as_deref() == Some("23505") => {
                Err(AppError::Conflict(
                    "Ten kod rabatowy lub voucher już istnieje — wybierz inną nazwę kodu."
                        .to_string(),
                ))
            }
            other => Err(AppError::Internal(other.into())),
        };
    }

    let items = load_organizer_promos(pool, access.profile.id).await?;
    Ok((StatusCode::CREATED, Json(PromoCodeListResponse { items })))
}

/// `PUT /api/v1/organizer/promos/{id}` — toggles status or updates limits/validity/note.
pub async fn update_promo_code(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(promo_id): Path<String>,
    Json(payload): Json<PromoCodeUpsertRequest>,
) -> Result<Json<PromoCodeListResponse>, AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;
    access.require_not_suspended()?;
    access.require_manage_catalog()?;

    let promo_id = parse_uuid(&promo_id, "kodu rabatowego")?;
    let valid_from = parse_opt_timestamp(payload.valid_from.as_deref(), "valid_from")?;
    let valid_until = parse_opt_timestamp(payload.valid_until.as_deref(), "valid_until")?;
    if let (Some(from), Some(until)) = (valid_from, valid_until)
        && until < from
    {
        return Err(AppError::BadRequest(
            "Data końcowa ważności kodu nie może być wcześniejsza niż początkowa.".to_string(),
        ));
    }
    if payload.min_order_minor < 0 || payload.min_order_minor > 10_000_000 {
        return Err(AppError::BadRequest(
            "Minimalna wartość zamówienia jest nieprawidłowa.".to_string(),
        ));
    }

    let res = sqlx::query(
        "UPDATE promo_codes
         SET min_order_minor = $3,
             max_uses = $4,
             valid_from = $5,
             valid_until = $6,
             is_active = $7,
             note = $8
         WHERE id = $1 AND organizer_id = $2",
    )
    .bind(promo_id)
    .bind(access.profile.id)
    .bind(payload.min_order_minor)
    .bind(payload.max_uses)
    .bind(valid_from)
    .bind(valid_until)
    .bind(payload.is_active)
    .bind(trim_opt(payload.note))
    .execute(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    let items = load_organizer_promos(pool, access.profile.id).await?;
    Ok(Json(PromoCodeListResponse { items }))
}

/// `DELETE /api/v1/organizer/promos/{id}` — deletes if unused, otherwise deactivates.
pub async fn delete_promo_code(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(promo_id): Path<String>,
) -> Result<Json<PromoCodeListResponse>, AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;
    access.require_not_suspended()?;
    access.require_manage_catalog()?;

    let promo_id = parse_uuid(&promo_id, "kodu rabatowego")?;
    let used_count: Option<i32> = sqlx::query_scalar(
        "SELECT used_count FROM promo_codes WHERE id = $1 AND organizer_id = $2",
    )
    .bind(promo_id)
    .bind(access.profile.id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let Some(used_count) = used_count else {
        return Err(AppError::NotFound);
    };

    if used_count > 0 {
        sqlx::query("UPDATE promo_codes SET is_active = FALSE WHERE id = $1 AND organizer_id = $2")
            .bind(promo_id)
            .bind(access.profile.id)
            .execute(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    } else {
        sqlx::query("DELETE FROM promo_codes WHERE id = $1 AND organizer_id = $2")
            .bind(promo_id)
            .bind(access.profile.id)
            .execute(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    }

    let items = load_organizer_promos(pool, access.profile.id).await?;
    Ok(Json(PromoCodeListResponse { items }))
}

// ---------------------------------------------------------------------------
// 4. Shared Series Price Helper & Authoritative Quote Endpoint
// ---------------------------------------------------------------------------

/// Computes the total price for a series enrollment given activity single-session price,
/// session count, optional explicit series price, and optional percentage discount.
pub(crate) fn compute_series_total_minor(
    session_price_minor: i64,
    sessions_count: i32,
    series_price_minor: Option<i64>,
    series_discount_percent: i16,
) -> i64 {
    if let Some(explicit) = series_price_minor {
        return explicit.max(0);
    }
    let gross = session_price_minor.saturating_mul(i64::from(sessions_count.max(0)));
    let pct = i64::from(series_discount_percent.clamp(0, 90));
    if pct == 0 {
        gross
    } else {
        let discount = (gross.saturating_mul(pct) + 50) / 100;
        gross.saturating_sub(discount)
    }
}

/// Splits a total minor amount evenly across `count` items, putting any remainder on the first items.
pub(crate) fn split_minor_amount(total_minor: i64, count: usize) -> Vec<i64> {
    if count == 0 {
        return Vec::new();
    }
    let base = total_minor / count as i64;
    let rem = (total_minor % count as i64) as usize;
    (0..count)
        .map(|idx| if idx < rem { base + 1 } else { base })
        .collect()
}

/// Evaluates automatic sibling discounts across lines sharing the same organizer and >= 2 distinct participants.
/// Returns a Vec of sibling discounts (aligned by index with `lines`).
pub(crate) struct DiscountableLine {
    pub organizer_id: Uuid,
    pub activity_id: Option<Uuid>,
    pub participant_id: Option<Uuid>,
    pub original_minor: i64,
    pub sibling_discount_percent: i16,
    pub eligible_for_sibling: bool,
}

pub(crate) fn compute_sibling_discounts(lines: &[DiscountableLine]) -> Vec<i64> {
    let mut discounts = vec![0i64; lines.len()];

    // Group participant subtotals per organizer for sibling-eligible lines.
    let mut by_org_participant: HashMap<Uuid, HashMap<Uuid, i64>> = HashMap::new();
    for line in lines {
        if !line.eligible_for_sibling || line.original_minor <= 0 {
            continue;
        }
        if let Some(pid) = line.participant_id {
            *by_org_participant
                .entry(line.organizer_id)
                .or_default()
                .entry(pid)
                .or_default() += line.original_minor;
        }
    }

    // For each organizer with >= 2 participants, pick the highest-subtotal participant as primary
    // (tie-break by UUID for full determinism); all other participants receive sibling discount.
    let mut primary_participant_per_org: HashMap<Uuid, Uuid> = HashMap::new();
    for (org_id, participants) in by_org_participant {
        if participants.len() < 2 {
            continue;
        }
        if let Some((&primary_pid, _)) = participants.iter().max_by(|(a_id, a_sum), (b_id, b_sum)| {
            a_sum.cmp(b_sum).then_with(|| b_id.cmp(a_id))
        }) {
            primary_participant_per_org.insert(org_id, primary_pid);
        }
    }

    for (idx, line) in lines.iter().enumerate() {
        if !line.eligible_for_sibling || line.original_minor <= 0 || line.sibling_discount_percent <= 0
        {
            continue;
        }
        if let (Some(pid), Some(&primary_pid)) = (
            line.participant_id,
            primary_participant_per_org.get(&line.organizer_id),
        ) && pid != primary_pid
        {
            let pct = i64::from(line.sibling_discount_percent.clamp(0, 50));
            let disc = (line.original_minor.saturating_mul(pct) + 50) / 100;
            discounts[idx] = disc.min(line.original_minor);
        }
    }

    discounts
}

#[derive(sqlx::FromRow)]
pub(crate) struct PromoEvalRow {
    pub id: Uuid,
    pub organizer_id: Option<Uuid>,
    pub activity_id: Option<Uuid>,
    pub code: String,
    pub kind: String,
    pub discount_percent: Option<i16>,
    pub discount_minor: Option<i64>,
    pub remaining_balance_minor: Option<i64>,
    pub currency: String,
    pub min_order_minor: i64,
    pub max_uses: Option<i32>,
    pub used_count: i32,
    pub valid_from: Option<DateTime<Utc>>,
    pub valid_until: Option<DateTime<Utc>>,
    pub is_active: bool,
}

pub(crate) struct PromoEvalOutcome {
    pub promo_id: Uuid,
    pub code: String,
    pub kind: PromoCodeKindDto,
    pub discount_minor: i64,
    pub label: String,
}

pub(crate) fn evaluate_promo_row(
    promo: &PromoEvalRow,
    lines: &[DiscountableLine],
    sibling_discounts: &[i64],
    order_currency: &str,
    now: DateTime<Utc>,
) -> Result<PromoEvalOutcome, String> {
    if !promo.is_active {
        return Err("Ten kod rabatowy lub voucher jest nieaktywny.".to_string());
    }
    if promo.valid_from.is_some_and(|from| now < from) {
        return Err("Ten kod rabatowy nie jest jeszcze aktywny.".to_string());
    }
    if promo.valid_until.is_some_and(|until| now > until) {
        return Err("Termin ważności tego kodu lub vouchera upłynął.".to_string());
    }
    if promo.max_uses.is_some_and(|max| promo.used_count >= max) {
        return Err("Limit użyć tego kodu rabatowego został wyczerpany.".to_string());
    }
    if promo.currency.trim().to_ascii_uppercase() != order_currency {
        return Err("Waluta kodu nie zgadza się z walutą zamówienia.".to_string());
    }

    let mut eligible_minor: i64 = 0;
    for (idx, line) in lines.iter().enumerate() {
        let org_ok = promo
            .organizer_id
            .is_none_or(|oid| oid == line.organizer_id);
        let act_ok = promo
            .activity_id
            .is_none_or(|aid| line.activity_id == Some(aid));
        if org_ok && act_ok {
            let after_sibling = line.original_minor.saturating_sub(sibling_discounts[idx]);
            eligible_minor = eligible_minor.saturating_add(after_sibling);
        }
    }

    if eligible_minor <= 0 {
        return Err(
            "Ten kod rabatowy nie dotyczy żadnej pozycji znajdującej się w koszyku.".to_string(),
        );
    }
    if eligible_minor < promo.min_order_minor {
        return Err(format!(
            "Ten kod wymaga zamówienia na kwotę co najmniej {:.2} {}.",
            promo.min_order_minor as f64 / 100.0,
            order_currency
        ));
    }

    let kind = PromoCodeKindDto::parse(&promo.kind)
        .ok_or_else(|| "Nieprawidłowy typ kodu rabatowego.".to_string())?;
    let (discount_minor, label) = match kind {
        PromoCodeKindDto::PromoPercent => {
            let pct = i64::from(promo.discount_percent.unwrap_or(0).clamp(1, 100));
            let disc = ((eligible_minor.saturating_mul(pct) + 50) / 100).min(eligible_minor);
            (disc, format!("-{pct}%"))
        }
        PromoCodeKindDto::PromoFixed => {
            let amount = promo.discount_minor.unwrap_or(0).max(0);
            let disc = amount.min(eligible_minor);
            (disc, format!("-{:.2} {}", disc as f64 / 100.0, order_currency))
        }
        PromoCodeKindDto::GiftVoucher => {
            let bal = promo.remaining_balance_minor.unwrap_or(0);
            if bal <= 0 {
                return Err("Saldo tego vouchera podarunkowego zostało już w pełni wykorzystane.".to_string());
            }
            let disc = bal.min(eligible_minor);
            (
                disc,
                format!(
                    "Voucher (wykorzystano {:.2} {} z {:.2} {})",
                    disc as f64 / 100.0,
                    order_currency,
                    bal as f64 / 100.0,
                    order_currency
                ),
            )
        }
    };

    if discount_minor <= 0 {
        return Err("Kod nie obniża wartości tego zamówienia.".to_string());
    }

    Ok(PromoEvalOutcome {
        promo_id: promo.id,
        code: promo.code.clone(),
        kind,
        discount_minor,
        label,
    })
}

/// `POST /api/v1/bookings/quote` — previews exact server-side totals, sibling discounts, promo/voucher discounts, and minor guardian requirement.
pub async fn quote_checkout(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Json(payload): Json<CheckoutQuoteRequest>,
) -> Result<Json<CheckoutQuoteResponse>, AppError> {
    let pool = require_db(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    let total_entries =
        payload.items.len() + payload.series_enrollments.len() + payload.pass_purchases.len();
    if total_entries == 0 {
        return Ok(Json(CheckoutQuoteResponse {
            lines: Vec::new(),
            subtotal_minor: 0,
            sibling_discount_minor: 0,
            promo_discount_minor: 0,
            total_minor: 0,
            currency: "PLN".to_string(),
            requires_guardian_consent: false,
            applied_promo_code: None,
            applied_promo_kind: None,
            applied_promo_label: None,
            promo_error: None,
        }));
    }

    #[derive(sqlx::FromRow)]
    struct ParticipantRow {
        id: Uuid,
        first_name: String,
        last_name: Option<String>,
        birth_year: Option<i16>,
        is_self: bool,
    }

    let participant_rows = sqlx::query_as::<_, ParticipantRow>(
        "SELECT id, first_name, last_name, birth_year, is_self
         FROM participants
         WHERE owner_user_id = $1",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let participants_by_id: HashMap<Uuid, ParticipantRow> = participant_rows
        .into_iter()
        .map(|p| (p.id, p))
        .collect();

    let current_year = Utc::now().year() as i16;
    let is_minor = |p: &ParticipantRow| -> bool {
        !p.is_self
            || p.birth_year
                .is_some_and(|by| current_year.saturating_sub(by) < 18)
    };
    let fmt_participant = |p: &ParticipantRow| -> String {
        match p.last_name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(last) => format!("{} {}", p.first_name.trim(), last),
            None => p.first_name.trim().to_string(),
        }
    };

    let mut requires_guardian_consent = false;
    let mut currency: Option<String> = None;
    let mut discount_lines: Vec<DiscountableLine> = Vec::with_capacity(total_entries);
    let mut quote_lines: Vec<CheckoutQuoteLineDto> = Vec::with_capacity(total_entries);

    // 1. Single sessions
    for item in &payload.items {
        let session_id = parse_uuid(&item.session_id, "terminu")?;
        let participant_id = parse_uuid(&item.participant_id, "uczestnika")?;
        let participant = participants_by_id
            .get(&participant_id)
            .ok_or(AppError::NotFound)?;
        if is_minor(participant) {
            requires_guardian_consent = true;
        }

        #[derive(sqlx::FromRow)]
        struct QuoteSessionRow {
            organizer_id: Uuid,
            organizer_name: String,
            activity_id: Uuid,
            activity_title: String,
            group_name: String,
            price_minor: i64,
            currency: String,
            activity_sibling_pct: i16,
            org_sibling_pct: i16,
        }

        let row = sqlx::query_as::<_, QuoteSessionRow>(
            "SELECT
                a.organizer_id,
                op.display_name AS organizer_name,
                a.id AS activity_id,
                a.title AS activity_title,
                g.name AS group_name,
                a.price_minor,
                a.currency,
                a.sibling_discount_percent AS activity_sibling_pct,
                op.sibling_discount_percent AS org_sibling_pct
             FROM activity_sessions s
             INNER JOIN activity_groups g ON g.id = s.group_id
             INNER JOIN activities a ON a.id = g.activity_id
             INNER JOIN organizer_profiles op ON op.id = a.organizer_id
             WHERE s.id = $1 AND s.status = 'scheduled' AND a.status = 'published'",
        )
        .bind(session_id)
        .fetch_optional(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
        .ok_or(AppError::NotFound)?;

        let curr = row.currency.trim().to_ascii_uppercase();
        currency.get_or_insert_with(|| curr.clone());

        discount_lines.push(DiscountableLine {
            organizer_id: row.organizer_id,
            activity_id: Some(row.activity_id),
            participant_id: Some(participant_id),
            original_minor: row.price_minor,
            sibling_discount_percent: row.activity_sibling_pct.max(row.org_sibling_pct),
            eligible_for_sibling: true,
        });
        quote_lines.push(CheckoutQuoteLineDto {
            kind: "session".to_string(),
            title: row.activity_title,
            subtitle: row.group_name,
            organizer_name: row.organizer_name,
            participant_name: Some(fmt_participant(participant)),
            original_minor: row.price_minor,
            sibling_discount_minor: 0,
            final_minor: row.price_minor,
            currency: curr,
            sessions_count: 1,
        });
    }

    // 2. Series enrollments
    for series in &payload.series_enrollments {
        let group_id = parse_uuid(&series.group_id, "grupy")?;
        let participant_id = parse_uuid(&series.participant_id, "uczestnika")?;
        let participant = participants_by_id
            .get(&participant_id)
            .ok_or(AppError::NotFound)?;
        if is_minor(participant) {
            requires_guardian_consent = true;
        }

        #[derive(sqlx::FromRow)]
        struct QuoteSeriesRow {
            organizer_id: Uuid,
            organizer_name: String,
            activity_id: Uuid,
            activity_title: String,
            group_name: String,
            price_minor: i64,
            currency: String,
            allow_series_enrollment: bool,
            series_price_minor: Option<i64>,
            series_discount_percent: i16,
            activity_sibling_pct: i16,
            org_sibling_pct: i16,
            upcoming_count: i64,
        }

        let row = sqlx::query_as::<_, QuoteSeriesRow>(
            "SELECT
                a.organizer_id,
                op.display_name AS organizer_name,
                a.id AS activity_id,
                a.title AS activity_title,
                g.name AS group_name,
                a.price_minor,
                a.currency,
                g.allow_series_enrollment,
                g.series_price_minor,
                g.series_discount_percent,
                a.sibling_discount_percent AS activity_sibling_pct,
                op.sibling_discount_percent AS org_sibling_pct,
                (
                    SELECT COUNT(*)::BIGINT
                    FROM activity_sessions s
                    WHERE s.group_id = g.id AND s.status = 'scheduled' AND s.starts_at > NOW()
                ) AS upcoming_count
             FROM activity_groups g
             INNER JOIN activities a ON a.id = g.activity_id
             INNER JOIN organizer_profiles op ON op.id = a.organizer_id
             WHERE g.id = $1 AND g.is_active = TRUE AND a.status = 'published'",
        )
        .bind(group_id)
        .fetch_optional(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
        .ok_or(AppError::NotFound)?;

        if !row.allow_series_enrollment || row.upcoming_count <= 0 {
            return Err(AppError::Conflict(
                "Zapis na cały cykl nie jest dostępny dla wybranej grupy.".to_string(),
            ));
        }

        let count = row.upcoming_count as i32;
        let total = compute_series_total_minor(
            row.price_minor,
            count,
            row.series_price_minor,
            row.series_discount_percent,
        );
        let curr = row.currency.trim().to_ascii_uppercase();
        currency.get_or_insert_with(|| curr.clone());

        discount_lines.push(DiscountableLine {
            organizer_id: row.organizer_id,
            activity_id: Some(row.activity_id),
            participant_id: Some(participant_id),
            original_minor: total,
            sibling_discount_percent: row.activity_sibling_pct.max(row.org_sibling_pct),
            eligible_for_sibling: true,
        });
        quote_lines.push(CheckoutQuoteLineDto {
            kind: "series".to_string(),
            title: row.activity_title,
            subtitle: format!("{} · Cały cykl ({count} terminów)", row.group_name),
            organizer_name: row.organizer_name,
            participant_name: Some(fmt_participant(participant)),
            original_minor: total,
            sibling_discount_minor: 0,
            final_minor: total,
            currency: curr,
            sessions_count: count,
        });
    }

    // 3. Pass purchases
    for pass in &payload.pass_purchases {
        let pass_offer_id = parse_uuid(&pass.pass_offer_id, "karnetu")?;
        let (participant_id, participant_name) = match pass.participant_id.as_deref() {
            Some(raw) if !raw.trim().is_empty() => {
                let pid = parse_uuid(raw, "uczestnika")?;
                let p = participants_by_id.get(&pid).ok_or(AppError::NotFound)?;
                if is_minor(p) {
                    requires_guardian_consent = true;
                }
                (Some(pid), Some(fmt_participant(p)))
            }
            _ => (None, None),
        };

        #[derive(sqlx::FromRow)]
        struct QuotePassRow {
            organizer_id: Uuid,
            organizer_name: String,
            activity_id: Option<Uuid>,
            activity_title: Option<String>,
            name: String,
            pass_kind: String,
            total_credits: Option<i32>,
            validity_days: i32,
            price_minor: i64,
            currency: String,
        }

        let row = sqlx::query_as::<_, QuotePassRow>(
            "SELECT
                po.organizer_id,
                op.display_name AS organizer_name,
                po.activity_id,
                a.title AS activity_title,
                po.name,
                po.pass_kind,
                po.total_credits,
                po.validity_days,
                po.price_minor,
                po.currency
             FROM pass_offers po
             INNER JOIN organizer_profiles op ON op.id = po.organizer_id
             LEFT JOIN activities a ON a.id = po.activity_id
             WHERE po.id = $1 AND po.is_active = TRUE",
        )
        .bind(pass_offer_id)
        .fetch_optional(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
        .ok_or(AppError::NotFound)?;

        let curr = row.currency.trim().to_ascii_uppercase();
        currency.get_or_insert_with(|| curr.clone());

        let scope = row
            .activity_title
            .unwrap_or_else(|| "Wszystkie zajęcia organizatora".to_string());
        let credits_desc = match row.total_credits {
            Some(c) => format!("{c} wejść"),
            None if row.pass_kind == "unlimited" => "Bez limitu".to_string(),
            None => "Karnet".to_string(),
        };

        discount_lines.push(DiscountableLine {
            organizer_id: row.organizer_id,
            activity_id: row.activity_id,
            participant_id,
            original_minor: row.price_minor,
            sibling_discount_percent: 0,
            eligible_for_sibling: false,
        });
        quote_lines.push(CheckoutQuoteLineDto {
            kind: "pass".to_string(),
            title: row.name,
            subtitle: format!("{scope} · {credits_desc} · {} dni", row.validity_days),
            organizer_name: row.organizer_name,
            participant_name,
            original_minor: row.price_minor,
            sibling_discount_minor: 0,
            final_minor: row.price_minor,
            currency: curr,
            sessions_count: row.total_credits.unwrap_or(0),
        });
    }

    let sibling_discounts = compute_sibling_discounts(&discount_lines);
    let mut subtotal_minor: i64 = 0;
    let mut sibling_discount_minor: i64 = 0;
    for (idx, line) in quote_lines.iter_mut().enumerate() {
        line.sibling_discount_minor = sibling_discounts[idx];
        line.final_minor = line.original_minor.saturating_sub(sibling_discounts[idx]);
        subtotal_minor = subtotal_minor.saturating_add(line.original_minor);
        sibling_discount_minor = sibling_discount_minor.saturating_add(sibling_discounts[idx]);
    }

    let order_currency = currency.unwrap_or_else(|| "PLN".to_string());
    let mut promo_discount_minor: i64 = 0;
    let mut applied_promo_code = None;
    let mut applied_promo_kind = None;
    let mut applied_promo_label = None;
    let mut promo_error = None;

    if let Some(raw_code) = payload
        .promo_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        match normalize_promo_code(raw_code) {
            Err(msg) => promo_error = Some(msg.to_string()),
            Ok(code) => {
                let promo_row = sqlx::query_as::<_, PromoEvalRow>(
                    "SELECT
                        id, organizer_id, activity_id, code, kind,
                        discount_percent, discount_minor, remaining_balance_minor,
                        currency, min_order_minor, max_uses, used_count,
                        valid_from, valid_until, is_active
                     FROM promo_codes
                     WHERE LOWER(code) = LOWER($1)",
                )
                .bind(&code)
                .fetch_optional(pool)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;

                match promo_row {
                    None => promo_error = Some("Nie znaleziono takiego kodu rabatowego ani vouchera.".to_string()),
                    Some(row) => match evaluate_promo_row(
                        &row,
                        &discount_lines,
                        &sibling_discounts,
                        &order_currency,
                        Utc::now(),
                    ) {
                        Ok(outcome) => {
                            promo_discount_minor = outcome.discount_minor;
                            applied_promo_code = Some(outcome.code);
                            applied_promo_kind = Some(outcome.kind);
                            applied_promo_label = Some(outcome.label);
                        }
                        Err(err) => promo_error = Some(err),
                    },
                }
            }
        }
    }

    let total_minor = subtotal_minor
        .saturating_sub(sibling_discount_minor)
        .saturating_sub(promo_discount_minor)
        .max(0);

    Ok(Json(CheckoutQuoteResponse {
        lines: quote_lines,
        subtotal_minor,
        sibling_discount_minor,
        promo_discount_minor,
        total_minor,
        currency: order_currency,
        requires_guardian_consent,
        applied_promo_code,
        applied_promo_kind,
        applied_promo_label,
        promo_error,
    }))
}

// ---------------------------------------------------------------------------
// 5. Full Order & Invoice Detail (`GET /api/v1/orders/{id}`)
// ---------------------------------------------------------------------------

/// `GET /api/v1/orders/{id}` — returns full itemized receipt/invoice for an owned order.
pub async fn get_order_detail(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(order_id): Path<String>,
) -> Result<Json<OrderDetailResponse>, AppError> {
    let pool = require_db(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let order_id = parse_uuid(&order_id, "zamówienia")?;

    #[derive(sqlx::FromRow)]
    struct OrderDetailRow {
        id: Uuid,
        order_number: String,
        subtotal_minor: i64,
        sibling_discount_minor: i64,
        promo_discount_minor: i64,
        promo_code_snapshot: Option<String>,
        total_minor: i64,
        currency: String,
        payment_method: String,
        payment_provider: String,
        payment_status: String,
        invoice_requested: bool,
        invoice_number: Option<String>,
        invoice_buyer_name: Option<String>,
        invoice_tax_id: Option<String>,
        invoice_street: Option<String>,
        invoice_postal_code: Option<String>,
        invoice_city: Option<String>,
        invoice_country_code: Option<String>,
        paid_at: Option<DateTime<Utc>>,
        created_at: DateTime<Utc>,
    }

    let order_row = sqlx::query_as::<_, OrderDetailRow>(
        "SELECT
            id, order_number, subtotal_minor, sibling_discount_minor, promo_discount_minor,
            promo_code_snapshot, total_minor, currency, payment_method, payment_provider,
            payment_status, invoice_requested, invoice_number, invoice_buyer_name,
            invoice_tax_id, invoice_street, invoice_postal_code, invoice_city,
            invoice_country_code, paid_at, created_at
         FROM orders
         WHERE id = $1 AND user_id = $2",
    )
    .bind(order_id)
    .bind(user_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    #[derive(sqlx::FromRow)]
    struct OrderBookingLineRow {
        activity_title: String,
        group_name: String,
        organizer_name: String,
        seller_legal_name: Option<String>,
        seller_tax_id: Option<String>,
        participant_name: String,
        starts_at: DateTime<Utc>,
        original_price_minor: Option<i64>,
        price_minor: i64,
        currency: String,
        status: String,
        series_enrollment_id: Option<Uuid>,
    }

    let booking_rows = sqlx::query_as::<_, OrderBookingLineRow>(
        "SELECT
            a.title AS activity_title,
            g.name AS group_name,
            op.display_name AS organizer_name,
            op.legal_name AS seller_legal_name,
            op.tax_id AS seller_tax_id,
            TRIM(CONCAT_WS(' ', p.first_name, p.last_name)) AS participant_name,
            s.starts_at,
            b.original_price_minor,
            b.price_minor,
            b.currency,
            b.status,
            b.series_enrollment_id
         FROM bookings b
         INNER JOIN activities a ON a.id = b.activity_id
         INNER JOIN organizer_profiles op ON op.id = a.organizer_id
         INNER JOIN activity_groups g ON g.id = b.group_id
         INNER JOIN activity_sessions s ON s.id = b.session_id
         INNER JOIN participants p ON p.id = b.participant_id
         WHERE b.order_id = $1
         ORDER BY s.starts_at ASC",
    )
    .bind(order_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    #[derive(sqlx::FromRow)]
    struct OrderPassLineRow {
        name: String,
        organizer_name: String,
        seller_legal_name: Option<String>,
        seller_tax_id: Option<String>,
        activity_title: Option<String>,
        participant_name: Option<String>,
        pass_kind: String,
        total_credits: Option<i32>,
        price_minor: i64,
        currency: String,
        status: String,
    }

    let pass_rows = sqlx::query_as::<_, OrderPassLineRow>(
        "SELECT
            up.name,
            op.display_name AS organizer_name,
            op.legal_name AS seller_legal_name,
            op.tax_id AS seller_tax_id,
            a.title AS activity_title,
            CASE
                WHEN p.id IS NOT NULL THEN TRIM(CONCAT_WS(' ', p.first_name, p.last_name))
                ELSE NULL
            END AS participant_name,
            up.pass_kind,
            up.total_credits,
            up.price_minor,
            up.currency,
            up.status
         FROM user_passes up
         INNER JOIN organizer_profiles op ON op.id = up.organizer_id
         LEFT JOIN activities a ON a.id = up.activity_id
         LEFT JOIN participants p ON p.id = up.participant_id
         WHERE up.order_id = $1
         ORDER BY up.created_at ASC",
    )
    .bind(order_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let mut sellers: BTreeMap<String, ()> = BTreeMap::new();
    let mut lines: Vec<OrderLineItemDto> = Vec::with_capacity(booking_rows.len() + pass_rows.len());

    let fmt_seller = |display: &str, legal: Option<&str>, tax_id: Option<&str>| -> String {
        let base = legal.filter(|s| !s.trim().is_empty()).unwrap_or(display);
        match tax_id.filter(|s| !s.trim().is_empty()) {
            Some(nip) => format!("{base} (NIP: {nip})"),
            None => base.to_string(),
        }
    };

    for row in booking_rows {
        sellers.insert(
            fmt_seller(
                &row.organizer_name,
                row.seller_legal_name.as_deref(),
                row.seller_tax_id.as_deref(),
            ),
            (),
        );
        lines.push(OrderLineItemDto {
            kind: if row.series_enrollment_id.is_some() {
                "series_session".to_string()
            } else {
                "session".to_string()
            },
            title: row.activity_title,
            subtitle: format!(
                "{} · {}",
                row.group_name,
                row.starts_at.format("%Y-%m-%d %H:%M UTC")
            ),
            organizer_name: row.organizer_name,
            participant_name: Some(row.participant_name),
            original_minor: row.original_price_minor.unwrap_or(row.price_minor),
            price_minor: row.price_minor,
            currency: row.currency.trim().to_string(),
            status: row.status,
        });
    }

    for row in pass_rows {
        sellers.insert(
            fmt_seller(
                &row.organizer_name,
                row.seller_legal_name.as_deref(),
                row.seller_tax_id.as_deref(),
            ),
            (),
        );
        let scope = row
            .activity_title
            .unwrap_or_else(|| "Wszystkie zajęcia".to_string());
        let credits = match row.total_credits {
            Some(c) => format!("{c} wejść"),
            None if row.pass_kind == "unlimited" => "Bez limitu".to_string(),
            None => "Karnet".to_string(),
        };
        lines.push(OrderLineItemDto {
            kind: "pass".to_string(),
            title: row.name,
            subtitle: format!("{scope} · {credits}"),
            organizer_name: row.organizer_name,
            participant_name: row.participant_name,
            original_minor: row.price_minor,
            price_minor: row.price_minor,
            currency: row.currency.trim().to_string(),
            status: row.status,
        });
    }

    let invoice_details = if order_row.invoice_requested {
        order_row.invoice_buyer_name.map(|buyer_name| InvoiceDetailsDto {
            buyer_name,
            tax_id: order_row.invoice_tax_id,
            street: order_row.invoice_street.unwrap_or_default(),
            postal_code: order_row.invoice_postal_code.unwrap_or_default(),
            city: order_row.invoice_city.unwrap_or_default(),
            country_code: order_row
                .invoice_country_code
                .map(|c| c.trim().to_string())
                .unwrap_or_else(|| "PL".to_string()),
        })
    } else {
        None
    };

    let order = OrderSummary {
        id: order_row.id.to_string(),
        order_number: order_row.order_number,
        subtotal_minor: order_row.subtotal_minor,
        sibling_discount_minor: order_row.sibling_discount_minor,
        promo_discount_minor: order_row.promo_discount_minor,
        promo_code: order_row.promo_code_snapshot,
        total_minor: order_row.total_minor,
        currency: order_row.currency.trim().to_string(),
        payment_method: PaymentMethod::parse(&order_row.payment_method)
            .unwrap_or(PaymentMethod::OnSite),
        payment_provider: order_row.payment_provider,
        payment_status: PaymentStatus::parse(&order_row.payment_status)
            .unwrap_or(PaymentStatus::PayOnSite),
        items_count: lines.len() as i64,
        invoice_requested: order_row.invoice_requested,
        invoice_number: order_row.invoice_number,
        paid_at: order_row.paid_at.map(|ts| ts.to_rfc3339()),
        created_at: order_row.created_at.to_rfc3339(),
    };

    Ok(Json(OrderDetailResponse {
        order,
        invoice_details,
        seller_names: sellers.into_keys().collect(),
        lines,
    }))
}

/// Restores a gift voucher balance if a fully refunded order redeemed a gift voucher.
pub(crate) async fn restore_voucher_if_order_refunded(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    order_id: Uuid,
) -> Result<(), AppError> {
    #[derive(sqlx::FromRow)]
    struct RedemptionRow {
        id: Uuid,
        promo_code_id: Uuid,
        discount_minor: i64,
        kind: String,
    }

    let redemptions = sqlx::query_as::<_, RedemptionRow>(
        "SELECT r.id, r.promo_code_id, r.discount_minor, pc.kind
         FROM promo_code_redemptions r
         INNER JOIN promo_codes pc ON pc.id = r.promo_code_id
         WHERE r.order_id = $1 AND r.restored_at IS NULL
         FOR UPDATE OF r",
    )
    .bind(order_id)
    .fetch_all(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let mut seen_promos = HashSet::new();
    for r in redemptions {
        if r.kind == "gift_voucher" && seen_promos.insert(r.id) {
            sqlx::query(
                "UPDATE promo_codes
                 SET remaining_balance_minor = LEAST(initial_balance_minor, COALESCE(remaining_balance_minor, 0) + $2)
                 WHERE id = $1 AND kind = 'gift_voucher'",
            )
            .bind(r.promo_code_id)
            .bind(r.discount_minor)
            .execute(&mut **tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

            sqlx::query("UPDATE promo_code_redemptions SET restored_at = NOW() WHERE id = $1")
                .bind(r.id)
                .execute(&mut **tx)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;
        }
    }

    Ok(())
}
