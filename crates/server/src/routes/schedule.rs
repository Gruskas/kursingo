//! Organizer visual schedule, conflict detection, session rescheduling, and cancellation with refunds.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use axum::{
    Json,
    extract::{Path, Query, State},
    http::HeaderMap,
};
use chrono::{DateTime, Duration, NaiveDate, TimeZone, Utc};
use kursingo_shared::{
    chat::ChatMessageDto,
    commerce::{
        CancelSessionRequest, CancelSessionResponse, OrganizationMemberRole,
        OrganizerScheduleResponse, RescheduleSessionRequest, ScheduleConflictDto,
        ScheduleSessionDto,
    },
    marketplace::DeliveryModeDto,
};
use serde::Deserialize;
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    auth::extractors::AuthenticatedUser,
    error::AppError,
    routes::{
        bookings as booking_routes,
        chat as chat_routes,
        org_team::{
            enroll_instructor_in_group_chat, require_db, resolve_organizer_access,
            validate_instructor_member_id,
        },
    },
    state::{AppState, ChatBroadcast},
};

#[derive(Debug, Deserialize)]
pub struct ScheduleQuery {
    pub from: Option<String>,
    pub to: Option<String>,
    pub instructor_id: Option<String>,
    pub activity_id: Option<String>,
    #[serde(default)]
    pub include_cancelled: bool,
}

fn parse_date_bound(raw: Option<&str>, default: NaiveDate) -> Result<NaiveDate, AppError> {
    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        Some(v) => NaiveDate::parse_from_str(v, "%Y-%m-%d").map_err(|_| {
            AppError::BadRequest("Nieprawidłowy format daty (oczekiwano RRRR-MM-DD).".to_string())
        }),
        None => Ok(default),
    }
}

fn parse_session_time(raw: &str, label: &str) -> Result<DateTime<Utc>, AppError> {
    DateTime::parse_from_rfc3339(raw.trim())
        .map(|value| value.with_timezone(&Utc))
        .map_err(|_| AppError::BadRequest(format!("Nieprawidłowy format daty {label}.")))
}

async fn post_group_announcement(
    pool: &PgPool,
    state: &AppState,
    activity_id: Uuid,
    group_id: Uuid,
    group_name: &str,
    organizer_user_id: Uuid,
    body: String,
) -> Result<bool, AppError> {
    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let thread_id =
        chat_routes::ensure_group_thread(&mut tx, activity_id, group_id, group_name, organizer_user_id)
            .await?;

    let inserted: (Uuid, DateTime<Utc>) = sqlx::query_as(
        "INSERT INTO chat_messages (thread_id, author_user_id, body, is_system)
         VALUES ($1, NULL, $2, TRUE)
         RETURNING id, created_at",
    )
    .bind(thread_id)
    .bind(&body)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let recipient_user_ids: Vec<Uuid> = sqlx::query_scalar(
        "SELECT user_id FROM chat_thread_members WHERE thread_id = $1",
    )
    .bind(thread_id)
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    let dto = ChatMessageDto {
        id: inserted.0.to_string(),
        thread_id: thread_id.to_string(),
        author_user_id: None,
        author_name: "System".to_string(),
        author_avatar_url: None,
        body,
        is_system: true,
        created_at: inserted.1.to_rfc3339(),
        edited_at: None,
        deleted_at: None,
        attachment_url: None,
        attachment_name: None,
    };

    let _ = state.chat_events.send(ChatBroadcast {
        thread_id,
        kind: "message_created".to_string(),
        message_id: Some(inserted.0),
        message: Some(dto),
        recipient_user_ids: Arc::new(recipient_user_ids),
    });

    Ok(true)
}

#[derive(sqlx::FromRow)]
struct ScheduleSessionRow {
    session_id: Uuid,
    activity_id: Uuid,
    activity_slug: String,
    activity_title: String,
    delivery_mode: String,
    group_id: Uuid,
    group_name: String,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    capacity: i32,
    booked_count: i64,
    status: String,
    effective_instructor_id: Option<Uuid>,
    instructor_name: Option<String>,
    effective_meeting_url: Option<String>,
    cancel_reason: Option<String>,
    rescheduled_from_starts_at: Option<DateTime<Utc>>,
}

/// `GET /api/v1/organizer/schedule` — calendar schedule for the active studio/organization with conflict detection.
pub async fn get_schedule(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ScheduleQuery>,
) -> Result<Json<OrganizerScheduleResponse>, AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;

    let today = Utc::now().date_naive();
    let default_from = today - Duration::days(7);
    let default_to = today + Duration::days(45);
    let from_date = parse_date_bound(query.from.as_deref(), default_from)?;
    let to_date = parse_date_bound(query.to.as_deref(), default_to)?;
    if to_date < from_date {
        return Err(AppError::BadRequest(
            "Data końcowa zakresu kalendarza nie może być wcześniejsza niż początkowa.".to_string(),
        ));
    }
    if (to_date - from_date).num_days() > 120 {
        return Err(AppError::BadRequest(
            "Maksymalny zakres kalendarza to 120 dni.".to_string(),
        ));
    }

    let from_ts = Utc.from_utc_datetime(&from_date.and_hms_opt(0, 0, 0).expect("valid time"));
    let to_ts = Utc.from_utc_datetime(
        &(to_date + Duration::days(1))
            .and_hms_opt(0, 0, 0)
            .expect("valid time"),
    );

    let activity_filter = query
        .activity_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| {
            Uuid::parse_str(s)
                .map_err(|_| AppError::BadRequest("Nieprawidłowy identyfikator zajęć.".to_string()))
        })
        .transpose()?;

    // Instructors see only sessions assigned to them; owners/managers can filter optionally.
    let instructor_filter = if access.member_role == OrganizationMemberRole::Instructor {
        access.member_id
    } else {
        query
            .instructor_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| {
                Uuid::parse_str(s).map_err(|_| {
                    AppError::BadRequest("Nieprawidłowy identyfikator prowadzącego.".to_string())
                })
            })
            .transpose()?
    };

    let rows = sqlx::query_as::<_, ScheduleSessionRow>(
        "SELECT
            s.id AS session_id,
            a.id AS activity_id,
            a.slug AS activity_slug,
            a.title AS activity_title,
            a.delivery_mode,
            g.id AS group_id,
            g.name AS group_name,
            s.starts_at,
            s.ends_at,
            COALESCE(s.capacity_override, g.capacity) AS capacity,
            (
                SELECT COUNT(*)::BIGINT
                FROM bookings b
                WHERE b.session_id = s.id AND b.status IN ('confirmed', 'attended')
            ) AS booked_count,
            s.status,
            COALESCE(s.instructor_member_id, g.instructor_member_id) AS effective_instructor_id,
            om.display_name AS instructor_name,
            COALESCE(s.meeting_url, g.meeting_url, a.online_meeting_url) AS effective_meeting_url,
            s.cancel_reason,
            s.rescheduled_from_starts_at
         FROM activity_sessions s
         INNER JOIN activity_groups g ON g.id = s.group_id
         INNER JOIN activities a ON a.id = g.activity_id
         LEFT JOIN organizer_members om
             ON om.id = COALESCE(s.instructor_member_id, g.instructor_member_id)
         WHERE a.organizer_id = $1
           AND s.starts_at >= $2
           AND s.starts_at < $3
           AND ($4::UUID IS NULL OR a.id = $4)
           AND ($5::UUID IS NULL OR COALESCE(s.instructor_member_id, g.instructor_member_id) = $5)
           AND ($6::BOOL OR s.status <> 'cancelled')
         ORDER BY s.starts_at ASC
         LIMIT 500",
    )
    .bind(access.profile.id)
    .bind(from_ts)
    .bind(to_ts)
    .bind(activity_filter)
    .bind(instructor_filter)
    .bind(query.include_cancelled)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    // Compute overlapping conflicts for scheduled sessions (same instructor or same group).
    let mut by_instructor: HashMap<Uuid, Vec<(usize, DateTime<Utc>, DateTime<Utc>, &str)>> =
        HashMap::new();
    let mut by_group: HashMap<Uuid, Vec<(usize, DateTime<Utc>, DateTime<Utc>, &str)>> =
        HashMap::new();

    for (idx, row) in rows.iter().enumerate() {
        if row.status != "scheduled" {
            continue;
        }
        if let Some(inst_id) = row.effective_instructor_id {
            by_instructor.entry(inst_id).or_default().push((
                idx,
                row.starts_at,
                row.ends_at,
                row.instructor_name.as_deref().unwrap_or("Prowadzący"),
            ));
        }
        by_group
            .entry(row.group_id)
            .or_default()
            .push((idx, row.starts_at, row.ends_at, row.group_name.as_str()));
    }

    let mut conflicts = Vec::new();
    for entries in by_instructor.values() {
        for i in 0..entries.len() {
            for j in (i + 1)..entries.len() {
                if entries[j].1 < entries[i].2 {
                    conflicts.push(ScheduleConflictDto {
                        kind: "instructor".to_string(),
                        session_a_id: rows[entries[i].0].session_id.to_string(),
                        session_b_id: rows[entries[j].0].session_id.to_string(),
                        label: format!(
                            "Kolizja prowadzącego ({}): {} i {}",
                            entries[i].3,
                            rows[entries[i].0].activity_title,
                            rows[entries[j].0].activity_title
                        ),
                    });
                } else {
                    break;
                }
            }
        }
    }
    for entries in by_group.values() {
        for i in 0..entries.len() {
            for j in (i + 1)..entries.len() {
                if entries[j].1 < entries[i].2 {
                    conflicts.push(ScheduleConflictDto {
                        kind: "group".to_string(),
                        session_a_id: rows[entries[i].0].session_id.to_string(),
                        session_b_id: rows[entries[j].0].session_id.to_string(),
                        label: format!("Nakładające się terminy w grupie „{}”", entries[i].3),
                    });
                } else {
                    break;
                }
            }
        }
    }

    let sessions = rows
        .into_iter()
        .map(|row| ScheduleSessionDto {
            session_id: row.session_id.to_string(),
            activity_id: row.activity_id.to_string(),
            activity_slug: row.activity_slug,
            activity_title: row.activity_title,
            delivery_mode: DeliveryModeDto::parse(&row.delivery_mode)
                .unwrap_or(DeliveryModeDto::InPerson),
            group_id: row.group_id.to_string(),
            group_name: row.group_name,
            starts_at: row.starts_at.to_rfc3339(),
            ends_at: row.ends_at.to_rfc3339(),
            capacity: row.capacity,
            booked_count: row.booked_count,
            status: row.status,
            instructor_member_id: row.effective_instructor_id.map(|id| id.to_string()),
            instructor_name: row.instructor_name,
            has_meeting_url: row.effective_meeting_url.is_some(),
            meeting_url: row.effective_meeting_url,
            cancel_reason: row.cancel_reason,
            rescheduled_from_starts_at: row.rescheduled_from_starts_at.map(|ts| ts.to_rfc3339()),
        })
        .collect();

    Ok(Json(OrganizerScheduleResponse {
        from: from_date.format("%Y-%m-%d").to_string(),
        to: to_date.format("%Y-%m-%d").to_string(),
        sessions,
        conflicts,
    }))
}

/// `POST /api/v1/organizer/sessions/{session_id}/reschedule` — moves a session and optionally notifies group chat.
pub async fn reschedule_session(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(session_id): Path<String>,
    Json(payload): Json<RescheduleSessionRequest>,
) -> Result<Json<ScheduleSessionDto>, AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;
    access.require_not_suspended()?;

    let session_id = Uuid::parse_str(&session_id).map_err(|_| AppError::NotFound)?;
    let starts_at = parse_session_time(&payload.starts_at, "nowego rozpoczęcia zajęć")?;
    let ends_at = parse_session_time(&payload.ends_at, "nowego zakończenia zajęć")?;
    if ends_at <= starts_at {
        return Err(AppError::BadRequest(
            "Nowa godzina zakończenia musi być późniejsza niż rozpoczęcia.".to_string(),
        ));
    }
    if starts_at <= Utc::now() {
        return Err(AppError::BadRequest(
            "Nowy termin zajęć musi być w przyszłości.".to_string(),
        ));
    }
    let reason = payload
        .reason
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if reason.as_ref().is_some_and(|r| r.chars().count() > 500) {
        return Err(AppError::BadRequest(
            "Powód przełożenia terminu może mieć maksymalnie 500 znaków.".to_string(),
        ));
    }

    #[derive(sqlx::FromRow)]
    struct TargetSession {
        activity_id: Uuid,
        activity_slug: String,
        activity_title: String,
        delivery_mode: String,
        group_id: Uuid,
        group_name: String,
        capacity: i32,
        old_starts_at: DateTime<Utc>,
        status: String,
        effective_instructor_id: Option<Uuid>,
        current_session_instructor_id: Option<Uuid>,
        effective_meeting_url: Option<String>,
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let target = sqlx::query_as::<_, TargetSession>(
        "SELECT
            a.id AS activity_id,
            a.slug AS activity_slug,
            a.title AS activity_title,
            a.delivery_mode,
            g.id AS group_id,
            g.name AS group_name,
            COALESCE(s.capacity_override, g.capacity) AS capacity,
            s.starts_at AS old_starts_at,
            s.status,
            COALESCE(s.instructor_member_id, g.instructor_member_id) AS effective_instructor_id,
            s.instructor_member_id AS current_session_instructor_id,
            COALESCE(s.meeting_url, g.meeting_url, a.online_meeting_url) AS effective_meeting_url
         FROM activity_sessions s
         INNER JOIN activity_groups g ON g.id = s.group_id
         INNER JOIN activities a ON a.id = g.activity_id
         WHERE s.id = $1 AND a.organizer_id = $2
         FOR UPDATE OF s",
    )
    .bind(session_id)
    .bind(access.profile.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    if access.member_role == OrganizationMemberRole::Instructor
        && target.effective_instructor_id != access.member_id
    {
        return Err(AppError::Forbidden(
            "Prowadzący może przekładać wyłącznie własne terminy zajęć.".to_string(),
        ));
    }

    if target.status != "scheduled" {
        return Err(AppError::Conflict(
            "Można przełożyć wyłącznie zaplanowany termin zajęć.".to_string(),
        ));
    }

    let next_instructor_id = if payload.instructor_member_id.is_some() {
        validate_instructor_member_id(
            &mut tx,
            access.profile.id,
            payload.instructor_member_id.as_deref(),
        )
        .await?
    } else {
        target.current_session_instructor_id
    };

    sqlx::query(
        "UPDATE activity_sessions
         SET starts_at = $2,
             ends_at = $3,
             instructor_member_id = $4,
             rescheduled_from_starts_at = COALESCE(rescheduled_from_starts_at, $5),
             rescheduled_at = NOW()
         WHERE id = $1",
    )
    .bind(session_id)
    .bind(starts_at)
    .bind(ends_at)
    .bind(next_instructor_id)
    .bind(target.old_starts_at)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if next_instructor_id.is_some() {
        enroll_instructor_in_group_chat(
            &mut tx,
            target.activity_id,
            target.group_id,
            &target.group_name,
            access.profile.user_id,
            next_instructor_id,
        )
        .await?;
    }

    let booked_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT FROM bookings WHERE session_id = $1 AND status IN ('confirmed', 'attended')",
    )
    .bind(session_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let effective_inst_id = next_instructor_id.or(target.effective_instructor_id);
    let instructor_name: Option<String> = if let Some(mid) = effective_inst_id {
        sqlx::query_scalar("SELECT display_name FROM organizer_members WHERE id = $1")
            .bind(mid)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?
    } else {
        None
    };

    crate::routes::organizer::sync_one_time_schedule_end_in_tx(&mut tx, target.activity_id).await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if payload.notify_chat {
        let old_fmt = target.old_starts_at.format("%Y-%m-%d %H:%M UTC");
        let new_fmt = starts_at.format("%Y-%m-%d %H:%M UTC");
        let mut msg = format!(
            "Zmiana terminu zajęć „{}” ({}): przeniesiono z {} na {}.",
            target.activity_title, target.group_name, old_fmt, new_fmt
        );
        if let Some(ref r) = reason {
            msg.push_str(&format!(" Powód: {r}"));
        }
        let _ = post_group_announcement(
            pool,
            &state,
            target.activity_id,
            target.group_id,
            &target.group_name,
            access.profile.user_id,
            msg,
        )
        .await;
    }

    Ok(Json(ScheduleSessionDto {
        session_id: session_id.to_string(),
        activity_id: target.activity_id.to_string(),
        activity_slug: target.activity_slug,
        activity_title: target.activity_title,
        delivery_mode: DeliveryModeDto::parse(&target.delivery_mode)
            .unwrap_or(DeliveryModeDto::InPerson),
        group_id: target.group_id.to_string(),
        group_name: target.group_name,
        starts_at: starts_at.to_rfc3339(),
        ends_at: ends_at.to_rfc3339(),
        capacity: target.capacity,
        booked_count,
        status: "scheduled".to_string(),
        instructor_member_id: effective_inst_id.map(|id| id.to_string()),
        instructor_name,
        has_meeting_url: target.effective_meeting_url.is_some(),
        meeting_url: target.effective_meeting_url,
        cancel_reason: None,
        rescheduled_from_starts_at: Some(target.old_starts_at.to_rfc3339()),
    }))
}

/// `POST /api/v1/organizer/sessions/{session_id}/cancel` — cancels a session, refunds all bookings & pass credits, and notifies group chat.
pub async fn cancel_session(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(session_id): Path<String>,
    Json(payload): Json<CancelSessionRequest>,
) -> Result<Json<CancelSessionResponse>, AppError> {
    let pool = require_db(&state)?;
    let access = resolve_organizer_access(pool, &user, &headers).await?;
    access.require_not_suspended()?;
    access.require_manage_catalog()?;

    let session_id = Uuid::parse_str(&session_id).map_err(|_| AppError::NotFound)?;
    let reason = payload.reason.trim().to_string();
    if reason.chars().count() < 3 || reason.chars().count() > 500 {
        return Err(AppError::BadRequest(
            "Podaj powód odwołania terminu (3–500 znaków).".to_string(),
        ));
    }

    #[derive(sqlx::FromRow)]
    struct CancelTarget {
        activity_id: Uuid,
        activity_title: String,
        group_id: Uuid,
        group_name: String,
        starts_at: DateTime<Utc>,
        status: String,
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let target = sqlx::query_as::<_, CancelTarget>(
        "SELECT
            a.id AS activity_id,
            a.title AS activity_title,
            g.id AS group_id,
            g.name AS group_name,
            s.starts_at,
            s.status
         FROM activity_sessions s
         INNER JOIN activity_groups g ON g.id = s.group_id
         INNER JOIN activities a ON a.id = g.activity_id
         WHERE s.id = $1 AND a.organizer_id = $2
         FOR UPDATE OF s",
    )
    .bind(session_id)
    .bind(access.profile.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    if target.status == "cancelled" {
        return Err(AppError::Conflict(
            "Ten termin został już odwołany.".to_string(),
        ));
    }

    sqlx::query(
        "UPDATE activity_sessions
         SET status = 'cancelled',
             cancelled_at = NOW(),
             cancel_reason = $2
         WHERE id = $1",
    )
    .bind(session_id)
    .bind(&reason)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    #[derive(sqlx::FromRow)]
    struct AffectedBooking {
        id: Uuid,
        order_id: Option<Uuid>,
        user_pass_id: Option<Uuid>,
        payment_status: String,
    }

    let affected = sqlx::query_as::<_, AffectedBooking>(
        "UPDATE bookings
         SET status = 'cancelled',
             payment_status = CASE
                 WHEN payment_status = 'paid' AND price_minor > 0 THEN 'refunded'
                 ELSE payment_status
             END,
             refund_eligible_at_cancel = TRUE,
             cancelled_at = NOW(),
             updated_at = NOW()
         WHERE session_id = $1 AND status IN ('confirmed', 'attended')
         RETURNING id, order_id, user_pass_id, payment_status",
    )
    .bind(session_id)
    .fetch_all(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let mut refunded_orders = HashSet::new();
    let mut refunded_passes_count: i64 = 0;

    for b in &affected {
        if b.payment_status == "refunded"
            && let Some(oid) = b.order_id
            && refunded_orders.insert(oid)
        {
            booking_routes::settle_order_refund_if_all_paid_cancelled(&mut tx, oid).await?;
        }
        if let Some(pass_id) = b.user_pass_id {
            if booking_routes::refund_pass_credit_in_tx(
                &mut tx,
                pass_id,
                b.id,
                "organizer_cancel_refund",
                Some("Automatyczny zwrot wejścia po odwołaniu terminu przez organizatora."),
            )
            .await?
            {
                refunded_passes_count += 1;
            }
        }
    }

    sqlx::query("DELETE FROM session_waitlist WHERE session_id = $1")
        .bind(session_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let notified_chat = if payload.notify_chat {
        let starts_fmt = target.starts_at.format("%Y-%m-%d %H:%M UTC");
        let msg = format!(
            "Termin zajęć „{}” ({}) zaplanowany na {} został odwołany przez organizatora. Powód: {}. Opłacone rezerwacje oraz wykorzystane wejścia z karnetów zostały automatycznie zwrócone.",
            target.activity_title, target.group_name, starts_fmt, reason
        );
        post_group_announcement(
            pool,
            &state,
            target.activity_id,
            target.group_id,
            &target.group_name,
            access.profile.user_id,
            msg,
        )
        .await
        .unwrap_or(false)
    } else {
        false
    };

    Ok(Json(CancelSessionResponse {
        session_id: session_id.to_string(),
        status: "cancelled".to_string(),
        cancelled_bookings_count: affected.len() as i64,
        refunded_passes_count,
        notified_chat,
    }))
}
