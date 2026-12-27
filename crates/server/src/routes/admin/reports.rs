//! Moderation reports queue: listing, full target context, assignment, and atomic resolution
//! that executes the chosen moderation action in the same DB transaction.

use std::sync::Arc;

use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use chrono::{DateTime, Utc};
use kursingo_shared::{
    admin::{
        AdminPageResponse, AssignModerationReportRequest, ModerationReportDetailResponse,
        ModerationReportDto, ModerationReportTargetContext, ModerationResolutionAction,
        ResolveModerationReportRequest, clamp_page_params, validate_optional_note,
    },
    chat::ChatMessageDto,
};
use serde::Deserialize;
use serde_json::json;
use sqlx::{Postgres, QueryBuilder};
use uuid::Uuid;

use crate::{
    auth::extractors::AdminUser,
    error::AppError,
    routes::{
        admin::common::{
            AuditContext, enqueue_notification, ensure_not_last_active_admin, escape_like_pattern,
            fetch_recent_audit_for_target, invalidate_catalog_cache, parse_uuid, record_audit,
            require_pg,
        },
        avatar::remove_uploaded_file,
        chat::extract_chat_upload_filename,
    },
    state::{AppState, ChatBroadcast},
};

#[derive(Debug, Deserialize)]
pub struct ReportsListQuery {
    pub status: Option<String>,
    pub target_type: Option<String>,
    pub q: Option<String>,
    pub page: Option<u32>,
    pub page_size: Option<u32>,
}

#[derive(sqlx::FromRow)]
struct ReportDbRow {
    id: Uuid,
    reporter_name: String,
    reporter_email: String,
    target_type: String,
    target_id: Uuid,
    target_preview: Option<String>,
    reason: String,
    status: String,
    resolution_note: Option<String>,
    resolution_action: Option<String>,
    assigned_to_id: Option<Uuid>,
    assigned_to_email: Option<String>,
    resolved_by_email: Option<String>,
    created_at: DateTime<Utc>,
    resolved_at: Option<DateTime<Utc>>,
}

impl ReportDbRow {
    fn into_dto(self) -> ModerationReportDto {
        ModerationReportDto {
            id: self.id.to_string(),
            reporter_name: self.reporter_name,
            reporter_email: self.reporter_email,
            target_type: self.target_type,
            target_id: self.target_id.to_string(),
            target_preview: self.target_preview,
            reason: self.reason,
            status: self.status,
            resolution_note: self.resolution_note,
            resolution_action: self.resolution_action,
            assigned_to_id: self.assigned_to_id.map(|u| u.to_string()),
            assigned_to_email: self.assigned_to_email,
            resolved_by_email: self.resolved_by_email,
            created_at: self.created_at.to_rfc3339(),
            resolved_at: self.resolved_at.map(|ts| ts.to_rfc3339()),
        }
    }
}

fn push_report_filters(qb: &mut QueryBuilder<Postgres>, query: &ReportsListQuery) {
    let mut has_where = false;
    let mut push_cond = |qb: &mut QueryBuilder<Postgres>| {
        if has_where {
            qb.push(" AND ");
        } else {
            qb.push(" WHERE ");
            has_where = true;
        }
    };

    if let Some(status) = query
        .status
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("all"))
    {
        push_cond(qb);
        qb.push("mr.status = ");
        qb.push_bind(status.to_ascii_lowercase());
    }

    if let Some(target_type) = query
        .target_type
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("all"))
    {
        push_cond(qb);
        qb.push("mr.target_type = ");
        qb.push_bind(target_type.to_ascii_lowercase());
    }

    if let Some(q) = query.q.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = format!("%{}%", escape_like_pattern(q));
        push_cond(qb);
        qb.push("(mr.reason ILIKE ");
        qb.push_bind(pattern.clone());
        qb.push(" ESCAPE '\\' OR ru.email ILIKE ");
        qb.push_bind(pattern.clone());
        qb.push(" ESCAPE '\\' OR ru.display_name ILIKE ");
        qb.push_bind(pattern);
        qb.push(" ESCAPE '\\')");
    }
}

/// `GET /api/v1/admin/reports` — ordered by oldest open first (SLA), then newest resolved.
pub async fn list_reports(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
    Query(query): Query<ReportsListQuery>,
) -> Result<Json<AdminPageResponse<ModerationReportDto>>, AppError> {
    let pool = require_pg(&state)?;
    let (page, page_size) = clamp_page_params(query.page, query.page_size);
    let offset = i64::from(page - 1) * i64::from(page_size);

    let mut count_qb = QueryBuilder::<Postgres>::new(
        "SELECT COUNT(*)::BIGINT
         FROM moderation_reports mr
         INNER JOIN users ru ON ru.id = mr.reporter_user_id",
    );
    push_report_filters(&mut count_qb, &query);
    let total: i64 = count_qb
        .build_query_scalar()
        .fetch_one(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let mut list_qb = QueryBuilder::<Postgres>::new(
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
            mr.resolution_action,
            mr.assigned_to AS assigned_to_id,
            au.email AS assigned_to_email,
            res_u.email AS resolved_by_email,
            mr.created_at,
            mr.resolved_at
         FROM moderation_reports mr
         INNER JOIN users ru ON ru.id = mr.reporter_user_id
         LEFT JOIN users au ON au.id = mr.assigned_to
         LEFT JOIN users res_u ON res_u.id = mr.resolved_by",
    );
    push_report_filters(&mut list_qb, &query);
    list_qb.push(
        " ORDER BY
            CASE WHEN mr.status = 'open' THEN 0 ELSE 1 END ASC,
            CASE WHEN mr.status = 'open' THEN EXTRACT(EPOCH FROM mr.created_at) ELSE -EXTRACT(EPOCH FROM mr.created_at) END ASC
          LIMIT ",
    );
    list_qb.push_bind(i64::from(page_size));
    list_qb.push(" OFFSET ");
    list_qb.push_bind(offset);

    let rows = list_qb
        .build_query_as::<ReportDbRow>()
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(AdminPageResponse {
        items: rows.into_iter().map(ReportDbRow::into_dto).collect(),
        total,
        page,
        page_size,
    }))
}

/// `GET /api/v1/admin/reports/{id}` — full report details + target context + prior reports count.
pub async fn get_report_detail(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
    Path(report_id): Path<String>,
) -> Result<Json<ModerationReportDetailResponse>, AppError> {
    let pool = require_pg(&state)?;
    let report_id = parse_uuid(&report_id, "zgłoszenia")?;

    let row = sqlx::query_as::<_, ReportDbRow>(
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
            mr.resolution_action,
            mr.assigned_to AS assigned_to_id,
            au.email AS assigned_to_email,
            res_u.email AS resolved_by_email,
            mr.created_at,
            mr.resolved_at
         FROM moderation_reports mr
         INNER JOIN users ru ON ru.id = mr.reporter_user_id
         LEFT JOIN users au ON au.id = mr.assigned_to
         LEFT JOIN users res_u ON res_u.id = mr.resolved_by
         WHERE mr.id = $1",
    )
    .bind(report_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let target_type = row.target_type.clone();
    let target_id = row.target_id;

    let prior_reports_on_target_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT
         FROM moderation_reports
         WHERE target_type = $1 AND target_id = $2 AND id <> $3",
    )
    .bind(&target_type)
    .bind(target_id)
    .bind(report_id)
    .fetch_one(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let target_context = match target_type.as_str() {
        "chat_message" => {
            #[derive(sqlx::FromRow)]
            struct MsgCtx {
                body: String,
                deleted_at: Option<DateTime<Utc>>,
                edited_at: Option<DateTime<Utc>>,
                author_id: Option<Uuid>,
                author_email: Option<String>,
                author_active: Option<bool>,
                thread_title: String,
            }
            let msg = sqlx::query_as::<_, MsgCtx>(
                "SELECT
                    cm.body,
                    cm.deleted_at,
                    cm.edited_at,
                    u.id AS author_id,
                    u.email AS author_email,
                    u.is_active AS author_active,
                    (a.title || ' (' || ct.thread_type || ')') AS thread_title
                 FROM chat_messages cm
                 INNER JOIN chat_threads ct ON ct.id = cm.thread_id
                 INNER JOIN activities a ON a.id = ct.activity_id
                 LEFT JOIN users u ON u.id = cm.author_user_id
                 WHERE cm.id = $1",
            )
            .bind(target_id)
            .fetch_optional(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

            match msg {
                Some(m) => ModerationReportTargetContext {
                    target_exists: true,
                    title: format!("Wiadomość w wątku: {}", m.thread_title),
                    subtitle: m.edited_at.map(|ts| format!("Edytowana: {}", ts.to_rfc3339())),
                    body_excerpt: Some(if m.deleted_at.is_some() {
                        "[Wiadomość została usunięta]".to_string()
                    } else {
                        m.body.chars().take(600).collect()
                    }),
                    status: Some(if m.deleted_at.is_some() {
                        "deleted".to_string()
                    } else {
                        "visible".to_string()
                    }),
                    owner_user_id: m.author_id.map(|u| u.to_string()),
                    owner_email: m.author_email,
                    owner_is_active: m.author_active,
                    public_href: None,
                },
                None => ModerationReportTargetContext {
                    target_exists: false,
                    title: "Wiadomość nie istnieje".to_string(),
                    subtitle: None,
                    body_excerpt: None,
                    status: Some("missing".to_string()),
                    owner_user_id: None,
                    owner_email: None,
                    owner_is_active: None,
                    public_href: None,
                },
            }
        }
        "activity" => {
            #[derive(sqlx::FromRow)]
            struct ActCtx {
                title: String,
                slug: String,
                summary: String,
                status: String,
                organizer_name: String,
                owner_user_id: Uuid,
                owner_email: String,
                owner_active: bool,
            }
            let act = sqlx::query_as::<_, ActCtx>(
                "SELECT
                    a.title, a.slug, a.summary, a.status,
                    o.display_name AS organizer_name,
                    u.id AS owner_user_id, u.email AS owner_email, u.is_active AS owner_active
                 FROM activities a
                 INNER JOIN organizer_profiles o ON o.id = a.organizer_id
                 INNER JOIN users u ON u.id = o.user_id
                 WHERE a.id = $1",
            )
            .bind(target_id)
            .fetch_optional(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

            match act {
                Some(a) => ModerationReportTargetContext {
                    target_exists: true,
                    title: a.title,
                    subtitle: Some(format!("Organizator: {}", a.organizer_name)),
                    body_excerpt: Some(a.summary.chars().take(400).collect()),
                    status: Some(a.status),
                    owner_user_id: Some(a.owner_user_id.to_string()),
                    owner_email: Some(a.owner_email),
                    owner_is_active: Some(a.owner_active),
                    public_href: Some(format!("/zajecia/{}", a.slug)),
                },
                None => ModerationReportTargetContext {
                    target_exists: false,
                    title: "Oferta nie istnieje".to_string(),
                    subtitle: None,
                    body_excerpt: None,
                    status: Some("missing".to_string()),
                    owner_user_id: None,
                    owner_email: None,
                    owner_is_active: None,
                    public_href: None,
                },
            }
        }
        "user" => {
            #[derive(sqlx::FromRow)]
            struct UsrCtx {
                id: Uuid,
                display_name: String,
                email: String,
                is_active: bool,
            }
            let usr = sqlx::query_as::<_, UsrCtx>(
                "SELECT id, display_name, email, is_active FROM users WHERE id = $1",
            )
            .bind(target_id)
            .fetch_optional(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

            match usr {
                Some(u) => ModerationReportTargetContext {
                    target_exists: true,
                    title: u.display_name,
                    subtitle: Some(u.email.clone()),
                    body_excerpt: None,
                    status: Some(if u.is_active { "active" } else { "suspended" }.to_string()),
                    owner_user_id: Some(u.id.to_string()),
                    owner_email: Some(u.email),
                    owner_is_active: Some(u.is_active),
                    public_href: Some(format!("/admin/uzytkownicy/{}", u.id)),
                },
                None => ModerationReportTargetContext {
                    target_exists: false,
                    title: "Konto użytkownika nie istnieje".to_string(),
                    subtitle: None,
                    body_excerpt: None,
                    status: Some("missing".to_string()),
                    owner_user_id: None,
                    owner_email: None,
                    owner_is_active: None,
                    public_href: None,
                },
            }
        }
        _ => ModerationReportTargetContext {
            target_exists: false,
            title: "Nieznany typ celu".to_string(),
            subtitle: None,
            body_excerpt: None,
            status: None,
            owner_user_id: None,
            owner_email: None,
            owner_is_active: None,
            public_href: None,
        },
    };

    let recent_audit = fetch_recent_audit_for_target(pool, "report", report_id, 10).await?;

    Ok(Json(ModerationReportDetailResponse {
        report: row.into_dto(),
        target_context,
        prior_reports_on_target_count,
        recent_audit,
    }))
}

/// `PUT /api/v1/admin/reports/{id}/assign` — claim or unclaim an open moderation report.
pub async fn assign_report(
    ctx: AuditContext,
    State(state): State<AppState>,
    Path(report_id): Path<String>,
    Json(payload): Json<AssignModerationReportRequest>,
) -> Result<StatusCode, AppError> {
    let pool = require_pg(&state)?;
    let report_id = parse_uuid(&report_id, "zgłoszenia")?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let prev_assigned: Option<Option<Uuid>> =
        sqlx::query_scalar("SELECT assigned_to FROM moderation_reports WHERE id = $1 FOR UPDATE")
            .bind(report_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    let Some(prev_assigned) = prev_assigned else {
        return Err(AppError::NotFound);
    };

    let next_assigned = if payload.assign_to_self {
        Some(ctx.actor_id)
    } else {
        None
    };

    sqlx::query("UPDATE moderation_reports SET assigned_to = $2 WHERE id = $1")
        .bind(report_id)
        .bind(next_assigned)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    record_audit(
        &mut tx,
        &ctx,
        "admin.report.assign",
        "report",
        Some(report_id),
        None,
        Some(json!({ "assigned_to": prev_assigned })),
        Some(json!({ "assigned_to": next_assigned })),
    )
    .await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(StatusCode::NO_CONTENT)
}

/// `POST /api/v1/admin/reports/{id}/resolve` (and legacy `PUT /api/v1/admin/reports/{id}`).
/// Atomically executes the optional moderation action on the target, updates the report status
/// with optimistic concurrency (`WHERE status = 'open'` for resolution), and writes audit log.
pub async fn resolve_report(
    ctx: AuditContext,
    State(state): State<AppState>,
    Path(report_id): Path<String>,
    Json(payload): Json<ResolveModerationReportRequest>,
) -> Result<StatusCode, AppError> {
    let pool = require_pg(&state)?;
    let report_id = parse_uuid(&report_id, "zgłoszenia")?;

    let status = payload.status.trim().to_ascii_lowercase();
    if !matches!(status.as_str(), "resolved" | "dismissed") {
        return Err(AppError::BadRequest(
            "Status rozpatrzenia zgłoszenia musi wynosić 'resolved' lub 'dismissed'.".to_string(),
        ));
    }

    let note = validate_optional_note(payload.resolution_note, 2000)
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    let action = payload.action;
    if status == "dismissed" && action != ModerationResolutionAction::None {
        return Err(AppError::BadRequest(
            "Odrzucenie zgłoszenia nie może jednocześnie wykonywać akcji karnej.".to_string(),
        ));
    }
    if action != ModerationResolutionAction::None && note.as_deref().is_none_or(|n| n.chars().count() < 3) {
        return Err(AppError::BadRequest(
            "Akcja moderacyjna wymaga podania uzasadnienia (min. 3 znaki).".to_string(),
        ));
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    #[derive(sqlx::FromRow)]
    struct LockedReport {
        status: String,
        target_type: String,
        target_id: Uuid,
        reporter_user_id: Uuid,
    }

    let locked = sqlx::query_as::<_, LockedReport>(
        "SELECT status, target_type, target_id, reporter_user_id
         FROM moderation_reports
         WHERE id = $1
         FOR UPDATE",
    )
    .bind(report_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    if locked.status != "open" {
        return Err(AppError::Conflict(
            "To zgłoszenie zostało już wcześniej rozpatrzone.".to_string(),
        ));
    }

    let mut revoked_user_to_broadcast: Option<Uuid> = None;
    let mut should_invalidate_catalog = false;
    let mut attachment_to_remove: Option<String> = None;
    let mut deleted_msg_broadcast: Option<ChatBroadcast> = None;

    // Validate target/action compatibility and execute target moderation atomically.
    match action {
        ModerationResolutionAction::None => {}
        ModerationResolutionAction::SoftDeleteMessage => {
            if locked.target_type != "chat_message" {
                return Err(AppError::BadRequest(
                    "Usunięcie wiadomości dotyczy tylko zgłoszeń typu chat_message.".to_string(),
                ));
            }

            #[derive(sqlx::FromRow)]
            struct SoftDeletedMsgRow {
                id: Uuid,
                thread_id: Uuid,
                author_user_id: Option<Uuid>,
                is_system: bool,
                created_at: DateTime<Utc>,
                edited_at: Option<DateTime<Utc>>,
                deleted_at: Option<DateTime<Utc>>,
                author_name: Option<String>,
                author_avatar_url: Option<String>,
            }

            let prev_attachment: Option<Option<String>> = sqlx::query_scalar(
                "SELECT attachment_url FROM chat_messages WHERE id = $1 FOR UPDATE",
            )
            .bind(locked.target_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

            let Some(prev_attachment) = prev_attachment else {
                return Err(AppError::Conflict(
                    "Zgłoszona wiadomość już nie istnieje — odrzuć zgłoszenie bez akcji.".to_string(),
                ));
            };
            attachment_to_remove = prev_attachment;

            let msg = sqlx::query_as::<_, SoftDeletedMsgRow>(
                "UPDATE chat_messages cm
                 SET deleted_at = COALESCE(cm.deleted_at, NOW()),
                     body = '[Wiadomość usunięta przez moderatora]',
                     attachment_url = NULL,
                     attachment_name = NULL
                 WHERE cm.id = $1
                 RETURNING
                     cm.id,
                     cm.thread_id,
                     cm.author_user_id,
                     cm.is_system,
                     cm.created_at,
                     cm.edited_at,
                     cm.deleted_at,
                     (SELECT u.display_name FROM users u WHERE u.id = cm.author_user_id) AS author_name,
                     (SELECT u.avatar_url FROM users u WHERE u.id = cm.author_user_id) AS author_avatar_url",
            )
            .bind(locked.target_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

            let recipient_ids: Vec<Uuid> = sqlx::query_scalar(
                "SELECT user_id FROM chat_thread_members WHERE thread_id = $1",
            )
            .bind(msg.thread_id)
            .fetch_all(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

            let dto = ChatMessageDto {
                id: msg.id.to_string(),
                thread_id: msg.thread_id.to_string(),
                author_user_id: msg.author_user_id.map(|u| u.to_string()),
                author_name: if msg.is_system {
                    "System".to_string()
                } else {
                    msg.author_name.unwrap_or_else(|| "Usunięte konto".to_string())
                },
                author_avatar_url: msg.author_avatar_url,
                body: "Wiadomość została usunięta.".to_string(),
                is_system: msg.is_system,
                created_at: msg.created_at.to_rfc3339(),
                edited_at: msg.edited_at.map(|ts| ts.to_rfc3339()),
                deleted_at: msg.deleted_at.map(|ts| ts.to_rfc3339()),
                attachment_url: None,
                attachment_name: None,
            };

            deleted_msg_broadcast = Some(ChatBroadcast {
                thread_id: msg.thread_id,
                kind: "message_deleted".to_string(),
                message_id: Some(msg.id),
                message: Some(dto),
                recipient_user_ids: Arc::new(recipient_ids),
            });
        }
        ModerationResolutionAction::ArchiveActivity | ModerationResolutionAction::DraftActivity => {
            if locked.target_type != "activity" {
                return Err(AppError::BadRequest(
                    "Zmiana statusu oferty dotyczy tylko zgłoszeń typu activity.".to_string(),
                ));
            }
            let target_status = if action == ModerationResolutionAction::ArchiveActivity {
                "archived"
            } else {
                "draft"
            };
            let owner_user_id: Option<Uuid> = sqlx::query_scalar(
                "UPDATE activities a
                 SET status = $2,
                     moderation_locked_at = NOW(),
                     moderation_lock_reason = $3
                 FROM organizer_profiles o
                 WHERE a.id = $1 AND o.id = a.organizer_id
                 RETURNING o.user_id",
            )
            .bind(locked.target_id)
            .bind(target_status)
            .bind(&note)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

            let Some(owner_uid) = owner_user_id else {
                return Err(AppError::Conflict(
                    "Zgłoszona oferta już nie istnieje — odrzuć zgłoszenie bez akcji.".to_string(),
                ));
            };
            should_invalidate_catalog = true;
            enqueue_notification(
                &mut tx,
                owner_uid,
                "activity.moderated",
                json!({
                    "activity_id": locked.target_id,
                    "new_status": target_status,
                    "reason": note,
                }),
            )
            .await?;
        }
        ModerationResolutionAction::SuspendUser => {
            let target_user_id: Option<Uuid> = match locked.target_type.as_str() {
                "user" => Some(locked.target_id),
                "chat_message" => sqlx::query_scalar(
                    "SELECT author_user_id FROM chat_messages WHERE id = $1",
                )
                .bind(locked.target_id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(|err| AppError::Internal(err.into()))?
                .flatten(),
                "activity" => sqlx::query_scalar(
                    "SELECT o.user_id
                     FROM activities a
                     INNER JOIN organizer_profiles o ON o.id = a.organizer_id
                     WHERE a.id = $1",
                )
                .bind(locked.target_id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(|err| AppError::Internal(err.into()))?,
                _ => None,
            };

            let Some(uid) = target_user_id else {
                return Err(AppError::Conflict(
                    "Nie znaleziono konta użytkownika powiązanego ze zgłoszeniem.".to_string(),
                ));
            };

            if uid == ctx.actor_id {
                return Err(AppError::Conflict(
                    "Nie możesz zablokować własnego konta administratora.".to_string(),
                ));
            }

            // Do not allow suspending another admin directly from the report queue (requires step-up).
            let target_is_admin: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'admin')",
            )
            .bind(uid)
            .fetch_one(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

            if target_is_admin {
                ensure_not_last_active_admin(&mut tx, uid).await?;
                return Err(AppError::Conflict(
                    "Blokada konta administratora wymaga potwierdzenia hasłem w widoku Użytkownicy."
                        .to_string(),
                ));
            }

            let updated = sqlx::query("UPDATE users SET is_active = FALSE WHERE id = $1")
                .bind(uid)
                .execute(&mut *tx)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;

            if updated.rows_affected() == 0 {
                return Err(AppError::Conflict(
                    "Konto użytkownika już nie istnieje.".to_string(),
                ));
            }

            sqlx::query(
                "UPDATE user_sessions SET revoked_at = NOW()
                 WHERE user_id = $1 AND revoked_at IS NULL",
            )
            .bind(uid)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

            revoked_user_to_broadcast = Some(uid);
            should_invalidate_catalog = true;
            enqueue_notification(
                &mut tx,
                uid,
                "account.suspended",
                json!({ "reason": note, "report_id": report_id }),
            )
            .await?;
        }
    }

    let updated = sqlx::query(
        "UPDATE moderation_reports
         SET status = $2,
             resolution_note = $3,
             resolution_action = $4,
             resolved_by = $5,
             resolved_at = NOW()
         WHERE id = $1 AND status = 'open'",
    )
    .bind(report_id)
    .bind(&status)
    .bind(&note)
    .bind(action.as_str())
    .bind(ctx.actor_id)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if updated.rows_affected() == 0 {
        return Err(AppError::Conflict(
            "To zgłoszenie zostało już rozpatrzone równolegle.".to_string(),
        ));
    }

    enqueue_notification(
        &mut tx,
        locked.reporter_user_id,
        "report.resolved",
        json!({
            "report_id": report_id,
            "status": status,
        }),
    )
    .await?;

    record_audit(
        &mut tx,
        &ctx,
        "admin.report.resolve",
        "report",
        Some(report_id),
        note.as_deref(),
        Some(json!({ "status": locked.status, "target_type": locked.target_type, "target_id": locked.target_id })),
        Some(json!({ "status": status, "action": action.as_str() })),
    )
    .await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if let Some(old_url) = attachment_to_remove.as_deref()
        && let Some(filename) = extract_chat_upload_filename(old_url)
    {
        remove_uploaded_file(filename).await;
    }
    if let Some(broadcast) = deleted_msg_broadcast {
        let _ = state.chat_events.send(broadcast);
    }
    if let Some(uid) = revoked_user_to_broadcast {
        let _ = state.session_revocations.send(uid);
    }
    if should_invalidate_catalog {
        invalidate_catalog_cache(&state).await;
    }

    Ok(StatusCode::NO_CONTENT)
}
