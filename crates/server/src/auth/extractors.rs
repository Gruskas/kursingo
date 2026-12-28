//! Server-side Axum extractors and role authorization helpers.

use axum::{
    body::Body,
    extract::{FromRequestParts, Request, State},
    middleware::Next,
    response::{IntoResponse, Response},
};
use chrono::{DateTime, Duration, Utc};
use http::request::Parts;
use kursingo_shared::auth::{AccountRole, AuthUserResponse};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    auth::session::{ADMIN_SESSION_TTL_SECONDS, extract_session_token, hash_session_token},
    error::AppError,
    state::AppState,
};

/// Slack added to `ADMIN_SESSION_TTL_SECONDS` when checking `expires_at - created_at` for
/// privileged sessions (tolerates minor DB/app clock drift while still rejecting 14-day sessions).
const ADMIN_SESSION_TTL_SLACK_SECONDS: i64 = 60;

struct ResolvedSession {
    user: AuthUserResponse,
    created_at: DateTime<Utc>,
    expires_at: DateTime<Utc>,
}

fn ensure_admin_session_valid(session: &ResolvedSession) -> Result<(), AppError> {
    let max_age = Duration::seconds(ADMIN_SESSION_TTL_SECONDS);
    let max_lifetime = Duration::seconds(ADMIN_SESSION_TTL_SECONDS + ADMIN_SESSION_TTL_SLACK_SECONDS);
    let age = Utc::now() - session.created_at;
    let lifetime = session.expires_at - session.created_at;
    if age > max_age || lifetime > max_lifetime {
        return Err(AppError::Unauthorized(
            "Sesja administratora wymaga ponownego logowania.".to_string(),
        ));
    }
    Ok(())
}

/// Authenticated account extracted strictly from the server-verified session cookie.
#[derive(Debug, Clone)]
pub struct AuthenticatedUser(pub AuthUserResponse);

/// Privileged administrator account verified server-side from session cookie + `admin` role
/// + strict 12-hour privileged session TTL enforcement.
#[derive(Debug, Clone)]
pub struct AdminUser(pub AuthUserResponse);

impl FromRequestParts<AppState> for AdminUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let session = resolve_optional_session(&parts.headers, state)
            .await?
            .ok_or_else(|| {
                if extract_session_token(&parts.headers).is_none() {
                    AppError::Unauthorized("Wymagane logowanie.".to_string())
                } else {
                    AppError::Unauthorized("Sesja wygasła lub jest nieprawidłowa.".to_string())
                }
            })?;
        require_role(&session.user, AccountRole::Admin)?;
        ensure_admin_session_valid(&session)?;
        Ok(Self(session.user))
    }
}

/// Route-group middleware enforcing valid authenticated session + `AccountRole::Admin` + 12h TTL.
/// Mounted on the entire `/api/v1/admin/*` router so no admin route can accidentally omit auth.
pub async fn require_admin_middleware(
    State(state): State<AppState>,
    request: Request<Body>,
    next: Next,
) -> Response {
    match resolve_optional_session(request.headers(), &state).await {
        Ok(Some(session)) => {
            if let Err(err) = require_role(&session.user, AccountRole::Admin) {
                return err.into_response();
            }
            if let Err(err) = ensure_admin_session_valid(&session) {
                return err.into_response();
            }
            next.run(request).await
        }
        Ok(None) => AppError::Unauthorized("Wymagane logowanie.".to_string()).into_response(),
        Err(err) => err.into_response(),
    }
}

async fn resolve_optional_session(
    headers: &http::HeaderMap,
    state: &AppState,
) -> Result<Option<ResolvedSession>, AppError> {
    let Some(raw_token) = extract_session_token(headers) else {
        return Ok(None);
    };

    let token_hash = hash_session_token(&raw_token);
    if let Some(pool) = state.db.as_ref() {
        load_session_by_hash(pool, &token_hash).await
    } else if let Some(dev_store) = state.dev_store.as_ref() {
        Ok(dev_store
            .get_session_auth_by_hash(&token_hash)?
            .map(|(user, created_at, expires_at)| ResolvedSession {
                user,
                created_at,
                expires_at,
            }))
    } else {
        Err(AppError::ServiceUnavailable(
            "Baza danych nie jest obecnie skonfigurowana.".to_string(),
        ))
    }
}

/// Resolves the authenticated user from request headers if a valid session cookie is present.
pub async fn resolve_optional_user(
    headers: &http::HeaderMap,
    state: &AppState,
) -> Result<Option<AuthUserResponse>, AppError> {
    Ok(resolve_optional_session(headers, state)
        .await?
        .map(|session| session.user))
}

impl FromRequestParts<AppState> for AuthenticatedUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        if extract_session_token(&parts.headers).is_none() {
            return Err(AppError::Unauthorized("Wymagane logowanie.".to_string()));
        }
        let session = resolve_optional_session(&parts.headers, state)
            .await?
            .ok_or_else(|| {
                AppError::Unauthorized("Sesja wygasła lub jest nieprawidłowa.".to_string())
            })?;

        Ok(Self(session.user))
    }
}

/// Checks whether the authenticated user holds the required role.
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
    first_name: Option<String>,
    last_name: Option<String>,
    date_of_birth: Option<chrono::NaiveDate>,
    phone: Option<String>,
    city: Option<String>,
    marketing_consent: bool,
    preferred_locale: String,
    avatar_url: Option<String>,
    roles: Vec<String>,
    session_created_at: DateTime<Utc>,
    session_expires_at: DateTime<Utc>,
}

pub fn parse_role_strings(role_strings: Vec<String>) -> Result<Vec<AccountRole>, AppError> {
    let mut roles = Vec::with_capacity(role_strings.len());
    for raw in role_strings {
        let mapped = AccountRole::parse(&raw)
            .ok_or_else(|| AppError::Internal(anyhow::anyhow!("invalid user role in DB: {raw}")))?;
        roles.push(mapped);
    }
    Ok(roles)
}

async fn load_session_by_hash(
    pool: &PgPool,
    token_hash: &[u8; 32],
) -> Result<Option<ResolvedSession>, AppError> {
    let user_row = sqlx::query_as::<_, SessionUserRow>(
        "SELECT
            u.id,
            u.email,
            u.display_name,
            u.first_name,
            u.last_name,
            u.date_of_birth,
            u.phone,
            u.city,
            (u.marketing_consent_at IS NOT NULL) AS marketing_consent,
            u.preferred_locale,
            u.avatar_url,
            ARRAY(
                SELECT ur.role
                FROM user_roles ur
                WHERE ur.user_id = u.id
                ORDER BY ur.role ASC
            ) AS roles,
            s.created_at AS session_created_at,
            s.expires_at AS session_expires_at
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

    let roles = parse_role_strings(user.roles)?;

    Ok(Some(ResolvedSession {
        user: AuthUserResponse {
            id: user.id.to_string(),
            email: user.email,
            display_name: user.display_name,
            first_name: user.first_name,
            last_name: user.last_name,
            date_of_birth: user.date_of_birth.map(|d| d.format("%Y-%m-%d").to_string()),
            phone: user.phone,
            city: user.city,
            marketing_consent: user.marketing_consent,
            preferred_locale: user.preferred_locale,
            roles,
            avatar_url: user.avatar_url,
        },
        created_at: user.session_created_at,
        expires_at: user.session_expires_at,
    }))
}

pub async fn fetch_user_roles(pool: &PgPool, user_id: Uuid) -> Result<Vec<AccountRole>, AppError> {
    let role_strings: Vec<String> =
        sqlx::query_scalar("SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role ASC")
            .bind(user_id)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    parse_role_strings(role_strings)
}
