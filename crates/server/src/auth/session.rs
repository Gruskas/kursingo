//! Opaque session token generation, SHA-256 hashing, and HttpOnly cookie helpers.

use anyhow::anyhow;
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use http::{HeaderMap, HeaderValue, header};
use sha2::{Digest, Sha256};

use crate::error::AppError;

pub const SESSION_COOKIE_NAME: &str = "kursingo_session";
pub const SESSION_TTL_SECONDS: i64 = 60 * 60 * 24 * 14; // 14 days
pub const ADMIN_SESSION_TTL_SECONDS: i64 = 60 * 60 * 12; // 12 hours for privileged admin accounts

/// Generates a CSPRNG 32-byte opaque session token and its SHA-256 hash.
///
/// Only the SHA-256 hash is stored in PostgreSQL; the raw token goes exclusively
/// into the `HttpOnly` cookie.
pub fn generate_session_token() -> Result<(String, [u8; 32]), AppError> {
    let mut raw = [0u8; 32];
    getrandom::fill(&mut raw)
        .map_err(|err| AppError::Internal(anyhow!("failed to generate session token: {err}")))?;
    let encoded = URL_SAFE_NO_PAD.encode(raw);
    let hash = hash_session_token(&encoded);
    Ok((encoded, hash))
}

/// Computes the SHA-256 digest of a raw session cookie value.
pub fn hash_session_token(raw_token: &str) -> [u8; 32] {
    let digest = Sha256::digest(raw_token.as_bytes());
    digest.into()
}

/// Extracts the session cookie token from request headers, if present.
pub fn extract_session_token(headers: &HeaderMap) -> Option<String> {
    for value in headers.get_all(header::COOKIE) {
        let Ok(cookie_header) = value.to_str() else {
            continue;
        };
        for pair in cookie_header.split(';') {
            let trimmed = pair.trim();
            if let Some((name, val)) = trimmed.split_once('=')
                && name.trim() == SESSION_COOKIE_NAME
                && !val.trim().is_empty()
            {
                return Some(val.trim().to_string());
            }
        }
    }
    None
}

/// Builds a `Set-Cookie` header issuing the session token.
pub fn build_session_cookie(
    token: &str,
    secure: bool,
    max_age_secs: i64,
) -> Result<HeaderValue, AppError> {
    let secure_attr = if secure { "; Secure" } else { "" };
    let header_value = format!(
        "{SESSION_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age_secs}{secure_attr}"
    );
    HeaderValue::from_str(&header_value)
        .map_err(|err| AppError::Internal(anyhow!("failed to build session cookie: {err}")))
}

/// Builds a `Set-Cookie` header immediately expiring the session cookie.
pub fn build_clear_cookie(secure: bool) -> Result<HeaderValue, AppError> {
    let secure_attr = if secure { "; Secure" } else { "" };
    let header_value =
        format!("{SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure_attr}");
    HeaderValue::from_str(&header_value)
        .map_err(|err| AppError::Internal(anyhow!("failed to build clear cookie: {err}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_unique_tokens_with_deterministic_hash() {
        let (tok_a, hash_a) = generate_session_token().unwrap();
        let (tok_b, hash_b) = generate_session_token().unwrap();

        assert_ne!(tok_a, tok_b);
        assert_ne!(hash_a, hash_b);
        assert_eq!(hash_session_token(&tok_a), hash_a);
    }

    #[test]
    fn extracts_session_cookie_from_multiple_pairs() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::COOKIE,
            HeaderValue::from_static("theme=light; kursingo_session=abc_123; other=xyz"),
        );
        assert_eq!(extract_session_token(&headers), Some("abc_123".to_string()));

        let empty = HeaderMap::new();
        assert_eq!(extract_session_token(&empty), None);
    }

    #[test]
    fn formats_secure_and_dev_cookies() {
        let prod = build_session_cookie("tok", true, 3600).unwrap();
        let prod_str = prod.to_str().unwrap();
        assert!(prod_str.contains("HttpOnly"));
        assert!(prod_str.contains("SameSite=Lax"));
        assert!(prod_str.contains("Secure"));
        assert!(prod_str.contains("Max-Age=3600"));

        let dev = build_clear_cookie(false).unwrap();
        let dev_str = dev.to_str().unwrap();
        assert!(dev_str.contains("Max-Age=0"));
        assert!(!dev_str.contains("Secure"));
    }
}
