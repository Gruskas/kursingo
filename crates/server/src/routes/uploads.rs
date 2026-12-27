//! Authenticated image upload and static serving for organizer activity covers.
//!
//! Uploaded files are stored under `UPLOADS_DIR` (defaulting to `.data/uploads`) so they
//! persist across frontend asset rebuilds (`target/site`). Image formats are verified by
//! inspecting magic bytes rather than trusting client-provided `Content-Type` headers.

use std::collections::HashSet;
use std::io::Cursor;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::{Arc, OnceLock};
use std::task::{Context, Poll};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::{
    Json,
    body::{Body, Bytes},
    extract::{Path, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use image::{
    ImageFormat, ImageReader, Limits, Rgb, RgbImage,
    codecs::{jpeg::JpegEncoder, webp::WebPEncoder},
    imageops::FilterType,
};
use kursingo_shared::{
    auth::{AccountRole, AuthUserResponse},
    organizer::UploadedImageResponse,
};
use tokio::io::{AsyncRead, ReadBuf};
use tokio_stream::Stream;
use uuid::Uuid;

use crate::{
    auth::extractors::{AuthenticatedUser, require_role},
    error::AppError,
    state::AppState,
};

/// Maximum accepted image payload size (5 MiB).
pub const MAX_UPLOAD_BYTES: usize = 5 * 1024 * 1024;
/// Maximum source image dimension (guards against decompression bombs).
const MAX_SOURCE_DIMENSION: u32 = 4_096;
/// Maximum total decoded pixels (16 MP).
const MAX_SOURCE_PIXELS: u64 = 16_000_000;
/// Maximum memory allocated by the image decoder per request (64 MiB).
const MAX_DECODE_ALLOC_BYTES: u64 = 64 * 1024 * 1024;
/// Maximum number of concurrent CPU-intensive image decodes.
const MAX_CONCURRENT_IMAGE_DECODES: usize = 3;
/// Maximum wait time to acquire an image decode slot.
const IMAGE_DECODE_ACQUIRE_TIMEOUT: Duration = Duration::from_secs(10);
/// Chunk size used when streaming uploaded files to HTTP responses.
const STREAM_CHUNK_SIZE: usize = 64 * 1024;

fn image_decode_semaphore() -> &'static Arc<tokio::sync::Semaphore> {
    static SEM: OnceLock<Arc<tokio::sync::Semaphore>> = OnceLock::new();
    SEM.get_or_init(|| Arc::new(tokio::sync::Semaphore::new(MAX_CONCURRENT_IMAGE_DECODES)))
}
/// Maximum width or height for activity cover and gallery images.
pub const MAX_COVER_DIMENSION: u32 = 1600;
/// Maximum width or height for chat image attachments.
pub const MAX_CHAT_IMAGE_DIMENSION: u32 = 1600;
/// Maximum width or height for account avatar images.
pub const MAX_AVATAR_DIMENSION: u32 = 512;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ProcessedImage {
    pub(crate) bytes: Vec<u8>,
    pub(crate) extension: &'static str,
}

/// Validates magic bytes, checks dimensions, decodes (stripping EXIF/GPS/comment metadata),
/// resizes if larger than `max_dimension`, and re-encodes as WebP (when alpha transparency
/// is used) or JPEG q82.
pub(crate) fn process_uploaded_image(
    raw_bytes: &[u8],
    max_dimension: u32,
) -> Result<ProcessedImage, AppError> {
    if raw_bytes.is_empty() {
        return Err(AppError::BadRequest(
            "Wybierz plik graficzny do przesłania.".to_string(),
        ));
    }
    if raw_bytes.len() > MAX_UPLOAD_BYTES {
        return Err(AppError::BadRequest(
            "Zdjęcie jest za duże. Maksymalny rozmiar pliku to 5 MB.".to_string(),
        ));
    }

    let detected = detect_image_format(raw_bytes).ok_or_else(|| {
        AppError::BadRequest(
            "Obsługiwane są tylko pliki graficzne JPG, PNG, WebP lub GIF (maks. 5 MB).".to_string(),
        )
    })?;

    let image_format = match detected.extension {
        "jpg" => ImageFormat::Jpeg,
        "png" => ImageFormat::Png,
        "webp" => ImageFormat::WebP,
        "gif" => ImageFormat::Gif,
        _ => {
            return Err(AppError::BadRequest(
                "Nieobsługiwany format obrazu.".to_string(),
            ));
        }
    };

    let mut decode_limits = Limits::default();
    decode_limits.max_image_width = Some(MAX_SOURCE_DIMENSION);
    decode_limits.max_image_height = Some(MAX_SOURCE_DIMENSION);
    decode_limits.max_alloc = Some(MAX_DECODE_ALLOC_BYTES);

    let mut dim_reader = ImageReader::with_format(Cursor::new(raw_bytes), image_format);
    dim_reader.limits(decode_limits.clone());
    let (src_w, src_h) = dim_reader.into_dimensions().map_err(|_| {
        AppError::BadRequest(
            "Nie udało się odczytać pliku graficznego. Plik może być uszkodzony lub mieć zbyt dużą rozdzielczość.".to_string(),
        )
    })?;

    if src_w == 0
        || src_h == 0
        || src_w > MAX_SOURCE_DIMENSION
        || src_h > MAX_SOURCE_DIMENSION
        || u64::from(src_w) * u64::from(src_h) > MAX_SOURCE_PIXELS
    {
        return Err(AppError::BadRequest(
            "Rozdzielczość zdjęcia jest zbyt duża. Wybierz mniejszy plik graficzny.".to_string(),
        ));
    }

    let mut reader = ImageReader::with_format(Cursor::new(raw_bytes), image_format);
    reader.limits(decode_limits);
    let decoded = reader.decode().map_err(|_| {
        AppError::BadRequest(
            "Nie udało się odczytać pliku graficznego. Plik może być uszkodzony lub przekracza dopuszczalne limity.".to_string(),
        )
    })?;

    let resized = if decoded.width() > max_dimension || decoded.height() > max_dimension {
        decoded.resize(max_dimension, max_dimension, FilterType::Triangle)
    } else {
        decoded
    };

    let mut out = Vec::new();
    if resized.color().has_alpha() {
        let rgba = resized.to_rgba8();
        if rgba.pixels().any(|px| px[3] < 255) {
            // Keep lossless WebP for smaller graphics/avatars (<= 512px) where transparency matters;
            // flatten large photographic PNGs onto white JPEG q82 to avoid massive lossless WebP files.
            if rgba.width() <= 512 && rgba.height() <= 512 {
                let encoder = WebPEncoder::new_lossless(Cursor::new(&mut out));
                encoder
                    .encode(
                        rgba.as_raw(),
                        rgba.width(),
                        rgba.height(),
                        image::ExtendedColorType::Rgba8,
                    )
                    .map_err(|err| {
                        AppError::Internal(anyhow::anyhow!("webp encode failed: {err}"))
                    })?;
                return Ok(ProcessedImage {
                    bytes: out,
                    extension: "webp",
                });
            }

            let mut flattened = RgbImage::new(rgba.width(), rgba.height());
            for (x, y, px) in rgba.enumerate_pixels() {
                let a = u16::from(px[3]);
                let inv = 255u16 - a;
                let r = ((u16::from(px[0]) * a + 255 * inv) / 255) as u8;
                let g = ((u16::from(px[1]) * a + 255 * inv) / 255) as u8;
                let b = ((u16::from(px[2]) * a + 255 * inv) / 255) as u8;
                flattened.put_pixel(x, y, Rgb([r, g, b]));
            }
            let mut encoder = JpegEncoder::new_with_quality(Cursor::new(&mut out), 82);
            encoder
                .encode(
                    flattened.as_raw(),
                    flattened.width(),
                    flattened.height(),
                    image::ExtendedColorType::Rgb8,
                )
                .map_err(|err| AppError::Internal(anyhow::anyhow!("jpeg encode failed: {err}")))?;
            return Ok(ProcessedImage {
                bytes: out,
                extension: "jpg",
            });
        }
    }

    let rgb = resized.to_rgb8();
    let mut encoder = JpegEncoder::new_with_quality(Cursor::new(&mut out), 82);
    encoder
        .encode(
            rgb.as_raw(),
            rgb.width(),
            rgb.height(),
            image::ExtendedColorType::Rgb8,
        )
        .map_err(|err| AppError::Internal(anyhow::anyhow!("jpeg encode failed: {err}")))?;
    Ok(ProcessedImage {
        bytes: out,
        extension: "jpg",
    })
}

pub(crate) async fn process_uploaded_image_async(
    raw_bytes: Bytes,
    max_dimension: u32,
) -> Result<ProcessedImage, AppError> {
    let permit = tokio::time::timeout(
        IMAGE_DECODE_ACQUIRE_TIMEOUT,
        Arc::clone(image_decode_semaphore()).acquire_owned(),
    )
    .await
    .map_err(|_| {
        AppError::ServiceUnavailable(
            "Serwer jest obecnie zajęty przetwarzaniem zdjęć. Spróbuj ponownie za chwilę."
                .to_string(),
        )
    })?
    .map_err(|err| AppError::Internal(anyhow::anyhow!("image decode semaphore closed: {err}")))?;

    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        process_uploaded_image(&raw_bytes, max_dimension)
    })
    .await
    .map_err(|err| AppError::Internal(anyhow::anyhow!("image processing task failed: {err}")))?
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct DetectedImage {
    pub(crate) extension: &'static str,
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
        return Some(DetectedImage { extension: "jpg" });
    }
    if bytes.len() >= 8 && bytes[0..8] == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] {
        return Some(DetectedImage { extension: "png" });
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some(DetectedImage { extension: "webp" });
    }
    if bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") {
        return Some(DetectedImage { extension: "gif" });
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

    let processed = process_uploaded_image_async(body, MAX_COVER_DIMENSION).await?;

    let dir = uploads_dir();
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let filename = format!("{}.{}", Uuid::new_v4(), processed.extension);
    let destination = dir.join(&filename);
    tokio::fs::write(&destination, &processed.bytes)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok((
        StatusCode::CREATED,
        Json(UploadedImageResponse {
            url: format!("/uploads/{filename}"),
        }),
    ))
}

/// Server-generated chat attachment filename: `chat-{user_id}-{uuid_simple}.{ext}`.
pub(crate) fn chat_upload_filename(user_id: &str, extension: &str) -> String {
    format!(
        "chat-{}-{}.{extension}",
        user_id.trim().to_ascii_lowercase(),
        Uuid::new_v4().simple()
    )
}

/// `POST /api/v1/chat/uploads` — saves an image attachment for an authenticated chat user.
pub async fn upload_chat_image(
    AuthenticatedUser(user): AuthenticatedUser,
    body: Bytes,
) -> Result<(StatusCode, Json<UploadedImageResponse>), AppError> {
    let processed = process_uploaded_image_async(body, MAX_CHAT_IMAGE_DIMENSION).await?;

    let dir = uploads_dir();
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let filename = chat_upload_filename(&user.id, processed.extension);
    let destination = dir.join(&filename);
    tokio::fs::write(&destination, &processed.bytes)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok((
        StatusCode::CREATED,
        Json(UploadedImageResponse {
            url: format!("/api/v1/chat/uploads/{filename}"),
        }),
    ))
}

struct FileChunkStream {
    file: tokio::fs::File,
    buf: Vec<u8>,
}

impl FileChunkStream {
    fn new(file: tokio::fs::File) -> Self {
        Self {
            file,
            buf: vec![0u8; STREAM_CHUNK_SIZE],
        }
    }
}

impl Stream for FileChunkStream {
    type Item = Result<Bytes, std::io::Error>;

    fn poll_next(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        let this = self.get_mut();
        let mut read_buf = ReadBuf::new(&mut this.buf);
        match Pin::new(&mut this.file).poll_read(cx, &mut read_buf) {
            Poll::Pending => Poll::Pending,
            Poll::Ready(Ok(())) => {
                let filled = read_buf.filled();
                if filled.is_empty() {
                    Poll::Ready(None)
                } else {
                    Poll::Ready(Some(Ok(Bytes::copy_from_slice(filled))))
                }
            }
            Poll::Ready(Err(err)) => Poll::Ready(Some(Err(err))),
        }
    }
}

/// Removes uploaded files older than 24h that are no longer referenced anywhere in PostgreSQL (`SEC-06`).
pub(crate) async fn purge_orphan_uploads(pool: &sqlx::PgPool) {
    let referenced_urls: Vec<String> = match sqlx::query_scalar(
        "SELECT url FROM (
            SELECT avatar_url AS url FROM users WHERE avatar_url IS NOT NULL
            UNION
            SELECT banner_image_url AS url FROM organizer_profiles WHERE banner_image_url IS NOT NULL
            UNION
            SELECT cover_image_url AS url FROM activities WHERE cover_image_url IS NOT NULL
            UNION
            SELECT image_url AS url FROM activity_images WHERE image_url IS NOT NULL
            UNION
            SELECT attachment_url AS url FROM chat_messages WHERE attachment_url IS NOT NULL
         ) refs",
    )
    .fetch_all(pool)
    .await
    {
        Ok(urls) => urls,
        Err(err) => {
            tracing::warn!(error = ?err, "failed to query referenced uploads for orphan GC");
            return;
        }
    };

    let mut referenced_names: HashSet<String> = HashSet::with_capacity(referenced_urls.len());
    for url in referenced_urls {
        if let Some(name) = url
            .strip_prefix("/uploads/")
            .or_else(|| url.strip_prefix("/api/v1/chat/uploads/"))
        {
            referenced_names.insert(name.to_string());
        }
    }

    let dir = uploads_dir();
    let Ok(mut entries) = tokio::fs::read_dir(&dir).await else {
        return;
    };
    let cutoff = SystemTime::now()
        .checked_sub(Duration::from_secs(2 * 3600))
        .unwrap_or(UNIX_EPOCH);

    let mut removed = 0usize;
    while let Ok(Some(entry)) = entries.next_entry().await {
        let Some(name) = entry.file_name().to_str().map(str::to_string) else {
            continue;
        };
        if validate_upload_filename(&name).is_none() || referenced_names.contains(&name) {
            continue;
        }
        let Ok(meta) = entry.metadata().await else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let Ok(modified) = meta.modified() else {
            continue;
        };
        if modified < cutoff && tokio::fs::remove_file(entry.path()).await.is_ok() {
            removed += 1;
        }
    }

    if removed > 0 {
        tracing::info!(removed, "purged orphaned upload files");
    }
}

async fn stream_file_response(
    path: PathBuf,
    mime: &'static str,
    cache_control: &'static str,
    req_headers: &HeaderMap,
) -> Result<Response, AppError> {
    let file = tokio::fs::File::open(&path).await.map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            AppError::NotFound
        } else {
            AppError::Internal(err.into())
        }
    })?;

    let meta = file
        .metadata()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    let file_len = meta.len();
    let mtime_secs = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let etag = format!("\"{file_len:x}-{mtime_secs:x}\"");

    if req_headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.trim() == etag)
    {
        let mut resp = StatusCode::NOT_MODIFIED.into_response();
        let headers = resp.headers_mut();
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache_control));
        if let Ok(val) = HeaderValue::from_str(&etag) {
            headers.insert(header::ETAG, val);
        }
        return Ok(resp);
    }

    let mut response = Response::new(Body::from_stream(FileChunkStream::new(file)));
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static(cache_control),
    );
    if let Ok(len_val) = HeaderValue::from_str(&file_len.to_string()) {
        headers.insert(header::CONTENT_LENGTH, len_val);
    }
    if let Ok(etag_val) = HeaderValue::from_str(&etag) {
        headers.insert(header::ETAG, etag_val);
    }
    Ok(response)
}

/// `GET /api/v1/chat/uploads/{filename}` — serves a private chat attachment only to
/// authorized thread members, the original uploader, or admins.
pub async fn serve_chat_image(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(filename): Path<String>,
    req_headers: HeaderMap,
) -> Result<Response, AppError> {
    if !filename.starts_with("chat-") {
        return Err(AppError::NotFound);
    }
    let mime = validate_upload_filename(&filename).ok_or(AppError::NotFound)?;

    let is_admin = user.roles.contains(&AccountRole::Admin);
    let owner_prefix = format!("chat-{}-", user.id.trim().to_ascii_lowercase());
    let is_uploader = filename.starts_with(&owner_prefix);

    let authorized = if is_admin || is_uploader {
        true
    } else if let Some(pool) = state.db.as_ref() {
        let user_id = Uuid::parse_str(&user.id).map_err(|err| AppError::Internal(err.into()))?;
        let current_url = format!("/api/v1/chat/uploads/{filename}");
        let legacy_url = format!("/uploads/{filename}");
        sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(
                SELECT 1
                FROM chat_messages cm
                INNER JOIN chat_thread_members m ON m.thread_id = cm.thread_id
                WHERE (cm.attachment_url = $1 OR cm.attachment_url = $2)
                  AND cm.deleted_at IS NULL
                  AND m.user_id = $3
            )",
        )
        .bind(current_url)
        .bind(legacy_url)
        .bind(user_id)
        .fetch_one(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
    } else {
        false
    };

    if !authorized {
        return Err(AppError::NotFound);
    }

    stream_file_response(
        uploads_dir().join(&filename),
        mime,
        "private, max-age=3600",
        &req_headers,
    )
    .await
}

/// `GET /uploads/{filename}` — serves previously uploaded public images (covers & avatars).
/// Private chat attachments (`chat-*`) are explicitly rejected here and must go through
/// `GET /api/v1/chat/uploads/{filename}`.
pub async fn serve_uploaded_image(
    Path(filename): Path<String>,
    req_headers: HeaderMap,
) -> Result<Response, AppError> {
    if filename.starts_with("chat-") {
        return Err(AppError::NotFound);
    }
    let mime = validate_upload_filename(&filename).ok_or(AppError::NotFound)?;

    stream_file_response(
        uploads_dir().join(&filename),
        mime,
        "public, max-age=31536000, immutable",
        &req_headers,
    )
    .await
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

    #[test]
    fn chat_upload_filename_passes_validator_and_stays_under_limit() {
        let user_id = "550e8400-e29b-41d4-a716-446655440000";
        let name = chat_upload_filename(user_id, "webp");
        assert!(name.starts_with("chat-550e8400-e29b-41d4-a716-446655440000-"));
        assert!(name.len() <= 80);
        assert_eq!(validate_upload_filename(&name), Some("image/webp"));
    }

    #[test]
    fn processes_opaque_png_into_resized_jpeg() {
        let img = image::RgbImage::from_pixel(200, 100, image::Rgb([12, 34, 56]));
        let mut png_bytes = Vec::new();
        image::DynamicImage::ImageRgb8(img)
            .write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)
            .expect("encode png");

        let processed = process_uploaded_image(&png_bytes, 100).expect("process");
        assert_eq!(processed.extension, "jpg");
        assert_eq!(
            detect_image_format(&processed.bytes).map(|d| d.extension),
            Some("jpg")
        );
        let decoded = image::load_from_memory(&processed.bytes).expect("decode output");
        assert_eq!(decoded.width(), 100);
        assert_eq!(decoded.height(), 50);
    }

    #[test]
    fn preserves_transparency_using_webp_and_rejects_svg() {
        let mut img = image::RgbaImage::from_pixel(64, 64, image::Rgba([255, 0, 0, 255]));
        img.put_pixel(0, 0, image::Rgba([0, 0, 0, 0]));
        let mut png_bytes = Vec::new();
        image::DynamicImage::ImageRgba8(img)
            .write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)
            .expect("encode rgba png");

        let processed = process_uploaded_image(&png_bytes, 512).expect("process");
        assert_eq!(processed.extension, "webp");
        assert_eq!(
            detect_image_format(&processed.bytes).map(|d| d.extension),
            Some("webp")
        );
        assert!(matches!(
            process_uploaded_image(b"<svg xmlns='http://www.w3.org/2000/svg'/>", 512),
            Err(AppError::BadRequest(_))
        ));
    }

    #[tokio::test]
    async fn public_upload_endpoint_blocks_chat_prefix() {
        let result = serve_uploaded_image(
            Path(
                "chat-550e8400-e29b-41d4-a716-446655440000-0123456789abcdef0123456789abcdef.jpg"
                    .to_string(),
            ),
            HeaderMap::new(),
        )
        .await;
        assert!(matches!(result, Err(AppError::NotFound)));
    }
}
