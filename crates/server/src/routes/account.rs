//! Account API (`/api/v1/participants`): self and child profiles used for bookings.

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use chrono::{Datelike, Utc};
use kurs_shared::participants::{ParticipantDto, ParticipantInput, ParticipantListResponse};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{auth::extractors::AuthenticatedUser, error::AppError, state::AppState};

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
         ORDER BY is_self DESC, created_at ASC",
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
    .fetch_one(pool)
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
            Ok(kurs_shared::participants::NormalizedParticipantInput {
                first_name: "Jan".to_string(),
                last_name: None,
                birth_year: Some(year),
                notes: None,
            })
        );
    }
}
