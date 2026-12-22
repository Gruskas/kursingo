//! Authentication DTOs and shared validation rules.

use serde::{Deserialize, Serialize};

/// Roles assignable to an account.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AccountRole {
    Customer,
    Organizer,
    Admin,
}

impl AccountRole {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Customer => "customer",
            Self::Organizer => "organizer",
            Self::Admin => "admin",
        }
    }
}

/// Active workspace perspective (Fiverr-style client/organizer switcher).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AccountMode {
    #[default]
    Customer,
    Organizer,
}

impl AccountMode {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Customer => "customer",
            Self::Organizer => "organizer",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "customer" => Some(Self::Customer),
            "organizer" => Some(Self::Organizer),
            _ => None,
        }
    }

    pub const fn as_account_role(self) -> AccountRole {
        match self {
            Self::Customer => AccountRole::Customer,
            Self::Organizer => AccountRole::Organizer,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SwitchModeRequest {
    pub mode: AccountMode,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegisterRequest {
    pub email: String,
    pub password: String,
    pub display_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

/// Safe public representation of the authenticated account (never includes secrets).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuthUserResponse {
    pub id: String,
    pub email: String,
    pub display_name: String,
    pub preferred_locale: String,
    pub roles: Vec<AccountRole>,
}

/// Non-failing session check payload returned by `GET /api/v1/auth/session`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionStatusResponse {
    pub user: Option<AuthUserResponse>,
}

/// Normalizes and validates an email address.
pub fn normalize_and_validate_email(raw: &str) -> Result<String, &'static str> {
    let normalized = raw.trim().to_ascii_lowercase();
    if normalized.len() < 5 || normalized.len() > 254 {
        return Err("Podaj poprawny adres e-mail.");
    }
    let Some((local, domain)) = normalized.split_once('@') else {
        return Err("Podaj poprawny adres e-mail.");
    };
    if local.is_empty()
        || domain.is_empty()
        || !domain.contains('.')
        || domain.starts_with('.')
        || domain.ends_with('.')
        || domain.contains('@')
        || normalized.contains(char::is_whitespace)
    {
        return Err("Podaj poprawny adres e-mail.");
    }
    Ok(normalized)
}

/// Validates password length bounds (prevents weak passwords and hashing DoS).
pub fn validate_password(password: &str) -> Result<(), &'static str> {
    let len = password.chars().count();
    if len < 8 {
        return Err("Hasło musi mieć co najmniej 8 znaków.");
    }
    if len > 128 {
        return Err("Hasło może mieć maksymalnie 128 znaków.");
    }
    Ok(())
}

/// Normalizes and validates display name length.
pub fn normalize_and_validate_display_name(raw: &str) -> Result<String, &'static str> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len < 2 {
        return Err("Imię lub nazwa musi mieć co najmniej 2 znaki.");
    }
    if len > 80 {
        return Err("Imię lub nazwa może mieć maksymalnie 80 znaków.");
    }
    Ok(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_and_normalizes_email() {
        assert_eq!(
            normalize_and_validate_email("  Jan@Example.PL ").unwrap(),
            "jan@example.pl"
        );
        assert!(normalize_and_validate_email("invalid").is_err());
        assert!(normalize_and_validate_email("a@b").is_err());
        assert!(normalize_and_validate_email("a@.pl").is_err());
        assert!(normalize_and_validate_email("a b@example.pl").is_err());
    }

    #[test]
    fn validates_password_bounds() {
        assert!(validate_password("short").is_err());
        assert!(validate_password("bezpieczne123").is_ok());
        assert!(validate_password(&"a".repeat(129)).is_err());
    }

    #[test]
    fn validates_display_name() {
        assert_eq!(
            normalize_and_validate_display_name("  Anna Kowalska ").unwrap(),
            "Anna Kowalska"
        );
        assert!(normalize_and_validate_display_name("A").is_err());
    }
}
