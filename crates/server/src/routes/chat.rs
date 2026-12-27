//! Activity group chat API (`/api/v1/chat`).
//!
//! Access is derived from `chat_thread_members`, never from client-supplied IDs.

use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration as StdDuration;

use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::sse::{Event, KeepAlive, Sse},
};
use chrono::{DateTime, Utc};
use kursingo_shared::{
    auth::AccountRole,
    chat::{
        ChatMemberDto, ChatMessageDto, ChatMessageListResponse, ChatMessagesQuery, ChatStreamEvent,
        ChatThreadDetailResponse, ChatThreadKind, ChatThreadListResponse, ChatThreadSummary,
        ChatUnreadResponse, EditChatMessageRequest, SendChatMessageRequest, StartDirectChatRequest,
        normalize_chat_message,
    },
    marketplace::is_valid_slug,
};
use serde_json::json;
use sqlx::{AssertSqlSafe, PgPool, Postgres};
use tokio_stream::wrappers::ReceiverStream;
use uuid::Uuid;

use crate::{
    auth::{
        extractors::AuthenticatedUser,
        session::{extract_session_token, hash_session_token},
    },
    error::AppError,
    routes::{
        avatar::remove_uploaded_file,
        uploads::{uploads_dir, validate_upload_filename},
    },
    state::{AppState, ChatBroadcast},
};

const MAX_SSE_CONNECTIONS_PER_USER: usize = 5;

struct SseConnectionGuard {
    connections: Arc<std::sync::Mutex<std::collections::HashMap<Uuid, usize>>>,
    user_id: Uuid,
}

impl Drop for SseConnectionGuard {
    fn drop(&mut self) {
        let mut map = self
            .connections
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(count) = map.get_mut(&self.user_id) {
            if *count <= 1 {
                map.remove(&self.user_id);
            } else {
                *count -= 1;
            }
        }
    }
}

pub(crate) fn extract_chat_upload_filename(url: &str) -> Option<&str> {
    let filename = url.strip_prefix("/api/v1/chat/uploads/")?;
    if !filename.starts_with("chat-") {
        return None;
    }
    validate_upload_filename(filename)?;
    Some(filename)
}

pub(crate) async fn remove_user_chat_uploads(user_id: Uuid, extra_urls: &[String]) {
    for url in extra_urls {
        if let Some(filename) = extract_chat_upload_filename(url) {
            remove_uploaded_file(filename).await;
        }
    }
    let prefix = format!("chat-{}-", user_id.to_string().to_ascii_lowercase());
    let dir = uploads_dir();
    if let Ok(mut entries) = tokio::fs::read_dir(&dir).await {
        while let Ok(Some(entry)) = entries.next_entry().await {
            if let Some(name) = entry.file_name().to_str()
                && name.starts_with(&prefix)
                && validate_upload_filename(name).is_some()
            {
                let _ = tokio::fs::remove_file(entry.path()).await;
            }
        }
    }
}

const THREAD_SUMMARY_SELECT: &str = "\
SELECT
    t.id AS thread_id,
    t.thread_type,
    t.group_id,
    ag.name AS group_name,
    CASE
        WHEN t.thread_type = 'direct' THEN
            CASE WHEN my.user_id = op.user_id THEN du.display_name ELSE op.display_name END
        ELSE NULL
    END AS direct_peer_name,
    CASE
        WHEN t.thread_type = 'direct' THEN
            CASE WHEN my.user_id = op.user_id THEN du.avatar_url ELSE ou.avatar_url END
        ELSE NULL
    END AS direct_peer_avatar_url,
    a.slug AS activity_slug,
    a.title AS activity_title,
    op.display_name AS organizer_name,
    a.cover_image_url,
    t.created_at,
    (SELECT COUNT(*) FROM chat_thread_members mc WHERE mc.thread_id = t.id) AS member_count,
    lm.id AS last_message_id,
    lm.author_user_id AS last_message_author_user_id,
    lm.body AS last_message_body,
    lm.is_system AS last_message_is_system,
    lm.created_at AS last_message_created_at,
    lm.edited_at AS last_message_edited_at,
    lm.deleted_at AS last_message_deleted_at,
    lm.attachment_url AS last_message_attachment_url,
    lm.attachment_name AS last_message_attachment_name,
    lu.display_name AS last_message_author_name,
    lu.avatar_url AS last_message_author_avatar_url,
    (
        SELECT COUNT(*)
        FROM chat_messages um
        WHERE um.thread_id = t.id
          AND um.deleted_at IS NULL
          AND um.created_at > COALESCE(my.last_read_at, my.joined_at)
          AND (um.author_user_id IS NULL OR um.author_user_id <> my.user_id)
    ) AS unread_count
FROM chat_thread_members my
INNER JOIN chat_threads t ON t.id = my.thread_id
INNER JOIN activities a ON a.id = t.activity_id
INNER JOIN organizer_profiles op ON op.id = a.organizer_id
LEFT JOIN activity_groups ag ON ag.id = t.group_id
LEFT JOIN users du ON du.id = t.direct_user_id
LEFT JOIN users ou ON ou.id = op.user_id
LEFT JOIN LATERAL (
    SELECT cm.id, cm.author_user_id, cm.body, cm.is_system, cm.created_at,
           cm.edited_at, cm.deleted_at, cm.attachment_url, cm.attachment_name
    FROM chat_messages cm
    WHERE cm.thread_id = t.id
    ORDER BY cm.created_at DESC, cm.id DESC
    LIMIT 1
) lm ON TRUE
LEFT JOIN users lu ON lu.id = lm.author_user_id
";

const MESSAGE_SELECT_LATEST: &str = "\
SELECT
    cm.id,
    cm.thread_id,
    cm.author_user_id,
    cm.body,
    cm.is_system,
    cm.created_at,
    cm.edited_at,
    cm.deleted_at,
    cm.attachment_url,
    cm.attachment_name,
    u.display_name AS author_name,
    u.avatar_url AS author_avatar_url
FROM chat_messages cm
LEFT JOIN users u ON u.id = cm.author_user_id
WHERE cm.thread_id = $1
ORDER BY cm.created_at DESC, cm.id DESC
LIMIT $2
";

const MESSAGE_SELECT_BEFORE: &str = "\
SELECT
    cm.id,
    cm.thread_id,
    cm.author_user_id,
    cm.body,
    cm.is_system,
    cm.created_at,
    cm.edited_at,
    cm.deleted_at,
    cm.attachment_url,
    cm.attachment_name,
    u.display_name AS author_name,
    u.avatar_url AS author_avatar_url
FROM chat_messages cm
LEFT JOIN users u ON u.id = cm.author_user_id
WHERE cm.thread_id = $1
  AND (cm.created_at, cm.id) < (
      SELECT ref.created_at, ref.id FROM chat_messages ref
      WHERE ref.id = $2 AND ref.thread_id = $1
  )
ORDER BY cm.created_at DESC, cm.id DESC
LIMIT $3
";

fn require_pg(state: &AppState) -> Result<&PgPool, AppError> {
    if let Some(pool) = state.db.as_ref() {
        Ok(pool)
    } else if state.dev_store.is_some() {
        Err(AppError::ServiceUnavailable(
            "Czat wymaga bazy PostgreSQL — tryb pamięci nie obsługuje tej operacji.".to_string(),
        ))
    } else {
        Err(AppError::ServiceUnavailable(
            "Baza danych nie jest obecnie skonfigurowana.".to_string(),
        ))
    }
}

fn parse_thread_id(raw: &str) -> Result<Uuid, AppError> {
    Uuid::parse_str(raw.trim())
        .map_err(|_| AppError::BadRequest("Nieprawidłowy identyfikator wątku.".to_string()))
}

/// Resolves a message author; system and deleted authors have no user id.
fn resolve_author(
    is_system: bool,
    author_user_id: Option<Uuid>,
    display_name: Option<String>,
    avatar_url: Option<String>,
) -> (Option<String>, String, Option<String>) {
    if is_system {
        return (None, "System".to_string(), None);
    }
    match display_name {
        Some(name) => (author_user_id.map(|id| id.to_string()), name, avatar_url),
        None => (None, "Usunięte konto".to_string(), None),
    }
}

#[derive(sqlx::FromRow)]
struct ThreadSummaryRow {
    thread_id: Uuid,
    thread_type: String,
    group_id: Option<Uuid>,
    group_name: Option<String>,
    direct_peer_name: Option<String>,
    direct_peer_avatar_url: Option<String>,
    activity_slug: String,
    activity_title: String,
    organizer_name: String,
    cover_image_url: Option<String>,
    created_at: DateTime<Utc>,
    member_count: i64,
    unread_count: i64,
    last_message_id: Option<Uuid>,
    last_message_author_user_id: Option<Uuid>,
    last_message_body: Option<String>,
    last_message_is_system: Option<bool>,
    last_message_created_at: Option<DateTime<Utc>>,
    last_message_edited_at: Option<DateTime<Utc>>,
    last_message_deleted_at: Option<DateTime<Utc>>,
    last_message_attachment_url: Option<String>,
    last_message_attachment_name: Option<String>,
    last_message_author_name: Option<String>,
    last_message_author_avatar_url: Option<String>,
}

fn into_thread_summary(row: ThreadSummaryRow) -> ChatThreadSummary {
    let ThreadSummaryRow {
        thread_id,
        thread_type,
        group_id,
        group_name,
        direct_peer_name,
        direct_peer_avatar_url,
        activity_slug,
        activity_title,
        organizer_name,
        cover_image_url,
        created_at,
        member_count,
        unread_count,
        last_message_id,
        last_message_author_user_id,
        last_message_body,
        last_message_is_system,
        last_message_created_at,
        last_message_edited_at,
        last_message_deleted_at,
        last_message_attachment_url,
        last_message_attachment_name,
        last_message_author_name,
        last_message_author_avatar_url,
    } = row;

    let kind = ChatThreadKind::parse(&thread_type).unwrap_or(ChatThreadKind::ActivityGeneral);
    let last_message_at = last_message_created_at.map(|ts| ts.to_rfc3339());
    let last_message = match (last_message_id, last_message_at.as_deref()) {
        (Some(id), Some(created_at)) => {
            let is_system = last_message_is_system.unwrap_or(false);
            let (author_user_id, author_name, author_avatar_url) = resolve_author(
                is_system,
                last_message_author_user_id,
                last_message_author_name,
                last_message_author_avatar_url,
            );
            let is_deleted = last_message_deleted_at.is_some();
            let preview_body = if is_deleted {
                "Wiadomość została usunięta.".to_string()
            } else {
                let raw = last_message_body.unwrap_or_default();
                if raw.trim().is_empty() && last_message_attachment_url.is_some() {
                    "[Zdjęcie]".to_string()
                } else {
                    raw
                }
            };
            Some(ChatMessageDto {
                id: id.to_string(),
                thread_id: thread_id.to_string(),
                author_user_id,
                author_name,
                author_avatar_url,
                body: preview_body,
                is_system,
                created_at: created_at.to_string(),
                edited_at: last_message_edited_at.map(|ts| ts.to_rfc3339()),
                deleted_at: last_message_deleted_at.map(|ts| ts.to_rfc3339()),
                attachment_url: if is_deleted {
                    None
                } else {
                    last_message_attachment_url
                },
                attachment_name: if is_deleted {
                    None
                } else {
                    last_message_attachment_name
                },
            })
        }
        _ => None,
    };

    ChatThreadSummary {
        id: thread_id.to_string(),
        kind,
        group_id: group_id.map(|id| id.to_string()),
        group_name,
        direct_peer_name,
        direct_peer_avatar_url,
        activity_slug,
        activity_title,
        organizer_name,
        cover_image_url,
        member_count,
        unread_count,
        last_message,
        last_message_at,
        created_at: created_at.to_rfc3339(),
    }
}

async fn load_thread_summaries(
    pool: &PgPool,
    user_id: Uuid,
) -> Result<Vec<ChatThreadSummary>, AppError> {
    let sql = format!(
        "{THREAD_SUMMARY_SELECT} WHERE my.user_id = $1 \
         ORDER BY COALESCE(lm.created_at, t.created_at) DESC, t.created_at DESC \
         LIMIT 100"
    );
    let rows = sqlx::query_as::<_, ThreadSummaryRow>(AssertSqlSafe(sql))
        .bind(user_id)
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(rows.into_iter().map(into_thread_summary).collect())
}

async fn load_thread_summary(
    pool: &PgPool,
    user_id: Uuid,
    thread_id: Uuid,
) -> Result<ChatThreadSummary, AppError> {
    let sql = format!("{THREAD_SUMMARY_SELECT} WHERE my.user_id = $1 AND t.id = $2");
    let row = sqlx::query_as::<_, ThreadSummaryRow>(AssertSqlSafe(sql))
        .bind(user_id)
        .bind(thread_id)
        .fetch_optional(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
        .ok_or(AppError::NotFound)?;

    Ok(into_thread_summary(row))
}

async fn require_member(pool: &PgPool, user_id: Uuid, thread_id: Uuid) -> Result<(), AppError> {
    let member = sqlx::query_scalar::<_, Uuid>(
        "SELECT user_id FROM chat_thread_members WHERE thread_id = $1 AND user_id = $2",
    )
    .bind(thread_id)
    .bind(user_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    member.map(|_| ()).ok_or(AppError::NotFound)
}

async fn load_unread_total(pool: &PgPool, user_id: Uuid) -> Result<i64, AppError> {
    sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*)
         FROM chat_messages msg
         INNER JOIN chat_thread_members my
             ON my.thread_id = msg.thread_id AND my.user_id = $1
         WHERE msg.created_at > COALESCE(my.last_read_at, my.joined_at)
           AND msg.deleted_at IS NULL
           AND (msg.author_user_id IS NULL OR msg.author_user_id <> $1)",
    )
    .bind(user_id)
    .fetch_one(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))
}

#[derive(sqlx::FromRow)]
struct MessageRow {
    id: Uuid,
    thread_id: Uuid,
    author_user_id: Option<Uuid>,
    body: String,
    is_system: bool,
    created_at: DateTime<Utc>,
    edited_at: Option<DateTime<Utc>>,
    deleted_at: Option<DateTime<Utc>>,
    attachment_url: Option<String>,
    attachment_name: Option<String>,
    author_name: Option<String>,
    author_avatar_url: Option<String>,
}

fn into_message_dto(row: MessageRow) -> ChatMessageDto {
    let (author_user_id, author_name, author_avatar_url) = resolve_author(
        row.is_system,
        row.author_user_id,
        row.author_name,
        row.author_avatar_url,
    );
    let is_deleted = row.deleted_at.is_some();
    ChatMessageDto {
        id: row.id.to_string(),
        thread_id: row.thread_id.to_string(),
        author_user_id,
        author_name,
        author_avatar_url,
        body: if is_deleted {
            "Wiadomość została usunięta.".to_string()
        } else {
            row.body
        },
        is_system: row.is_system,
        created_at: row.created_at.to_rfc3339(),
        edited_at: row.edited_at.map(|ts| ts.to_rfc3339()),
        deleted_at: row.deleted_at.map(|ts| ts.to_rfc3339()),
        attachment_url: if is_deleted { None } else { row.attachment_url },
        attachment_name: if is_deleted {
            None
        } else {
            row.attachment_name
        },
    }
}

#[derive(sqlx::FromRow)]
struct MemberRow {
    user_id: Uuid,
    display_name: String,
    avatar_url: Option<String>,
    role: String,
}

#[derive(sqlx::FromRow)]
struct ActivityThreadRow {
    activity_id: Uuid,
    organizer_user_id: Uuid,
}

#[derive(sqlx::FromRow)]
struct InsertedMessageRow {
    id: Uuid,
    created_at: DateTime<Utc>,
}

/// Ensures the activity's general chat thread and organizer membership exist.
pub(crate) async fn ensure_general_thread(
    tx: &mut sqlx::Transaction<'_, Postgres>,
    activity_id: Uuid,
    organizer_user_id: Uuid,
) -> Result<Uuid, AppError> {
    let inserted = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO chat_threads (activity_id, thread_type)
         VALUES ($1, 'activity_general')
         ON CONFLICT (activity_id) WHERE thread_type = 'activity_general' DO NOTHING
         RETURNING id",
    )
    .bind(activity_id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let (thread_id, created) = match inserted {
        Some(id) => (id, true),
        None => {
            let id = sqlx::query_scalar::<_, Uuid>(
                "SELECT id FROM chat_threads
                 WHERE activity_id = $1 AND thread_type = 'activity_general'",
            )
            .bind(activity_id)
            .fetch_one(&mut **tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
            (id, false)
        }
    };

    sqlx::query(
        "INSERT INTO chat_thread_members (thread_id, user_id, role)
         VALUES ($1, $2, 'organizer')
         ON CONFLICT (thread_id, user_id) DO UPDATE SET role = 'organizer'",
    )
    .bind(thread_id)
    .bind(organizer_user_id)
    .execute(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if created {
        sqlx::query(
            "INSERT INTO chat_messages (thread_id, author_user_id, body, is_system)
             VALUES ($1, NULL, $2, TRUE)",
        )
        .bind(thread_id)
        .bind("Czat ogólny zajęć został utworzony.")
        .execute(&mut **tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    Ok(thread_id)
}

/// Ensures a dedicated group chat thread and organizer membership exist for `group_id`.
pub(crate) async fn ensure_group_thread(
    tx: &mut sqlx::Transaction<'_, Postgres>,
    activity_id: Uuid,
    group_id: Uuid,
    group_name: &str,
    organizer_user_id: Uuid,
) -> Result<Uuid, AppError> {
    let inserted = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO chat_threads (activity_id, group_id, thread_type)
         VALUES ($1, $2, 'group')
         ON CONFLICT (group_id) WHERE thread_type = 'group' DO NOTHING
         RETURNING id",
    )
    .bind(activity_id)
    .bind(group_id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let (thread_id, created) = match inserted {
        Some(id) => (id, true),
        None => {
            let id = sqlx::query_scalar::<_, Uuid>(
                "SELECT id FROM chat_threads
                 WHERE group_id = $1 AND thread_type = 'group'",
            )
            .bind(group_id)
            .fetch_one(&mut **tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
            (id, false)
        }
    };

    sqlx::query(
        "INSERT INTO chat_thread_members (thread_id, user_id, role)
         VALUES ($1, $2, 'organizer')
         ON CONFLICT (thread_id, user_id) DO UPDATE SET role = 'organizer'",
    )
    .bind(thread_id)
    .bind(organizer_user_id)
    .execute(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if created {
        sqlx::query(
            "INSERT INTO chat_messages (thread_id, author_user_id, body, is_system)
             VALUES ($1, NULL, $2, TRUE)",
        )
        .bind(thread_id)
        .bind(format!("Czat grupy „{group_name}” został utworzony."))
        .execute(&mut **tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    Ok(thread_id)
}

/// Ensures a private 1-on-1 direct thread between `direct_user_id` and `organizer_user_id`.
pub(crate) async fn ensure_direct_thread(
    tx: &mut sqlx::Transaction<'_, Postgres>,
    activity_id: Uuid,
    organizer_user_id: Uuid,
    direct_user_id: Uuid,
) -> Result<Uuid, AppError> {
    let inserted = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO chat_threads (activity_id, direct_user_id, thread_type)
         VALUES ($1, $2, 'direct')
         ON CONFLICT (activity_id, direct_user_id) WHERE thread_type = 'direct' DO NOTHING
         RETURNING id",
    )
    .bind(activity_id)
    .bind(direct_user_id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let thread_id = match inserted {
        Some(id) => id,
        None => sqlx::query_scalar::<_, Uuid>(
            "SELECT id FROM chat_threads
             WHERE activity_id = $1 AND direct_user_id = $2 AND thread_type = 'direct'",
        )
        .bind(activity_id)
        .bind(direct_user_id)
        .fetch_one(&mut **tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?,
    };

    sqlx::query(
        "INSERT INTO chat_thread_members (thread_id, user_id, role)
         VALUES ($1, $2, 'organizer')
         ON CONFLICT (thread_id, user_id) DO UPDATE SET role = 'organizer'",
    )
    .bind(thread_id)
    .bind(organizer_user_id)
    .execute(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    sqlx::query(
        "INSERT INTO chat_thread_members (thread_id, user_id, role)
         VALUES ($1, $2, 'member')
         ON CONFLICT (thread_id, user_id) DO NOTHING",
    )
    .bind(thread_id)
    .bind(direct_user_id)
    .execute(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(thread_id)
}

/// Enrolls a user as a member of `thread_id`, inserting a system notice on first join.
pub(crate) async fn enroll_member_in_thread(
    tx: &mut sqlx::Transaction<'_, Postgres>,
    thread_id: Uuid,
    user_id: Uuid,
    join_message: &str,
) -> Result<(), AppError> {
    let joined = sqlx::query(
        "INSERT INTO chat_thread_members (thread_id, user_id, role)
         VALUES ($1, $2, 'member')
         ON CONFLICT DO NOTHING",
    )
    .bind(thread_id)
    .bind(user_id)
    .execute(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if joined.rows_affected() > 0 {
        sqlx::query(
            "INSERT INTO chat_messages (thread_id, author_user_id, body, is_system)
             VALUES ($1, NULL, $2, TRUE)",
        )
        .bind(thread_id)
        .bind(join_message)
        .execute(&mut **tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    Ok(())
}

/// Revokes a non-organizer member's access to group and/or general chat threads
/// once they no longer have any active (`confirmed` or `attended`) booking for
/// that group or activity.
pub(crate) async fn revoke_chat_access_if_no_active_booking(
    tx: &mut sqlx::Transaction<'_, Postgres>,
    activity_id: Uuid,
    group_id: Uuid,
    user_id: Uuid,
) -> Result<(), AppError> {
    let remaining_in_group = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM bookings
         WHERE group_id = $1 AND user_id = $2 AND status IN ('confirmed', 'attended')",
    )
    .bind(group_id)
    .bind(user_id)
    .fetch_one(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if remaining_in_group == 0 {
        sqlx::query(
            "DELETE FROM chat_thread_members m
             USING chat_threads t
             WHERE m.thread_id = t.id
               AND t.thread_type = 'group'
               AND t.group_id = $1
               AND m.user_id = $2
               AND m.role = 'member'",
        )
        .bind(group_id)
        .bind(user_id)
        .execute(&mut **tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    let remaining_in_activity = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM bookings
         WHERE activity_id = $1 AND user_id = $2 AND status IN ('confirmed', 'attended')",
    )
    .bind(activity_id)
    .bind(user_id)
    .fetch_one(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if remaining_in_activity == 0 {
        sqlx::query(
            "DELETE FROM chat_thread_members m
             USING chat_threads t
             WHERE m.thread_id = t.id
               AND t.thread_type = 'activity_general'
               AND t.activity_id = $1
               AND m.user_id = $2
               AND m.role = 'member'",
        )
        .bind(activity_id)
        .bind(user_id)
        .execute(&mut **tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    Ok(())
}

/// `GET /api/v1/chat/threads` — caller's chat inbox, newest activity first.
pub async fn list_threads(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<ChatThreadListResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    let items = load_thread_summaries(pool, user_id).await?;
    let unread_total: i64 = items.iter().map(|thread| thread.unread_count).sum();

    Ok(Json(ChatThreadListResponse {
        items,
        unread_total,
    }))
}

/// `GET /api/v1/chat/unread` — header badge total.
pub async fn unread_count(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<ChatUnreadResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(ChatUnreadResponse {
        unread_total: load_unread_total(pool, user_id).await?,
    }))
}

/// `GET /api/v1/chat/threads/{id}` — thread summary plus its participants.
pub async fn get_thread(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(thread_id): Path<String>,
) -> Result<Json<ChatThreadDetailResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let thread_id = parse_thread_id(&thread_id)?;

    let thread = load_thread_summary(pool, user_id, thread_id).await?;

    let rows = sqlx::query_as::<_, MemberRow>(
        "SELECT m.user_id, u.display_name, u.avatar_url, m.role
         FROM chat_thread_members m
         INNER JOIN users u ON u.id = m.user_id
         WHERE m.thread_id = $1
         ORDER BY CASE WHEN m.role = 'organizer' THEN 0 ELSE 1 END, u.display_name ASC",
    )
    .bind(thread_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let members = rows
        .into_iter()
        .map(|row| ChatMemberDto {
            user_id: row.user_id.to_string(),
            display_name: row.display_name,
            avatar_url: row.avatar_url,
            is_organizer: row.role == "organizer",
        })
        .collect();

    Ok(Json(ChatThreadDetailResponse { thread, members }))
}

fn validate_attachment_url(
    raw: Option<String>,
    caller_user_id: Uuid,
) -> Result<Option<String>, AppError> {
    let Some(url) = raw.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let Some(filename) = extract_chat_upload_filename(&url) else {
        return Err(AppError::BadRequest(
            "Nieprawidłowy plik załącznika.".to_string(),
        ));
    };
    let owner_prefix = format!("chat-{}-", caller_user_id.to_string().to_ascii_lowercase());
    if !filename.starts_with(&owner_prefix) {
        return Err(AppError::Forbidden(
            "Nie możesz użyć cudzego załącznika w wiadomości.".to_string(),
        ));
    }
    Ok(Some(url))
}

/// `GET /api/v1/chat/threads/{id}/messages?before=<msg_id>&limit=50` — cursor-paginated messages, oldest first.
pub async fn list_messages(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(thread_id): Path<String>,
    Query(query): Query<ChatMessagesQuery>,
) -> Result<Json<ChatMessageListResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let thread_id = parse_thread_id(&thread_id)?;

    require_member(pool, user_id, thread_id).await?;

    let limit = i64::from(query.limit.unwrap_or(50).clamp(1, 100));
    let fetch_limit = limit + 1;

    let mut rows = if let Some(before_raw) = query
        .before
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let before_id = Uuid::parse_str(before_raw)
            .map_err(|_| AppError::BadRequest("Nieprawidłowy kursor paginacji.".to_string()))?;
        sqlx::query_as::<_, MessageRow>(MESSAGE_SELECT_BEFORE)
            .bind(thread_id)
            .bind(before_id)
            .bind(fetch_limit)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?
    } else {
        sqlx::query_as::<_, MessageRow>(MESSAGE_SELECT_LATEST)
            .bind(thread_id)
            .bind(fetch_limit)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?
    };

    let has_more = rows.len() as i64 > limit;
    if has_more {
        rows.truncate(limit as usize);
    }
    rows.reverse();

    let next_cursor = if has_more {
        rows.first().map(|r| r.id.to_string())
    } else {
        None
    };

    let items = rows.into_iter().map(into_message_dto).collect();

    Ok(Json(ChatMessageListResponse {
        items,
        has_more,
        next_cursor,
    }))
}

async fn load_thread_member_ids(pool: &PgPool, thread_id: Uuid) -> Arc<Vec<Uuid>> {
    let ids = sqlx::query_scalar::<_, Uuid>(
        "SELECT user_id FROM chat_thread_members WHERE thread_id = $1",
    )
    .bind(thread_id)
    .fetch_all(pool)
    .await
    .unwrap_or_default();
    Arc::new(ids)
}

/// `POST /api/v1/chat/threads/{id}/messages` — post a plain-text message and/or image attachment.
pub async fn send_message(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(thread_id): Path<String>,
    Json(payload): Json<SendChatMessageRequest>,
) -> Result<(StatusCode, Json<ChatMessageDto>), AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let thread_id = parse_thread_id(&thread_id)?;

    require_member(pool, user_id, thread_id).await?;

    let attachment_url = validate_attachment_url(payload.attachment_url, user_id)?;
    let attachment_name = if attachment_url.is_some() {
        payload
            .attachment_name
            .map(|s| s.trim().chars().take(120).collect::<String>())
            .filter(|s| !s.is_empty())
    } else {
        None
    };

    let body = if attachment_url.is_some() && payload.body.trim().is_empty() {
        String::new()
    } else {
        normalize_chat_message(&payload.body)
            .map_err(|message| AppError::BadRequest(message.to_string()))?
    };

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if let Some(ref url) = attachment_url {
        let already_used: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM chat_messages WHERE attachment_url = $1)",
        )
        .bind(url)
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
        if already_used {
            return Err(AppError::Conflict(
                "Ten załącznik został już użyty w innej wiadomości.".to_string(),
            ));
        }
    }

    let inserted = sqlx::query_as::<_, InsertedMessageRow>(
        "INSERT INTO chat_messages (thread_id, author_user_id, body, is_system, attachment_url, attachment_name)
         VALUES ($1, $2, $3, FALSE, $4, $5)
         RETURNING id, created_at",
    )
    .bind(thread_id)
    .bind(user_id)
    .bind(body.as_str())
    .bind(&attachment_url)
    .bind(&attachment_name)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    sqlx::query(
        "UPDATE chat_thread_members SET last_read_at = NOW()
         WHERE thread_id = $1 AND user_id = $2",
    )
    .bind(thread_id)
    .bind(user_id)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let dto = ChatMessageDto {
        id: inserted.id.to_string(),
        thread_id: thread_id.to_string(),
        author_user_id: Some(user.id.clone()),
        author_name: user.display_name.clone(),
        author_avatar_url: user.avatar_url.clone(),
        body,
        is_system: false,
        created_at: inserted.created_at.to_rfc3339(),
        edited_at: None,
        deleted_at: None,
        attachment_url,
        attachment_name,
    };

    let recipient_user_ids = load_thread_member_ids(pool, thread_id).await;
    let _ = state.chat_events.send(ChatBroadcast {
        thread_id,
        kind: "message_created".to_string(),
        message_id: Some(inserted.id),
        message: Some(dto.clone()),
        recipient_user_ids,
    });

    Ok((StatusCode::CREATED, Json(dto)))
}

/// `PUT /api/v1/chat/messages/{id}` — edit own chat message.
pub async fn edit_message(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(message_id): Path<String>,
    Json(payload): Json<EditChatMessageRequest>,
) -> Result<Json<ChatMessageDto>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let message_id = Uuid::parse_str(message_id.trim())
        .map_err(|_| AppError::BadRequest("Nieprawidłowy identyfikator wiadomości.".to_string()))?;
    let body = normalize_chat_message(&payload.body)
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    let row = sqlx::query_as::<_, MessageRow>(
        "UPDATE chat_messages cm
         SET body = $3, edited_at = NOW()
         FROM users u
         WHERE cm.id = $1
           AND cm.author_user_id = $2
           AND cm.is_system = FALSE
           AND cm.deleted_at IS NULL
           AND u.id = cm.author_user_id
           AND EXISTS (
               SELECT 1 FROM chat_thread_members m
               WHERE m.thread_id = cm.thread_id AND m.user_id = $2
           )
         RETURNING
            cm.id, cm.thread_id, cm.author_user_id, cm.body, cm.is_system,
            cm.created_at, cm.edited_at, cm.deleted_at, cm.attachment_url, cm.attachment_name,
            u.display_name AS author_name, u.avatar_url AS author_avatar_url",
    )
    .bind(message_id)
    .bind(user_id)
    .bind(&body)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let thread_id = row.thread_id;
    let msg_id = row.id;
    let dto = into_message_dto(row);
    let recipient_user_ids = load_thread_member_ids(pool, thread_id).await;
    let _ = state.chat_events.send(ChatBroadcast {
        thread_id,
        kind: "message_updated".to_string(),
        message_id: Some(msg_id),
        message: Some(dto.clone()),
        recipient_user_ids,
    });

    Ok(Json(dto))
}

/// `DELETE /api/v1/chat/messages/{id}` — soft-delete a message (author, thread organizer, or admin).
pub async fn delete_message(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(message_id): Path<String>,
) -> Result<Json<ChatMessageDto>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let message_id = Uuid::parse_str(message_id.trim())
        .map_err(|_| AppError::BadRequest("Nieprawidłowy identyfikator wiadomości.".to_string()))?;
    let is_admin = user.roles.contains(&AccountRole::Admin);

    #[derive(sqlx::FromRow)]
    struct MsgAuthRow {
        thread_id: Uuid,
        author_user_id: Option<Uuid>,
        is_system: bool,
        is_thread_organizer: bool,
        attachment_url: Option<String>,
    }

    let meta = sqlx::query_as::<_, MsgAuthRow>(
        "SELECT
            cm.thread_id,
            cm.author_user_id,
            cm.is_system,
            EXISTS(
                SELECT 1 FROM chat_thread_members m
                WHERE m.thread_id = cm.thread_id AND m.user_id = $2 AND m.role = 'organizer'
            ) AS is_thread_organizer,
            cm.attachment_url
         FROM chat_messages cm
         WHERE cm.id = $1 AND cm.deleted_at IS NULL",
    )
    .bind(message_id)
    .bind(user_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    if meta.is_system {
        return Err(AppError::Forbidden(
            "Nie można usunąć wiadomości systemowej.".to_string(),
        ));
    }

    let can_delete = is_admin || meta.is_thread_organizer || meta.author_user_id == Some(user_id);
    if !can_delete {
        return Err(AppError::Forbidden(
            "Nie masz uprawnień do usunięcia tej wiadomości.".to_string(),
        ));
    }

    let admin_override = is_admin && !meta.is_thread_organizer && meta.author_user_id != Some(user_id);

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let row = sqlx::query_as::<_, MessageRow>(
        "UPDATE chat_messages cm
         SET body = '', attachment_url = NULL, attachment_name = NULL, deleted_at = NOW()
         WHERE cm.id = $1
         RETURNING
            cm.id, cm.thread_id, cm.author_user_id, cm.body, cm.is_system,
            cm.created_at, cm.edited_at, cm.deleted_at, cm.attachment_url, cm.attachment_name,
            (SELECT u.display_name FROM users u WHERE u.id = cm.author_user_id) AS author_name,
            (SELECT u.avatar_url FROM users u WHERE u.id = cm.author_user_id) AS author_avatar_url",
    )
    .bind(message_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if admin_override {
        sqlx::query(
            "INSERT INTO admin_audit_log (
                actor_user_id, actor_email, action, target_type, target_id, reason, before_state, after_state
             ) VALUES ($1, $2, 'admin.chat_message.delete', 'chat_message', $3, 'Usunięcie wiadomości przez administratora w czacie', $4, $5)",
        )
        .bind(user_id)
        .bind(&user.email)
        .bind(message_id)
        .bind(json!({ "thread_id": meta.thread_id, "author_user_id": meta.author_user_id }))
        .bind(json!({ "deleted": true }))
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if let Some(old_url) = meta.attachment_url.as_deref()
        && let Some(filename) = extract_chat_upload_filename(old_url)
    {
        remove_uploaded_file(filename).await;
    }

    let msg_id = row.id;
    let dto = into_message_dto(row);
    let recipient_user_ids = load_thread_member_ids(pool, meta.thread_id).await;
    let _ = state.chat_events.send(ChatBroadcast {
        thread_id: meta.thread_id,
        kind: "message_deleted".to_string(),
        message_id: Some(msg_id),
        message: Some(dto.clone()),
        recipient_user_ids,
    });

    Ok(Json(dto))
}

/// `GET /api/v1/chat/events` — Server-Sent Events stream for real-time chat updates.
pub async fn chat_events_stream(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Sse<impl tokio_stream::Stream<Item = Result<Event, Infallible>>>, AppError> {
    let pool = require_pg(&state)?.clone();
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let session_token_hash = extract_session_token(&headers).map(|raw| hash_session_token(&raw));

    {
        let mut map = state
            .sse_connections
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let count = map.entry(user_id).or_insert(0);
        if *count >= MAX_SSE_CONNECTIONS_PER_USER {
            return Err(AppError::TooManyRequests {
                message: "Przekroczono limit aktywnych połączeń czatu.".to_string(),
                retry_after_secs: 5,
            });
        }
        *count += 1;
    }

    let conn_guard = SseConnectionGuard {
        connections: state.sse_connections.clone(),
        user_id,
    };

    let mut rx = state.chat_events.subscribe();
    let mut revoke_rx = state.session_revocations.subscribe();
    let (tx, stream_rx) = tokio::sync::mpsc::channel::<Result<Event, Infallible>>(32);

    tokio::spawn(async move {
        let _guard = conn_guard;
        let mut revalidate = tokio::time::interval(StdDuration::from_secs(60));
        revalidate.tick().await;

        loop {
            tokio::select! {
                biased;
                () = tx.closed() => break,
                revoked = revoke_rx.recv() => {
                    if let Ok(revoked_uid) = revoked && revoked_uid == user_id {
                        break;
                    }
                }
                _ = revalidate.tick() => {
                    let still_valid = if let Some(ref hash) = session_token_hash {
                        sqlx::query_scalar::<_, bool>(
                            "SELECT EXISTS(
                                SELECT 1
                                FROM user_sessions s
                                INNER JOIN users u ON u.id = s.user_id
                                WHERE s.token_hash = $1
                                  AND s.user_id = $2
                                  AND s.revoked_at IS NULL
                                  AND s.expires_at > NOW()
                                  AND u.is_active = TRUE
                            )",
                        )
                        .bind(hash.as_slice())
                        .bind(user_id)
                        .fetch_one(&pool)
                        .await
                        .unwrap_or(false)
                    } else {
                        sqlx::query_scalar::<_, bool>(
                            "SELECT EXISTS(
                                SELECT 1
                                FROM user_sessions s
                                INNER JOIN users u ON u.id = s.user_id
                                WHERE s.user_id = $1
                                  AND s.revoked_at IS NULL
                                  AND s.expires_at > NOW()
                                  AND u.is_active = TRUE
                            )",
                        )
                        .bind(user_id)
                        .fetch_one(&pool)
                        .await
                        .unwrap_or(false)
                    };
                    if !still_valid {
                        break;
                    }
                }
                received = rx.recv() => match received {
                    Ok(broadcast) => {
                        if !broadcast.recipient_user_ids.contains(&user_id) {
                            continue;
                        }

                        let payload = ChatStreamEvent {
                            kind: broadcast.kind,
                            thread_id: broadcast.thread_id.to_string(),
                            message_id: broadcast.message_id.map(|id| id.to_string()),
                            message: broadcast.message,
                        };
                        if let Ok(json) = serde_json::to_string(&payload)
                            && tx
                                .send(Ok(Event::default().event("chat").data(json)))
                                .await
                                .is_err()
                        {
                            break;
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                        let payload = ChatStreamEvent {
                            kind: "sync".to_string(),
                            thread_id: String::new(),
                            message_id: None,
                            message: None,
                        };
                        if let Ok(json) = serde_json::to_string(&payload)
                            && tx
                                .send(Ok(Event::default().event("chat").data(json)))
                                .await
                                .is_err()
                        {
                            break;
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    });

    Ok(Sse::new(ReceiverStream::new(stream_rx)).keep_alive(
        KeepAlive::new()
            .interval(StdDuration::from_secs(20))
            .text("ping"),
    ))
}

/// `POST /api/v1/chat/threads/{id}/read` — clear the caller's unread counter.
pub async fn mark_read(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(thread_id): Path<String>,
) -> Result<Json<ChatUnreadResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let thread_id = parse_thread_id(&thread_id)?;

    require_member(pool, user_id, thread_id).await?;

    sqlx::query(
        "UPDATE chat_thread_members SET last_read_at = NOW()
         WHERE thread_id = $1 AND user_id = $2",
    )
    .bind(thread_id)
    .bind(user_id)
    .execute(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(ChatUnreadResponse {
        unread_total: load_unread_total(pool, user_id).await?,
    }))
}

/// `POST /api/v1/chat/activities/{slug}/direct` — start or open a private 1-on-1 chat with the organizer.
pub async fn start_direct_thread(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(slug): Path<String>,
    payload: Option<Json<StartDirectChatRequest>>,
) -> Result<Json<ChatThreadSummary>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let trimmed_slug = slug.trim();
    if !is_valid_slug(trimmed_slug) {
        return Err(AppError::NotFound);
    }

    let activity = sqlx::query_as::<_, ActivityThreadRow>(
        "SELECT a.id AS activity_id, op.user_id AS organizer_user_id
         FROM activities a
         INNER JOIN organizer_profiles op ON op.id = a.organizer_id
         INNER JOIN users u ON u.id = op.user_id AND u.is_active = TRUE
         WHERE a.slug = $1
           AND a.status = 'published'
           AND op.verification_status NOT IN ('suspended', 'rejected')",
    )
    .bind(trimmed_slug)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    if user_id == activity.organizer_user_id {
        return Err(AppError::BadRequest(
            "Nie możesz napisać prywatnej wiadomości do samego siebie.".to_string(),
        ));
    }

    let initial_body = match payload.and_then(|Json(p)| p.initial_message) {
        Some(raw) if !raw.trim().is_empty() => Some(
            normalize_chat_message(&raw).map_err(|msg| AppError::BadRequest(msg.to_string()))?,
        ),
        _ => None,
    };

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let thread_id = ensure_direct_thread(
        &mut tx,
        activity.activity_id,
        activity.organizer_user_id,
        user_id,
    )
    .await?;

    let mut created_message: Option<(Uuid, ChatMessageDto)> = None;
    if let Some(body) = initial_body {
        let inserted = sqlx::query_as::<_, InsertedMessageRow>(
            "INSERT INTO chat_messages (thread_id, author_user_id, body, is_system)
             VALUES ($1, $2, $3, FALSE)
             RETURNING id, created_at",
        )
        .bind(thread_id)
        .bind(user_id)
        .bind(&body)
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        created_message = Some((
            inserted.id,
            ChatMessageDto {
                id: inserted.id.to_string(),
                thread_id: thread_id.to_string(),
                author_user_id: Some(user.id.clone()),
                author_name: user.display_name.clone(),
                author_avatar_url: user.avatar_url.clone(),
                body,
                is_system: false,
                created_at: inserted.created_at.to_rfc3339(),
                edited_at: None,
                deleted_at: None,
                attachment_url: None,
                attachment_name: None,
            },
        ));

        sqlx::query(
            "UPDATE chat_thread_members SET last_read_at = NOW()
             WHERE thread_id = $1 AND user_id = $2",
        )
        .bind(thread_id)
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if let Some((message_id, dto)) = created_message {
        let _ = state.chat_events.send(ChatBroadcast {
            thread_id,
            kind: "message_created".to_string(),
            message_id: Some(message_id),
            message: Some(dto),
            recipient_user_ids: Arc::new(vec![user_id, activity.organizer_user_id]),
        });
    }

    let summary = load_thread_summary(pool, user_id, thread_id).await?;
    Ok(Json(summary))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trims_valid_message_bodies() {
        assert_eq!(
            normalize_chat_message("  Cześć grupie!  ").unwrap(),
            "Cześć grupie!"
        );
    }

    #[test]
    fn rejects_empty_message_bodies() {
        assert_eq!(
            normalize_chat_message("   ").unwrap_err(),
            "Wpisz treść wiadomości."
        );
    }

    #[test]
    fn resolves_system_deleted_and_active_authors() {
        assert_eq!(
            resolve_author(true, None, None, None),
            (None, "System".to_string(), None)
        );
        assert_eq!(
            resolve_author(false, Some(Uuid::nil()), None, None),
            (None, "Usunięte konto".to_string(), None)
        );
        assert_eq!(
            resolve_author(
                false,
                Some(Uuid::nil()),
                Some("Ola".to_string()),
                Some("/uploads/ola.png".to_string())
            ),
            (
                Some(Uuid::nil().to_string()),
                "Ola".to_string(),
                Some("/uploads/ola.png".to_string())
            )
        );
    }

    #[test]
    fn enforces_attachment_ownership() {
        let owner = Uuid::parse_str("550e8400-e29b-41d4-a716-446655440000").unwrap();
        let other = Uuid::parse_str("11111111-1111-4111-8111-111111111111").unwrap();
        let own_url = format!("/api/v1/chat/uploads/chat-{owner}-0123456789abcdef0123456789abcdef.jpg");
        assert_eq!(
            validate_attachment_url(Some(own_url.clone()), owner).unwrap(),
            Some(own_url.clone())
        );
        assert!(matches!(
            validate_attachment_url(Some(own_url), other),
            Err(AppError::Forbidden(_))
        ));
        assert!(matches!(
            validate_attachment_url(Some("/uploads/cover.jpg".to_string()), owner),
            Err(AppError::BadRequest(_))
        ));
    }
}
