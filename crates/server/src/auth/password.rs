//! Argon2id password hashing executed on Tokio's blocking thread pool.

use std::sync::OnceLock;

use anyhow::anyhow;
use argon2::{
    Argon2,
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
};

use crate::error::AppError;

static DUMMY_PASSWORD_HASH: OnceLock<String> = OnceLock::new();

fn dummy_password_hash() -> Result<&'static str, anyhow::Error> {
    if let Some(cached) = DUMMY_PASSWORD_HASH.get() {
        return Ok(cached.as_str());
    }
    let mut salt_bytes = [0u8; 16];
    getrandom::fill(&mut salt_bytes)
        .map_err(|err| anyhow!("failed to generate dummy salt: {err}"))?;
    let salt = SaltString::encode_b64(&salt_bytes)
        .map_err(|err| anyhow!("failed to encode dummy salt: {err}"))?;
    let hash = Argon2::default()
        .hash_password(b"kursingo-dummy-password-for-timing", &salt)
        .map_err(|err| anyhow!("failed to hash dummy password: {err}"))?
        .to_string();
    Ok(DUMMY_PASSWORD_HASH.get_or_init(|| hash).as_str())
}

/// Performs constant-work Argon2id verification when an email lookup misses,
/// mitigating timing-based account enumeration during login.
pub async fn verify_dummy_password(password: String) {
    let _ = tokio::task::spawn_blocking(move || {
        if let Ok(encoded) = dummy_password_hash()
            && let Ok(parsed) = PasswordHash::new(encoded)
        {
            let _ = Argon2::default().verify_password(password.as_bytes(), &parsed);
        }
    })
    .await;
}

/// Hashes a plaintext password using Argon2id with a CSPRNG 16-byte salt.
pub async fn hash_password(password: String) -> Result<String, AppError> {
    tokio::task::spawn_blocking(move || {
        let mut salt_bytes = [0u8; 16];
        getrandom::fill(&mut salt_bytes)
            .map_err(|err| anyhow!("failed to generate password salt: {err}"))?;
        let salt = SaltString::encode_b64(&salt_bytes)
            .map_err(|err| anyhow!("failed to encode password salt: {err}"))?;

        let argon2 = Argon2::default();
        let hash = argon2
            .hash_password(password.as_bytes(), &salt)
            .map_err(|err| anyhow!("failed to hash password: {err}"))?;

        Ok::<String, anyhow::Error>(hash.to_string())
    })
    .await
    .map_err(|err| AppError::Internal(anyhow!("password hash task failed: {err}")))?
    .map_err(AppError::Internal)
}

/// Verifies a plaintext password against a stored PHC Argon2id hash string.
pub async fn verify_password(password: String, encoded_hash: String) -> Result<bool, AppError> {
    tokio::task::spawn_blocking(move || {
        let parsed = PasswordHash::new(&encoded_hash)
            .map_err(|err| anyhow!("stored password hash is malformed: {err}"))?;
        Ok::<bool, anyhow::Error>(
            Argon2::default()
                .verify_password(password.as_bytes(), &parsed)
                .is_ok(),
        )
    })
    .await
    .map_err(|err| AppError::Internal(anyhow!("password verify task failed: {err}")))?
    .map_err(AppError::Internal)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn hashes_and_verifies_password_with_unique_salts() {
        let hash_a = hash_password("bezpieczneHaslo123".to_string())
            .await
            .expect("hash a");
        let hash_b = hash_password("bezpieczneHaslo123".to_string())
            .await
            .expect("hash b");

        assert_ne!(hash_a, hash_b, "random salt should produce unique hashes");
        assert!(
            verify_password("bezpieczneHaslo123".to_string(), hash_a.clone())
                .await
                .unwrap()
        );
        assert!(
            !verify_password("zleHaslo123".to_string(), hash_a)
                .await
                .unwrap()
        );
    }

    #[tokio::test]
    async fn dummy_password_verification_completes_cleanly() {
        verify_dummy_password("dowolneHaslo123".to_string()).await;
    }
}
