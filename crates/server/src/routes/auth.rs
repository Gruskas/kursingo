//! Authentication API handlers (`/api/v1/auth/*`).

use axum::{
    Json,
    extract::State,
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use chrono::{Duration, Utc};
use kursingo_shared::auth::{
    AccountMode, AccountRole, AuthUserResponse, LoginRequest, RegisterRequest,
    SessionStatusResponse, SwitchModeRequest, normalize_and_validate_display_name,
    normalize_and_validate_email, validate_password,
};
use uuid::Uuid;

use crate::{
    auth::{
        extractors::{AuthenticatedUser, fetch_user_roles, parse_role_strings, resolve_optional_user},
        password::{hash_password, verify_dummy_password, verify_password},
        session::{
            ADMIN_SESSION_TTL_SECONDS, SESSION_TTL_SECONDS, build_clear_cookie,
            build_session_cookie, extract_session_token, generate_session_token,
            hash_session_token,
        },
    },
    config::AppEnv,
    error::AppError,
    routes::organizer::{MAX_SLUG_ATTEMPTS, base_slug, slug_candidate},
    state::AppState,
};

const MAX_USER_AGENT_LEN: usize = 256;

fn use_secure_cookies(state: &AppState) -> bool {
    !matches!(state.config.env, AppEnv::Dev)
}

fn require_db(state: &AppState) -> Result<&sqlx::PgPool, AppError> {
    state.db.as_ref().ok_or_else(|| {
        AppError::ServiceUnavailable("Baza danych nie jest obecnie skonfigurowana.".to_string())
    })
}

fn extract_user_agent(headers: &HeaderMap) -> Option<String> {
    headers
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.chars().take(MAX_USER_AGENT_LEN).collect())
}

/// Ensures the organizer profile exists for a user switching into organizer mode,
/// allocating a unique public slug if it has not been created yet.
async fn ensure_organizer_profile(
    conn: &mut sqlx::PgConnection,
    user_id: Uuid,
    display_name: &str,
) -> Result<(), AppError> {
    let exists = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM organizer_profiles WHERE user_id = $1)",
    )
    .bind(user_id)
    .fetch_one(&mut *conn)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if exists {
        return Ok(());
    }

    let base = base_slug(display_name);
    for attempt in 0..MAX_SLUG_ATTEMPTS {
        let candidate = slug_candidate(&base, attempt);
        let inserted = sqlx::query(
            "INSERT INTO organizer_profiles
                (user_id, slug, display_name, city, country_code, default_currency, verified_at)
             VALUES ($1, $2, $3, NULL, 'PL', 'PLN', NULL)
             ON CONFLICT DO NOTHING",
        )
        .bind(user_id)
        .bind(&candidate)
        .bind(display_name)
        .execute(&mut *conn)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        if inserted.rows_affected() > 0 {
            return Ok(());
        }

        // Check whether a concurrent request already created the profile for this user.
        let now_exists = sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM organizer_profiles WHERE user_id = $1)",
        )
        .bind(user_id)
        .fetch_one(&mut *conn)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        if now_exists {
            return Ok(());
        }
    }

    Err(AppError::Internal(anyhow::anyhow!(
        "could not allocate a unique organizer slug"
    )))
}

#[derive(sqlx::FromRow)]
struct LoginUserRow {
    id: Uuid,
    email: String,
    password_hash: String,
    display_name: String,
    preferred_locale: String,
    is_active: bool,
    avatar_url: Option<String>,
    roles: Vec<String>,
}

async fn perform_register(
    state: &AppState,
    headers: &HeaderMap,
    payload: RegisterRequest,
) -> Result<(AuthUserResponse, HeaderValue), AppError> {
    let email = normalize_and_validate_email(&payload.email)
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;
    validate_password(&payload.password).map_err(|msg| AppError::BadRequest(msg.to_string()))?;
    let display_name = normalize_and_validate_display_name(&payload.display_name)
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    let password_hash = hash_password(payload.password).await?;
    let (raw_token, token_hash) = generate_session_token()?;
    let expires_at = Utc::now() + Duration::seconds(SESSION_TTL_SECONDS);
    let user_agent = extract_user_agent(headers);
    let role = AccountRole::Customer;
    let preferred_locale = state.config.default_locale.clone();

    let user = if let Some(pool) = state.db.as_ref() {
        let mut tx = pool
            .begin()
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        let insert_result = sqlx::query_scalar::<_, Uuid>(
            "INSERT INTO users (email, password_hash, display_name, preferred_locale)
             VALUES ($1, $2, $3, $4)
             RETURNING id",
        )
        .bind(&email)
        .bind(&password_hash)
        .bind(&display_name)
        .bind(&preferred_locale)
        .fetch_one(&mut *tx)
        .await;

        let user_id = match insert_result {
            Ok(id) => id,
            Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23505") => {
                return Err(AppError::Conflict(
                    "Konto z tym adresem e-mail już istnieje.".to_string(),
                ));
            }
            Err(err) => return Err(AppError::Internal(err.into())),
        };

        sqlx::query("INSERT INTO user_roles (user_id, role) VALUES ($1, $2)")
            .bind(user_id)
            .bind(role.as_str())
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        // Create a default self-participant profile for convenient booking later.
        sqlx::query(
            "INSERT INTO participants (owner_user_id, first_name, is_self)
             VALUES ($1, $2, TRUE)",
        )
        .bind(user_id)
        .bind(&display_name)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        sqlx::query(
            "INSERT INTO user_sessions (user_id, token_hash, user_agent, expires_at)
             VALUES ($1, $2, $3, $4)",
        )
        .bind(user_id)
        .bind(token_hash.as_slice())
        .bind(user_agent)
        .bind(expires_at)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        tx.commit()
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        AuthUserResponse {
            id: user_id.to_string(),
            email,
            display_name,
            preferred_locale,
            roles: vec![role],
            avatar_url: None,
        }
    } else if let Some(dev_store) = state.dev_store.as_ref() {
        let user =
            dev_store.register_user(email, password_hash, display_name, preferred_locale, role)?;
        let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
        dev_store.create_session(user_id, token_hash, user_agent, expires_at)?;
        user
    } else {
        return Err(require_db(state).unwrap_err());
    };

    let cookie = build_session_cookie(&raw_token, use_secure_cookies(state), SESSION_TTL_SECONDS)?;
    Ok((user, cookie))
}

async fn perform_login(
    state: &AppState,
    headers: &HeaderMap,
    payload: LoginRequest,
) -> Result<(AuthUserResponse, HeaderValue), AppError> {
    let email = normalize_and_validate_email(&payload.email)
        .map_err(|_| AppError::Unauthorized("Nieprawidłowy adres e-mail lub hasło.".to_string()))?;

    let invalid_credentials =
        || AppError::Unauthorized("Nieprawidłowy adres e-mail lub hasło.".to_string());

    let (raw_token, token_hash) = generate_session_token()?;
    let user_agent = extract_user_agent(headers);

    let (response_body, ttl_seconds) = if let Some(pool) = state.db.as_ref() {
        let user = sqlx::query_as::<_, LoginUserRow>(
            "SELECT
                u.id,
                u.email,
                u.password_hash,
                u.display_name,
                u.preferred_locale,
                u.is_active,
                u.avatar_url,
                ARRAY(
                    SELECT ur.role
                    FROM user_roles ur
                    WHERE ur.user_id = u.id
                    ORDER BY ur.role ASC
                ) AS roles
             FROM users u
             WHERE LOWER(u.email) = $1",
        )
        .bind(&email)
        .fetch_optional(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        let email_key = format!("login:{email}");
        if let Err(retry_after_secs) = state
            .account_auth_limiter
            .check_without_recording(&email_key, std::time::Instant::now())
        {
            return Err(AppError::TooManyRequests {
                message: format!(
                    "Zbyt wiele nieudanych prób logowania. Spróbuj ponownie za {retry_after_secs} s."
                ),
                retry_after_secs,
            });
        }

        let Some(user) = user else {
            let _ = state
                .account_auth_limiter
                .check(&email_key, std::time::Instant::now());
            verify_dummy_password(payload.password).await;
            return Err(invalid_credentials());
        };

        if !user.is_active {
            let _ = state
                .account_auth_limiter
                .check(&email_key, std::time::Instant::now());
            verify_dummy_password(payload.password).await;
            return Err(invalid_credentials());
        }

        let valid = verify_password(payload.password, user.password_hash).await?;
        if !valid {
            let _ = state
                .account_auth_limiter
                .check(&email_key, std::time::Instant::now());
            return Err(invalid_credentials());
        }
        state.account_auth_limiter.reset(&email_key);

        let roles = parse_role_strings(user.roles)?;
        let ttl = if roles.contains(&AccountRole::Admin) {
            ADMIN_SESSION_TTL_SECONDS
        } else {
            SESSION_TTL_SECONDS
        };
        let expires_at = Utc::now() + Duration::seconds(ttl);

        sqlx::query(
            "INSERT INTO user_sessions (user_id, token_hash, user_agent, expires_at)
             VALUES ($1, $2, $3, $4)",
        )
        .bind(user.id)
        .bind(token_hash.as_slice())
        .bind(user_agent)
        .bind(expires_at)
        .execute(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        (
            AuthUserResponse {
                id: user.id.to_string(),
                email: user.email,
                display_name: user.display_name,
                preferred_locale: user.preferred_locale,
                roles,
                avatar_url: user.avatar_url,
            },
            ttl,
        )
    } else if let Some(dev_store) = state.dev_store.as_ref() {
        let Some((user, password_hash)) = dev_store.find_user_for_login(&email)? else {
            verify_dummy_password(payload.password).await;
            return Err(invalid_credentials());
        };

        let valid = verify_password(payload.password, password_hash).await?;
        if !valid {
            return Err(invalid_credentials());
        }

        let ttl = if user.roles.contains(&AccountRole::Admin) {
            ADMIN_SESSION_TTL_SECONDS
        } else {
            SESSION_TTL_SECONDS
        };
        let expires_at = Utc::now() + Duration::seconds(ttl);
        let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
        dev_store.create_session(user_id, token_hash, user_agent, expires_at)?;
        (user, ttl)
    } else {
        return Err(require_db(state).unwrap_err());
    };

    let cookie = build_session_cookie(&raw_token, use_secure_cookies(state), ttl_seconds)?;
    Ok((response_body, cookie))
}

async fn perform_logout(state: &AppState, headers: &HeaderMap) -> Result<HeaderValue, AppError> {
    if let Some(raw_token) = extract_session_token(headers) {
        let token_hash = hash_session_token(&raw_token);
        if let Some(pool) = state.db.as_ref() {
            let revoked_user_id: Option<Uuid> = sqlx::query_scalar(
                "UPDATE user_sessions SET revoked_at = NOW()
                 WHERE token_hash = $1 AND revoked_at IS NULL
                 RETURNING user_id",
            )
            .bind(token_hash.as_slice())
            .fetch_optional(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

            if let Some(uid) = revoked_user_id {
                let _ = state.session_revocations.send(uid);
            }
        } else if let Some(dev_store) = state.dev_store.as_ref() {
            dev_store.revoke_session_hash(&token_hash)?;
        }
    }

    build_clear_cookie(use_secure_cookies(state))
}

/// `POST /api/v1/auth/register`
pub async fn register(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<RegisterRequest>,
) -> Result<Response, AppError> {
    let (user, cookie) = perform_register(&state, &headers, payload).await?;
    Ok((
        StatusCode::CREATED,
        [(header::SET_COOKIE, cookie)],
        Json(user),
    )
        .into_response())
}

/// `POST /api/v1/auth/login`
pub async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<LoginRequest>,
) -> Result<Response, AppError> {
    let (user, cookie) = perform_login(&state, &headers, payload).await?;
    Ok((StatusCode::OK, [(header::SET_COOKIE, cookie)], Json(user)).into_response())
}

/// `POST /api/v1/auth/logout`
pub async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    let clear = perform_logout(&state, &headers).await?;
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, clear)]).into_response())
}

/// `GET /api/v1/auth/session` — non-failing session probe (`200` with `user: null` for guests).
pub async fn session_status(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<SessionStatusResponse>, AppError> {
    let user = resolve_optional_user(&headers, &state).await?;
    Ok(Json(SessionStatusResponse { user }))
}

/// `POST /api/v1/auth/mode` — switches between client and organizer perspective,
/// granting the requested role and creating an organizer profile on first use.
pub async fn switch_mode(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Json(payload): Json<SwitchModeRequest>,
) -> Result<Json<AuthUserResponse>, AppError> {
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let target_role = payload.mode.as_account_role();

    let updated_user = if let Some(pool) = state.db.as_ref() {
        let mut tx = pool
            .begin()
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        sqlx::query(
            "INSERT INTO user_roles (user_id, role)
             VALUES ($1, $2)
             ON CONFLICT (user_id, role) DO NOTHING",
        )
        .bind(user_id)
        .bind(target_role.as_str())
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        if payload.mode == AccountMode::Organizer {
            ensure_organizer_profile(&mut tx, user_id, &user.display_name).await?;
        }

        tx.commit()
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        let roles = fetch_user_roles(pool, user_id).await?;
        AuthUserResponse { roles, ..user }
    } else if let Some(dev_store) = state.dev_store.as_ref() {
        dev_store.grant_role(user_id, target_role)?
    } else {
        return Err(require_db(&state).unwrap_err());
    };

    Ok(Json(updated_user))
}
