//! Shared helpers for admin endpoints: DB checks, SQL LIKE escaping, transactional audit
//! logging, outbox notifications, step-up password confirmation, and last-admin protection.

use std::{net::SocketAddr, time::Instant};

use axum::extract::{ConnectInfo, FromRequestParts};
use chrono::{DateTime, Utc};
use http::{header, request::Parts};
use kursingo_shared::{
    admin::{AdminAuditLogRow, validate_admin_reason},
    auth::validate_password_max_len,
};
use serde_json::Value;
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    auth::{extractors::AdminUser, password::verify_password},
    error::AppError,
    rate_limit::extract_client_ip_with_cidrs,
    state::AppState,
};

const MAX_UA_LEN: usize = 256;
const MAX_IP_LEN: usize = 64;

pub fn require_pg(state: &AppState) -> Result<&PgPool, AppError> {
    state.db.as_ref().ok_or_else(|| {
        AppError::ServiceUnavailable("Panel administratora wymaga bazy PostgreSQL.".to_string())
    })
}

pub fn parse_uuid(raw: &str, label: &str) -> Result<Uuid, AppError> {
    Uuid::parse_str(raw.trim())
        .map_err(|_| AppError::BadRequest(format!("Nieprawidłowy identyfikator {label}.")))
}

pub fn validate_reason(raw: &str) -> Result<String, AppError> {
    validate_admin_reason(raw).map_err(|msg| AppError::BadRequest(msg.to_string()))
}

/// Escapes `%`, `_`, and `\` so user search queries can be safely used with `ILIKE ... ESCAPE '\'`.
pub fn escape_like_pattern(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 4);
    for ch in raw.trim().chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '%' => out.push_str("\\%"),
            '_' => out.push_str("\\_"),
            other => out.push(other),
        }
    }
    out
}

/// Metadata captured for each administrative audit record.
#[derive(Debug, Clone)]
pub struct AuditContext {
    pub actor_id: Uuid,
    pub actor_email: String,
    pub ip_address: Option<String>,
    pub user_agent: Option<String>,
}

impl FromRequestParts<AppState> for AuditContext {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let AdminUser(admin) = AdminUser::from_request_parts(parts, state).await?;
        let actor_id = parse_uuid(&admin.id, "administratora")?;
        let connect_info = parts
            .extensions
            .get::<ConnectInfo<SocketAddr>>()
            .map(|ci| ci.0);
        let ip = extract_client_ip_with_cidrs(
            &parts.headers,
            connect_info,
            state.config.trusted_proxy_hops,
            &state.config.trusted_proxy_cidrs,
        );
        let ip_address = if ip.is_empty() {
            None
        } else {
            Some(ip.chars().take(MAX_IP_LEN).collect())
        };
        let user_agent = parts
            .headers
            .get(header::USER_AGENT)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().chars().take(MAX_UA_LEN).collect::<String>())
            .filter(|s| !s.is_empty());

        Ok(Self {
            actor_id,
            actor_email: admin.email,
            ip_address,
            user_agent,
        })
    }
}

/// Records an immutable audit entry inside an active database transaction.
#[allow(clippy::too_many_arguments)]
pub async fn record_audit(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    ctx: &AuditContext,
    action: &str,
    target_type: &str,
    target_id: Option<Uuid>,
    reason: Option<&str>,
    before_state: Option<Value>,
    after_state: Option<Value>,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO admin_audit_log (
            actor_user_id,
            actor_email,
            action,
            target_type,
            target_id,
            reason,
            before_state,
            after_state,
            ip_address,
            user_agent
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
    )
    .bind(ctx.actor_id)
    .bind(&ctx.actor_email)
    .bind(action)
    .bind(target_type)
    .bind(target_id)
    .bind(reason)
    .bind(before_state)
    .bind(after_state)
    .bind(&ctx.ip_address)
    .bind(&ctx.user_agent)
    .execute(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(())
}

/// Enqueues a transactional notification for later delivery (email / in-app worker).
pub async fn enqueue_notification(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: Uuid,
    kind: &str,
    payload: Value,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO notifications_outbox (user_id, kind, payload)
         VALUES ($1, $2, $3)",
    )
    .bind(user_id)
    .bind(kind)
    .bind(payload)
    .execute(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(())
}

/// Verifies the acting admin's password for high-privilege step-up actions (role edits,
/// suspending another administrator). Protected against brute-force via `account_auth_limiter`.
pub async fn verify_admin_step_up_password(
    pool: &PgPool,
    state: &AppState,
    admin_id: Uuid,
    raw_password: &str,
) -> Result<(), AppError> {
    let key = format!("admin-stepup:{admin_id}");
    if let Err(retry_after_secs) = state
        .account_auth_limiter
        .check_without_recording(&key, Instant::now())
    {
        return Err(AppError::TooManyRequests {
            message: format!(
                "Zbyt wiele nieudanych prób potwierdzenia hasła. Spróbuj za {retry_after_secs} s."
            ),
            retry_after_secs,
        });
    }

    if raw_password.is_empty() {
        let _ = state.account_auth_limiter.check(&key, Instant::now());
        return Err(AppError::BadRequest(
            "Wymagane jest podanie aktualnego hasła administratora.".to_string(),
        ));
    }
    if validate_password_max_len(raw_password).is_err() {
        let _ = state.account_auth_limiter.check(&key, Instant::now());
        return Err(AppError::Unauthorized(
            "Nieprawidłowe hasło administratora.".to_string(),
        ));
    }

    let password_hash: Option<String> = sqlx::query_scalar(
        "SELECT password_hash FROM users WHERE id = $1 AND is_active = TRUE",
    )
    .bind(admin_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let Some(encoded_hash) = password_hash else {
        return Err(AppError::Unauthorized(
            "Sesja administratora wygasła lub konto jest nieaktywne.".to_string(),
        ));
    };

    let valid = verify_password(raw_password.to_string(), encoded_hash).await?;
    if !valid {
        let _ = state.account_auth_limiter.check(&key, Instant::now());
        return Err(AppError::Unauthorized(
            "Nieprawidłowe hasło administratora.".to_string(),
        ));
    }

    state.account_auth_limiter.reset(&key);
    Ok(())
}

/// Acquires a transaction-scoped advisory lock and ensures `target_user_id` is NOT the last
/// active administrator before suspending them or removing their `admin` role.
pub async fn ensure_not_last_active_admin(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    target_user_id: Uuid,
) -> Result<(), AppError> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('kursingo_admin_roles'))")
        .execute(&mut **tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let other_active_admins: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT
         FROM user_roles ur
         INNER JOIN users u ON u.id = ur.user_id
         WHERE ur.role = 'admin'
           AND u.is_active = TRUE
           AND u.id <> $1",
    )
    .bind(target_user_id)
    .fetch_one(&mut **tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if other_active_admins == 0 {
        return Err(AppError::Conflict(
            "Nie można odebrać uprawnień ani zablokować ostatniego aktywnego administratora."
                .to_string(),
        ));
    }

    Ok(())
}

/// Centralized catalog/cities cache invalidation called after any admin mutation affecting
/// public catalog visibility, categories, activities, or accounts.
pub async fn invalidate_catalog_cache(state: &AppState) {
    *state.cities_cache.write().await = None;
}

#[derive(sqlx::FromRow)]
pub struct AuditDbRow {
    pub id: Uuid,
    pub actor_user_id: Option<Uuid>,
    pub actor_email: String,
    pub action: String,
    pub target_type: String,
    pub target_id: Option<Uuid>,
    pub reason: Option<String>,
    pub before_state: Option<Value>,
    pub after_state: Option<Value>,
    pub ip_address: Option<String>,
    pub created_at: DateTime<Utc>,
}

impl AuditDbRow {
    pub fn into_dto(self) -> AdminAuditLogRow {
        AdminAuditLogRow {
            id: self.id.to_string(),
            actor_user_id: self.actor_user_id.map(|u| u.to_string()),
            actor_email: self.actor_email,
            action: self.action,
            target_type: self.target_type,
            target_id: self.target_id.map(|u| u.to_string()),
            reason: self.reason,
            before_state: self.before_state,
            after_state: self.after_state,
            ip_address: self.ip_address,
            created_at: self.created_at.to_rfc3339(),
        }
    }
}

/// Fetches recent audit rows for a specific entity (`target_type`, `target_id`).
pub async fn fetch_recent_audit_for_target(
    pool: &PgPool,
    target_type: &str,
    target_id: Uuid,
    limit: i64,
) -> Result<Vec<AdminAuditLogRow>, AppError> {
    let rows = sqlx::query_as::<_, AuditDbRow>(
        "SELECT
            id, actor_user_id, actor_email, action, target_type, target_id,
            reason, before_state, after_state, ip_address, created_at
         FROM admin_audit_log
         WHERE target_type = $1 AND target_id = $2
         ORDER BY created_at DESC
         LIMIT $3",
    )
    .bind(target_type)
    .bind(target_id)
    .bind(limit)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(rows.into_iter().map(AuditDbRow::into_dto).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_sql_like_wildcards() {
        assert_eq!(escape_like_pattern("  anna_50%\\test  "), "anna\\_50\\%\\\\test");
        assert_eq!(escape_like_pattern("Kraków"), "Kraków");
    }
}
