//! Admin user management: paginated search, detail view (no child/participant PII),
//! audited suspension/reactivation, session revocation, and step-up role management.

use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use chrono::{DateTime, Utc};
use kursingo_shared::{
    admin::{
        AdminPageResponse, AdminRevokeSessionsRequest, AdminSetUserActiveRequest,
        AdminSetUserRolesRequest, AdminUserDetailResponse, AdminUserRow, AdminUserSessionDto,
        clamp_page_params,
    },
    auth::AccountRole,
};
use serde::Deserialize;
use serde_json::json;
use sqlx::{Postgres, QueryBuilder};
use uuid::Uuid;

use crate::{
    auth::extractors::{AdminUser, parse_role_strings},
    error::AppError,
    routes::{
        admin::common::{
            AuditContext, enqueue_notification, ensure_not_last_active_admin, escape_like_pattern,
            fetch_recent_audit_for_target, invalidate_catalog_cache, parse_uuid, record_audit,
            require_pg, validate_reason, verify_admin_step_up_password,
        },
        organizer::{MAX_SLUG_ATTEMPTS, base_slug, slug_candidate},
    },
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct UsersListQuery {
    pub q: Option<String>,
    pub role: Option<String>,
    pub active: Option<String>,
    pub page: Option<u32>,
    pub page_size: Option<u32>,
}

#[derive(sqlx::FromRow)]
struct UserDbRow {
    id: Uuid,
    email: String,
    display_name: String,
    is_active: bool,
    created_at: DateTime<Utc>,
    roles: Vec<String>,
    active_sessions_count: i64,
    reports_against_count: i64,
}

fn push_user_filters(qb: &mut QueryBuilder<Postgres>, query: &UsersListQuery) {
    let mut has_where = false;
    let mut push_cond = |qb: &mut QueryBuilder<Postgres>| {
        if has_where {
            qb.push(" AND ");
        } else {
            qb.push(" WHERE ");
            has_where = true;
        }
    };

    if let Some(q) = query.q.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = format!("%{}%", escape_like_pattern(q));
        push_cond(qb);
        qb.push("(u.email ILIKE ");
        qb.push_bind(pattern.clone());
        qb.push(" ESCAPE '\\' OR u.display_name ILIKE ");
        qb.push_bind(pattern);
        qb.push(" ESCAPE '\\')");
    }

    if let Some(role) = query
        .role
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("all"))
        && let Some(parsed) = AccountRole::parse(role)
    {
        push_cond(qb);
        qb.push("EXISTS (SELECT 1 FROM user_roles urf WHERE urf.user_id = u.id AND urf.role = ");
        qb.push_bind(parsed.as_str().to_string());
        qb.push(")");
    }

    if let Some(active) = query
        .active
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("all"))
    {
        match active.to_ascii_lowercase().as_str() {
            "true" | "active" => {
                push_cond(qb);
                qb.push("u.is_active = TRUE");
            }
            "false" | "suspended" => {
                push_cond(qb);
                qb.push("u.is_active = FALSE");
            }
            _ => {}
        }
    }
}

/// `GET /api/v1/admin/users`
pub async fn list_users(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
    Query(query): Query<UsersListQuery>,
) -> Result<Json<AdminPageResponse<AdminUserRow>>, AppError> {
    let pool = require_pg(&state)?;
    let (page, page_size) = clamp_page_params(query.page, query.page_size);
    let offset = i64::from(page - 1) * i64::from(page_size);

    let mut count_qb = QueryBuilder::<Postgres>::new("SELECT COUNT(*)::BIGINT FROM users u");
    push_user_filters(&mut count_qb, &query);
    let total: i64 = count_qb
        .build_query_scalar()
        .fetch_one(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let mut list_qb = QueryBuilder::<Postgres>::new(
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
            ) AS roles,
            (SELECT COUNT(*)::BIGINT FROM user_sessions s
             WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > NOW()) AS active_sessions_count,
            (SELECT COUNT(*)::BIGINT FROM moderation_reports mr
             WHERE mr.target_type = 'user' AND mr.target_id = u.id) AS reports_against_count
         FROM users u",
    );
    push_user_filters(&mut list_qb, &query);
    list_qb.push(" ORDER BY u.created_at DESC LIMIT ");
    list_qb.push_bind(i64::from(page_size));
    list_qb.push(" OFFSET ");
    list_qb.push_bind(offset);

    let rows = list_qb
        .build_query_as::<UserDbRow>()
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        let roles = parse_role_strings(row.roles)?;
        items.push(AdminUserRow {
            id: row.id.to_string(),
            email: row.email,
            display_name: row.display_name,
            is_active: row.is_active,
            roles,
            active_sessions_count: row.active_sessions_count,
            reports_against_count: row.reports_against_count,
            created_at: row.created_at.to_rfc3339(),
        });
    }

    Ok(Json(AdminPageResponse {
        items,
        total,
        page,
        page_size,
    }))
}

/// `GET /api/v1/admin/users/{id}` — detailed account view without exposing child/participant PII.
pub async fn get_user_detail(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
    Path(target_id): Path<String>,
) -> Result<Json<AdminUserDetailResponse>, AppError> {
    let pool = require_pg(&state)?;
    let target_id = parse_uuid(&target_id, "użytkownika")?;

    #[derive(sqlx::FromRow)]
    struct DetailRow {
        id: Uuid,
        email: String,
        display_name: String,
        preferred_locale: String,
        is_active: bool,
        created_at: DateTime<Utc>,
        roles: Vec<String>,
        organizer_id: Option<Uuid>,
        organizer_slug: Option<String>,
        bookings_count: i64,
        orders_count: i64,
        reports_filed_count: i64,
        reports_against_count: i64,
    }

    let row = sqlx::query_as::<_, DetailRow>(
        "SELECT
            u.id,
            u.email,
            u.display_name,
            u.preferred_locale,
            u.is_active,
            u.created_at,
            ARRAY(SELECT ur.role FROM user_roles ur WHERE ur.user_id = u.id ORDER BY ur.role ASC) AS roles,
            o.id AS organizer_id,
            o.slug AS organizer_slug,
            (SELECT COUNT(*)::BIGINT FROM bookings b WHERE b.user_id = u.id) AS bookings_count,
            (SELECT COUNT(*)::BIGINT FROM orders ord WHERE ord.user_id = u.id) AS orders_count,
            (SELECT COUNT(*)::BIGINT FROM moderation_reports mr WHERE mr.reporter_user_id = u.id) AS reports_filed_count,
            (SELECT COUNT(*)::BIGINT FROM moderation_reports mr WHERE mr.target_type = 'user' AND mr.target_id = u.id) AS reports_against_count
         FROM users u
         LEFT JOIN organizer_profiles o ON o.user_id = u.id
         WHERE u.id = $1",
    )
    .bind(target_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    #[derive(sqlx::FromRow)]
    struct SessionRow {
        id: Uuid,
        user_agent: Option<String>,
        created_at: DateTime<Utc>,
        expires_at: DateTime<Utc>,
    }

    let sessions = sqlx::query_as::<_, SessionRow>(
        "SELECT id, user_agent, created_at, expires_at
         FROM user_sessions
         WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
         ORDER BY created_at DESC
         LIMIT 50",
    )
    .bind(target_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let active_sessions: Vec<AdminUserSessionDto> = sessions
        .into_iter()
        .map(|s| AdminUserSessionDto {
            id: s.id.to_string(),
            user_agent: s.user_agent,
            created_at: s.created_at.to_rfc3339(),
            expires_at: s.expires_at.to_rfc3339(),
        })
        .collect();

    let roles = parse_role_strings(row.roles)?;
    let recent_audit = fetch_recent_audit_for_target(pool, "user", target_id, 15).await?;

    Ok(Json(AdminUserDetailResponse {
        user: AdminUserRow {
            id: row.id.to_string(),
            email: row.email,
            display_name: row.display_name,
            is_active: row.is_active,
            roles,
            active_sessions_count: active_sessions.len() as i64,
            reports_against_count: row.reports_against_count,
            created_at: row.created_at.to_rfc3339(),
        },
        preferred_locale: row.preferred_locale,
        organizer_id: row.organizer_id.map(|u| u.to_string()),
        organizer_slug: row.organizer_slug,
        active_sessions,
        bookings_count: row.bookings_count,
        orders_count: row.orders_count,
        reports_filed_count: row.reports_filed_count,
        recent_audit,
    }))
}

/// `PUT /api/v1/admin/users/{id}/active` — suspend or reactivate a user account with audit trail.
/// Suspending another admin requires step-up password confirmation and blocks locking out the last admin.
pub async fn set_user_active(
    ctx: AuditContext,
    State(state): State<AppState>,
    Path(target_id): Path<String>,
    Json(payload): Json<AdminSetUserActiveRequest>,
) -> Result<StatusCode, AppError> {
    let pool = require_pg(&state)?;
    let target_id = parse_uuid(&target_id, "użytkownika")?;
    let reason = validate_reason(&payload.reason)?;

    if target_id == ctx.actor_id && !payload.value {
        return Err(AppError::Conflict(
            "Nie możesz zablokować własnego konta administratora.".to_string(),
        ));
    }

    // Check if target holds admin role before entering transaction so step-up password can be verified safely.
    let target_is_admin: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'admin')",
    )
    .bind(target_id)
    .fetch_one(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let mut step_up_verified = false;
    if target_is_admin && !payload.value {
        let pwd = payload.current_password.as_deref().unwrap_or("");
        verify_admin_step_up_password(pool, &state, ctx.actor_id, pwd).await?;
        step_up_verified = true;
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if !payload.value {
        // Re-check admin role under the admin-roles advisory lock to prevent concurrent role-grant TOCTOU.
        sqlx::query("SELECT pg_advisory_xact_lock(hashtext('kursingo_admin_roles'))")
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        let target_is_admin_locked: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'admin')",
        )
        .bind(target_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        if target_is_admin_locked {
            if !step_up_verified {
                return Err(AppError::Conflict(
                    "Uprawnienia użytkownika zmieniły się równolegle — blokada konta administratora wymaga potwierdzenia hasłem."
                        .to_string(),
                ));
            }
            ensure_not_last_active_admin(&mut tx, target_id).await?;
        }
    }

    let prev_active: Option<bool> =
        sqlx::query_scalar("SELECT is_active FROM users WHERE id = $1 FOR UPDATE")
            .bind(target_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    let Some(prev_active) = prev_active else {
        return Err(AppError::NotFound);
    };

    sqlx::query("UPDATE users SET is_active = $2 WHERE id = $1")
        .bind(target_id)
        .bind(payload.value)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let mut revoked_sessions_count: u64 = 0;
    if !payload.value {
        let revoked = sqlx::query(
            "UPDATE user_sessions SET revoked_at = NOW()
             WHERE user_id = $1 AND revoked_at IS NULL",
        )
        .bind(target_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
        revoked_sessions_count = revoked.rows_affected();
    }

    let action = if payload.value {
        "admin.user.activate"
    } else {
        "admin.user.suspend"
    };

    record_audit(
        &mut tx,
        &ctx,
        action,
        "user",
        Some(target_id),
        Some(&reason),
        Some(json!({ "is_active": prev_active })),
        Some(json!({ "is_active": payload.value, "revoked_sessions": revoked_sessions_count })),
    )
    .await?;

    enqueue_notification(
        &mut tx,
        target_id,
        if payload.value {
            "account.reactivated"
        } else {
            "account.suspended"
        },
        json!({ "reason": reason }),
    )
    .await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if !payload.value {
        let _ = state.session_revocations.send(target_id);
    }
    invalidate_catalog_cache(&state).await;

    Ok(StatusCode::NO_CONTENT)
}

/// `PUT /api/v1/admin/users/{id}/roles` — update account roles with step-up password confirmation
/// and concurrency-safe last-admin protection.
pub async fn set_user_roles(
    ctx: AuditContext,
    State(state): State<AppState>,
    Path(target_id): Path<String>,
    Json(payload): Json<AdminSetUserRolesRequest>,
) -> Result<StatusCode, AppError> {
    let pool = require_pg(&state)?;
    let target_id = parse_uuid(&target_id, "użytkownika")?;
    let reason = validate_reason(&payload.reason)?;

    // Deduplicate and sort requested roles.
    let mut next_roles: Vec<AccountRole> = payload.roles;
    next_roles.sort_by_key(|r| r.as_str());
    next_roles.dedup();
    if next_roles.is_empty() {
        return Err(AppError::BadRequest(
            "Konto musi posiadać co najmniej jedną rolę.".to_string(),
        ));
    }

    let next_has_admin = next_roles.contains(&AccountRole::Admin);
    if target_id == ctx.actor_id && !next_has_admin {
        return Err(AppError::Conflict(
            "Nie możesz odebrać sobie uprawnień administratora.".to_string(),
        ));
    }

    // Step-up password verification required for all role modifications.
    verify_admin_step_up_password(pool, &state, ctx.actor_id, &payload.current_password).await?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    // Acquire advisory lock on admin roles to prevent concurrent lockout.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('kursingo_admin_roles'))")
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    #[derive(sqlx::FromRow)]
    struct TargetUserRow {
        display_name: String,
        is_active: bool,
    }

    let target_user = sqlx::query_as::<_, TargetUserRow>(
        "SELECT display_name, is_active FROM users WHERE id = $1 FOR UPDATE",
    )
    .bind(target_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    if !target_user.is_active && next_has_admin {
        return Err(AppError::Conflict(
            "Nie można nadać roli administratora zablokowanemu kontu.".to_string(),
        ));
    }

    let prev_role_strings: Vec<String> = sqlx::query_scalar(
        "SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role ASC",
    )
    .bind(target_id)
    .fetch_all(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;
    let prev_roles = parse_role_strings(prev_role_strings)?;
    let prev_has_admin = prev_roles.contains(&AccountRole::Admin);
    let prev_has_organizer = prev_roles.contains(&AccountRole::Organizer);
    let next_has_organizer = next_roles.contains(&AccountRole::Organizer);

    if prev_has_admin && !next_has_admin {
        ensure_not_last_active_admin(&mut tx, target_id).await?;
    }

    let next_role_strings: Vec<&str> = next_roles.iter().map(|r| r.as_str()).collect();
    sqlx::query("DELETE FROM user_roles WHERE user_id = $1 AND NOT (role = ANY($2))")
        .bind(target_id)
        .bind(&next_role_strings)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    for role in &next_roles {
        sqlx::query(
            "INSERT INTO user_roles (user_id, role)
             VALUES ($1, $2)
             ON CONFLICT (user_id, role) DO NOTHING",
        )
        .bind(target_id)
        .bind(role.as_str())
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    // Track explicit admin revocation of organizer privileges so /api/v1/auth/mode cannot silently self-restore.
    if prev_has_organizer && !next_has_organizer {
        sqlx::query("UPDATE users SET organizer_access_revoked_at = NOW() WHERE id = $1")
            .bind(target_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    } else if next_has_organizer {
        sqlx::query("UPDATE users SET organizer_access_revoked_at = NULL WHERE id = $1")
            .bind(target_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    }

    // If `organizer` was granted, ensure an organizer profile exists.
    if next_roles.contains(&AccountRole::Organizer) {
        let has_profile: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM organizer_profiles WHERE user_id = $1)",
        )
        .bind(target_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        if !has_profile {
            let base = base_slug(&target_user.display_name);
            let mut created = false;
            for attempt in 0..MAX_SLUG_ATTEMPTS {
                let candidate = slug_candidate(&base, attempt);
                let inserted = sqlx::query(
                    "INSERT INTO organizer_profiles
                        (user_id, slug, display_name, city, country_code, default_currency, verified_at, verification_status)
                     VALUES ($1, $2, $3, NULL, 'PL', 'PLN', NULL, 'pending')
                     ON CONFLICT DO NOTHING",
                )
                .bind(target_id)
                .bind(&candidate)
                .bind(&target_user.display_name)
                .execute(&mut *tx)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;
                if inserted.rows_affected() > 0 {
                    created = true;
                    break;
                }
            }
            if !created {
                return Err(AppError::Internal(anyhow::anyhow!(
                    "failed to allocate organizer slug during admin role grant"
                )));
            }
        }
    }

    // Revoke existing sessions if admin privileges were granted or revoked so TTL / privilege changes take effect immediately.
    let admin_changed = prev_has_admin != next_has_admin;
    if admin_changed && target_id != ctx.actor_id {
        sqlx::query(
            "UPDATE user_sessions SET revoked_at = NOW()
             WHERE user_id = $1 AND revoked_at IS NULL",
        )
        .bind(target_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    record_audit(
        &mut tx,
        &ctx,
        "admin.user.roles.update",
        "user",
        Some(target_id),
        Some(&reason),
        Some(json!({ "roles": prev_roles })),
        Some(json!({ "roles": next_roles })),
    )
    .await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if admin_changed && target_id != ctx.actor_id {
        let _ = state.session_revocations.send(target_id);
    }

    Ok(StatusCode::NO_CONTENT)
}

/// `POST /api/v1/admin/users/{id}/sessions/revoke` — forcefully sign out all active sessions for a user
/// (requires step-up password confirmation).
pub async fn revoke_user_sessions(
    ctx: AuditContext,
    State(state): State<AppState>,
    Path(target_id): Path<String>,
    Json(payload): Json<AdminRevokeSessionsRequest>,
) -> Result<StatusCode, AppError> {
    let pool = require_pg(&state)?;
    let target_id = parse_uuid(&target_id, "użytkownika")?;
    let reason = validate_reason(&payload.reason)?;
    verify_admin_step_up_password(pool, &state, ctx.actor_id, &payload.current_password).await?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM users WHERE id = $1)")
        .bind(target_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if !exists {
        return Err(AppError::NotFound);
    }

    let revoked = sqlx::query(
        "UPDATE user_sessions SET revoked_at = NOW()
         WHERE user_id = $1 AND revoked_at IS NULL",
    )
    .bind(target_id)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    record_audit(
        &mut tx,
        &ctx,
        "admin.user.sessions.revoke",
        "user",
        Some(target_id),
        Some(&reason),
        None,
        Some(json!({ "revoked_sessions": revoked.rows_affected() })),
    )
    .await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let _ = state.session_revocations.send(target_id);

    Ok(StatusCode::NO_CONTENT)
}
