//! Booking API (`/api/v1/bookings`). Seat reservations for owned participants.

use std::collections::{BTreeMap, HashSet};

use anyhow::anyhow;
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use chrono::{DateTime, Utc};
use kursingo_shared::{
    auth::AuthUserResponse,
    booking::{
        BookingListResponse, BookingStatus, BookingSummary, CheckoutItemRequest, CheckoutRequest,
        CheckoutResponse, CreateBookingRequest, OrderListResponse, OrderSummary, PaymentMethod,
        PaymentStatus,
    },
};
use sqlx::{AssertSqlSafe, PgPool};
use uuid::Uuid;

use crate::{
    auth::extractors::AuthenticatedUser, error::AppError, routes::chat as chat_routes,
    state::AppState,
};

const MAX_CHECKOUT_ITEMS: usize = 20;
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
    b.currency,
    b.order_id,
    b.payment_method,
    b.payment_status,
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
    b.created_at
FROM bookings b
INNER JOIN activities a ON a.id = b.activity_id
INNER JOIN organizer_profiles op ON op.id = a.organizer_id
INNER JOIN activity_groups g ON g.id = b.group_id
INNER JOIN activity_sessions s ON s.id = b.session_id
INNER JOIN participants p ON p.id = b.participant_id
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
    currency: String,
    order_id: Option<Uuid>,
    payment_method: String,
    payment_status: String,
    cover_image_url: Option<String>,
    chat_thread_id: Option<Uuid>,
    group_chat_thread_id: Option<Uuid>,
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
    let cancellable = status == BookingStatus::Confirmed && row.session_starts_at > now;
    let participant_name = participant_name(
        &row.participant_first_name,
        row.participant_last_name.as_deref(),
    );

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
        currency: row.currency.trim().to_string(),
        order_id: row.order_id.map(|id| id.to_string()),
        payment_method,
        payment_status,
        cover_image_url: row.cover_image_url,
        chat_thread_id: row.chat_thread_id.map(|id| id.to_string()),
        group_chat_thread_id: row.group_chat_thread_id.map(|id| id.to_string()),
        created_at: row.created_at.to_rfc3339(),
        cancellable,
    })
}

async fn load_booking_summaries_by_ids(
    pool: &PgPool,
    user_id: Uuid,
    booking_ids: &[Uuid],
) -> Result<Vec<BookingSummary>, AppError> {
    let sql = format!(
        "{BOOKING_SUMMARY_SELECT}
         WHERE b.id = ANY($1) AND b.user_id = $2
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
    let sql = format!("{BOOKING_SUMMARY_SELECT} WHERE b.id = $1 AND b.user_id = $2");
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
    organizer_user_id: Uuid,
    starts_at: DateTime<Utc>,
    session_status: String,
    capacity_override: Option<i32>,
    group_capacity: i32,
    group_is_active: bool,
    activity_status: String,
    price_minor: i64,
    currency: String,
}

#[derive(sqlx::FromRow)]
struct CancellableBookingRow {
    activity_id: Uuid,
    group_id: Uuid,
    session_id: Uuid,
    order_id: Option<Uuid>,
    payment_status: String,
    price_minor: i64,
    status: String,
    starts_at: DateTime<Utc>,
}

#[derive(sqlx::FromRow)]
struct OrderSummaryRow {
    id: Uuid,
    order_number: String,
    total_minor: i64,
    currency: String,
    payment_method: String,
    payment_provider: String,
    payment_status: String,
    items_count: i64,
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
        total_minor: row.total_minor,
        currency: row.currency.trim().to_string(),
        payment_method,
        payment_provider: row.payment_provider,
        payment_status,
        items_count: row.items_count,
        paid_at: row.paid_at.map(|ts| ts.to_rfc3339()),
        created_at: row.created_at.to_rfc3339(),
    })
}

fn generate_order_number(now: DateTime<Utc>) -> String {
    let suffix = Uuid::new_v4().simple().to_string();
    format!(
        "KRS-{}-{}",
        now.format("%Y%m%d"),
        suffix[..12].to_ascii_uppercase()
    )
}

/// Marks a paid order as `refunded` when all of its paid bookings have been cancelled.
pub(crate) async fn settle_order_refund_if_all_paid_cancelled(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    order_id: Uuid,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE orders
         SET payment_status = 'refunded'
         WHERE id = $1
           AND payment_status = 'paid'
           AND NOT EXISTS (
               SELECT 1 FROM bookings b2
               WHERE b2.order_id = $1
                 AND b2.status <> 'cancelled'
                 AND b2.price_minor > 0
           )",
    )
    .bind(order_id)
    .execute(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;
    Ok(())
}

struct PaymentSettlement {
    method: PaymentMethod,
    provider: &'static str,
    status: PaymentStatus,
    external_payment_id: Option<String>,
    paid_at: Option<DateTime<Utc>>,
}

/// Gateway settlement boundary prepared for future uPay integration.
///
/// Currently settles online methods (`blik`, `card`, `transfer`) immediately in
/// `sandbox_upay` mode when `allow_sandbox_payments` is enabled (dev only).
fn resolve_payment_settlement(
    requested: PaymentMethod,
    total_minor: i64,
    now: DateTime<Utc>,
    allow_sandbox_payments: bool,
) -> Result<PaymentSettlement, AppError> {
    if total_minor == 0 {
        return Ok(PaymentSettlement {
            method: PaymentMethod::Free,
            provider: "none",
            status: PaymentStatus::Paid,
            external_payment_id: None,
            paid_at: Some(now),
        });
    }
    if requested.is_online() {
        if !allow_sandbox_payments {
            return Err(AppError::ServiceUnavailable(
                "Płatności online (uPay) są obecnie niedostępne w tym środowisku. Wybierz płatność na miejscu."
                    .to_string(),
            ));
        }
        let sim_tx = format!("upay-sim-{}", Uuid::new_v4().simple());
        Ok(PaymentSettlement {
            method: requested,
            provider: "sandbox_upay",
            status: PaymentStatus::Paid,
            external_payment_id: Some(sim_tx),
            paid_at: Some(now),
        })
    } else {
        Ok(PaymentSettlement {
            method: PaymentMethod::OnSite,
            provider: "on_site",
            status: PaymentStatus::PayOnSite,
            external_payment_id: None,
            paid_at: None,
        })
    }
}

/// Enrolls the account owner in both the activity's general chat and the booked group's chat
/// inside the booking transaction so confirmed seats and chat access commit atomically.
async fn enroll_in_activity_chats(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    activity_id: Uuid,
    group_id: Uuid,
    group_name: &str,
    organizer_user_id: Uuid,
    user_id: Uuid,
    display_name: &str,
) -> Result<(), AppError> {
    let general_id = chat_routes::ensure_general_thread(tx, activity_id, organizer_user_id).await?;
    chat_routes::enroll_member_in_thread(
        tx,
        general_id,
        user_id,
        &format!("{display_name} dołączył(a) do czatu ogólnego."),
    )
    .await?;

    let group_thread_id =
        chat_routes::ensure_group_thread(tx, activity_id, group_id, group_name, organizer_user_id)
            .await?;
    chat_routes::enroll_member_in_thread(
        tx,
        group_thread_id,
        user_id,
        &format!("{display_name} dołączył(a) do czatu grupy „{group_name}”."),
    )
    .await?;

    Ok(())
}

/// `GET /api/v1/bookings` — current user's reservations.
pub async fn list_bookings(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<BookingListResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    let sql = format!(
        "{BOOKING_SUMMARY_SELECT} WHERE b.user_id = $1 ORDER BY s.starts_at DESC, b.created_at DESC LIMIT 200"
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

/// Core transactional checkout shared by single booking (`POST /api/v1/bookings`)
/// and multi-item cart checkout (`POST /api/v1/bookings/checkout`).
async fn execute_checkout(
    pool: &PgPool,
    user: &AuthUserResponse,
    raw_items: Vec<CheckoutItemRequest>,
    requested_payment_method: PaymentMethod,
    expected_total_minor: Option<i64>,
    allow_sandbox_payments: bool,
) -> Result<CheckoutResponse, AppError> {
    if raw_items.is_empty() {
        return Err(AppError::BadRequest(
            "Koszyk jest pusty — dodaj co najmniej jeden termin zajęć.".to_string(),
        ));
    }
    if raw_items.len() > MAX_CHECKOUT_ITEMS {
        return Err(AppError::BadRequest(format!(
            "Jednorazowo możesz opłacić maksymalnie {MAX_CHECKOUT_ITEMS} pozycji w koszyku."
        )));
    }

    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    let mut pairs: Vec<(Uuid, Uuid)> = Vec::with_capacity(raw_items.len());
    let mut seen_pairs: HashSet<(Uuid, Uuid)> = HashSet::with_capacity(raw_items.len());
    let mut requested_per_session: BTreeMap<Uuid, Vec<Uuid>> = BTreeMap::new();
    let mut participant_ids: Vec<Uuid> = Vec::with_capacity(raw_items.len());

    for item in raw_items {
        let session_id = parse_uuid(&item.session_id, "terminu")?;
        let participant_id = parse_uuid(&item.participant_id, "uczestnika")?;
        if !seen_pairs.insert((session_id, participant_id)) {
            return Err(AppError::Conflict(
                "Koszyk zawiera zduplikowany zapis tego samego uczestnika na ten sam termin."
                    .to_string(),
            ));
        }
        pairs.push((session_id, participant_id));
        requested_per_session
            .entry(session_id)
            .or_default()
            .push(participant_id);
        if !participant_ids.contains(&participant_id) {
            participant_ids.push(participant_id);
        }
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    // Verify all participants belong to the caller in a single query.
    let owned_participants: Vec<Uuid> = sqlx::query_scalar(
        "SELECT id FROM participants WHERE owner_user_id = $1 AND id = ANY($2)",
    )
    .bind(user_id)
    .bind(&participant_ids)
    .fetch_all(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if owned_participants.len() != participant_ids.len() {
        return Err(AppError::NotFound);
    }

    let now = Utc::now();
    let mut locked_sessions: BTreeMap<Uuid, BookableSessionRow> = BTreeMap::new();
    let mut total_minor: i64 = 0;
    let mut order_currency: Option<String> = None;

    // Lock distinct sessions in deterministic UUID order (BTreeMap) to prevent deadlocks.
    for (&session_id, session_participants) in &requested_per_session {
        let session = sqlx::query_as::<_, BookableSessionRow>(
            "SELECT
                s.id,
                s.group_id,
                g.name AS group_name,
                g.activity_id,
                op.user_id AS organizer_user_id,
                s.starts_at,
                s.status AS session_status,
                s.capacity_override,
                g.capacity AS group_capacity,
                g.is_active AS group_is_active,
                a.status AS activity_status,
                a.price_minor,
                a.currency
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
        if !session.group_is_active {
            return Err(AppError::Conflict(
                "Zapisy na wybraną grupę są zamknięte.".to_string(),
            ));
        }
        if session.activity_status != "published" {
            return Err(AppError::Conflict(
                "Wybrane zajęcia nie są już dostępne.".to_string(),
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
            return Err(AppError::Conflict(
                if needed > 1 {
                    "Brak wystarczającej liczby wolnych miejsc na jeden z wybranych terminów."
                        .to_string()
                } else {
                    "Brak wolnych miejsc na ten termin.".to_string()
                },
            ));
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

        total_minor = total_minor.saturating_add(session.price_minor.saturating_mul(needed));
        locked_sessions.insert(session_id, session);
    }

    if let Some(expected) = expected_total_minor
        && expected != total_minor
    {
        return Err(AppError::Conflict(format!(
            "Cena wybranych zajęć uległa zmianie (aktualna suma: {:.2} {}). Odśwież koszyk i potwierdź płatność ponownie.",
            total_minor as f64 / 100.0,
            order_currency.as_deref().unwrap_or("PLN")
        )));
    }

    let currency = order_currency.unwrap_or_else(|| "PLN".to_string());
    let PaymentSettlement {
        method: effective_method,
        provider,
        status: payment_status,
        external_payment_id,
        paid_at,
    } = resolve_payment_settlement(
        requested_payment_method,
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

        let new_on_site = pairs
            .iter()
            .filter(|(sid, _)| locked_sessions.get(sid).is_some_and(|s| s.price_minor > 0))
            .count() as i64;

        if active_on_site + new_on_site > MAX_ACTIVE_ON_SITE_BOOKINGS {
            return Err(AppError::Conflict(format!(
                "Możesz mieć jednocześnie maksymalnie {MAX_ACTIVE_ON_SITE_BOOKINGS} aktywnych rezerwacji z płatnością na miejscu."
            )));
        }
    }

    let mut order_number = String::new();
    let mut order_row: Option<(Uuid, DateTime<Utc>)> = None;
    for _ in 0..5 {
        let candidate = generate_order_number(now);
        let attempt = sqlx::query_as::<_, (Uuid, DateTime<Utc>)>(
            "INSERT INTO orders
                (order_number, user_id, total_minor, currency, payment_method, payment_provider, payment_status, external_payment_id, paid_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             RETURNING id, created_at",
        )
        .bind(&candidate)
        .bind(user_id)
        .bind(total_minor)
        .bind(&currency)
        .bind(effective_method.as_str())
        .bind(provider)
        .bind(payment_status.as_str())
        .bind(&external_payment_id)
        .bind(paid_at)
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
    let (order_id, order_created_at) =
        order_row.ok_or_else(|| AppError::Internal(anyhow!("failed to allocate unique order_number")))?;

    let mut booking_ids: Vec<Uuid> = Vec::with_capacity(pairs.len());
    let mut enrolled_groups: HashSet<Uuid> = HashSet::new();

    for (session_id, participant_id) in &pairs {
        let session = locked_sessions
            .get(session_id)
            .ok_or_else(|| AppError::Internal(anyhow!("missing locked session")))?;
        let item_method = if session.price_minor == 0 {
            PaymentMethod::Free
        } else {
            effective_method
        };
        let item_status = if session.price_minor == 0 {
            PaymentStatus::Paid
        } else {
            payment_status
        };

        let insert_result = sqlx::query_scalar::<_, Uuid>(
            "INSERT INTO bookings
                (user_id, activity_id, group_id, session_id, participant_id, price_minor, currency, order_id, payment_method, payment_status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
             RETURNING id",
        )
        .bind(user_id)
        .bind(session.activity_id)
        .bind(session.group_id)
        .bind(session.id)
        .bind(*participant_id)
        .bind(session.price_minor)
        .bind(&session.currency)
        .bind(order_id)
        .bind(item_method.as_str())
        .bind(item_status.as_str())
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

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let bookings = load_booking_summaries_by_ids(pool, user_id, &booking_ids).await?;
    let order = OrderSummary {
        id: order_id.to_string(),
        order_number,
        total_minor,
        currency,
        payment_method: effective_method,
        payment_provider: provider.to_string(),
        payment_status,
        items_count: bookings.len() as i64,
        paid_at: paid_at.map(|ts| ts.to_rfc3339()),
        created_at: order_created_at.to_rfc3339(),
    };

    Ok(CheckoutResponse {
        order,
        bookings,
        redirect_url: None,
    })
}

/// `POST /api/v1/bookings` — reserve a single seat for a participant.
pub async fn create_booking(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Json(payload): Json<CreateBookingRequest>,
) -> Result<(StatusCode, Json<BookingSummary>), AppError> {
    let pool = require_pg(&state)?;
    let checkout = execute_checkout(
        pool,
        &user,
        vec![CheckoutItemRequest {
            session_id: payload.session_id,
            participant_id: payload.participant_id,
        }],
        payload.payment_method.unwrap_or(PaymentMethod::OnSite),
        payload.expected_price_minor,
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
        payload.items,
        payload.payment_method,
        payload.expected_total_minor,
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
            o.total_minor,
            o.currency,
            o.payment_method,
            o.payment_provider,
            o.payment_status,
            COUNT(b.id)::BIGINT AS items_count,
            o.paid_at,
            o.created_at
         FROM orders o
         LEFT JOIN bookings b ON b.order_id = o.id
         WHERE o.user_id = $1
         GROUP BY o.id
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

/// `POST /api/v1/bookings/{id}/cancel` — cancel a confirmed reservation.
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
            b.payment_status,
            b.price_minor,
            b.status,
            s.starts_at
         FROM bookings b
         INNER JOIN activity_sessions s ON s.id = b.session_id
         WHERE b.id = $1 AND b.user_id = $2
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

    let next_payment_status = if booking.payment_status == "paid" && booking.price_minor > 0 {
        "refunded"
    } else {
        booking.payment_status.as_str()
    };

    sqlx::query(
        "UPDATE bookings
         SET status = 'cancelled',
             payment_status = $3,
             cancelled_at = NOW(),
             updated_at = NOW()
         WHERE id = $1 AND user_id = $2",
    )
    .bind(booking_id)
    .bind(user_id)
    .bind(next_payment_status)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if let Some(order_id) = booking.order_id
        && next_payment_status == "refunded"
    {
        settle_order_refund_if_all_paid_cancelled(&mut tx, order_id).await?;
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
            currency: "PLN".to_string(),
            order_id: None,
            payment_method: "blik".to_string(),
            payment_status: "paid".to_string(),
            cover_image_url: None,
            chat_thread_id: None,
            group_chat_thread_id: None,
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

        // Sandbox online settlement must be blocked when allow_sandbox_payments is false (prod).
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
    fn builds_summary_with_cancellability_from_status_and_time() {
        let now = Utc::now();
        let future = now + chrono::Duration::days(1);
        let past = now - chrono::Duration::days(1);

        let summary = into_booking_summary(sample_booking_row("confirmed", future), now).unwrap();
        assert_eq!(summary.participant_name, "Zofia Kowalska");
        assert!(summary.cancellable);

        let past_summary =
            into_booking_summary(sample_booking_row("confirmed", past), now).unwrap();
        assert!(!past_summary.cancellable);

        let cancelled = into_booking_summary(sample_booking_row("cancelled", future), now).unwrap();
        assert!(!cancelled.cancellable);

        assert!(matches!(
            into_booking_summary(sample_booking_row("paused", future), now),
            Err(AppError::Internal(_))
        ));
    }
}
