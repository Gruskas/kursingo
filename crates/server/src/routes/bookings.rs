//! Booking API (`/api/v1/bookings` & `/api/v1/orders`).
//! Supports single-session seats, pass redemptions, full-cycle series enrollments,
//! pass purchases, automatic sibling discounts, promo codes & gift vouchers,
//! cancellation policy enforcement, private online links, and invoices.

use std::collections::{BTreeMap, HashSet};

use anyhow::anyhow;
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use chrono::{DateTime, Datelike, Duration, Utc};
use kursingo_shared::{
    auth::AuthUserResponse,
    booking::{
        BookingListResponse, BookingStatus, BookingSummary, CheckoutItemRequest, CheckoutRequest,
        CheckoutResponse, CreateBookingRequest, OrderListResponse, OrderSummary, PaymentMethod,
        PaymentStatus,
    },
    commerce::{
        CancellationPolicyDto, CheckoutPassPurchaseRequest, CheckoutSeriesRequest,
        InvoiceDetailsDto, OnlineAccessDto, PromoCodeKindDto, normalize_promo_code,
    },
    marketplace::DeliveryModeDto,
};
use sqlx::{AssertSqlSafe, PgPool};
use uuid::Uuid;

use crate::{
    auth::extractors::AuthenticatedUser,
    error::AppError,
    routes::{
        chat as chat_routes,
        commerce::{
            DiscountableLine, PromoEvalRow, compute_series_total_minor, compute_sibling_discounts,
            evaluate_promo_row, load_user_passes_by_ids, restore_voucher_if_order_refunded,
            split_minor_amount,
        },
    },
    state::AppState,
};

const MAX_CHECKOUT_ITEMS: usize = 30;
const MAX_ACTIVE_ON_SITE_BOOKINGS: i64 = 10;

const BOOKING_SUMMARY_SELECT: &str = "\
SELECT
    b.id,
    a.slug AS activity_slug,
    a.title AS activity_title,
    op.slug AS organizer_slug,
    op.display_name AS organizer_name,
    b.group_id,
    g.name AS group_name,
    b.session_id,
    b.participant_id,
    p.first_name AS participant_first_name,
    p.last_name AS participant_last_name,
    s.starts_at AS session_starts_at,
    s.ends_at AS session_ends_at,
    b.status,
    b.price_minor,
    b.original_price_minor,
    b.currency,
    b.order_id,
    b.payment_method,
    b.payment_status,
    b.user_pass_id,
    b.series_enrollment_id,
    COALESCE(b.cancellation_policy_snapshot, a.cancellation_policy) AS cancellation_policy,
    COALESCE(b.free_cancellation_hours_snapshot, a.free_cancellation_hours) AS free_cancellation_hours,
    a.delivery_mode,
    COALESCE(s.meeting_url, g.meeting_url, a.online_meeting_url) AS effective_meeting_url,
    COALESCE(s.meeting_password, g.meeting_password, a.online_meeting_password) AS effective_meeting_password,
    COALESCE(s.meeting_instructions, g.meeting_instructions, a.online_meeting_instructions) AS effective_meeting_instructions,
    a.online_link_reveal_minutes,
    om.display_name AS instructor_name,
    a.cover_image_url,
    CASE
        WHEN b.status IN ('confirmed', 'attended')
             AND EXISTS (
                 SELECT 1 FROM chat_thread_members m
                 WHERE m.thread_id = ct_general.id AND m.user_id = b.user_id
             )
        THEN ct_general.id
        ELSE NULL
    END AS chat_thread_id,
    CASE
        WHEN b.status IN ('confirmed', 'attended')
             AND EXISTS (
                 SELECT 1 FROM chat_thread_members m
                 WHERE m.thread_id = ct_group.id AND m.user_id = b.user_id
             )
        THEN ct_group.id
        ELSE NULL
    END AS group_chat_thread_id,
    b.user_archived_at,
    b.created_at
FROM bookings b
INNER JOIN activities a ON a.id = b.activity_id
INNER JOIN organizer_profiles op ON op.id = a.organizer_id
INNER JOIN activity_groups g ON g.id = b.group_id
INNER JOIN activity_sessions s ON s.id = b.session_id
INNER JOIN participants p ON p.id = b.participant_id
LEFT JOIN organizer_members om
    ON om.id = COALESCE(s.instructor_member_id, g.instructor_member_id)
LEFT JOIN chat_threads ct_general
    ON ct_general.activity_id = a.id AND ct_general.thread_type = 'activity_general'
LEFT JOIN chat_threads ct_group
    ON ct_group.group_id = b.group_id AND ct_group.thread_type = 'group'
";

fn require_pg(state: &AppState) -> Result<&PgPool, AppError> {
    if let Some(pool) = state.db.as_ref() {
        Ok(pool)
    } else if state.dev_store.is_some() {
        Err(AppError::ServiceUnavailable(
            "Rezerwacje wymagają bazy PostgreSQL — tryb pamięci nie obsługuje tej operacji."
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

fn participant_name(first_name: &str, last_name: Option<&str>) -> String {
    let first_name = first_name.trim();
    match last_name.map(str::trim).filter(|value| !value.is_empty()) {
        Some(last_name) => format!("{first_name} {last_name}"),
        None => first_name.to_string(),
    }
}

pub(crate) fn compute_cancellation_window(
    policy: CancellationPolicyDto,
    free_hours: i32,
    session_starts_at: DateTime<Utc>,
    status: BookingStatus,
    now: DateTime<Utc>,
) -> (bool, Option<DateTime<Utc>>, bool) {
    let cancellable = status == BookingStatus::Confirmed && session_starts_at > now;
    match policy {
        CancellationPolicyDto::NonRefundable => (cancellable, None, false),
        _ => {
            let deadline = session_starts_at - Duration::hours(i64::from(free_hours.max(0)));
            let refundable_now = cancellable && now <= deadline;
            (cancellable, Some(deadline), refundable_now)
        }
    }
}

pub(crate) fn can_archive_or_delete_booking(
    status: BookingStatus,
    session_ends_at: DateTime<Utc>,
    now: DateTime<Utc>,
) -> bool {
    !matches!(status, BookingStatus::Confirmed) || session_ends_at <= now
}

fn build_online_access(
    delivery_mode: DeliveryModeDto,
    status: BookingStatus,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    meeting_url: Option<String>,
    meeting_password: Option<String>,
    instructions: Option<String>,
    reveal_minutes: i32,
    now: DateTime<Utc>,
) -> Option<OnlineAccessDto> {
    if !matches!(delivery_mode, DeliveryModeDto::Online | DeliveryModeDto::Hybrid) {
        return None;
    }
    if !matches!(status, BookingStatus::Confirmed | BookingStatus::Attended) {
        return None;
    }
    if meeting_url.is_none() && instructions.is_none() {
        return None;
    }

    let unlocks_at = starts_at - Duration::minutes(i64::from(reveal_minutes.max(0)));
    let available =
        reveal_minutes <= 0 || (now >= unlocks_at && now <= ends_at + Duration::hours(1));

    if available {
        Some(OnlineAccessDto {
            available: true,
            meeting_url,
            meeting_password,
            instructions,
            unlocks_at: None,
            reveal_minutes,
        })
    } else {
        Some(OnlineAccessDto {
            available: false,
            meeting_url: None,
            meeting_password: None,
            instructions,
            unlocks_at: Some(unlocks_at.to_rfc3339()),
            reveal_minutes,
        })
    }
}

#[derive(sqlx::FromRow)]
struct BookingSummaryRow {
    id: Uuid,
    activity_slug: String,
    activity_title: String,
    organizer_slug: String,
    organizer_name: String,
    group_id: Uuid,
    group_name: String,
    session_id: Uuid,
    participant_id: Uuid,
    participant_first_name: String,
    participant_last_name: Option<String>,
    session_starts_at: DateTime<Utc>,
    session_ends_at: DateTime<Utc>,
    status: String,
    price_minor: i64,
    original_price_minor: Option<i64>,
    currency: String,
    order_id: Option<Uuid>,
    payment_method: String,
    payment_status: String,
    user_pass_id: Option<Uuid>,
    series_enrollment_id: Option<Uuid>,
    cancellation_policy: String,
    free_cancellation_hours: i32,
    delivery_mode: String,
    effective_meeting_url: Option<String>,
    effective_meeting_password: Option<String>,
    effective_meeting_instructions: Option<String>,
    online_link_reveal_minutes: i32,
    instructor_name: Option<String>,
    cover_image_url: Option<String>,
    chat_thread_id: Option<Uuid>,
    group_chat_thread_id: Option<Uuid>,
    user_archived_at: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
}

fn into_booking_summary(
    row: BookingSummaryRow,
    now: DateTime<Utc>,
) -> Result<BookingSummary, AppError> {
    let status = BookingStatus::parse(&row.status).ok_or_else(|| {
        AppError::Internal(anyhow!("invalid booking status in DB: {}", row.status))
    })?;
    let payment_method = PaymentMethod::parse(&row.payment_method).ok_or_else(|| {
        AppError::Internal(anyhow!(
            "invalid booking payment_method in DB: {}",
            row.payment_method
        ))
    })?;
    let payment_status = PaymentStatus::parse(&row.payment_status).ok_or_else(|| {
        AppError::Internal(anyhow!(
            "invalid booking payment_status in DB: {}",
            row.payment_status
        ))
    })?;
    let cancellation_policy = CancellationPolicyDto::parse(&row.cancellation_policy)
        .unwrap_or(CancellationPolicyDto::Standard24h);
    let (cancellable, free_until, refundable_now) = compute_cancellation_window(
        cancellation_policy,
        row.free_cancellation_hours,
        row.session_starts_at,
        status,
        now,
    );
    let delivery_mode =
        DeliveryModeDto::parse(&row.delivery_mode).unwrap_or(DeliveryModeDto::InPerson);
    let online_access = build_online_access(
        delivery_mode,
        status,
        row.session_starts_at,
        row.session_ends_at,
        row.effective_meeting_url,
        row.effective_meeting_password,
        row.effective_meeting_instructions,
        row.online_link_reveal_minutes,
        now,
    );
    let participant_name = participant_name(
        &row.participant_first_name,
        row.participant_last_name.as_deref(),
    );
    let can_archive_or_delete = can_archive_or_delete_booking(status, row.session_ends_at, now);

    Ok(BookingSummary {
        id: row.id.to_string(),
        activity_slug: row.activity_slug,
        activity_title: row.activity_title,
        organizer_slug: row.organizer_slug,
        organizer_name: row.organizer_name,
        group_id: row.group_id.to_string(),
        group_name: row.group_name,
        session_id: row.session_id.to_string(),
        participant_id: row.participant_id.to_string(),
        participant_name,
        session_starts_at: row.session_starts_at.to_rfc3339(),
        session_ends_at: row.session_ends_at.to_rfc3339(),
        status,
        price_minor: row.price_minor,
        original_price_minor: row.original_price_minor,
        currency: row.currency.trim().to_string(),
        order_id: row.order_id.map(|id| id.to_string()),
        payment_method,
        payment_status,
        user_pass_id: row.user_pass_id.map(|id| id.to_string()),
        series_enrollment_id: row.series_enrollment_id.map(|id| id.to_string()),
        cancellation_policy,
        free_cancellation_hours: row.free_cancellation_hours,
        free_cancellation_until: free_until.map(|dt| dt.to_rfc3339()),
        refundable_now,
        delivery_mode: Some(delivery_mode),
        online_access,
        instructor_name: row.instructor_name,
        cover_image_url: row.cover_image_url,
        chat_thread_id: row.chat_thread_id.map(|id| id.to_string()),
        group_chat_thread_id: row.group_chat_thread_id.map(|id| id.to_string()),
        created_at: row.created_at.to_rfc3339(),
        cancellable,
        can_archive_or_delete,
        archived_at: row.user_archived_at.map(|ts| ts.to_rfc3339()),
    })
}

async fn load_booking_summaries_by_ids(
    pool: &PgPool,
    user_id: Uuid,
    booking_ids: &[Uuid],
) -> Result<Vec<BookingSummary>, AppError> {
    if booking_ids.is_empty() {
        return Ok(Vec::new());
    }
    let sql = format!(
        "{BOOKING_SUMMARY_SELECT}
         WHERE b.id = ANY($1) AND b.user_id = $2 AND b.user_deleted_at IS NULL
         ORDER BY s.starts_at ASC, b.created_at ASC"
    );
    let rows = sqlx::query_as::<_, BookingSummaryRow>(AssertSqlSafe(sql))
        .bind(booking_ids)
        .bind(user_id)
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let now = Utc::now();
    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        items.push(into_booking_summary(row, now)?);
    }
    Ok(items)
}

async fn load_booking_summary(
    pool: &PgPool,
    user_id: Uuid,
    booking_id: Uuid,
) -> Result<BookingSummary, AppError> {
    let sql = format!(
        "{BOOKING_SUMMARY_SELECT} WHERE b.id = $1 AND b.user_id = $2 AND b.user_deleted_at IS NULL"
    );
    let row = sqlx::query_as::<_, BookingSummaryRow>(AssertSqlSafe(sql))
        .bind(booking_id)
        .bind(user_id)
        .fetch_optional(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
        .ok_or(AppError::NotFound)?;

    into_booking_summary(row, Utc::now())
}

#[derive(sqlx::FromRow)]
struct BookableSessionRow {
    id: Uuid,
    group_id: Uuid,
    group_name: String,
    activity_id: Uuid,
    organizer_id: Uuid,
    organizer_user_id: Uuid,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    session_status: String,
    capacity_override: Option<i32>,
    group_capacity: i32,
    group_is_active: bool,
    allow_single_session_booking: bool,
    activity_status: String,
    price_minor: i64,
    currency: String,
    cancellation_policy: String,
    free_cancellation_hours: i32,
    activity_sibling_pct: i16,
    org_sibling_pct: i16,
}

#[derive(sqlx::FromRow)]
struct CancellableBookingRow {
    activity_id: Uuid,
    group_id: Uuid,
    session_id: Uuid,
    order_id: Option<Uuid>,
    user_pass_id: Option<Uuid>,
    payment_status: String,
    price_minor: i64,
    status: String,
    starts_at: DateTime<Utc>,
    cancellation_policy: String,
    free_cancellation_hours: i32,
}

#[derive(sqlx::FromRow)]
struct OrderSummaryRow {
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
    items_count: i64,
    invoice_requested: bool,
    invoice_number: Option<String>,
    paid_at: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
}

fn into_order_summary(row: OrderSummaryRow) -> Result<OrderSummary, AppError> {
    let payment_method = PaymentMethod::parse(&row.payment_method).ok_or_else(|| {
        AppError::Internal(anyhow!(
            "invalid order payment_method in DB: {}",
            row.payment_method
        ))
    })?;
    let payment_status = PaymentStatus::parse(&row.payment_status).ok_or_else(|| {
        AppError::Internal(anyhow!(
            "invalid order payment_status in DB: {}",
            row.payment_status
        ))
    })?;
    Ok(OrderSummary {
        id: row.id.to_string(),
        order_number: row.order_number,
        subtotal_minor: row.subtotal_minor,
        sibling_discount_minor: row.sibling_discount_minor,
        promo_discount_minor: row.promo_discount_minor,
        promo_code: row.promo_code_snapshot,
        total_minor: row.total_minor,
        currency: row.currency.trim().to_string(),
        payment_method,
        payment_provider: row.payment_provider,
        payment_status,
        items_count: row.items_count,
        invoice_requested: row.invoice_requested,
        invoice_number: row.invoice_number,
        paid_at: row.paid_at.map(|ts| ts.to_rfc3339()),
        created_at: row.created_at.to_rfc3339(),
    })
}

fn generate_order_number(now: DateTime<Utc>) -> String {
    let suffix = Uuid::new_v4().simple().to_string();
    format!(
        "KRS-{}-{}",
        now.format("%Y%m%d"),
        suffix[..6].to_ascii_uppercase()
    )
}

fn generate_invoice_number(now: DateTime<Utc>) -> String {
    let suffix = Uuid::new_v4().simple().to_string();
    format!(
        "FV/{}/{}/{}",
        now.format("%Y"),
        now.format("%m"),
        suffix[..6].to_ascii_uppercase()
    )
}

/// Atomically restores 1 credit to a pack pass upon eligible/organizer cancellation.
pub(crate) async fn refund_pass_credit_in_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_pass_id: Uuid,
    booking_id: Uuid,
    reason: &str,
    note: Option<&str>,
) -> Result<bool, AppError> {
    #[derive(sqlx::FromRow)]
    struct LockedPass {
        pass_kind: String,
        total_credits: Option<i32>,
        remaining_credits: Option<i32>,
        expires_at: DateTime<Utc>,
        status: String,
    }

    let pass = sqlx::query_as::<_, LockedPass>(
        "SELECT pass_kind, total_credits, remaining_credits, expires_at, status
         FROM user_passes
         WHERE id = $1
         FOR UPDATE",
    )
    .bind(user_pass_id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let Some(pass) = pass else {
        return Ok(false);
    };
    if pass.pass_kind != "pack" {
        return Ok(false);
    }

    let total = pass.total_credits.unwrap_or(0);
    let current = pass.remaining_credits.unwrap_or(0);
    if current >= total {
        return Ok(false);
    }

    let next_remaining = (current + 1).min(total);
    let next_status = if pass.status == "exhausted" && pass.expires_at > Utc::now() {
        "active"
    } else {
        pass.status.as_str()
    };

    sqlx::query(
        "UPDATE user_passes
         SET remaining_credits = $2, status = $3, updated_at = NOW()
         WHERE id = $1",
    )
    .bind(user_pass_id)
    .bind(next_remaining)
    .bind(next_status)
    .execute(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    sqlx::query(
        "INSERT INTO pass_ledger (user_pass_id, booking_id, delta, reason, note)
         VALUES ($1, $2, 1, $3, $4)",
    )
    .bind(user_pass_id)
    .bind(booking_id)
    .bind(reason)
    .bind(note)
    .execute(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(true)
}

/// Marks a paid order as `refunded` when all of its paid bookings have been cancelled
/// and restores any gift voucher redeemed on that order.
pub(crate) async fn settle_order_refund_if_all_paid_cancelled(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    order_id: Uuid,
) -> Result<(), AppError> {
    let res = sqlx::query(
        "UPDATE orders o
         SET payment_status = 'refunded',
             updated_at = NOW()
         WHERE o.id = $1
           AND o.payment_status = 'paid'
           AND o.total_minor > 0
           AND NOT EXISTS (
               SELECT 1 FROM user_passes up WHERE up.order_id = o.id
           )
           AND NOT EXISTS (
               SELECT 1
               FROM bookings b
               WHERE b.order_id = o.id
                 AND b.price_minor > 0
                 AND b.payment_status <> 'refunded'
           )",
    )
    .bind(order_id)
    .execute(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if res.rows_affected() > 0 {
        restore_voucher_if_order_refunded(tx, order_id).await?;
    }
    Ok(())
}

struct PaymentSettlement {
    method: PaymentMethod,
    provider: &'static str,
    status: PaymentStatus,
    external_payment_id: Option<String>,
    paid_at: Option<DateTime<Utc>>,
}

/// Resolves payment provider & initial settlement status.
/// When `allow_sandbox_payments` is false (prod), simulated online gateways are refused.
fn resolve_payment_settlement(
    requested: PaymentMethod,
    total_minor: i64,
    now: DateTime<Utc>,
    allow_sandbox_payments: bool,
) -> Result<PaymentSettlement, AppError> {
    if total_minor == 0 {
        let method = if requested == PaymentMethod::Voucher {
            PaymentMethod::Voucher
        } else {
            PaymentMethod::Free
        };
        return Ok(PaymentSettlement {
            method,
            provider: "none",
            status: PaymentStatus::Paid,
            external_payment_id: None,
            paid_at: Some(now),
        });
    }

    match requested {
        PaymentMethod::Blik | PaymentMethod::Card | PaymentMethod::Transfer => {
            if !allow_sandbox_payments {
                return Err(AppError::ServiceUnavailable(
                    "Płatności online nie są jeszcze aktywne w tym środowisku. Wybierz płatność na miejscu lub skontaktuj się z administratorem."
                        .to_string(),
                ));
            }
            Ok(PaymentSettlement {
                method: requested,
                provider: "sandbox_upay",
                status: PaymentStatus::Paid,
                external_payment_id: Some(format!("sandbox_upay_{}", Uuid::new_v4().simple())),
                paid_at: Some(now),
            })
        }
        PaymentMethod::OnSite => Ok(PaymentSettlement {
            method: PaymentMethod::OnSite,
            provider: "on_site",
            status: PaymentStatus::PayOnSite,
            external_payment_id: None,
            paid_at: None,
        }),
        PaymentMethod::Free | PaymentMethod::Pass | PaymentMethod::Voucher => {
            Err(AppError::BadRequest(
                "Dla płatnych zajęć wybierz metodę płatności (BLIK, karta, przelew lub na miejscu)."
                    .to_string(),
            ))
        }
    }
}

/// Ensures general & group chat threads exist and enrolls the user in both.
async fn enroll_in_activity_chats(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    activity_id: Uuid,
    group_id: Uuid,
    group_name: &str,
    organizer_user_id: Uuid,
    user_id: Uuid,
    user_display_name: &str,
) -> Result<(), AppError> {
    let general_thread_id =
        chat_routes::ensure_general_thread(tx, activity_id, organizer_user_id).await?;
    chat_routes::enroll_member_in_thread(tx, general_thread_id, user_id, user_display_name).await?;

    let group_thread_id =
        chat_routes::ensure_group_thread(tx, activity_id, group_id, group_name, organizer_user_id)
            .await?;
    chat_routes::enroll_member_in_thread(tx, group_thread_id, user_id, user_display_name).await?;
    Ok(())
}

/// `GET /api/v1/bookings` — current user's bookings (newest sessions first).
pub async fn list_bookings(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<BookingListResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    let sql = format!(
        "{BOOKING_SUMMARY_SELECT}
         WHERE b.user_id = $1 AND b.user_deleted_at IS NULL
         ORDER BY (b.user_archived_at IS NOT NULL) ASC, s.starts_at DESC, b.created_at DESC
         LIMIT 200"
    );
    let rows = sqlx::query_as::<_, BookingSummaryRow>(AssertSqlSafe(sql))
        .bind(user_id)
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let now = Utc::now();
    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        items.push(into_booking_summary(row, now)?);
    }

    Ok(Json(BookingListResponse { items }))
}

/// Redeems a single session seat using an active `user_passes` entry inside a single transaction.
async fn redeem_booking_with_pass(
    pool: &PgPool,
    user: &AuthUserResponse,
    session_id: Uuid,
    participant_id: Uuid,
    user_pass_id: Uuid,
) -> Result<BookingSummary, AppError> {
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let now = Utc::now();

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let owns_participant: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM participants WHERE id = $1 AND owner_user_id = $2)",
    )
    .bind(participant_id)
    .bind(user_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;
    if !owns_participant {
        return Err(AppError::NotFound);
    }

    #[derive(sqlx::FromRow)]
    struct LockedPassRow {
        id: Uuid,
        organizer_id: Uuid,
        activity_id: Option<Uuid>,
        participant_id: Option<Uuid>,
        pass_kind: String,
        remaining_credits: Option<i32>,
        expires_at: DateTime<Utc>,
        status: String,
    }

    let pass = sqlx::query_as::<_, LockedPassRow>(
        "SELECT id, organizer_id, activity_id, participant_id, pass_kind, remaining_credits, expires_at, status
         FROM user_passes
         WHERE id = $1 AND user_id = $2
         FOR UPDATE",
    )
    .bind(user_pass_id)
    .bind(user_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or_else(|| AppError::NotFound)?;

    let session = sqlx::query_as::<_, BookableSessionRow>(
        "SELECT
            s.id,
            s.group_id,
            g.name AS group_name,
            g.activity_id,
            a.organizer_id,
            op.user_id AS organizer_user_id,
            s.starts_at,
            s.ends_at,
            s.status AS session_status,
            s.capacity_override,
            g.capacity AS group_capacity,
            g.is_active AS group_is_active,
            g.allow_single_session_booking,
            a.status AS activity_status,
            a.price_minor,
            a.currency,
            a.cancellation_policy,
            a.free_cancellation_hours,
            a.sibling_discount_percent AS activity_sibling_pct,
            op.sibling_discount_percent AS org_sibling_pct
         FROM activity_sessions s
         INNER JOIN activity_groups g ON g.id = s.group_id
         INNER JOIN activities a ON a.id = g.activity_id
         INNER JOIN organizer_profiles op ON op.id = a.organizer_id
         INNER JOIN users ou ON ou.id = op.user_id AND ou.is_active = TRUE
         WHERE s.id = $1
           AND op.verification_status NOT IN ('suspended', 'rejected')
         FOR UPDATE OF s",
    )
    .bind(session_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    if session.organizer_user_id == user_id {
        return Err(AppError::Forbidden(
            "Organizator nie może rezerwować miejsc na własne zajęcia.".to_string(),
        ));
    }
    if session.session_status != "scheduled" || session.starts_at <= now {
        return Err(AppError::Conflict(
            "Wybrany termin nie jest już dostępny.".to_string(),
        ));
    }
    if !session.group_is_active || session.activity_status != "published" {
        return Err(AppError::Conflict(
            "Zapisy na wybraną grupę są zamknięte.".to_string(),
        ));
    }
    if !session.allow_single_session_booking {
        return Err(AppError::Conflict(
            "Ta grupa przyjmuje wyłącznie zapisy na cały cykl zajęć.".to_string(),
        ));
    }

    // Validate pass applicability
    if pass.status != "active" || pass.expires_at <= now {
        return Err(AppError::Conflict(
            "Wybrany karnet wygasł lub nie jest aktywny.".to_string(),
        ));
    }
    if pass.expires_at < session.starts_at {
        return Err(AppError::Conflict(
            "Karnet traci ważność przed datą wybranego terminu zajęć.".to_string(),
        ));
    }
    if pass.organizer_id != session.organizer_id {
        return Err(AppError::BadRequest(
            "Ten karnet nie obowiązuje u tego organizatora.".to_string(),
        ));
    }
    if let Some(scoped_activity_id) = pass.activity_id
        && scoped_activity_id != session.activity_id
    {
        return Err(AppError::BadRequest(
            "Ten karnet dotyczy innych zajęć.".to_string(),
        ));
    }
    if let Some(locked_pid) = pass.participant_id
        && locked_pid != participant_id
    {
        return Err(AppError::BadRequest(
            "Ten karnet jest przypisany do innego uczestnika.".to_string(),
        ));
    }

    if pass.pass_kind == "pack" {
        let rem = pass.remaining_credits.unwrap_or(0);
        if rem <= 0 {
            return Err(AppError::Conflict(
                "Na tym karnecie nie ma już dostępnych wejść.".to_string(),
            ));
        }
        let next_rem = rem - 1;
        let next_status = if next_rem == 0 { "exhausted" } else { "active" };
        sqlx::query(
            "UPDATE user_passes
             SET remaining_credits = $2, status = $3, updated_at = NOW()
             WHERE id = $1",
        )
        .bind(pass.id)
        .bind(next_rem)
        .bind(next_status)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    } else {
        // Prevent double-booking overlapping sessions on an unlimited pass.
        let overlaps: bool = sqlx::query_scalar(
            "SELECT EXISTS(
                SELECT 1
                FROM bookings b
                INNER JOIN activity_sessions s2 ON s2.id = b.session_id
                WHERE b.user_pass_id = $1
                  AND b.status IN ('confirmed', 'attended')
                  AND s2.starts_at < $3
                  AND s2.ends_at > $2
             )",
        )
        .bind(pass.id)
        .bind(session.starts_at)
        .bind(session.ends_at)
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
        if overlaps {
            return Err(AppError::Conflict(
                "Ten karnet OPEN ma już rezerwację w nakładających się godzinach.".to_string(),
            ));
        }
    }

    let confirmed_count = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM bookings WHERE session_id = $1 AND status IN ('confirmed', 'attended')",
    )
    .bind(session.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;
    let capacity = i64::from(session.capacity_override.unwrap_or(session.group_capacity));
    if confirmed_count + 1 > capacity {
        return Err(AppError::Conflict(
            "Brak wolnych miejsc na ten termin.".to_string(),
        ));
    }

    let insert_result = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO bookings
            (user_id, activity_id, group_id, session_id, participant_id, price_minor,
             original_price_minor, currency, payment_method, payment_status, user_pass_id,
             cancellation_policy_snapshot, free_cancellation_hours_snapshot)
         VALUES ($1, $2, $3, $4, $5, 0, $6, $7, 'pass', 'paid', $8, $9, $10)
         RETURNING id",
    )
    .bind(user_id)
    .bind(session.activity_id)
    .bind(session.group_id)
    .bind(session.id)
    .bind(participant_id)
    .bind(session.price_minor)
    .bind(&session.currency)
    .bind(pass.id)
    .bind(&session.cancellation_policy)
    .bind(session.free_cancellation_hours)
    .fetch_one(&mut *tx)
    .await;

    let booking_id = match insert_result {
        Ok(id) => id,
        Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23505") => {
            return Err(AppError::Conflict(
                "Ten uczestnik ma już rezerwację na ten termin.".to_string(),
            ));
        }
        Err(err) => return Err(AppError::Internal(err.into())),
    };

    let ledger_delta = if pass.pass_kind == "pack" { -1 } else { 0 };
    sqlx::query(
        "INSERT INTO pass_ledger (user_pass_id, booking_id, delta, reason, note)
         VALUES ($1, $2, $3, 'redemption', $4)",
    )
    .bind(pass.id)
    .bind(booking_id)
    .bind(ledger_delta)
    .bind(format!("Rezerwacja terminu ({})", session.group_name))
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    sqlx::query("DELETE FROM session_waitlist WHERE session_id = $1 AND participant_id = $2")
        .bind(session.id)
        .bind(participant_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    enroll_in_activity_chats(
        &mut tx,
        session.activity_id,
        session.group_id,
        &session.group_name,
        session.organizer_user_id,
        user_id,
        &user.display_name,
    )
    .await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    load_booking_summary(pool, user_id, booking_id).await
}

struct CheckoutOptions {
    items: Vec<CheckoutItemRequest>,
    series_enrollments: Vec<CheckoutSeriesRequest>,
    pass_purchases: Vec<CheckoutPassPurchaseRequest>,
    requested_payment_method: PaymentMethod,
    expected_total_minor: Option<i64>,
    promo_code: Option<String>,
    accepted_terms: Option<bool>,
    guardian_consent: Option<bool>,
    invoice_requested: bool,
    invoice_details: Option<InvoiceDetailsDto>,
}

/// Core transactional checkout shared by single booking (`POST /api/v1/bookings`)
/// and multi-item cart checkout (`POST /api/v1/bookings/checkout`).
async fn execute_checkout(
    pool: &PgPool,
    user: &AuthUserResponse,
    opts: CheckoutOptions,
    allow_sandbox_payments: bool,
) -> Result<CheckoutResponse, AppError> {
    let total_entries =
        opts.items.len() + opts.series_enrollments.len() + opts.pass_purchases.len();
    if total_entries == 0 {
        return Err(AppError::BadRequest(
            "Koszyk jest pusty — dodaj zajęcia, cykl lub karnet.".to_string(),
        ));
    }
    if total_entries > MAX_CHECKOUT_ITEMS {
        return Err(AppError::BadRequest(format!(
            "Jednorazowo możesz opłacić maksymalnie {MAX_CHECKOUT_ITEMS} pozycji w koszyku."
        )));
    }
    if opts.accepted_terms == Some(false) {
        return Err(AppError::BadRequest(
            "Akceptacja regulaminu i polityki anulacji jest wymagana.".to_string(),
        ));
    }

    let invoice_details = if opts.invoice_requested {
        let details = opts.invoice_details.ok_or_else(|| {
            AppError::BadRequest("Podaj dane nabywcy do wystawienia faktury.".to_string())
        })?;
        Some(
            details
                .normalize()
                .map_err(|msg| AppError::BadRequest(msg.to_string()))?,
        )
    } else {
        None
    };

    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    // Parse & deduplicate inputs before opening transaction.
    let mut single_pairs: Vec<(Uuid, Uuid)> = Vec::with_capacity(opts.items.len());
    let mut seen_session_participant: HashSet<(Uuid, Uuid)> = HashSet::new();
    let mut all_participant_ids: Vec<Uuid> = Vec::new();
    let mut push_pid = |pid: Uuid| {
        if !all_participant_ids.contains(&pid) {
            all_participant_ids.push(pid);
        }
    };

    for item in opts.items {
        let session_id = parse_uuid(&item.session_id, "terminu")?;
        let participant_id = parse_uuid(&item.participant_id, "uczestnika")?;
        if !seen_session_participant.insert((session_id, participant_id)) {
            return Err(AppError::Conflict(
                "Koszyk zawiera zduplikowany zapis tego samego uczestnika na ten sam termin."
                    .to_string(),
            ));
        }
        single_pairs.push((session_id, participant_id));
        push_pid(participant_id);
    }

    let mut series_pairs: Vec<(Uuid, Uuid)> = Vec::with_capacity(opts.series_enrollments.len());
    let mut seen_group_participant: HashSet<(Uuid, Uuid)> = HashSet::new();
    for series in opts.series_enrollments {
        let group_id = parse_uuid(&series.group_id, "grupy")?;
        let participant_id = parse_uuid(&series.participant_id, "uczestnika")?;
        if !seen_group_participant.insert((group_id, participant_id)) {
            return Err(AppError::Conflict(
                "Koszyk zawiera zduplikowany zapis tego samego uczestnika na ten sam cykl."
                    .to_string(),
            ));
        }
        series_pairs.push((group_id, participant_id));
        push_pid(participant_id);
    }

    let mut pass_items: Vec<(Uuid, Option<Uuid>)> = Vec::with_capacity(opts.pass_purchases.len());
    for pass in opts.pass_purchases {
        let pass_offer_id = parse_uuid(&pass.pass_offer_id, "karnetu")?;
        let pid = match pass.participant_id.as_deref() {
            Some(raw) if !raw.trim().is_empty() => {
                let p = parse_uuid(raw, "uczestnika")?;
                push_pid(p);
                Some(p)
            }
            _ => None,
        };
        pass_items.push((pass_offer_id, pid));
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    // Verify participant ownership + check if any minor participant requires guardian consent.
    #[derive(sqlx::FromRow)]
    struct OwnedParticipant {
        birth_year: Option<i16>,
        is_self: bool,
    }
    let owned_participants = if !all_participant_ids.is_empty() {
        sqlx::query_as::<_, OwnedParticipant>(
            "SELECT birth_year, is_self
             FROM participants
             WHERE owner_user_id = $1 AND id = ANY($2)",
        )
        .bind(user_id)
        .bind(&all_participant_ids)
        .fetch_all(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
    } else {
        Vec::new()
    };

    if owned_participants.len() != all_participant_ids.len() {
        return Err(AppError::NotFound);
    }

    let now = Utc::now();
    let current_year = now.year() as i16;
    let has_minor = owned_participants.iter().any(|p| {
        !p.is_self
            || p.birth_year
                .is_some_and(|by| current_year.saturating_sub(by) < 18)
    });
    if has_minor && opts.guardian_consent == Some(false) {
        return Err(AppError::BadRequest(
            "Dla nieletniego uczestnika wymagane jest potwierdzenie zgody opiekuna prawnego."
                .to_string(),
        ));
    }

    // Resolve series upcoming session IDs and collect ALL session IDs to lock deterministically.
    #[derive(sqlx::FromRow)]
    struct SeriesGroupMeta {
        id: Uuid,
        activity_id: Uuid,
        organizer_id: Uuid,
        organizer_user_id: Uuid,
        is_active: bool,
        allow_series_enrollment: bool,
        series_price_minor: Option<i64>,
        series_discount_percent: i16,
        activity_status: String,
        price_minor: i64,
        currency: String,
        activity_sibling_pct: i16,
        org_sibling_pct: i16,
    }

    struct ResolvedSeries {
        group: SeriesGroupMeta,
        participant_id: Uuid,
        session_ids: Vec<Uuid>,
        original_total_minor: i64,
    }

    let mut resolved_series: Vec<ResolvedSeries> = Vec::with_capacity(series_pairs.len());
    let mut requested_per_session: BTreeMap<Uuid, Vec<Uuid>> = BTreeMap::new();

    for &(session_id, participant_id) in &single_pairs {
        requested_per_session
            .entry(session_id)
            .or_default()
            .push(participant_id);
    }

    for &(group_id, participant_id) in &series_pairs {
        let group = sqlx::query_as::<_, SeriesGroupMeta>(
            "SELECT
                g.id,
                g.activity_id,
                a.organizer_id,
                op.user_id AS organizer_user_id,
                g.is_active,
                g.allow_series_enrollment,
                g.series_price_minor,
                g.series_discount_percent,
                a.status AS activity_status,
                a.price_minor,
                a.currency,
                a.sibling_discount_percent AS activity_sibling_pct,
                op.sibling_discount_percent AS org_sibling_pct
             FROM activity_groups g
             INNER JOIN activities a ON a.id = g.activity_id
             INNER JOIN organizer_profiles op ON op.id = a.organizer_id
             INNER JOIN users ou ON ou.id = op.user_id AND ou.is_active = TRUE
             WHERE g.id = $1
               AND op.verification_status NOT IN ('suspended', 'rejected')",
        )
        .bind(group_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
        .ok_or(AppError::NotFound)?;

        if group.organizer_user_id == user_id {
            return Err(AppError::Forbidden(
                "Organizator nie może rezerwować miejsc na własne zajęcia.".to_string(),
            ));
        }
        if !group.is_active || group.activity_status != "published" {
            return Err(AppError::Conflict(
                "Zapisy na wybraną grupę są zamknięte.".to_string(),
            ));
        }
        if !group.allow_series_enrollment {
            return Err(AppError::Conflict(
                "Ta grupa nie obsługuje zapisu na cały cykl.".to_string(),
            ));
        }

        let session_ids: Vec<Uuid> = sqlx::query_scalar(
            "SELECT id
             FROM activity_sessions
             WHERE group_id = $1 AND status = 'scheduled' AND starts_at > $2
             ORDER BY starts_at ASC",
        )
        .bind(group_id)
        .bind(now)
        .fetch_all(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        if session_ids.is_empty() {
            return Err(AppError::Conflict(
                "Wybrana grupa nie ma już nadchodzących terminów do zapisu w cyklu.".to_string(),
            ));
        }

        for &sid in &session_ids {
            if !seen_session_participant.insert((sid, participant_id)) {
                return Err(AppError::Conflict(
                    "Wybrany uczestnik ma w koszyku zarówno pojedynczy termin, jak i cały cykl tej samej grupy."
                        .to_string(),
                ));
            }
            requested_per_session
                .entry(sid)
                .or_default()
                .push(participant_id);
        }

        let original_total_minor = compute_series_total_minor(
            group.price_minor,
            session_ids.len() as i32,
            group.series_price_minor,
            group.series_discount_percent,
        );
        resolved_series.push(ResolvedSeries {
            group,
            participant_id,
            session_ids,
            original_total_minor,
        });
    }

    // Lock all distinct sessions in deterministic UUID order (BTreeMap).
    let mut locked_sessions: BTreeMap<Uuid, BookableSessionRow> = BTreeMap::new();
    let mut order_currency: Option<String> = None;

    for (&session_id, session_participants) in &requested_per_session {
        let session = sqlx::query_as::<_, BookableSessionRow>(
            "SELECT
                s.id,
                s.group_id,
                g.name AS group_name,
                g.activity_id,
                a.organizer_id,
                op.user_id AS organizer_user_id,
                s.starts_at,
                s.ends_at,
                s.status AS session_status,
                s.capacity_override,
                g.capacity AS group_capacity,
                g.is_active AS group_is_active,
                g.allow_single_session_booking,
                a.status AS activity_status,
                a.price_minor,
                a.currency,
                a.cancellation_policy,
                a.free_cancellation_hours,
                a.sibling_discount_percent AS activity_sibling_pct,
                op.sibling_discount_percent AS org_sibling_pct
             FROM activity_sessions s
             INNER JOIN activity_groups g ON g.id = s.group_id
             INNER JOIN activities a ON a.id = g.activity_id
             INNER JOIN organizer_profiles op ON op.id = a.organizer_id
             INNER JOIN users ou ON ou.id = op.user_id AND ou.is_active = TRUE
             WHERE s.id = $1
               AND op.verification_status NOT IN ('suspended', 'rejected')
             FOR UPDATE OF s",
        )
        .bind(session_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
        .ok_or(AppError::NotFound)?;

        if session.organizer_user_id == user_id {
            return Err(AppError::Forbidden(
                "Organizator nie może rezerwować miejsc na własne zajęcia.".to_string(),
            ));
        }
        if session.session_status != "scheduled" {
            return Err(AppError::Conflict(
                "Jeden z wybranych terminów nie jest już dostępny.".to_string(),
            ));
        }
        if session.starts_at <= now {
            return Err(AppError::Conflict(
                "Nie można zarezerwować terminu, który już się rozpoczął.".to_string(),
            ));
        }
        if !session.group_is_active || session.activity_status != "published" {
            return Err(AppError::Conflict(
                "Zapisy na wybraną grupę są zamknięte.".to_string(),
            ));
        }

        let confirmed_count = sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM bookings WHERE session_id = $1 AND status IN ('confirmed', 'attended')",
        )
        .bind(session.id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        let capacity = i64::from(session.capacity_override.unwrap_or(session.group_capacity));
        let needed = session_participants.len() as i64;
        if confirmed_count + needed > capacity {
            return Err(AppError::Conflict(if needed > 1 {
                "Brak wystarczającej liczby wolnych miejsc na jeden z wybranych terminów."
                    .to_string()
            } else {
                "Brak wolnych miejsc na ten termin.".to_string()
            }));
        }

        let curr = session.currency.trim().to_ascii_uppercase();
        if let Some(ref existing) = order_currency {
            if existing != &curr {
                return Err(AppError::BadRequest(
                    "Wszystkie pozycje w jednym zamówieniu muszą mieć tę samą walutę."
                        .to_string(),
                ));
            }
        } else {
            order_currency = Some(curr);
        }

        locked_sessions.insert(session_id, session);
    }

    // Verify direct single-session bookings are allowed on their groups.
    for &(session_id, _) in &single_pairs {
        if let Some(s) = locked_sessions.get(&session_id)
            && !s.allow_single_session_booking
        {
            return Err(AppError::Conflict(
                "Jedna z wybranych grup wymaga zapisu na cały cykl zajęć.".to_string(),
            ));
        }
    }

    // Load pass offers to purchase.
    #[derive(sqlx::FromRow)]
    struct LockedPassOffer {
        id: Uuid,
        organizer_id: Uuid,
        organizer_user_id: Uuid,
        activity_id: Option<Uuid>,
        name: String,
        pass_kind: String,
        total_credits: Option<i32>,
        validity_days: i32,
        price_minor: i64,
        currency: String,
    }

    let mut resolved_passes: Vec<(LockedPassOffer, Option<Uuid>)> =
        Vec::with_capacity(pass_items.len());
    for &(offer_id, participant_id) in &pass_items {
        let offer = sqlx::query_as::<_, LockedPassOffer>(
            "SELECT
                po.id,
                po.organizer_id,
                op.user_id AS organizer_user_id,
                po.activity_id,
                po.name,
                po.pass_kind,
                po.total_credits,
                po.validity_days,
                po.price_minor,
                po.currency
             FROM pass_offers po
             INNER JOIN organizer_profiles op ON op.id = po.organizer_id
             INNER JOIN users ou ON ou.id = op.user_id AND ou.is_active = TRUE
             WHERE po.id = $1
               AND po.is_active = TRUE
               AND op.verification_status NOT IN ('suspended', 'rejected')",
        )
        .bind(offer_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
        .ok_or(AppError::NotFound)?;

        if offer.organizer_user_id == user_id {
            return Err(AppError::Forbidden(
                "Organizator nie może kupować własnych karnetów.".to_string(),
            ));
        }

        let curr = offer.currency.trim().to_ascii_uppercase();
        if let Some(ref existing) = order_currency {
            if existing != &curr {
                return Err(AppError::BadRequest(
                    "Wszystkie pozycje w jednym zamówieniu muszą mieć tę samą walutę."
                        .to_string(),
                ));
            }
        } else {
            order_currency = Some(curr);
        }

        resolved_passes.push((offer, participant_id));
    }

    let currency = order_currency.unwrap_or_else(|| "PLN".to_string());

    // Build unified DiscountableLines to evaluate sibling discounts + promo/voucher identically to quote!
    let mut discount_lines: Vec<DiscountableLine> = Vec::with_capacity(
        single_pairs.len() + resolved_series.len() + resolved_passes.len(),
    );
    for &(sid, pid) in &single_pairs {
        let s = locked_sessions
            .get(&sid)
            .ok_or_else(|| AppError::Internal(anyhow!("missing locked session")))?;
        discount_lines.push(DiscountableLine {
            organizer_id: s.organizer_id,
            activity_id: Some(s.activity_id),
            participant_id: Some(pid),
            original_minor: s.price_minor,
            sibling_discount_percent: s.activity_sibling_pct.max(s.org_sibling_pct),
            eligible_for_sibling: true,
        });
    }
    for rs in &resolved_series {
        discount_lines.push(DiscountableLine {
            organizer_id: rs.group.organizer_id,
            activity_id: Some(rs.group.activity_id),
            participant_id: Some(rs.participant_id),
            original_minor: rs.original_total_minor,
            sibling_discount_percent: rs.group.activity_sibling_pct.max(rs.group.org_sibling_pct),
            eligible_for_sibling: true,
        });
    }
    for (offer, pid) in &resolved_passes {
        discount_lines.push(DiscountableLine {
            organizer_id: offer.organizer_id,
            activity_id: offer.activity_id,
            participant_id: *pid,
            original_minor: offer.price_minor,
            sibling_discount_percent: 0,
            eligible_for_sibling: false,
        });
    }

    let sibling_discounts = compute_sibling_discounts(&discount_lines);
    let subtotal_minor: i64 = discount_lines.iter().map(|l| l.original_minor).sum();
    let sibling_discount_minor: i64 = sibling_discounts.iter().sum();

    // Evaluate and lock optional promo code / gift voucher.
    let mut promo_discount_minor: i64 = 0;
    let mut applied_promo_id: Option<Uuid> = None;
    let mut applied_promo_code: Option<String> = None;
    let mut applied_promo_kind: Option<PromoCodeKindDto> = None;

    if let Some(raw_code) = opts
        .promo_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let normalized = normalize_promo_code(raw_code)
            .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

        let promo_row = sqlx::query_as::<_, PromoEvalRow>(
            "SELECT
                id, organizer_id, activity_id, code, kind,
                discount_percent, discount_minor, remaining_balance_minor,
                currency, min_order_minor, max_uses, used_count,
                valid_from, valid_until, is_active
             FROM promo_codes
             WHERE LOWER(code) = LOWER($1)
             FOR UPDATE",
        )
        .bind(&normalized)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
        .ok_or_else(|| {
            AppError::BadRequest("Nie znaleziono takiego kodu rabatowego ani vouchera.".to_string())
        })?;

        let outcome = evaluate_promo_row(
            &promo_row,
            &discount_lines,
            &sibling_discounts,
            &currency,
            now,
        )
        .map_err(AppError::BadRequest)?;

        promo_discount_minor = outcome.discount_minor;
        applied_promo_id = Some(outcome.promo_id);
        applied_promo_code = Some(outcome.code);
        applied_promo_kind = Some(outcome.kind);
    }

    let total_minor = subtotal_minor
        .saturating_sub(sibling_discount_minor)
        .saturating_sub(promo_discount_minor)
        .max(0);

    if let Some(expected) = opts.expected_total_minor
        && expected != total_minor
    {
        return Err(AppError::Conflict(format!(
            "Cena wybranych pozycji uległa zmianie (aktualna suma: {:.2} {}). Odśwież koszyk i potwierdź płatność ponownie.",
            total_minor as f64 / 100.0,
            currency
        )));
    }

    // Paid pass purchases require online payment (prevent unpaid pass credit abuse).
    if !resolved_passes.is_empty()
        && total_minor > 0
        && opts.requested_payment_method == PaymentMethod::OnSite
    {
        return Err(AppError::BadRequest(
            "Zakup karnetu wymaga płatności online (BLIK, karta lub przelew).".to_string(),
        ));
    }

    let requested_for_settlement = if total_minor == 0 && promo_discount_minor > 0 {
        PaymentMethod::Voucher
    } else {
        opts.requested_payment_method
    };

    let PaymentSettlement {
        method: effective_method,
        provider,
        status: payment_status,
        external_payment_id,
        paid_at,
    } = resolve_payment_settlement(
        requested_for_settlement,
        total_minor,
        now,
        allow_sandbox_payments,
    )?;

    // Cap unpaid future on-site reservations per account to prevent seat-hoarding DoS.
    if effective_method == PaymentMethod::OnSite {
        sqlx::query("SELECT id FROM users WHERE id = $1 FOR UPDATE")
            .bind(user_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        let active_on_site: i64 = sqlx::query_scalar(
            "SELECT COUNT(*)::BIGINT
             FROM bookings b
             INNER JOIN activity_sessions s ON s.id = b.session_id
             WHERE b.user_id = $1
               AND b.status = 'confirmed'
               AND b.payment_method = 'on_site'
               AND s.starts_at > NOW()",
        )
        .bind(user_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        let new_on_site = requested_per_session
            .values()
            .map(|v| v.len() as i64)
            .sum::<i64>();
        if active_on_site + new_on_site > MAX_ACTIVE_ON_SITE_BOOKINGS {
            return Err(AppError::Conflict(format!(
                "Możesz mieć jednocześnie maksymalnie {MAX_ACTIVE_ON_SITE_BOOKINGS} aktywnych rezerwacji z płatnością na miejscu."
            )));
        }
    }

    // Compute per-line post-sibling, post-promo final prices proportionally so line sums == total_minor.
    let post_sibling: Vec<i64> = discount_lines
        .iter()
        .enumerate()
        .map(|(i, l)| l.original_minor.saturating_sub(sibling_discounts[i]))
        .collect();
    let post_sibling_sum: i64 = post_sibling.iter().sum();
    let mut final_line_prices = post_sibling.clone();
    if promo_discount_minor > 0 && post_sibling_sum > 0 {
        let mut remaining_promo = promo_discount_minor;
        for (i, price) in final_line_prices.iter_mut().enumerate() {
            if remaining_promo <= 0 {
                break;
            }
            let share = if i + 1 == post_sibling.len() {
                remaining_promo.min(*price)
            } else {
                ((*price as i128 * promo_discount_minor as i128) / post_sibling_sum as i128) as i64
            };
            let take = share.min(*price).min(remaining_promo);
            *price -= take;
            remaining_promo -= take;
        }
        // Distribute any rounding remainder across remaining positive lines.
        if remaining_promo > 0 {
            for price in final_line_prices.iter_mut() {
                if remaining_promo <= 0 {
                    break;
                }
                let take = (*price).min(remaining_promo);
                *price -= take;
                remaining_promo -= take;
            }
        }
    }

    let invoice_number = if opts.invoice_requested {
        Some(generate_invoice_number(now))
    } else {
        None
    };
    let terms_accepted_at = if opts.accepted_terms.unwrap_or(true) {
        Some(now)
    } else {
        None
    };
    let guardian_consent_at = if has_minor && opts.guardian_consent.unwrap_or(true) {
        Some(now)
    } else {
        None
    };

    // Insert order record.
    let mut order_number = String::new();
    let mut order_row: Option<(Uuid, DateTime<Utc>)> = None;
    for _ in 0..5 {
        let candidate = generate_order_number(now);
        let attempt = sqlx::query_as::<_, (Uuid, DateTime<Utc>)>(
            "INSERT INTO orders
                (order_number, user_id, subtotal_minor, sibling_discount_minor, promo_discount_minor,
                 promo_code_id, promo_code_snapshot, total_minor, currency, payment_method,
                 payment_provider, payment_status, external_payment_id, paid_at,
                 terms_accepted_at, guardian_consent_at, invoice_requested, invoice_number,
                 invoice_buyer_name, invoice_tax_id, invoice_street, invoice_postal_code,
                 invoice_city, invoice_country_code)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24)
             RETURNING id, created_at",
        )
        .bind(&candidate)
        .bind(user_id)
        .bind(subtotal_minor)
        .bind(sibling_discount_minor)
        .bind(promo_discount_minor)
        .bind(applied_promo_id)
        .bind(&applied_promo_code)
        .bind(total_minor)
        .bind(&currency)
        .bind(effective_method.as_str())
        .bind(provider)
        .bind(payment_status.as_str())
        .bind(&external_payment_id)
        .bind(paid_at)
        .bind(terms_accepted_at)
        .bind(guardian_consent_at)
        .bind(opts.invoice_requested)
        .bind(&invoice_number)
        .bind(invoice_details.as_ref().map(|d| d.buyer_name.as_str()))
        .bind(invoice_details.as_ref().and_then(|d| d.tax_id.as_deref()))
        .bind(invoice_details.as_ref().map(|d| d.street.as_str()))
        .bind(invoice_details.as_ref().map(|d| d.postal_code.as_str()))
        .bind(invoice_details.as_ref().map(|d| d.city.as_str()))
        .bind(invoice_details.as_ref().map(|d| d.country_code.as_str()))
        .fetch_one(&mut *tx)
        .await;

        match attempt {
            Ok(row) => {
                order_number = candidate;
                order_row = Some(row);
                break;
            }
            Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23505") => {
                continue;
            }
            Err(err) => return Err(AppError::Internal(err.into())),
        }
    }
    let (order_id, order_created_at) = order_row
        .ok_or_else(|| AppError::Internal(anyhow!("failed to allocate unique order_number")))?;

    // Deduct promo code usage / gift voucher balance atomically.
    if let Some(promo_id) = applied_promo_id {
        if applied_promo_kind == Some(PromoCodeKindDto::GiftVoucher) {
            sqlx::query(
                "UPDATE promo_codes
                 SET used_count = used_count + 1,
                     remaining_balance_minor = GREATEST(0, COALESCE(remaining_balance_minor, 0) - $2)
                 WHERE id = $1",
            )
            .bind(promo_id)
            .bind(promo_discount_minor)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
        } else {
            sqlx::query("UPDATE promo_codes SET used_count = used_count + 1 WHERE id = $1")
                .bind(promo_id)
                .execute(&mut *tx)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;
        }

        sqlx::query(
            "INSERT INTO promo_code_redemptions (promo_code_id, order_id, user_id, discount_minor)
             VALUES ($1, $2, $3, $4)",
        )
        .bind(promo_id)
        .bind(order_id)
        .bind(user_id)
        .bind(promo_discount_minor)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    let mut booking_ids: Vec<Uuid> = Vec::new();
    let mut created_pass_ids: Vec<Uuid> = Vec::new();
    let mut enrolled_groups: HashSet<Uuid> = HashSet::new();
    let mut line_cursor = 0usize;

    // 1. Insert single-session bookings.
    for (session_id, participant_id) in &single_pairs {
        let session = locked_sessions
            .get(session_id)
            .ok_or_else(|| AppError::Internal(anyhow!("missing locked session")))?;
        let final_price = final_line_prices[line_cursor];
        line_cursor += 1;

        let item_method = if final_price == 0 {
            if session.price_minor > 0 && promo_discount_minor > 0 {
                PaymentMethod::Voucher
            } else {
                PaymentMethod::Free
            }
        } else {
            effective_method
        };
        let item_status = if final_price == 0 {
            PaymentStatus::Paid
        } else {
            payment_status
        };

        let insert_result = sqlx::query_scalar::<_, Uuid>(
            "INSERT INTO bookings
                (user_id, activity_id, group_id, session_id, participant_id, price_minor,
                 original_price_minor, currency, order_id, payment_method, payment_status,
                 cancellation_policy_snapshot, free_cancellation_hours_snapshot)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
             RETURNING id",
        )
        .bind(user_id)
        .bind(session.activity_id)
        .bind(session.group_id)
        .bind(session.id)
        .bind(*participant_id)
        .bind(final_price)
        .bind(session.price_minor)
        .bind(&session.currency)
        .bind(order_id)
        .bind(item_method.as_str())
        .bind(item_status.as_str())
        .bind(&session.cancellation_policy)
        .bind(session.free_cancellation_hours)
        .fetch_one(&mut *tx)
        .await;

        let booking_id = match insert_result {
            Ok(id) => id,
            Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23505") => {
                return Err(AppError::Conflict(
                    "Ten uczestnik ma już rezerwację na ten termin.".to_string(),
                ));
            }
            Err(err) => return Err(AppError::Internal(err.into())),
        };
        booking_ids.push(booking_id);

        sqlx::query("DELETE FROM session_waitlist WHERE session_id = $1 AND participant_id = $2")
            .bind(session.id)
            .bind(*participant_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        if enrolled_groups.insert(session.group_id) {
            enroll_in_activity_chats(
                &mut tx,
                session.activity_id,
                session.group_id,
                &session.group_name,
                session.organizer_user_id,
                user_id,
                &user.display_name,
            )
            .await?;
        }
    }

    // 2. Insert series enrollments + all cycle session bookings.
    for rs in &resolved_series {
        let final_series_total = final_line_prices[line_cursor];
        line_cursor += 1;

        let series_id = sqlx::query_scalar::<_, Uuid>(
            "INSERT INTO series_enrollments
                (order_id, user_id, activity_id, group_id, participant_id, sessions_count, total_minor, currency)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING id",
        )
        .bind(order_id)
        .bind(user_id)
        .bind(rs.group.activity_id)
        .bind(rs.group.id)
        .bind(rs.participant_id)
        .bind(rs.session_ids.len() as i32)
        .bind(final_series_total)
        .bind(&rs.group.currency)
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        let per_session_prices = split_minor_amount(final_series_total, rs.session_ids.len());
        let per_session_original = split_minor_amount(rs.original_total_minor, rs.session_ids.len());

        for (idx, session_id) in rs.session_ids.iter().enumerate() {
            let session = locked_sessions
                .get(session_id)
                .ok_or_else(|| AppError::Internal(anyhow!("missing locked series session")))?;
            let seat_price = per_session_prices[idx];
            let orig_price = per_session_original[idx];
            let item_method = if seat_price == 0 {
                if orig_price > 0 && promo_discount_minor > 0 {
                    PaymentMethod::Voucher
                } else {
                    PaymentMethod::Free
                }
            } else {
                effective_method
            };
            let item_status = if seat_price == 0 {
                PaymentStatus::Paid
            } else {
                payment_status
            };

            let insert_result = sqlx::query_scalar::<_, Uuid>(
                "INSERT INTO bookings
                    (user_id, activity_id, group_id, session_id, participant_id, price_minor,
                     original_price_minor, currency, order_id, payment_method, payment_status,
                     series_enrollment_id, cancellation_policy_snapshot, free_cancellation_hours_snapshot)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
                 RETURNING id",
            )
            .bind(user_id)
            .bind(session.activity_id)
            .bind(session.group_id)
            .bind(session.id)
            .bind(rs.participant_id)
            .bind(seat_price)
            .bind(orig_price)
            .bind(&session.currency)
            .bind(order_id)
            .bind(item_method.as_str())
            .bind(item_status.as_str())
            .bind(series_id)
            .bind(&session.cancellation_policy)
            .bind(session.free_cancellation_hours)
            .fetch_one(&mut *tx)
            .await;

            let booking_id = match insert_result {
                Ok(id) => id,
                Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23505") => {
                    return Err(AppError::Conflict(
                        "Ten uczestnik ma już rezerwację na jeden z terminów w wybranym cyklu."
                            .to_string(),
                    ));
                }
                Err(err) => return Err(AppError::Internal(err.into())),
            };
            booking_ids.push(booking_id);

            sqlx::query("DELETE FROM session_waitlist WHERE session_id = $1 AND participant_id = $2")
                .bind(session.id)
                .bind(rs.participant_id)
                .execute(&mut *tx)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;

            if enrolled_groups.insert(session.group_id) {
                enroll_in_activity_chats(
                    &mut tx,
                    session.activity_id,
                    session.group_id,
                    &session.group_name,
                    session.organizer_user_id,
                    user_id,
                    &user.display_name,
                )
                .await?;
            }
        }
    }

    // 3. Issue purchased passes + credit ledger entries.
    for (offer, participant_id) in &resolved_passes {
        let final_pass_price = final_line_prices[line_cursor];
        line_cursor += 1;

        let expires_at = now + Duration::days(i64::from(offer.validity_days));
        let remaining_credits = if offer.pass_kind == "pack" {
            offer.total_credits
        } else {
            None
        };

        let pass_id = sqlx::query_scalar::<_, Uuid>(
            "INSERT INTO user_passes
                (pass_offer_id, organizer_id, activity_id, user_id, participant_id, order_id,
                 name, pass_kind, total_credits, remaining_credits, starts_at, expires_at,
                 price_minor, currency, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'active')
             RETURNING id",
        )
        .bind(offer.id)
        .bind(offer.organizer_id)
        .bind(offer.activity_id)
        .bind(user_id)
        .bind(*participant_id)
        .bind(order_id)
        .bind(&offer.name)
        .bind(&offer.pass_kind)
        .bind(offer.total_credits)
        .bind(remaining_credits)
        .bind(now)
        .bind(expires_at)
        .bind(final_pass_price)
        .bind(&offer.currency)
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        sqlx::query(
            "INSERT INTO pass_ledger (user_pass_id, booking_id, delta, reason, note)
             VALUES ($1, NULL, $2, 'purchase', $3)",
        )
        .bind(pass_id)
        .bind(offer.total_credits.unwrap_or(0))
        .bind(format!("Zakup karnetu ({order_number})"))
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        created_pass_ids.push(pass_id);
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let bookings = load_booking_summaries_by_ids(pool, user_id, &booking_ids).await?;
    let passes = if created_pass_ids.is_empty() {
        Vec::new()
    } else {
        load_user_passes_by_ids(pool, user_id, Some(&created_pass_ids)).await?
    };

    let order = OrderSummary {
        id: order_id.to_string(),
        order_number,
        subtotal_minor,
        sibling_discount_minor,
        promo_discount_minor,
        promo_code: applied_promo_code,
        total_minor,
        currency,
        payment_method: effective_method,
        payment_provider: provider.to_string(),
        payment_status,
        items_count: (bookings.len() + passes.len()) as i64,
        invoice_requested: opts.invoice_requested,
        invoice_number,
        paid_at: paid_at.map(|ts| ts.to_rfc3339()),
        created_at: order_created_at.to_rfc3339(),
    };

    Ok(CheckoutResponse {
        order,
        bookings,
        passes,
        redirect_url: None,
    })
}

/// `POST /api/v1/bookings` — reserve a single seat (either paid/on-site or redeemed via active pass).
pub async fn create_booking(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Json(payload): Json<CreateBookingRequest>,
) -> Result<(StatusCode, Json<BookingSummary>), AppError> {
    let pool = require_pg(&state)?;

    if let Some(raw_pass_id) = payload
        .user_pass_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let session_id = parse_uuid(&payload.session_id, "terminu")?;
        let participant_id = parse_uuid(&payload.participant_id, "uczestnika")?;
        let user_pass_id = parse_uuid(raw_pass_id, "karnetu")?;
        let summary =
            redeem_booking_with_pass(pool, &user, session_id, participant_id, user_pass_id).await?;
        return Ok((StatusCode::CREATED, Json(summary)));
    }

    let checkout = execute_checkout(
        pool,
        &user,
        CheckoutOptions {
            items: vec![CheckoutItemRequest {
                session_id: payload.session_id,
                participant_id: payload.participant_id,
            }],
            series_enrollments: Vec::new(),
            pass_purchases: Vec::new(),
            requested_payment_method: payload.payment_method.unwrap_or(PaymentMethod::OnSite),
            expected_total_minor: payload.expected_price_minor,
            promo_code: payload.promo_code,
            accepted_terms: payload.accepted_terms,
            guardian_consent: payload.guardian_consent,
            invoice_requested: false,
            invoice_details: None,
        },
        state.config.allow_sandbox_payments,
    )
    .await?;

    let summary = checkout
        .bookings
        .into_iter()
        .next()
        .ok_or_else(|| AppError::Internal(anyhow!("missing created booking summary")))?;
    Ok((StatusCode::CREATED, Json(summary)))
}

/// `POST /api/v1/bookings/checkout` — atomic multi-item cart checkout & payment settlement.
pub async fn checkout_cart(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Json(payload): Json<CheckoutRequest>,
) -> Result<(StatusCode, Json<CheckoutResponse>), AppError> {
    let pool = require_pg(&state)?;
    let response = execute_checkout(
        pool,
        &user,
        CheckoutOptions {
            items: payload.items,
            series_enrollments: payload.series_enrollments,
            pass_purchases: payload.pass_purchases,
            requested_payment_method: payload.payment_method,
            expected_total_minor: payload.expected_total_minor,
            promo_code: payload.promo_code,
            accepted_terms: payload.accepted_terms,
            guardian_consent: payload.guardian_consent,
            invoice_requested: payload.invoice_requested,
            invoice_details: payload.invoice_details,
        },
        state.config.allow_sandbox_payments,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(response)))
}

/// `GET /api/v1/orders` — current user's checkout orders and payment history.
pub async fn list_orders(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<OrderListResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    let rows = sqlx::query_as::<_, OrderSummaryRow>(
        "SELECT
            o.id,
            o.order_number,
            o.subtotal_minor,
            o.sibling_discount_minor,
            o.promo_discount_minor,
            o.promo_code_snapshot,
            o.total_minor,
            o.currency,
            o.payment_method,
            o.payment_provider,
            o.payment_status,
            (
                (SELECT COUNT(*)::BIGINT FROM bookings b WHERE b.order_id = o.id)
                + (SELECT COUNT(*)::BIGINT FROM user_passes up WHERE up.order_id = o.id)
            ) AS items_count,
            o.invoice_requested,
            o.invoice_number,
            o.paid_at,
            o.created_at
         FROM orders o
         WHERE o.user_id = $1
         ORDER BY o.created_at DESC
         LIMIT 100",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        items.push(into_order_summary(row)?);
    }
    Ok(Json(OrderListResponse { items }))
}

/// `POST /api/v1/bookings/{id}/cancel` — cancel a confirmed reservation respecting cancellation policy.
pub async fn cancel_booking(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(booking_id): Path<String>,
) -> Result<Json<BookingSummary>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let booking_id = parse_uuid(&booking_id, "rezerwacji")?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let booking = sqlx::query_as::<_, CancellableBookingRow>(
        "SELECT
            b.activity_id,
            b.group_id,
            b.session_id,
            b.order_id,
            b.user_pass_id,
            b.payment_status,
            b.price_minor,
            b.status,
            s.starts_at,
            COALESCE(b.cancellation_policy_snapshot, a.cancellation_policy) AS cancellation_policy,
            COALESCE(b.free_cancellation_hours_snapshot, a.free_cancellation_hours) AS free_cancellation_hours
         FROM bookings b
         INNER JOIN activity_sessions s ON s.id = b.session_id
         INNER JOIN activities a ON a.id = b.activity_id
         WHERE b.id = $1 AND b.user_id = $2 AND b.user_deleted_at IS NULL
         FOR UPDATE OF b",
    )
    .bind(booking_id)
    .bind(user_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let now = Utc::now();
    match BookingStatus::parse(&booking.status) {
        Some(BookingStatus::Confirmed) => {}
        Some(BookingStatus::Cancelled) => {
            return Err(AppError::Conflict(
                "Ta rezerwacja została już anulowana.".to_string(),
            ));
        }
        Some(BookingStatus::Attended) | Some(BookingStatus::NoShow) => {
            return Err(AppError::Conflict(
                "Tej rezerwacji nie można już anulować.".to_string(),
            ));
        }
        None => {
            return Err(AppError::Internal(anyhow!(
                "invalid booking status in DB: {}",
                booking.status
            )));
        }
    }

    if booking.starts_at <= now {
        return Err(AppError::Conflict(
            "Nie można anulować rezerwacji po rozpoczęciu zajęć.".to_string(),
        ));
    }

    let policy = CancellationPolicyDto::parse(&booking.cancellation_policy)
        .unwrap_or(CancellationPolicyDto::Standard24h);
    let (_, _, refundable_now) = compute_cancellation_window(
        policy,
        booking.free_cancellation_hours,
        booking.starts_at,
        BookingStatus::Confirmed,
        now,
    );

    let next_payment_status = if refundable_now && booking.payment_status == "paid" && booking.price_minor > 0 {
        "refunded"
    } else {
        booking.payment_status.as_str()
    };

    sqlx::query(
        "UPDATE bookings
         SET status = 'cancelled',
             payment_status = $3,
             refund_eligible_at_cancel = $4,
             cancelled_at = NOW(),
             updated_at = NOW()
         WHERE id = $1 AND user_id = $2",
    )
    .bind(booking_id)
    .bind(user_id)
    .bind(next_payment_status)
    .bind(refundable_now)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if let Some(order_id) = booking.order_id
        && next_payment_status == "refunded"
    {
        settle_order_refund_if_all_paid_cancelled(&mut tx, order_id).await?;
    }

    if refundable_now
        && let Some(pass_id) = booking.user_pass_id
    {
        let _ = refund_pass_credit_in_tx(
            &mut tx,
            pass_id,
            booking_id,
            "cancel_refund",
            Some("Zwrot wejścia po terminowym anulowaniu rezerwacji."),
        )
        .await?;
    }

    chat_routes::revoke_chat_access_if_no_active_booking(
        &mut tx,
        booking.activity_id,
        booking.group_id,
        user_id,
    )
    .await?;

    crate::routes::engagement::promote_next_waitlist_entry(&mut tx, booking.session_id).await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let summary = load_booking_summary(pool, user_id, booking_id).await?;
    Ok(Json(summary))
}

#[derive(sqlx::FromRow)]
struct ManageableBookingRow {
    status: String,
    ends_at: DateTime<Utc>,
}

/// `POST /api/v1/bookings/{id}/archive` — move a cancelled or completed booking to the owner's archive.
pub async fn archive_booking(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(booking_id): Path<String>,
) -> Result<Json<BookingSummary>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let booking_id = parse_uuid(&booking_id, "rezerwacji")?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let booking = sqlx::query_as::<_, ManageableBookingRow>(
        "SELECT b.status, s.ends_at
         FROM bookings b
         INNER JOIN activity_sessions s ON s.id = b.session_id
         WHERE b.id = $1 AND b.user_id = $2 AND b.user_deleted_at IS NULL
         FOR UPDATE OF b",
    )
    .bind(booking_id)
    .bind(user_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let status = BookingStatus::parse(&booking.status).ok_or_else(|| {
        AppError::Internal(anyhow!("invalid booking status in DB: {}", booking.status))
    })?;
    if !can_archive_or_delete_booking(status, booking.ends_at, Utc::now()) {
        return Err(AppError::Conflict(
            "Możesz zarchiwizować rezerwację dopiero po wyjściu z zajęć (anulowaniu lub ich zakończeniu)."
                .to_string(),
        ));
    }

    sqlx::query(
        "UPDATE bookings
         SET user_archived_at = COALESCE(user_archived_at, NOW()),
             updated_at = NOW()
         WHERE id = $1 AND user_id = $2 AND user_deleted_at IS NULL",
    )
    .bind(booking_id)
    .bind(user_id)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let summary = load_booking_summary(pool, user_id, booking_id).await?;
    Ok(Json(summary))
}

/// `POST /api/v1/bookings/{id}/unarchive` — restore an archived booking back to the owner's main list.
pub async fn unarchive_booking(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(booking_id): Path<String>,
) -> Result<Json<BookingSummary>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let booking_id = parse_uuid(&booking_id, "rezerwacji")?;

    let res = sqlx::query(
        "UPDATE bookings
         SET user_archived_at = NULL,
             updated_at = NOW()
         WHERE id = $1 AND user_id = $2 AND user_deleted_at IS NULL",
    )
    .bind(booking_id)
    .bind(user_id)
    .execute(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }

    let summary = load_booking_summary(pool, user_id, booking_id).await?;
    Ok(Json(summary))
}

/// `DELETE /api/v1/bookings/{id}` — permanently remove a cancelled or completed booking
/// from the owner's personal bookings list while keeping financial/order records intact.
pub async fn delete_booking(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(booking_id): Path<String>,
) -> Result<StatusCode, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let booking_id = parse_uuid(&booking_id, "rezerwacji")?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let booking = sqlx::query_as::<_, ManageableBookingRow>(
        "SELECT b.status, s.ends_at
         FROM bookings b
         INNER JOIN activity_sessions s ON s.id = b.session_id
         WHERE b.id = $1 AND b.user_id = $2 AND b.user_deleted_at IS NULL
         FOR UPDATE OF b",
    )
    .bind(booking_id)
    .bind(user_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let status = BookingStatus::parse(&booking.status).ok_or_else(|| {
        AppError::Internal(anyhow!("invalid booking status in DB: {}", booking.status))
    })?;
    if !can_archive_or_delete_booking(status, booking.ends_at, Utc::now()) {
        return Err(AppError::Conflict(
            "Możesz usunąć rezerwację dopiero po wyjściu z zajęć (anulowaniu lub ich zakończeniu)."
                .to_string(),
        ));
    }

    sqlx::query(
        "UPDATE bookings
         SET user_deleted_at = NOW(),
             updated_at = NOW()
         WHERE id = $1 AND user_id = $2 AND user_deleted_at IS NULL",
    )
    .bind(booking_id)
    .bind(user_id)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn joins_participant_names_without_extra_whitespace() {
        assert_eq!(
            participant_name("Zofia", Some("Kowalska")),
            "Zofia Kowalska"
        );
        assert_eq!(
            participant_name("  Zofia  ", Some("  Kowalska ")),
            "Zofia Kowalska"
        );
        assert_eq!(participant_name("Zofia", Some("   ")), "Zofia");
        assert_eq!(participant_name("Zofia", None), "Zofia");
    }

    #[test]
    fn parses_booking_and_session_uuids() {
        let id = Uuid::new_v4();
        assert_eq!(parse_uuid(&id.to_string(), "rezerwacji").unwrap(), id);
        assert!(matches!(
            parse_uuid("nie-uuid", "rezerwacji"),
            Err(AppError::BadRequest(_))
        ));
    }

    fn sample_booking_row(status: &str, starts_at: DateTime<Utc>) -> BookingSummaryRow {
        BookingSummaryRow {
            id: Uuid::new_v4(),
            activity_slug: "hiszpanski-dla-dzieci".to_string(),
            activity_title: "Hiszpański dla dzieci".to_string(),
            organizer_slug: "lingua".to_string(),
            organizer_name: "Lingua".to_string(),
            group_id: Uuid::new_v4(),
            group_name: "Grupa A".to_string(),
            session_id: Uuid::new_v4(),
            participant_id: Uuid::new_v4(),
            participant_first_name: "Zofia".to_string(),
            participant_last_name: Some("Kowalska".to_string()),
            session_starts_at: starts_at,
            session_ends_at: starts_at + chrono::Duration::hours(1),
            status: status.to_string(),
            price_minor: 9_500,
            original_price_minor: Some(9_500),
            currency: "PLN".to_string(),
            order_id: None,
            payment_method: "blik".to_string(),
            payment_status: "paid".to_string(),
            user_pass_id: None,
            series_enrollment_id: None,
            cancellation_policy: "standard_24h".to_string(),
            free_cancellation_hours: 24,
            delivery_mode: "online".to_string(),
            effective_meeting_url: Some("https://meet.google.com/abc-defg-hij".to_string()),
            effective_meeting_password: Some("1234".to_string()),
            effective_meeting_instructions: Some("Dołącz 5 min wcześniej".to_string()),
            online_link_reveal_minutes: 30,
            instructor_name: Some("Anna Nowak".to_string()),
            cover_image_url: None,
            chat_thread_id: None,
            group_chat_thread_id: None,
            user_archived_at: None,
            created_at: Utc::now(),
        }
    }

    #[test]
    fn resolves_free_online_and_on_site_settlements() {
        let now = Utc::now();
        let free = resolve_payment_settlement(PaymentMethod::Blik, 0, now, false).unwrap();
        assert_eq!(free.method, PaymentMethod::Free);
        assert_eq!(free.provider, "none");
        assert_eq!(free.status, PaymentStatus::Paid);
        assert!(free.paid_at.is_some());

        let blik = resolve_payment_settlement(PaymentMethod::Blik, 12_000, now, true).unwrap();
        assert_eq!(blik.method, PaymentMethod::Blik);
        assert_eq!(blik.provider, "sandbox_upay");
        assert_eq!(blik.status, PaymentStatus::Paid);
        assert!(blik.external_payment_id.is_some());
        assert!(blik.paid_at.is_some());

        assert!(matches!(
            resolve_payment_settlement(PaymentMethod::Blik, 12_000, now, false),
            Err(AppError::ServiceUnavailable(_))
        ));

        let onsite = resolve_payment_settlement(PaymentMethod::OnSite, 12_000, now, false).unwrap();
        assert_eq!(onsite.method, PaymentMethod::OnSite);
        assert_eq!(onsite.provider, "on_site");
        assert_eq!(onsite.status, PaymentStatus::PayOnSite);
        assert!(onsite.external_payment_id.is_none());
        assert!(onsite.paid_at.is_none());
    }

    #[test]
    fn builds_summary_with_cancellability_refund_window_and_online_gating() {
        let now = Utc::now();
        let future_far = now + chrono::Duration::hours(48);
        let future_soon = now + chrono::Duration::minutes(15);
        let past = now - chrono::Duration::days(1);

        // 48h before start: refundable & online link still locked (30 min before start).
        let summary = into_booking_summary(sample_booking_row("confirmed", future_far), now).unwrap();
        assert_eq!(summary.participant_name, "Zofia Kowalska");
        assert!(summary.cancellable);
        assert!(summary.refundable_now);
        let online_far = summary.online_access.expect("online access");
        assert!(!online_far.available);
        assert!(online_far.meeting_url.is_none());
        assert!(online_far.unlocks_at.is_some());

        // 15 min before start: past 24h refund deadline, but online link is now unlocked!
        let soon = into_booking_summary(sample_booking_row("confirmed", future_soon), now).unwrap();
        assert!(soon.cancellable);
        assert!(!soon.refundable_now);
        let online_soon = soon.online_access.expect("online access");
        assert!(online_soon.available);
        assert_eq!(
            online_soon.meeting_url.as_deref(),
            Some("https://meet.google.com/abc-defg-hij")
        );

        let past_summary =
            into_booking_summary(sample_booking_row("confirmed", past), now).unwrap();
        assert!(!past_summary.cancellable);
        assert!(!past_summary.refundable_now);
        assert!(past_summary.can_archive_or_delete);

        // Ongoing confirmed class (started 30m ago, ends 30m from now) cannot be archived or deleted yet.
        let ongoing = into_booking_summary(
            sample_booking_row("confirmed", now - chrono::Duration::minutes(30)),
            now,
        )
        .unwrap();
        assert!(!ongoing.cancellable);
        assert!(!ongoing.can_archive_or_delete);

        assert!(!summary.can_archive_or_delete);
        assert!(!soon.can_archive_or_delete);

        let cancelled = into_booking_summary(sample_booking_row("cancelled", future_far), now).unwrap();
        assert!(!cancelled.cancellable);
        assert!(cancelled.can_archive_or_delete);
        assert!(cancelled.online_access.is_none());

        let attended = into_booking_summary(sample_booking_row("attended", future_far), now).unwrap();
        assert!(attended.can_archive_or_delete);

        let no_show = into_booking_summary(sample_booking_row("no_show", future_far), now).unwrap();
        assert!(no_show.can_archive_or_delete);

        assert!(matches!(
            into_booking_summary(sample_booking_row("paused", future_far), now),
            Err(AppError::Internal(_))
        ));
    }
}
