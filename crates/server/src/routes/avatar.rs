//! Account avatar upload and removal (`/api/v1/account/avatar`).
//!
//! Avatars reuse the organizer upload pipeline: magic-byte sniffing, the same
//! 5 MB limit, and server-generated filenames under `uploads_dir()`.

use axum::{Json, body::Bytes, extract::State};
use kurs_shared::auth::AuthUserResponse;
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    auth::extractors::{AuthenticatedUser, fetch_user_roles},
    error::AppError,
    routes::uploads::{
        MAX_UPLOAD_BYTES, detect_image_format, uploads_dir, validate_upload_filename,
    },
    state::AppState,
};

const AVATAR_PREFIX: &str = "av-";
const INVALID_IMAGE_MESSAGE: &str =
    "Obsługiwane są tylko pliki graficzne JPG, PNG, WebP lub GIF (maks. 5 MB).";
const EXPIRED_SESSION_MESSAGE: &str = "Sesja wygasła lub jest nieprawidłowa.";

fn require_pg(state: &AppState) -> Result<&PgPool, AppError> {
    if let Some(pool) = state.db.as_ref() {
        Ok(pool)
    } else if state.dev_store.is_some() {
        Err(AppError::ServiceUnavailable(
            "Awatary wymagają bazy PostgreSQL — tryb pamięci nie obsługuje tej operacji."
                .to_string(),
        ))
    } else {
        Err(AppError::ServiceUnavailable(
            "Baza danych nie jest obecnie skonfigurowana.".to_string(),
        ))
    }
}

#[derive(sqlx::FromRow)]
struct AccountRow {
    id: Uuid,
    email: String,
    display_name: String,
    preferred_locale: String,
    avatar_url: Option<String>,
}

async fn load_account(pool: &PgPool, user_id: Uuid) -> Result<AuthUserResponse, AppError> {
    let row = sqlx::query_as::<_, AccountRow>(
        "SELECT id, email, display_name, preferred_locale, avatar_url FROM users WHERE id = $1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or_else(|| AppError::Unauthorized(EXPIRED_SESSION_MESSAGE.to_string()))?;

    let roles = fetch_user_roles(pool, row.id).await?;

    Ok(AuthUserResponse {
        id: row.id.to_string(),
        email: row.email,
        display_name: row.display_name,
        preferred_locale: row.preferred_locale,
        roles,
        avatar_url: row.avatar_url,
    })
}

async fn load_avatar_url(pool: &PgPool, user_id: Uuid) -> Result<Option<String>, AppError> {
    sqlx::query_scalar::<_, Option<String>>("SELECT avatar_url FROM users WHERE id = $1")
        .bind(user_id)
        .fetch_optional(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
        .ok_or_else(|| AppError::Unauthorized(EXPIRED_SESSION_MESSAGE.to_string()))
}

/// Server-generated avatar filename: `av-{user_id}-{uuid}.{extension}`.
fn avatar_filename(user_id: Uuid, extension: &str) -> String {
    format!(
        "{AVATAR_PREFIX}{user_id}-{}.{extension}",
        Uuid::new_v4().simple()
    )
}

/// Extracts a locally stored avatar filename from an `/uploads/` URL.
///
/// Only server-generated `av-` files that pass the upload filename validator are
/// eligible for cleanup; anything else is ignored so foreign uploads stay intact.
fn previous_avatar_filename(avatar_url: &str) -> Option<&str> {
    let filename = avatar_url.strip_prefix("/uploads/")?;
    if !filename.starts_with(AVATAR_PREFIX) {
        return None;
    }
    validate_upload_filename(filename)?;
    Some(filename)
}

async fn remove_uploaded_file(filename: &str) {
    let _ = tokio::fs::remove_file(uploads_dir().join(filename)).await;
}

/// `POST /api/v1/account/avatar` — stores a new avatar for the signed-in account.
pub async fn upload_avatar(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    body: Bytes,
) -> Result<Json<AuthUserResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    if body.is_empty() {
        return Err(AppError::BadRequest(
            "Wybierz plik graficzny do przesłania.".to_string(),
        ));
    }
    if body.len() > MAX_UPLOAD_BYTES {
        return Err(AppError::BadRequest(
            "Zdjęcie jest za duże. Maksymalny rozmiar pliku to 5 MB.".to_string(),
        ));
    }

    let format = detect_image_format(&body)
        .ok_or_else(|| AppError::BadRequest(INVALID_IMAGE_MESSAGE.to_string()))?;

    let previous = load_avatar_url(pool, user_id).await?;

    let dir = uploads_dir();
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let filename = avatar_filename(user_id, format.extension);
    tokio::fs::write(dir.join(&filename), &body)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let url = format!("/uploads/{filename}");
    let stored =
        sqlx::query_scalar::<_, Uuid>("UPDATE users SET avatar_url = $1 WHERE id = $2 RETURNING id")
            .bind(&url)
            .bind(user_id)
            .fetch_optional(pool)
            .await;

    match stored {
        Ok(Some(_)) => {}
        Ok(None) => {
            remove_uploaded_file(&filename).await;
            return Err(AppError::Unauthorized(EXPIRED_SESSION_MESSAGE.to_string()));
        }
        Err(err) => {
            remove_uploaded_file(&filename).await;
            return Err(AppError::Internal(err.into()));
        }
    }

    if let Some(previous_url) = previous {
        if let Some(old_filename) = previous_avatar_filename(&previous_url) {
            if old_filename != filename {
                remove_uploaded_file(old_filename).await;
            }
        }
    }

    Ok(Json(load_account(pool, user_id).await?))
}

/// `DELETE /api/v1/account/avatar` — removes the signed-in account's avatar.
pub async fn delete_avatar(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<AuthUserResponse>, AppError> {
    let pool = require_pg(&state)?;
    let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;

    let previous = load_avatar_url(pool, user_id).await?;

    sqlx::query("UPDATE users SET avatar_url = NULL WHERE id = $1")
        .bind(user_id)
        .execute(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    if let Some(previous_url) = previous {
        if let Some(filename) = previous_avatar_filename(&previous_url) {
            remove_uploaded_file(filename).await;
        }
    }

    Ok(Json(load_account(pool, user_id).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    const USER_ID: &str = "550e8400-e29b-41d4-a716-446655440000";

    #[test]
    fn builds_valid_avatar_filenames() {
        let user_id = Uuid::parse_str(USER_ID).expect("valid uuid");
        let filename = avatar_filename(user_id, "png");

        assert!(filename.starts_with("av-550e8400-e29b-41d4-a716-446655440000-"));
        assert!(filename.ends_with(".png"));
        assert!(filename.len() <= 80);
        assert!(
            filename
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'.')
        );
        assert_eq!(validate_upload_filename(&filename), Some("image/png"));
    }

    #[test]
    fn only_server_generated_avatar_files_are_removable() {
        assert_eq!(
            previous_avatar_filename(
                "/uploads/av-550e8400-e29b-41d4-a716-446655440000-0123456789abcdef0123456789abcdef.jpg"
            ),
            Some(
                "av-550e8400-e29b-41d4-a716-446655440000-0123456789abcdef0123456789abcdef.jpg"
            )
        );
        assert_eq!(
            previous_avatar_filename(
                "/uploads/550e8400-e29b-41d4-a716-446655440000.jpg"
            ),
            None
        );
        assert_eq!(previous_avatar_filename("/uploads/av-../secret.jpg"), None);
        assert_eq!(previous_avatar_filename("/uploads/av-cover.svg"), None);
        assert_eq!(previous_avatar_filename("https://example.com/av-x.png"), None);
        assert_eq!(previous_avatar_filename("/uploads/av-UPPER.png"), None);
    }
}
