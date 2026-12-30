//! Authentication API handlers (`/api/v1/auth/*`).

use std::net::SocketAddr;

use axum::{
    Json,
    extract::{ConnectInfo, Extension, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use chrono::{Datelike, Duration, NaiveDate, Utc};
use kursingo_shared::auth::{
    AccountMode, AccountRole, AuthUserResponse, LoginRequest, RegisterRequest,
    SessionStatusResponse, SwitchModeRequest, normalize_and_validate_display_name,
    normalize_and_validate_email, normalize_and_validate_first_name,
    normalize_and_validate_last_name, normalize_and_validate_locale,
    normalize_and_validate_optional_city, normalize_and_validate_optional_organization_name,
    normalize_and_validate_optional_phone, parse_and_validate_birth_date, validate_password,
    validate_password_max_len,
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
    rate_limit::extract_client_ip_with_cidrs,
    routes::organizer::{MAX_SLUG_ATTEMPTS, base_slug, slug_candidate},
    state::AppState,
};

const MAX_USER_AGENT_LEN: usize = 256;
const MAX_SESSIONS_PER_USER: i64 = 10;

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
    city: Option<&str>,
    phone: Option<&str>,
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
        let inserted_id: Option<Uuid> = sqlx::query_scalar(
            "INSERT INTO organizer_profiles
                (user_id, slug, display_name, city, phone, country_code, default_currency, verified_at)
             VALUES ($1, $2, $3, $4, $5, 'PL', 'PLN', NULL)
             ON CONFLICT DO NOTHING
             RETURNING id",
        )
        .bind(user_id)
        .bind(&candidate)
        .bind(display_name)
        .bind(city)
        .bind(phone)
        .fetch_optional(&mut *conn)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        if let Some(org_id) = inserted_id {
            crate::routes::org_team::ensure_owner_membership(&mut *conn, org_id, user_id).await?;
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
    first_name: Option<String>,
    last_name: Option<String>,
    date_of_birth: Option<NaiveDate>,
    phone: Option<String>,
    city: Option<String>,
    marketing_consent: bool,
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

    if payload.accepted_terms != Some(true) {
        return Err(AppError::BadRequest(
            "Akceptacja regulaminu i polityki prywatności jest wymagana.".to_string(),
        ));
    }

    let has_structured_name = payload
        .first_name
        .as_deref()
        .is_some_and(|v| !v.trim().is_empty())
        || payload
            .last_name
            .as_deref()
            .is_some_and(|v| !v.trim().is_empty());

    let (first_name, last_name, display_name) = if has_structured_name {
        let first = normalize_and_validate_first_name(payload.first_name.as_deref().unwrap_or(""))
            .map_err(|msg| AppError::BadRequest(msg.to_string()))?;
        let last = normalize_and_validate_last_name(payload.last_name.as_deref().unwrap_or(""))
            .map_err(|msg| AppError::BadRequest(msg.to_string()))?;
        let combined = if payload.display_name.trim().is_empty() {
            let joined = format!("{first} {last}");
            if joined.chars().count() > 80 {
                joined.chars().take(80).collect::<String>()
            } else {
                joined
            }
        } else {
            normalize_and_validate_display_name(&payload.display_name)
                .map_err(|msg| AppError::BadRequest(msg.to_string()))?
        };
        (Some(first), Some(last), combined)
    } else {
        let display = normalize_and_validate_display_name(&payload.display_name)
            .map_err(|msg| AppError::BadRequest(msg.to_string()))?;
        (None, None, display)
    };

    let now = Utc::now();
    let today_ymd = (now.year(), now.month(), now.day());
    let raw_dob = payload
        .date_of_birth
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .ok_or_else(|| {
            AppError::BadRequest("Podaj datę urodzenia w formacie RRRR-MM-DD.".to_string())
        })?;
    let (y, m, d) = parse_and_validate_birth_date(raw_dob, today_ymd)
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;
    let naive = NaiveDate::from_ymd_opt(y, m, d)
        .ok_or_else(|| AppError::BadRequest("Podaj poprawną datę urodzenia.".to_string()))?;
    let formatted = format!("{y:04}-{m:02}-{d:02}");
    let (date_of_birth, date_of_birth_str, birth_year) =
        (Some(naive), Some(formatted), i16::try_from(y).ok());

    let phone = normalize_and_validate_optional_phone(payload.phone.as_deref())
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;
    let city = normalize_and_validate_optional_city(payload.city.as_deref())
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;
    let organization_name =
        normalize_and_validate_optional_organization_name(payload.organization_name.as_deref())
            .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    let preferred_locale = match payload.preferred_locale.as_deref() {
        Some(raw) if !raw.trim().is_empty() => {
            normalize_and_validate_locale(raw).map_err(|msg| AppError::BadRequest(msg.to_string()))?
        }
        _ => state.config.default_locale.clone(),
    };

    let wants_organizer = matches!(payload.account_mode, Some(AccountMode::Organizer));

    let (
        organizer_bio,
        organizer_website_url,
        organizer_contact_email,
        organizer_instagram_url,
        organizer_facebook_url,
    ) = if wants_organizer {
        let bio = payload
            .organizer_bio
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());
        if bio
            .as_ref()
            .is_some_and(|b| b.chars().count() > kursingo_shared::organizer::MAX_BIO_CHARS)
        {
            return Err(AppError::BadRequest(
                "Opis działalności może mieć maksymalnie 5 000 znaków.".to_string(),
            ));
        }

        let contact_email = match payload
            .organizer_contact_email
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
        {
            Some(raw) => {
                if raw.chars().count() > 160 {
                    return Err(AppError::BadRequest(
                        "Podaj poprawny adres e-mail kontaktowy.".to_string(),
                    ));
                }
                Some(normalize_and_validate_email(&raw).map_err(|_| {
                    AppError::BadRequest("Podaj poprawny adres e-mail kontaktowy.".to_string())
                })?)
            }
            None => None,
        };

        let website_url = crate::routes::organizer::validate_http_url(
            payload.organizer_website_url,
            "strony internetowej",
            None,
        )?;
        let instagram_url = crate::routes::organizer::validate_http_url(
            payload.organizer_instagram_url,
            "Instagram",
            Some(&["instagram.com", "instagr.am"]),
        )?;
        let facebook_url = crate::routes::organizer::validate_http_url(
            payload.organizer_facebook_url,
            "Facebook",
            Some(&["facebook.com", "fb.com", "fb.me"]),
        )?;

        (bio, website_url, contact_email, instagram_url, facebook_url)
    } else {
        (None, None, None, None, None)
    };

    let terms_accepted_at = if payload.accepted_terms == Some(true) {
        Some(now)
    } else {
        None
    };
    let marketing_consent_at = if payload.marketing_consent {
        Some(now)
    } else {
        None
    };

    let password_hash = hash_password(payload.password).await?;
    let (raw_token, token_hash) = generate_session_token()?;
    let expires_at = now + Duration::seconds(SESSION_TTL_SECONDS);
    let user_agent = extract_user_agent(headers);

    let mut roles = vec![AccountRole::Customer];
    if wants_organizer {
        roles.push(AccountRole::Organizer);
    }

    let user = if let Some(pool) = state.db.as_ref() {
        let mut tx = pool
            .begin()
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        let insert_result = sqlx::query_scalar::<_, Uuid>(
            "INSERT INTO users (
                email,
                password_hash,
                display_name,
                first_name,
                last_name,
                date_of_birth,
                phone,
                city,
                terms_accepted_at,
                marketing_consent_at,
                preferred_locale
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             RETURNING id",
        )
        .bind(&email)
        .bind(&password_hash)
        .bind(&display_name)
        .bind(&first_name)
        .bind(&last_name)
        .bind(date_of_birth)
        .bind(&phone)
        .bind(&city)
        .bind(terms_accepted_at)
        .bind(marketing_consent_at)
        .bind(&preferred_locale)
        .fetch_one(&mut *tx)
        .await;

        let user_id = match insert_result {
            Ok(id) => id,
            Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23505") => {
                return Err(AppError::Conflict(
                    "Nie udało się utworzyć konta dla podanego adresu e-mail. Jeśli masz już konto, zaloguj się."
                        .to_string(),
                ));
            }
            Err(err) => return Err(AppError::Internal(err.into())),
        };

        for role in &roles {
            sqlx::query("INSERT INTO user_roles (user_id, role) VALUES ($1, $2)")
                .bind(user_id)
                .bind(role.as_str())
                .execute(&mut *tx)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;
        }

        if wants_organizer {
            let org_name = organization_name.as_deref().unwrap_or(&display_name);
            ensure_organizer_profile(&mut tx, user_id, org_name, city.as_deref(), phone.as_deref())
                .await?;
            let account_type = if organization_name.is_some() {
                "organization"
            } else {
                "individual"
            };
            sqlx::query(
                "UPDATE organizer_profiles
                 SET account_type = $2,
                     bio = COALESCE($3, bio),
                     website_url = COALESCE($4, website_url),
                     contact_email = COALESCE($5, contact_email),
                     instagram_url = COALESCE($6, instagram_url),
                     facebook_url = COALESCE($7, facebook_url),
                     updated_at = NOW()
                 WHERE user_id = $1",
            )
            .bind(user_id)
            .bind(account_type)
            .bind(&organizer_bio)
            .bind(&organizer_website_url)
            .bind(&organizer_contact_email)
            .bind(&organizer_instagram_url)
            .bind(&organizer_facebook_url)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
        }

        // Claim any pending organization invitations matching this email address.
        let claimed = sqlx::query(
            "UPDATE organizer_members
             SET user_id = $1, status = 'active'
             WHERE LOWER(email) = $2 AND user_id IS NULL AND status = 'invited'",
        )
        .bind(user_id)
        .bind(&email)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        if claimed.rows_affected() > 0 && !roles.contains(&AccountRole::Organizer) {
            sqlx::query(
                "INSERT INTO user_roles (user_id, role) VALUES ($1, 'organizer')
                 ON CONFLICT (user_id, role) DO NOTHING",
            )
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
            roles.push(AccountRole::Organizer);
        }

        // Create a default self-participant profile for convenient booking later.
        let participant_first_name = first_name.as_deref().unwrap_or(&display_name);
        sqlx::query(
            "INSERT INTO participants (owner_user_id, first_name, last_name, birth_year, is_self)
             VALUES ($1, $2, $3, $4, TRUE)",
        )
        .bind(user_id)
        .bind(participant_first_name)
        .bind(&last_name)
        .bind(birth_year)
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
            first_name,
            last_name,
            date_of_birth: date_of_birth_str,
            phone,
            city,
            marketing_consent: payload.marketing_consent,
            preferred_locale,
            roles,
            avatar_url: None,
        }
    } else if let Some(dev_store) = state.dev_store.as_ref() {
        let user = dev_store.register_user_with_profile(
            email,
            password_hash,
            display_name,
            first_name,
            last_name,
            date_of_birth_str,
            phone,
            city,
            payload.marketing_consent,
            preferred_locale,
            roles,
        )?;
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
    connect_info: Option<SocketAddr>,
    payload: LoginRequest,
) -> Result<(AuthUserResponse, HeaderValue), AppError> {
    let invalid_credentials =
        || AppError::Unauthorized("Nieprawidłowy adres e-mail lub hasło.".to_string());

    let email = normalize_and_validate_email(&payload.email).map_err(|_| invalid_credentials())?;
    if validate_password_max_len(&payload.password).is_err() {
        return Err(invalid_credentials());
    }

    let client_ip = extract_client_ip_with_cidrs(
        headers,
        connect_info,
        state.config.trusted_proxy_hops,
        &state.config.trusted_proxy_cidrs,
    );
    let login_key = format!("login:{email}:{client_ip}");
    if let Err(retry_after_secs) = state
        .account_auth_limiter
        .check_without_recording(&login_key, std::time::Instant::now())
    {
        return Err(AppError::TooManyRequests {
            message: format!(
                "Zbyt wiele nieudanych prób logowania. Spróbuj ponownie za {retry_after_secs} s."
            ),
            retry_after_secs,
        });
    }

    let (raw_token, token_hash) = generate_session_token()?;
    let user_agent = extract_user_agent(headers);

    let (response_body, ttl_seconds) = if let Some(pool) = state.db.as_ref() {
        let user = sqlx::query_as::<_, LoginUserRow>(
            "SELECT
                u.id,
                u.email,
                u.password_hash,
                u.display_name,
                u.first_name,
                u.last_name,
                u.date_of_birth,
                u.phone,
                u.city,
                (u.marketing_consent_at IS NOT NULL) AS marketing_consent,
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

        let Some(user) = user else {
            let _ = state
                .account_auth_limiter
                .check(&login_key, std::time::Instant::now());
            verify_dummy_password(payload.password).await;
            return Err(invalid_credentials());
        };

        if !user.is_active {
            let _ = state
                .account_auth_limiter
                .check(&login_key, std::time::Instant::now());
            verify_dummy_password(payload.password).await;
            return Err(invalid_credentials());
        }

        let valid = verify_password(payload.password, user.password_hash).await?;
        if !valid {
            let _ = state
                .account_auth_limiter
                .check(&login_key, std::time::Instant::now());
            return Err(invalid_credentials());
        }
        state.account_auth_limiter.reset(&login_key);

        let roles = parse_role_strings(user.roles)?;
        let ttl = if roles.contains(&AccountRole::Admin) {
            ADMIN_SESSION_TTL_SECONDS
        } else {
            SESSION_TTL_SECONDS
        };
        let expires_at = Utc::now() + Duration::seconds(ttl);

        let mut tx = pool
            .begin()
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        sqlx::query(
            "INSERT INTO user_sessions (user_id, token_hash, user_agent, expires_at)
             VALUES ($1, $2, $3, $4)",
        )
        .bind(user.id)
        .bind(token_hash.as_slice())
        .bind(user_agent)
        .bind(expires_at)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        // Cap concurrent active sessions per account by evicting the oldest ones.
        sqlx::query(
            "DELETE FROM user_sessions
             WHERE id IN (
                 SELECT id FROM user_sessions
                 WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
                 ORDER BY created_at DESC, id DESC
                 OFFSET $2
             )",
        )
        .bind(user.id)
        .bind(MAX_SESSIONS_PER_USER)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        tx.commit()
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        (
            AuthUserResponse {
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
            ttl,
        )
    } else if let Some(dev_store) = state.dev_store.as_ref() {
        let Some((user, password_hash)) = dev_store.find_user_for_login(&email)? else {
            let _ = state
                .account_auth_limiter
                .check(&login_key, std::time::Instant::now());
            verify_dummy_password(payload.password).await;
            return Err(invalid_credentials());
        };

        let valid = verify_password(payload.password, password_hash).await?;
        if !valid {
            let _ = state
                .account_auth_limiter
                .check(&login_key, std::time::Instant::now());
            return Err(invalid_credentials());
        }
        state.account_auth_limiter.reset(&login_key);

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
    connect_info: Option<Extension<ConnectInfo<SocketAddr>>>,
    Json(payload): Json<LoginRequest>,
) -> Result<Response, AppError> {
    let peer = connect_info.map(|Extension(ConnectInfo(addr))| addr);
    let (user, cookie) = perform_login(&state, &headers, peer, payload).await?;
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

        if payload.mode == AccountMode::Organizer {
            let revoked_at: Option<chrono::DateTime<Utc>> = sqlx::query_scalar(
                "SELECT organizer_access_revoked_at FROM users WHERE id = $1 FOR UPDATE",
            )
            .bind(user_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?
            .flatten();

            if revoked_at.is_some() {
                return Err(AppError::Forbidden(
                    "Uprawnienia organizatora zostały cofnięte przez administratora.".to_string(),
                ));
            }

            let verification_status: Option<String> = sqlx::query_scalar(
                "SELECT verification_status FROM organizer_profiles WHERE user_id = $1",
            )
            .bind(user_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

            if verification_status
                .as_deref()
                .is_some_and(|status| matches!(status, "suspended" | "rejected"))
            {
                return Err(AppError::Forbidden(
                    "Profil organizatora został zawieszony lub odrzucony przez administratora."
                        .to_string(),
                ));
            }
        }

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
            ensure_organizer_profile(
                &mut tx,
                user_id,
                &user.display_name,
                user.city.as_deref(),
                user.phone.as_deref(),
            )
            .await?;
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
