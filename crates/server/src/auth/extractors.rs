//! Server-side Axum extractors and role authorization helpers.

use std::str::FromStr;

use axum::extract::FromRequestParts;
use http::request::Parts;
use kurs_shared::auth::{AccountRole, AuthUserResponse};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    auth::session::{extract_session_token, hash_session_token},
    db::models::UserRole,
    error::AppError,
    state::AppState,
};

/// Authenticated account extracted strictly from the server-verified session cookie.
#[derive(Debug, Clone)]
pub struct AuthenticatedUser(pub AuthUserResponse);

/// Resolves the authenticated user from request headers if a valid session cookie is present.
pub async fn resolve_optional_user(
    headers: &http::HeaderMap,
    state: &AppState,
) -> Result<Option<AuthUserResponse>, AppError> {
    let Some(raw_token) = extract_session_token(headers) else {
        return Ok(None);
    };

    let token_hash = hash_session_token(&raw_token);
    if let Some(pool) = state.db.as_ref() {
        load_user_by_session_hash(pool, &token_hash).await
    } else if let Some(dev_store) = state.dev_store.as_ref() {
        dev_store.get_user_by_session_hash(&token_hash)
    } else {
        Err(AppError::ServiceUnavailable(
            "Baza danych nie jest obecnie skonfigurowana.".to_string(),
        ))
    }
}

impl FromRequestParts<AppState> for AuthenticatedUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let raw_token = extract_session_token(&parts.headers)
            .ok_or_else(|| AppError::Unauthorized("Wymagane logowanie.".to_string()))?;

        let token_hash = hash_session_token(&raw_token);
        let user = if let Some(pool) = state.db.as_ref() {
            load_user_by_session_hash(pool, &token_hash).await?
        } else if let Some(dev_store) = state.dev_store.as_ref() {
            dev_store.get_user_by_session_hash(&token_hash)?
        } else {
            return Err(AppError::ServiceUnavailable(
                "Baza danych nie jest obecnie skonfigurowana.".to_string(),
            ));
        }
        .ok_or_else(|| {
            AppError::Unauthorized("Sesja wygasła lub jest nieprawidłowa.".to_string())
        })?;

        Ok(Self(user))
    }
}

/// Checks whether the authenticated user holds the required role.
#[allow(dead_code)] // Used by protected organizer/admin endpoints starting in Phase 6–7.
pub fn require_role(user: &AuthUserResponse, required: AccountRole) -> Result<(), AppError> {
    if user.roles.contains(&required) {
        Ok(())
    } else {
        Err(AppError::Forbidden(
            "Brak uprawnień do wykonania tej operacji.".to_string(),
        ))
    }
}

#[derive(sqlx::FromRow)]
struct SessionUserRow {
    id: Uuid,
    email: String,
    display_name: String,
    preferred_locale: String,
    avatar_url: Option<String>,
}

async fn load_user_by_session_hash(
    pool: &PgPool,
    token_hash: &[u8; 32],
) -> Result<Option<AuthUserResponse>, AppError> {
    let user_row = sqlx::query_as::<_, SessionUserRow>(
        "SELECT u.id, u.email, u.display_name, u.preferred_locale, u.avatar_url
         FROM user_sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1
           AND s.revoked_at IS NULL
           AND s.expires_at > NOW()
           AND u.is_active = TRUE",
    )
    .bind(token_hash.as_slice())
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let Some(user) = user_row else {
        return Ok(None);
    };

    let roles = fetch_user_roles(pool, user.id).await?;

    Ok(Some(AuthUserResponse {
        id: user.id.to_string(),
        email: user.email,
        display_name: user.display_name,
        preferred_locale: user.preferred_locale,
        roles,
        avatar_url: user.avatar_url,
    }))
}

pub async fn fetch_user_roles(pool: &PgPool, user_id: Uuid) -> Result<Vec<AccountRole>, AppError> {
    let role_strings: Vec<String> =
        sqlx::query_scalar("SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role ASC")
            .bind(user_id)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    let mut roles = Vec::with_capacity(role_strings.len());
    for raw in role_strings {
        let mapped = match UserRole::from_str(&raw) {
            Ok(UserRole::Customer) => AccountRole::Customer,
            Ok(UserRole::Organizer) => AccountRole::Organizer,
            Ok(UserRole::Admin) => AccountRole::Admin,
            Err(err) => return Err(AppError::Internal(err.into())),
        };
        roles.push(mapped);
    }

    Ok(roles)
}
