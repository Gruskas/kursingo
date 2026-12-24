//! Booking API (`/api/v1/bookings`). Seat reservations for owned participants.

use anyhow::anyhow;
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use chrono::{DateTime, Utc};
use kurs_shared::booking::{
    BookingListResponse, BookingStatus, BookingSummary, CreateBookingRequest,
};
use sqlx::{AssertSqlSafe, PgPool};
use uuid::Uuid;

use crate::{
    auth::extractors::AuthenticatedUser, error::AppError, routes::chat as chat_routes,
    state::AppState,
};

const BOOKING_SUMMARY_SELECT: &str = "\
SELECT
    b.id,
    a.slug AS activity_slug,
    a.title AS activity_title,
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
    let cancellable = status == BookingStatus::Confirmed && row.session_starts_at > now;
    let participant_name = participant_name(
        &row.participant_first_name,
        row.participant_last_name.as_deref(),
    );

    Ok(BookingSummary {
        id: row.id.to_string(),
        activity_slug: row.activity_slug,
        activity_title: row.activity_title,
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
        currency: row.currency,
        cover_image_url: row.cover_image_url,
        chat_thread_id: row.chat_thread_id.map(|id| id.to_string()),
        group_chat_thread_id: row.group_chat_thread_id.map(|id| id.to_string()),
        created_at: row.created_at.to_rfc3339(),
        cancellable,
    })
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
    status: String,
    starts_at: DateTime<Utc>,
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
        "{BOOKING_SUMMARY_SELECT} WHERE b.user_id = $1 ORDER BY s.starts_at DESC, b.created_at DESC"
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

/// `POST /api/v1/bookings` — reserve a seat for a participant.
pub async fn create_booking(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Json(payload): Json<CreateBookingRequest>,
) -> Result<(StatusCode, Json<BookingSummary>), AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let session_id = parse_uuid(&payload.session_id, "terminu")?;
    let participant_id = parse_uuid(&payload.participant_id, "uczestnika")?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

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
         WHERE s.id = $1
         FOR UPDATE OF s",
    )
    .bind(session_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let now = Utc::now();
    if session.session_status != "scheduled" {
        return Err(AppError::Conflict(
            "Ten termin nie jest już dostępny.".to_string(),
        ));
    }
    if session.starts_at <= now {
        return Err(AppError::Conflict(
            "Nie można zarezerwować terminu, który już się rozpoczął.".to_string(),
        ));
    }
    if !session.group_is_active {
        return Err(AppError::Conflict(
            "Zapisy na tę grupę są zamknięte.".to_string(),
        ));
    }
    if session.activity_status != "published" {
        return Err(AppError::Conflict(
            "Te zajęcia nie są już dostępne.".to_string(),
        ));
    }

    let owner_user_id =
        sqlx::query_scalar::<_, Uuid>("SELECT owner_user_id FROM participants WHERE id = $1")
            .bind(participant_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    if owner_user_id != Some(user_id) {
        return Err(AppError::NotFound);
    }

    let confirmed_count = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM bookings WHERE session_id = $1 AND status = 'confirmed'",
    )
    .bind(session.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let capacity = session.capacity_override.unwrap_or(session.group_capacity);
    if confirmed_count >= i64::from(capacity) {
        return Err(AppError::Conflict(
            "Brak wolnych miejsc na ten termin.".to_string(),
        ));
    }

    let insert_result = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO bookings (user_id, activity_id, group_id, session_id, participant_id, price_minor, currency)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id",
    )
    .bind(user_id)
    .bind(session.activity_id)
    .bind(session.group_id)
    .bind(session.id)
    .bind(participant_id)
    .bind(session.price_minor)
    .bind(&session.currency)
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

    let summary = load_booking_summary(pool, user_id, booking_id).await?;
    Ok((StatusCode::CREATED, Json(summary)))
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
        "SELECT b.activity_id, b.group_id, b.session_id, b.status, s.starts_at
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

    sqlx::query(
        "UPDATE bookings
         SET status = 'cancelled', cancelled_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND user_id = $2",
    )
    .bind(booking_id)
    .bind(user_id)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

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
            cover_image_url: None,
            chat_thread_id: None,
            group_chat_thread_id: None,
            created_at: Utc::now(),
        }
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
