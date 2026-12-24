//! Authenticated image upload and static serving for organizer activity covers.
//!
//! Uploaded files are stored under `UPLOADS_DIR` (defaulting to `.data/uploads`) so they
//! persist across frontend asset rebuilds (`target/site`). Image formats are verified by
//! inspecting magic bytes rather than trusting client-provided `Content-Type` headers.

use std::path::PathBuf;

use axum::{
    Json,
    body::Bytes,
    extract::Path,
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use kurs_shared::{
    auth::{AccountRole, AuthUserResponse},
    organizer::UploadedImageResponse,
};
use uuid::Uuid;

use crate::{
    auth::extractors::{AuthenticatedUser, require_role},
    error::AppError,
};

/// Maximum accepted image payload size (5 MiB).
pub const MAX_UPLOAD_BYTES: usize = 5 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct DetectedImage {
    pub(crate) extension: &'static str,
    pub(crate) mime: &'static str,
}

fn require_organizer(user: &AuthUserResponse) -> Result<(), AppError> {
    match require_role(user, AccountRole::Organizer) {
        Ok(()) => Ok(()),
        Err(err) => match require_role(user, AccountRole::Admin) {
            Ok(()) => Ok(()),
            Err(_) => Err(err),
        },
    }
}

/// Resolves the directory used to persist uploaded images.
pub fn uploads_dir() -> PathBuf {
    std::env::var("UPLOADS_DIR")
        .ok()
        .map(|raw| raw.trim().to_string())
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(".data").join("uploads"))
}

/// Sniffs supported raster image formats (JPEG, PNG, WebP, GIF) from file header bytes.
pub(crate) fn detect_image_format(bytes: &[u8]) -> Option<DetectedImage> {
    if bytes.len() >= 3 && bytes[0..3] == [0xFF, 0xD8, 0xFF] {
        return Some(DetectedImage {
            extension: "jpg",
            mime: "image/jpeg",
        });
    }
    if bytes.len() >= 8 && bytes[0..8] == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] {
        return Some(DetectedImage {
            extension: "png",
            mime: "image/png",
        });
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some(DetectedImage {
            extension: "webp",
            mime: "image/webp",
        });
    }
    if bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") {
        return Some(DetectedImage {
            extension: "gif",
            mime: "image/gif",
        });
    }
    None
}

/// Validates a requested upload filename strictly (no path separators or traversal) and returns its MIME type.
pub(crate) fn validate_upload_filename(filename: &str) -> Option<&'static str> {
    if filename.is_empty() || filename.len() > 80 {
        return None;
    }
    let (stem, ext) = filename.split_once('.')?;
    if stem.is_empty()
        || !stem
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
    {
        return None;
    }

    match ext {
        "jpg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

/// `POST /api/v1/organizer/uploads` — saves a cover image for an organizer activity.
pub async fn upload_activity_image(
    AuthenticatedUser(user): AuthenticatedUser,
    body: Bytes,
) -> Result<(StatusCode, Json<UploadedImageResponse>), AppError> {
    require_organizer(&user)?;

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

    let format = detect_image_format(&body).ok_or_else(|| {
        AppError::BadRequest(
            "Obsługiwane są tylko pliki graficzne JPG, PNG, WebP lub GIF (maks. 5 MB).".to_string(),
        )
    })?;

    let dir = uploads_dir();
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let filename = format!("{}.{}", Uuid::new_v4(), format.extension);
    let destination = dir.join(&filename);
    tokio::fs::write(&destination, &body)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok((
        StatusCode::CREATED,
        Json(UploadedImageResponse {
            url: format!("/uploads/{filename}"),
        }),
    ))
}

/// `POST /api/v1/chat/uploads` — saves an image attachment for an authenticated chat user.
pub async fn upload_chat_image(
    AuthenticatedUser(_user): AuthenticatedUser,
    body: Bytes,
) -> Result<(StatusCode, Json<UploadedImageResponse>), AppError> {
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

    let format = detect_image_format(&body).ok_or_else(|| {
        AppError::BadRequest(
            "Obsługiwane są tylko pliki graficzne JPG, PNG, WebP lub GIF (maks. 5 MB).".to_string(),
        )
    })?;

    let dir = uploads_dir();
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let filename = format!("chat-{}.{}", Uuid::new_v4(), format.extension);
    let destination = dir.join(&filename);
    tokio::fs::write(&destination, &body)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok((
        StatusCode::CREATED,
        Json(UploadedImageResponse {
            url: format!("/uploads/{filename}"),
        }),
    ))
}

/// `GET /uploads/{filename}` — serves previously uploaded organizer cover images.
pub async fn serve_uploaded_image(Path(filename): Path<String>) -> Result<Response, AppError> {
    let mime = validate_upload_filename(&filename).ok_or(AppError::NotFound)?;
    let path = uploads_dir().join(&filename);

    let bytes = tokio::fs::read(&path).await.map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            AppError::NotFound
        } else {
            AppError::Internal(err.into())
        }
    })?;

    let mut response = (StatusCode::OK, bytes).into_response();
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=31536000, immutable"),
    );
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sniffs_supported_image_magic_bytes_and_rejects_svg_or_text() {
        assert_eq!(
            detect_image_format(&[0xFF, 0xD8, 0xFF, 0xE0]).map(|d| d.extension),
            Some("jpg")
        );
        assert_eq!(
            detect_image_format(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
                .map(|d| d.extension),
            Some("png")
        );
        assert_eq!(
            detect_image_format(b"RIFF\x24\x00\x00\x00WEBPVP8 ").map(|d| d.extension),
            Some("webp")
        );
        assert_eq!(
            detect_image_format(b"GIF89a\x01\x00").map(|d| d.extension),
            Some("gif")
        );
        assert_eq!(
            detect_image_format(b"<svg xmlns='http://www.w3.org/2000/svg'/>"),
            None
        );
        assert_eq!(detect_image_format(b"plain text"), None);
    }

    #[test]
    fn validates_upload_filenames_strictly() {
        assert_eq!(
            validate_upload_filename("550e8400-e29b-41d4-a716-446655440000.jpg"),
            Some("image/jpeg")
        );
        assert_eq!(validate_upload_filename("cover_1.webp"), Some("image/webp"));
        assert_eq!(validate_upload_filename("../secret.jpg"), None);
        assert_eq!(validate_upload_filename("sub/dir.png"), None);
        assert_eq!(validate_upload_filename("bad.svg"), None);
        assert_eq!(validate_upload_filename("UPPER.png"), None);
    }
}
