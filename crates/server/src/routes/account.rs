//! Account API (`/api/v1/participants`): self and child profiles used for bookings.

use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use chrono::{Datelike, Duration, NaiveDate, Utc};
use kursingo_shared::{
    auth::{
        AccountRole, AuthUserResponse, ChangePasswordRequest, DeleteAccountRequest,
        UpdateAccountProfileRequest, normalize_and_validate_display_name,
        normalize_and_validate_first_name, normalize_and_validate_last_name,
        normalize_and_validate_locale, normalize_and_validate_optional_city,
        normalize_and_validate_optional_phone, parse_and_validate_birth_date, validate_password,
        validate_password_max_len,
    },
    participants::{ParticipantDto, ParticipantInput, ParticipantListResponse},
};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    auth::{
        extractors::AuthenticatedUser,
        password::{hash_password, verify_password},
        session::{
            ADMIN_SESSION_TTL_SECONDS, SESSION_TTL_SECONDS, build_clear_cookie,
            build_session_cookie, generate_session_token,
        },
    },
    config::AppEnv,
    error::AppError,
    routes::{
        avatar::{previous_avatar_filename, remove_uploaded_file},
        bookings::settle_order_refund_if_all_paid_cancelled,
        chat::remove_user_chat_uploads,
        engagement::promote_next_waitlist_entry,
    },
    state::AppState,
};

const MAX_PARTICIPANTS_PER_USER: i64 = 20;
const MAX_USER_AGENT_LEN: usize = 256;

fn require_pg(state: &AppState) -> Result<&PgPool, AppError> {
    if let Some(pool) = state.db.as_ref() {
        Ok(pool)
    } else if state.dev_store.is_some() {
        Err(AppError::ServiceUnavailable(
            "Zarządzanie uczestnikami wymaga bazy PostgreSQL — tryb pamięci nie obsługuje tej operacji."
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

fn current_year() -> i16 {
    i16::try_from(Utc::now().year()).unwrap_or(i16::MAX)
}

#[derive(sqlx::FromRow)]
struct ParticipantRow {
    id: Uuid,
    first_name: String,
    last_name: Option<String>,
    birth_year: Option<i16>,
    is_self: bool,
    notes: Option<String>,
}

impl From<ParticipantRow> for ParticipantDto {
    fn from(row: ParticipantRow) -> Self {
        Self {
            id: row.id.to_string(),
            first_name: row.first_name,
            last_name: row.last_name,
            birth_year: row.birth_year,
            is_self: row.is_self,
            notes: row.notes,
        }
    }
}

/// `GET /api/v1/participants`
pub async fn list_participants(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<ParticipantListResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    let rows = sqlx::query_as::<_, ParticipantRow>(
        "SELECT id, first_name, last_name, birth_year, is_self, notes
         FROM participants
         WHERE owner_user_id = $1
         ORDER BY is_self DESC, created_at ASC
         LIMIT 50",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(ParticipantListResponse {
        items: rows.into_iter().map(ParticipantDto::from).collect(),
    }))
}

/// `POST /api/v1/participants`
pub async fn create_participant(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Json(payload): Json<ParticipantInput>,
) -> Result<(StatusCode, Json<ParticipantDto>), AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let normalized = payload
        .normalize(current_year())
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    // Serialize participant creation per account to enforce the quota cleanly under concurrency.
    sqlx::query("SELECT id FROM users WHERE id = $1 FOR UPDATE")
        .bind(user_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
        .ok_or_else(|| AppError::Unauthorized("Sesja wygasła lub jest nieprawidłowa.".to_string()))?;

    let existing_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*)::BIGINT FROM participants WHERE owner_user_id = $1")
            .bind(user_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    if existing_count >= MAX_PARTICIPANTS_PER_USER {
        return Err(AppError::Conflict(format!(
            "Możesz posiadać maksymalnie {MAX_PARTICIPANTS_PER_USER} profili uczestników na jednym koncie."
        )));
    }

    let row = sqlx::query_as::<_, ParticipantRow>(
        "INSERT INTO participants (owner_user_id, first_name, last_name, birth_year, is_self, notes)
         VALUES ($1, $2, $3, $4, FALSE, $5)
         RETURNING id, first_name, last_name, birth_year, is_self, notes",
    )
    .bind(user_id)
    .bind(&normalized.first_name)
    .bind(&normalized.last_name)
    .bind(normalized.birth_year)
    .bind(&normalized.notes)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok((StatusCode::CREATED, Json(ParticipantDto::from(row))))
}

/// `PUT /api/v1/participants/{id}`
pub async fn update_participant(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(participant_id): Path<String>,
    Json(payload): Json<ParticipantInput>,
) -> Result<Json<ParticipantDto>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let participant_id = parse_uuid(&participant_id, "uczestnika")?;
    let normalized = payload
        .normalize(current_year())
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    let row = sqlx::query_as::<_, ParticipantRow>(
        "UPDATE participants
         SET first_name = $3,
             last_name = $4,
             birth_year = $5,
             notes = $6,
             updated_at = NOW()
         WHERE id = $1 AND owner_user_id = $2
         RETURNING id, first_name, last_name, birth_year, is_self, notes",
    )
    .bind(participant_id)
    .bind(user_id)
    .bind(&normalized.first_name)
    .bind(&normalized.last_name)
    .bind(normalized.birth_year)
    .bind(&normalized.notes)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    Ok(Json(ParticipantDto::from(row)))
}

/// `DELETE /api/v1/participants/{id}`
pub async fn delete_participant(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(participant_id): Path<String>,
) -> Result<StatusCode, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let participant_id = parse_uuid(&participant_id, "uczestnika")?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let is_self = sqlx::query_scalar::<_, bool>(
        "SELECT is_self
         FROM participants
         WHERE id = $1 AND owner_user_id = $2
         FOR UPDATE",
    )
    .bind(participant_id)
    .bind(user_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    if is_self {
        return Err(AppError::Conflict(
            "Nie można usunąć profilu właściciela konta.".to_string(),
        ));
    }

    let has_bookings = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS (SELECT 1 FROM bookings WHERE participant_id = $1)",
    )
    .bind(participant_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if has_bookings {
        return Err(AppError::Conflict(
            "Nie można usunąć uczestnika, który ma powiązane rezerwacje.".to_string(),
        ));
    }

    let delete_result =
        sqlx::query("DELETE FROM participants WHERE id = $1 AND owner_user_id = $2")
            .bind(participant_id)
            .bind(user_id)
            .execute(&mut *tx)
            .await;

    match delete_result {
        Ok(result) if result.rows_affected() > 0 => {}
        Ok(_) => return Err(AppError::NotFound),
        Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23503") => {
            return Err(AppError::Conflict(
                "Nie można usunąć uczestnika, który ma powiązane rezerwacje.".to_string(),
            ));
        }
        Err(err) => return Err(AppError::Internal(err.into())),
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(StatusCode::NO_CONTENT)
}

#[derive(sqlx::FromRow)]
struct AccountRow {
    id: Uuid,
    email: String,
    display_name: String,
    first_name: Option<String>,
    last_name: Option<String>,
    date_of_birth: Option<NaiveDate>,
    phone: Option<String>,
    city: Option<String>,
    marketing_consent: bool,
    preferred_locale: String,
    avatar_url: Option<String>,
}

/// `PUT /api/v1/account/profile` — updates the signed-in user's profile details and preferences.
pub async fn update_account_profile(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Json(payload): Json<UpdateAccountProfileRequest>,
) -> Result<Json<AuthUserResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
    let display_name = normalize_and_validate_display_name(&payload.display_name)
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    let first_name_update = match payload.first_name.as_deref() {
        Some(raw) if raw.trim().is_empty() => Some(None),
        Some(raw) => Some(Some(
            normalize_and_validate_first_name(raw)
                .map_err(|msg| AppError::BadRequest(msg.to_string()))?,
        )),
        None => None,
    };
    let last_name_update = match payload.last_name.as_deref() {
        Some(raw) if raw.trim().is_empty() => Some(None),
        Some(raw) => Some(Some(
            normalize_and_validate_last_name(raw)
                .map_err(|msg| AppError::BadRequest(msg.to_string()))?,
        )),
        None => None,
    };

    let now = Utc::now();
    let today_ymd = (now.year(), now.month(), now.day());
    let birth_date_update: Option<Option<NaiveDate>> = match payload.date_of_birth.as_deref() {
        Some(raw) if raw.trim().is_empty() => Some(None),
        Some(raw) => {
            let (y, m, d) = parse_and_validate_birth_date(raw, today_ymd)
                .map_err(|msg| AppError::BadRequest(msg.to_string()))?;
            let naive = NaiveDate::from_ymd_opt(y, m, d)
                .ok_or_else(|| AppError::BadRequest("Podaj poprawną datę urodzenia.".to_string()))?;
            Some(Some(naive))
        }
        None => None,
    };

    let phone_update = match payload.phone.as_deref() {
        Some(raw) => Some(
            normalize_and_validate_optional_phone(Some(raw))
                .map_err(|msg| AppError::BadRequest(msg.to_string()))?,
        ),
        None => None,
    };
    let city_update = match payload.city.as_deref() {
        Some(raw) => Some(
            normalize_and_validate_optional_city(Some(raw))
                .map_err(|msg| AppError::BadRequest(msg.to_string()))?,
        ),
        None => None,
    };
    let preferred_locale = match payload.preferred_locale.as_deref() {
        Some(raw) if !raw.trim().is_empty() => {
            Some(normalize_and_validate_locale(raw).map_err(|msg| AppError::BadRequest(msg.to_string()))?)
        }
        _ => None,
    };

    let update_first = first_name_update.is_some();
    let first_val = first_name_update.flatten();
    let update_last = last_name_update.is_some();
    let last_val = last_name_update.flatten();
    let update_dob = birth_date_update.is_some();
    let dob_val = birth_date_update.flatten();
    let update_phone = phone_update.is_some();
    let phone_val = phone_update.flatten();
    let update_city = city_update.is_some();
    let city_val = city_update.flatten();
    let update_marketing = payload.marketing_consent.is_some();
    let marketing_val = payload.marketing_consent.unwrap_or(false);

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let row = sqlx::query_as::<_, AccountRow>(
        "UPDATE users
         SET display_name = $2,
             preferred_locale = COALESCE($3, preferred_locale),
             first_name = CASE WHEN $4 THEN $5 ELSE first_name END,
             last_name = CASE WHEN $6 THEN $7 ELSE last_name END,
             date_of_birth = CASE WHEN $8 THEN $9 ELSE date_of_birth END,
             phone = CASE WHEN $10 THEN $11 ELSE phone END,
             city = CASE WHEN $12 THEN $13 ELSE city END,
             marketing_consent_at = CASE
                 WHEN NOT $14 THEN marketing_consent_at
                 WHEN $15 THEN COALESCE(marketing_consent_at, NOW())
                 ELSE NULL
             END,
             updated_at = NOW()
         WHERE id = $1
         RETURNING
             id,
             email,
             display_name,
             first_name,
             last_name,
             date_of_birth,
             phone,
             city,
             (marketing_consent_at IS NOT NULL) AS marketing_consent,
             preferred_locale,
             avatar_url",
    )
    .bind(user_id)
    .bind(&display_name)
    .bind(&preferred_locale)
    .bind(update_first)
    .bind(&first_val)
    .bind(update_last)
    .bind(&last_val)
    .bind(update_dob)
    .bind(dob_val)
    .bind(update_phone)
    .bind(&phone_val)
    .bind(update_city)
    .bind(&city_val)
    .bind(update_marketing)
    .bind(marketing_val)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or_else(|| AppError::Unauthorized("Sesja wygasła lub jest nieprawidłowa.".to_string()))?;

    if update_dob || update_first || update_last {
        let birth_year = row.date_of_birth.and_then(|d| i16::try_from(d.year()).ok());
        sqlx::query(
            "UPDATE participants
             SET first_name = CASE WHEN $2 THEN COALESCE($3, first_name) ELSE first_name END,
                 last_name = CASE WHEN $4 THEN $5 ELSE last_name END,
                 birth_year = CASE WHEN $6 THEN $7 ELSE birth_year END,
                 updated_at = NOW()
             WHERE owner_user_id = $1 AND is_self = TRUE",
        )
        .bind(user_id)
        .bind(update_first)
        .bind(&row.first_name)
        .bind(update_last)
        .bind(&row.last_name)
        .bind(update_dob)
        .bind(birth_year)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(AuthUserResponse {
        id: row.id.to_string(),
        email: row.email,
        display_name: row.display_name,
        first_name: row.first_name,
        last_name: row.last_name,
        date_of_birth: row.date_of_birth.map(|d| d.format("%Y-%m-%d").to_string()),
        phone: row.phone,
        city: row.city,
        marketing_consent: row.marketing_consent,
        preferred_locale: row.preferred_locale,
        roles: user.roles,
        avatar_url: row.avatar_url,
    }))
}

/// `PUT /api/v1/account/password` — verifies current password, sets new password, revokes
/// all existing sessions (including the current one), and issues a fresh rotated session cookie.
pub async fn change_password(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<ChangePasswordRequest>,
) -> Result<Response, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    if payload.current_password.is_empty() {
        return Err(AppError::BadRequest("Wpisz obecne hasło.".to_string()));
    }
    if validate_password_max_len(&payload.current_password).is_err() {
        return Err(AppError::BadRequest(
            "Obecne hasło jest nieprawidłowe.".to_string(),
        ));
    }
    validate_password(&payload.new_password)
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;
    if payload.current_password == payload.new_password {
        return Err(AppError::BadRequest(
            "Nowe hasło musi różnić się od obecnego.".to_string(),
        ));
    }

    let current_hash =
        sqlx::query_scalar::<_, String>("SELECT password_hash FROM users WHERE id = $1")
            .bind(user_id)
            .fetch_optional(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?
            .ok_or_else(|| {
                AppError::Unauthorized("Sesja wygasła lub jest nieprawidłowa.".to_string())
            })?;

    let pwd_key = format!("password:{user_id}");
    if let Err(retry_after_secs) = state
        .account_auth_limiter
        .check_without_recording(&pwd_key, std::time::Instant::now())
    {
        return Err(AppError::TooManyRequests {
            message: format!(
                "Zbyt wiele nieudanych prób zmiany hasła. Spróbuj ponownie za {retry_after_secs} s."
            ),
            retry_after_secs,
        });
    }

    let valid = verify_password(payload.current_password, current_hash).await?;
    if !valid {
        let _ = state
            .account_auth_limiter
            .check(&pwd_key, std::time::Instant::now());
        return Err(AppError::BadRequest(
            "Obecne hasło jest nieprawidłowe.".to_string(),
        ));
    }
    state.account_auth_limiter.reset(&pwd_key);

    let new_hash = hash_password(payload.new_password).await?;
    let (new_raw_token, new_token_hash) = generate_session_token()?;
    let ttl_seconds = if user.roles.contains(&AccountRole::Admin) {
        ADMIN_SESSION_TTL_SECONDS
    } else {
        SESSION_TTL_SECONDS
    };
    let expires_at = Utc::now() + Duration::seconds(ttl_seconds);
    let user_agent = headers
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.chars().take(MAX_USER_AGENT_LEN).collect::<String>());

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    sqlx::query("UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1")
        .bind(user_id)
        .bind(&new_hash)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    // Rotate ALL sessions (including the current token) so any stolen pre-change cookie dies immediately.
    sqlx::query("DELETE FROM user_sessions WHERE user_id = $1")
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    sqlx::query(
        "INSERT INTO user_sessions (user_id, token_hash, user_agent, expires_at)
         VALUES ($1, $2, $3, $4)",
    )
    .bind(user_id)
    .bind(new_token_hash.as_slice())
    .bind(user_agent)
    .bind(expires_at)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let _ = state.session_revocations.send(user_id);

    let secure = !matches!(state.config.env, AppEnv::Dev);
    let rotated_cookie = build_session_cookie(&new_raw_token, secure, ttl_seconds)?;
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, rotated_cookie)]).into_response())
}

/// `DELETE /api/v1/account` — permanently deletes the account (GDPR), verifying password,
/// anonymizing chat messages, releasing future bookings and promoting waitlist entries.
pub async fn delete_account(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Json(payload): Json<DeleteAccountRequest>,
) -> Result<Response, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    if payload.current_password.is_empty() {
        return Err(AppError::BadRequest(
            "Wpisz hasło, aby potwierdzić usunięcie konta.".to_string(),
        ));
    }
    if validate_password_max_len(&payload.current_password).is_err() {
        return Err(AppError::BadRequest(
            "Podane hasło jest nieprawidłowe.".to_string(),
        ));
    }

    let (current_hash, avatar_url) = sqlx::query_as::<_, (String, Option<String>)>(
        "SELECT password_hash, avatar_url FROM users WHERE id = $1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or_else(|| AppError::Unauthorized("Sesja wygasła lub jest nieprawidłowa.".to_string()))?;

    let del_key = format!("delete:{user_id}");
    if let Err(retry_after_secs) = state
        .account_auth_limiter
        .check_without_recording(&del_key, std::time::Instant::now())
    {
        return Err(AppError::TooManyRequests {
            message: format!(
                "Zbyt wiele nieudanych prób usunięcia konta. Spróbuj ponownie za {retry_after_secs} s."
            ),
            retry_after_secs,
        });
    }

    let valid = verify_password(payload.current_password, current_hash).await?;
    if !valid {
        let _ = state
            .account_auth_limiter
            .check(&del_key, std::time::Instant::now());
        return Err(AppError::BadRequest(
            "Podane hasło jest nieprawidłowe.".to_string(),
        ));
    }
    state.account_auth_limiter.reset(&del_key);

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    // Prevent deleting the last active administrator account.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('kursingo_admin_roles'))")
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let is_admin: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'admin')",
    )
    .bind(user_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if is_admin {
        let active_admins: i64 = sqlx::query_scalar(
            "SELECT COUNT(*)::BIGINT
             FROM user_roles ur
             INNER JOIN users u ON u.id = ur.user_id
             WHERE ur.role = 'admin' AND u.is_active = TRUE",
        )
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        if active_admins <= 1 {
            return Err(AppError::Conflict(
                "Nie możesz usunąć konta ostatniego aktywnego administratora.".to_string(),
            ));
        }
    }

    // Check if the user owns an organizer profile with upcoming confirmed bookings.
    let organizer_id =
        sqlx::query_scalar::<_, Uuid>("SELECT id FROM organizer_profiles WHERE user_id = $1")
            .bind(user_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    if let Some(org_id) = organizer_id {
        let has_upcoming = sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(
                SELECT 1
                FROM bookings b
                INNER JOIN activities a ON a.id = b.activity_id
                INNER JOIN activity_sessions s ON s.id = b.session_id
                WHERE a.organizer_id = $1
                  AND b.status = 'confirmed'
                  AND s.starts_at > NOW()
            )",
        )
        .bind(org_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        if has_upcoming {
            return Err(AppError::Conflict(
                "Nie możesz usunąć konta, dopóki masz nadchodzące potwierdzone zapisy na prowadzone przez Ciebie zajęcia."
                    .to_string(),
            ));
        }
    }

    // Collect future sessions and freed seat counts where this user holds active bookings so waitlist entries get promoted accurately.
    let affected_sessions: Vec<(Uuid, i64)> = sqlx::query_as(
        "SELECT b.session_id, COUNT(*)::BIGINT AS freed_seats
         FROM bookings b
         INNER JOIN activity_sessions s ON s.id = b.session_id
         WHERE b.user_id = $1
           AND b.status IN ('confirmed', 'attended')
           AND s.starts_at > NOW()
         GROUP BY b.session_id",
    )
    .bind(user_id)
    .fetch_all(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let chat_attachment_urls: Vec<String> = sqlx::query_scalar(
        "SELECT attachment_url
         FROM chat_messages
         WHERE author_user_id = $1 AND attachment_url IS NOT NULL",
    )
    .bind(user_id)
    .fetch_all(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    // Check whether the user has financial/order/attended history that must be retained
    // for accounting integrity while stripping personal data (GDPR + accounting compliance).
    let has_financial_history: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM orders WHERE user_id = $1)
             OR EXISTS(
                 SELECT 1 FROM bookings
                 WHERE user_id = $1
                   AND (status = 'attended' OR payment_status IN ('paid', 'refunded'))
             )",
    )
    .bind(user_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if has_financial_history {
        // Cancel future confirmed bookings and refund paid future seats while preserving accounting rows.
        let cancelled_order_ids: Vec<Option<Uuid>> = sqlx::query_scalar(
            "UPDATE bookings b
             SET status = 'cancelled',
                 payment_status = CASE
                     WHEN b.payment_status = 'paid' AND b.price_minor > 0 THEN 'refunded'
                     ELSE b.payment_status
                 END,
                 cancelled_at = NOW(),
                 updated_at = NOW()
             FROM activity_sessions s
             WHERE b.session_id = s.id
               AND b.user_id = $1
               AND b.status = 'confirmed'
               AND s.starts_at > NOW()
             RETURNING b.order_id",
        )
        .bind(user_id)
        .fetch_all(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        let mut settled_orders = std::collections::HashSet::new();
        for order_id in cancelled_order_ids.into_iter().flatten() {
            if settled_orders.insert(order_id) {
                settle_order_refund_if_all_paid_cancelled(&mut tx, order_id).await?;
            }
        }
    } else {
        sqlx::query("DELETE FROM bookings WHERE user_id = $1")
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    }

    for (session_id, freed_seats) in affected_sessions {
        for _ in 0..freed_seats {
            if !promote_next_waitlist_entry(&mut tx, session_id).await? {
                break;
            }
        }
    }

    // Anonymize chat messages so threads remain consistent without retaining personal content.
    sqlx::query(
        "UPDATE chat_messages
         SET body = '',
             attachment_url = NULL,
             attachment_name = NULL,
             deleted_at = COALESCE(deleted_at, NOW()),
             author_user_id = NULL
         WHERE author_user_id = $1",
    )
    .bind(user_id)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let mut preserve_organizer_history = false;
    if let Some(org_id) = organizer_id {
        let has_other_customer_bookings: bool = sqlx::query_scalar(
            "SELECT EXISTS(
                SELECT 1
                FROM bookings b
                INNER JOIN activities a ON a.id = b.activity_id
                WHERE a.organizer_id = $1 AND b.user_id <> $2
            )",
        )
        .bind(org_id)
        .bind(user_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        if has_other_customer_bookings {
            // Preserve other customers' historical bookings & orders while stripping all organizer PII.
            preserve_organizer_history = true;
            sqlx::query(
                "UPDATE activities
                 SET status = 'archived', is_featured = FALSE, updated_at = NOW()
                 WHERE organizer_id = $1",
            )
            .bind(org_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

            let anonymized_slug = format!("deleted-org-{}", &org_id.simple().to_string()[..12]);
            sqlx::query(
                "UPDATE organizer_profiles
                 SET slug = $2,
                     display_name = 'Usunięty organizator',
                     tagline = NULL,
                     bio = NULL,
                     website_url = NULL,
                     city = NULL,
                     banner_image_url = NULL,
                     phone = NULL,
                     contact_email = NULL,
                     instagram_url = NULL,
                     facebook_url = NULL,
                     verified_at = NULL,
                     verification_status = 'suspended',
                     verification_note = NULL,
                     verified_by = NULL,
                     updated_at = NOW()
                 WHERE id = $1",
            )
            .bind(org_id)
            .bind(&anonymized_slug)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
        } else {
            sqlx::query(
                "DELETE FROM bookings
                 WHERE activity_id IN (SELECT id FROM activities WHERE organizer_id = $1)",
            )
            .bind(org_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

            sqlx::query("DELETE FROM activities WHERE organizer_id = $1")
                .bind(org_id)
                .execute(&mut *tx)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;

            sqlx::query("DELETE FROM organizer_profiles WHERE id = $1")
                .bind(org_id)
                .execute(&mut *tx)
                .await
                .map_err(|err| AppError::Internal(err.into()))?;
        }
    }

    sqlx::query("DELETE FROM user_sessions WHERE user_id = $1")
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if has_financial_history {
        // Delete unreferenced participants and scrub PII from participants referenced by historical bookings.
        sqlx::query(
            "DELETE FROM participants p
             WHERE p.owner_user_id = $1
               AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.participant_id = p.id)",
        )
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        sqlx::query(
            "UPDATE participants
             SET first_name = 'Usunięty uczestnik',
                 last_name = NULL,
                 birth_year = NULL,
                 notes = NULL,
                 updated_at = NOW()
             WHERE owner_user_id = $1",
        )
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    } else {
        sqlx::query("DELETE FROM participants WHERE owner_user_id = $1")
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    }

    // Keep anonymized user row when organizer history, financial history, or immutable admin audit log entries reference it.
    let has_audit_entries: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM admin_audit_log WHERE actor_user_id = $1)",
    )
    .bind(user_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if preserve_organizer_history || has_audit_entries || has_financial_history {
        let anonymized_email = format!("deleted-{user_id}@deleted.kursingo.local");
        sqlx::query("DELETE FROM user_roles WHERE user_id = $1")
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        sqlx::query(
            "UPDATE users
             SET email = $2,
                 password_hash = '!deleted-account',
                 display_name = 'Usunięte konto',
                 first_name = NULL,
                 last_name = NULL,
                 date_of_birth = NULL,
                 phone = NULL,
                 city = NULL,
                 marketing_consent_at = NULL,
                 avatar_url = NULL,
                 is_active = FALSE,
                 updated_at = NOW()
             WHERE id = $1",
        )
        .bind(user_id)
        .bind(anonymized_email)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        sqlx::query("DELETE FROM chat_thread_members WHERE user_id = $1")
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        sqlx::query("DELETE FROM session_waitlist WHERE user_id = $1")
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        sqlx::query("DELETE FROM user_favorites WHERE user_id = $1")
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    } else {
        sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let _ = state.session_revocations.send(user_id);

    if let Some(url) = avatar_url
        && let Some(filename) = previous_avatar_filename(&url)
    {
        remove_uploaded_file(filename).await;
    }
    remove_user_chat_uploads(user_id, &chat_attachment_urls).await;

    let secure = !matches!(state.config.env, AppEnv::Dev);
    let clear = build_clear_cookie(secure)?;
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, clear)]).into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_participant_uuids() {
        let id = Uuid::new_v4();
        assert_eq!(parse_uuid(&id.to_string(), "uczestnika").unwrap(), id);
        assert!(matches!(
            parse_uuid("nie-uuid", "uczestnika"),
            Err(AppError::BadRequest(_))
        ));
    }

    #[test]
    fn current_year_is_a_valid_birth_year_bound() {
        let year = current_year();
        assert!(year >= 1900);
        assert_eq!(
            ParticipantInput {
                first_name: "Jan".to_string(),
                birth_year: Some(year),
                ..Default::default()
            }
            .normalize(year),
            Ok(kursingo_shared::participants::NormalizedParticipantInput {
                first_name: "Jan".to_string(),
                last_name: None,
                birth_year: Some(year),
                notes: None,
            })
        );
    }
}
