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

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "customer" => Some(Self::Customer),
            "organizer" => Some(Self::Organizer),
            "admin" => Some(Self::Admin),
            _ => None,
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

pub const MIN_REGISTRATION_AGE_YEARS: i32 = 16;
pub const MAX_REGISTRATION_AGE_YEARS: i32 = 120;
pub const MAX_PASSWORD_CHARS: usize = 128;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegisterRequest {
    pub email: String,
    pub password: String,
    #[serde(default)]
    pub display_name: String,
    #[serde(default)]
    pub first_name: Option<String>,
    #[serde(default)]
    pub last_name: Option<String>,
    /// ISO date (`YYYY-MM-DD`). Required in the web registration UI; optional for legacy API/seed callers.
    #[serde(default)]
    pub date_of_birth: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub city: Option<String>,
    #[serde(default)]
    pub preferred_locale: Option<String>,
    /// Optional initial account mode (`customer` or `organizer`).
    #[serde(default)]
    pub account_mode: Option<AccountMode>,
    /// Optional organizer brand/school name when registering directly as an organizer.
    #[serde(default)]
    pub organization_name: Option<String>,
    /// Optional organizer activity description (`organizer_profiles.bio`) when registering as an organizer.
    #[serde(default)]
    pub organizer_bio: Option<String>,
    /// Optional public website URL (`organizer_profiles.website_url`) when registering as an organizer.
    #[serde(default)]
    pub organizer_website_url: Option<String>,
    /// Optional public contact email (`organizer_profiles.contact_email`) shown on the organizer profile.
    #[serde(default)]
    pub organizer_contact_email: Option<String>,
    /// Optional Instagram profile URL (`organizer_profiles.instagram_url`) for organizers.
    #[serde(default)]
    pub organizer_instagram_url: Option<String>,
    /// Optional Facebook page URL (`organizer_profiles.facebook_url`) for organizers.
    #[serde(default)]
    pub organizer_facebook_url: Option<String>,
    /// Explicit terms & privacy acceptance (`Some(false)` is rejected; `Some(true)` records timestamp).
    #[serde(default)]
    pub accepted_terms: Option<bool>,
    #[serde(default)]
    pub marketing_consent: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateAccountProfileRequest {
    pub display_name: String,
    #[serde(default)]
    pub first_name: Option<String>,
    #[serde(default)]
    pub last_name: Option<String>,
    #[serde(default)]
    pub date_of_birth: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub city: Option<String>,
    #[serde(default)]
    pub marketing_consent: Option<bool>,
    #[serde(default)]
    pub preferred_locale: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChangePasswordRequest {
    pub current_password: String,
    pub new_password: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeleteAccountRequest {
    pub current_password: String,
}

/// Safe public representation of the authenticated account (never includes secrets).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuthUserResponse {
    pub id: String,
    pub email: String,
    pub display_name: String,
    #[serde(default)]
    pub first_name: Option<String>,
    #[serde(default)]
    pub last_name: Option<String>,
    #[serde(default)]
    pub date_of_birth: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub city: Option<String>,
    #[serde(default)]
    pub marketing_consent: bool,
    pub preferred_locale: String,
    pub roles: Vec<AccountRole>,
    /// Server-hosted avatar path (e.g. `/uploads/av-….png`), or `None` when unset.
    #[serde(default)]
    pub avatar_url: Option<String>,
}

/// Non-failing session check payload returned by `GET /api/v1/auth/session`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionStatusResponse {
    pub user: Option<AuthUserResponse>,
}

/// Normalizes and validates an email address.
pub fn normalize_and_validate_email(raw: &str) -> Result<String, &'static str> {
    let normalized = raw.trim().to_ascii_lowercase();
    if normalized.is_empty() {
        return Err("Wpisz adres e-mail.");
    }
    if normalized.contains(char::is_whitespace) {
        return Err("Adres e-mail nie może zawierać spacji.");
    }
    if normalized.chars().any(|ch| {
        ch.is_control()
            || matches!(
                ch,
                '?' | '&' | '=' | ',' | ';' | '<' | '>' | '"' | '\'' | '\\' | '/' | '#' | '%'
            )
    }) {
        return Err("Adres e-mail zawiera niedozwolone znaki.");
    }
    let Some((local, domain)) = normalized.split_once('@') else {
        return Err("Adres e-mail musi zawierać znak „@”.");
    };
    if normalized.len() < 5
        || normalized.len() > 254
        || local.is_empty()
        || domain.is_empty()
        || !domain.contains('.')
        || domain.starts_with('.')
        || domain.ends_with('.')
        || domain.contains("..")
        || domain.contains('@')
    {
        return Err("Podaj poprawny adres e-mail (np. anna@example.pl).");
    }
    Ok(normalized)
}

/// Validates upper password length bound before running expensive password hashing/verification.
pub fn validate_password_max_len(password: &str) -> Result<(), &'static str> {
    if password.chars().count() > MAX_PASSWORD_CHARS {
        return Err("Hasło może mieć maksymalnie 128 znaków.");
    }
    Ok(())
}

/// Validates password length bounds (prevents weak passwords and hashing DoS).
pub fn validate_password(password: &str) -> Result<(), &'static str> {
    if password.is_empty() {
        return Err("Wpisz hasło.");
    }
    let len = password.chars().count();
    if len < 8 {
        return Err("Hasło musi mieć co najmniej 8 znaków.");
    }
    validate_password_max_len(password)?;
    Ok(())
}

/// Returns `true` if `raw` contains control, bidirectional-override, or invisible zero-width
/// formatting characters that can spoof display names or break UI rendering.
pub fn contains_forbidden_invisible_chars(raw: &str) -> bool {
    raw.chars().any(|ch| {
        ch.is_control()
            || matches!(
                ch,
                '\u{00AD}'
                    | '\u{034F}'
                    | '\u{061C}'
                    | '\u{115F}'
                    | '\u{1160}'
                    | '\u{17B4}'
                    | '\u{17B5}'
                    | '\u{180E}'
                    | '\u{200B}'..='\u{200F}'
                    | '\u{202A}'..='\u{202E}'
                    | '\u{2060}'..='\u{2064}'
                    | '\u{2066}'..='\u{2069}'
                    | '\u{3164}'
                    | '\u{FEFF}'
                    | '\u{FFA0}'
            )
    })
}

/// Normalizes and validates display name length and safe characters.
pub fn normalize_and_validate_display_name(raw: &str) -> Result<String, &'static str> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Wpisz imię i nazwisko lub nazwę.");
    }
    if contains_forbidden_invisible_chars(trimmed) {
        return Err("Imię lub nazwa zawiera niedozwolone znaki sterujące.");
    }
    let len = trimmed.chars().count();
    if len < 2 {
        return Err("Imię lub nazwa musi mieć co najmniej 2 znaki.");
    }
    if len > 80 {
        return Err("Imię lub nazwa może mieć maksymalnie 80 znaków.");
    }
    Ok(trimmed.to_string())
}

/// Normalizes and validates an interface locale (`pl` or `en`).
pub fn normalize_and_validate_locale(raw: &str) -> Result<String, &'static str> {
    let normalized = raw.trim().to_ascii_lowercase();
    match normalized.as_str() {
        "pl" | "en" => Ok(normalized),
        _ => Err("Obsługiwane języki interfejsu to: pl, en."),
    }
}

/// Normalizes and validates a person's first name (2–60 chars).
pub fn normalize_and_validate_first_name(raw: &str) -> Result<String, &'static str> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Wpisz imię.");
    }
    if contains_forbidden_invisible_chars(trimmed) {
        return Err("Imię zawiera niedozwolone znaki sterujące.");
    }
    let len = trimmed.chars().count();
    if len < 2 {
        return Err("Imię musi mieć co najmniej 2 znaki.");
    }
    if len > 60 {
        return Err("Imię może mieć maksymalnie 60 znaków.");
    }
    Ok(trimmed.to_string())
}

/// Normalizes and validates a person's last name (2–60 chars).
pub fn normalize_and_validate_last_name(raw: &str) -> Result<String, &'static str> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Wpisz nazwisko.");
    }
    if contains_forbidden_invisible_chars(trimmed) {
        return Err("Nazwisko zawiera niedozwolone znaki sterujące.");
    }
    let len = trimmed.chars().count();
    if len < 2 {
        return Err("Nazwisko musi mieć co najmniej 2 znaki.");
    }
    if len > 60 {
        return Err("Nazwisko może mieć maksymalnie 60 znaków.");
    }
    Ok(trimmed.to_string())
}

fn is_leap_year(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0)
}

fn days_in_month(year: i32, month: u32) -> Option<u32> {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => Some(31),
        4 | 6 | 9 | 11 => Some(30),
        2 => Some(if is_leap_year(year) { 29 } else { 28 }),
        _ => None,
    }
}

/// Parses and validates an ISO `YYYY-MM-DD` date of birth against `today = (year, month, day)`.
/// Enforces realistic bounds and a minimum account-holder age of 16 years.
pub fn parse_and_validate_birth_date(
    raw: &str,
    today: (i32, u32, u32),
) -> Result<(i32, u32, u32), &'static str> {
    let trimmed = raw.trim();
    let bytes = trimmed.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return Err("Podaj datę urodzenia w formacie RRRR-MM-DD.");
    }
    let year: i32 = trimmed[0..4]
        .parse()
        .map_err(|_| "Podaj poprawną datę urodzenia.")?;
    let month: u32 = trimmed[5..7]
        .parse()
        .map_err(|_| "Podaj poprawną datę urodzenia.")?;
    let day: u32 = trimmed[8..10]
        .parse()
        .map_err(|_| "Podaj poprawną datę urodzenia.")?;

    let max_day = days_in_month(year, month).ok_or("Podaj poprawną datę urodzenia.")?;
    if day == 0 || day > max_day || year < 1900 {
        return Err("Podaj poprawną datę urodzenia.");
    }
    if (year, month, day) > today {
        return Err("Data urodzenia nie może być w przyszłości.");
    }

    let mut age = today.0 - year;
    if (today.1, today.2) < (month, day) {
        age -= 1;
    }
    if age < MIN_REGISTRATION_AGE_YEARS {
        return Err(
            "Aby założyć konto, musisz mieć ukończone 16 lat. Młodszych uczestników możesz dodać jako rodzic w profilu.",
        );
    }
    if age > MAX_REGISTRATION_AGE_YEARS {
        return Err("Podaj poprawną datę urodzenia.");
    }

    Ok((year, month, day))
}

/// Normalizes and validates an optional phone number (7–15 digits, allows `+`, spaces, `-`, `()`).
pub fn normalize_and_validate_optional_phone(
    raw: Option<&str>,
) -> Result<Option<String>, &'static str> {
    let Some(raw) = raw else {
        return Ok(None);
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let collapsed = trimmed.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.chars().count() > 32 {
        return Err("Numer telefonu może mieć maksymalnie 32 znaki.");
    }
    if !collapsed
        .chars()
        .all(|ch| ch.is_ascii_digit() || matches!(ch, '+' | ' ' | '-' | '(' | ')'))
    {
        return Err("Podaj poprawny numer telefonu (np. +48 500 123 456).");
    }
    if collapsed.chars().filter(|&c| c == '+').count() > 1
        || (collapsed.contains('+') && !collapsed.starts_with('+'))
    {
        return Err("Podaj poprawny numer telefonu (np. +48 500 123 456).");
    }
    let digits = collapsed.chars().filter(|c| c.is_ascii_digit()).count();
    if !(7..=15).contains(&digits) {
        return Err("Numer telefonu musi zawierać od 7 do 15 cyfr.");
    }
    Ok(Some(collapsed))
}

/// Normalizes and validates an optional city name (2–100 chars when provided).
pub fn normalize_and_validate_optional_city(
    raw: Option<&str>,
) -> Result<Option<String>, &'static str> {
    let Some(raw) = raw else {
        return Ok(None);
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if contains_forbidden_invisible_chars(trimmed) {
        return Err("Nazwa miasta zawiera niedozwolone znaki sterujące.");
    }
    let len = trimmed.chars().count();
    if len < 2 {
        return Err("Nazwa miasta musi mieć co najmniej 2 znaki.");
    }
    if len > 100 {
        return Err("Nazwa miasta może mieć maksymalnie 100 znaków.");
    }
    Ok(Some(trimmed.to_string()))
}

/// Normalizes and validates an optional organizer brand/studio name (2–100 chars when provided).
pub fn normalize_and_validate_optional_organization_name(
    raw: Option<&str>,
) -> Result<Option<String>, &'static str> {
    let Some(raw) = raw else {
        return Ok(None);
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if contains_forbidden_invisible_chars(trimmed) {
        return Err("Nazwa firmy lub studia zawiera niedozwolone znaki sterujące.");
    }
    let len = trimmed.chars().count();
    if len < 2 {
        return Err("Nazwa firmy lub studia musi mieć co najmniej 2 znaki.");
    }
    if len > 100 {
        return Err("Nazwa firmy lub studia może mieć maksymalnie 100 znaków.");
    }
    Ok(Some(trimmed.to_string()))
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
        assert_eq!(
            normalize_and_validate_email("   ").unwrap_err(),
            "Wpisz adres e-mail."
        );
        assert_eq!(
            normalize_and_validate_email("jan").unwrap_err(),
            "Adres e-mail musi zawierać znak „@”."
        );
        assert_eq!(
            normalize_and_validate_email("a b@example.pl").unwrap_err(),
            "Adres e-mail nie może zawierać spacji."
        );
        assert!(normalize_and_validate_email("a@b").is_err());
        assert!(normalize_and_validate_email("a@.pl").is_err());
        assert!(normalize_and_validate_email("a@b.pl?subject=hi").is_err());
        assert!(normalize_and_validate_email("a@b.pl,c@d.pl").is_err());
        assert!(normalize_and_validate_email("<x>@b.pl").is_err());
        assert_eq!(
            normalize_and_validate_email("jan+kurs@example.pl").unwrap(),
            "jan+kurs@example.pl"
        );
    }

    #[test]
    fn validates_password_bounds() {
        assert_eq!(validate_password("").unwrap_err(), "Wpisz hasło.");
        assert!(validate_password("short").is_err());
        assert!(validate_password("bezpieczne123").is_ok());
        assert!(validate_password(&"a".repeat(129)).is_err());
        assert!(validate_password_max_len(&"a".repeat(128)).is_ok());
        assert!(validate_password_max_len(&"a".repeat(129)).is_err());
    }

    #[test]
    fn validates_display_name() {
        assert_eq!(
            normalize_and_validate_display_name("  Anna Kowalska ").unwrap(),
            "Anna Kowalska"
        );
        assert_eq!(
            normalize_and_validate_display_name("  ").unwrap_err(),
            "Wpisz imię i nazwisko lub nazwę."
        );
        assert!(normalize_and_validate_display_name("A").is_err());
        assert!(normalize_and_validate_display_name("\u{202E}evil\u{200B}").is_err());
        assert!(normalize_and_validate_display_name("Jan\u{0000}Kowalski").is_err());
        assert!(normalize_and_validate_first_name("Anna\u{200B}").is_err());
        assert!(normalize_and_validate_last_name("\u{2066}Nowak").is_err());
        assert!(normalize_and_validate_optional_city(Some("Warszawa\u{FEFF}")).is_err());
        assert!(normalize_and_validate_optional_organization_name(Some("Studio\u{202E}")).is_err());
        assert_eq!(
            normalize_and_validate_display_name("Żółć & Gęślą — Studio").unwrap(),
            "Żółć & Gęślą — Studio"
        );
    }

    #[test]
    fn validates_locale() {
        assert_eq!(normalize_and_validate_locale(" PL ").unwrap(), "pl");
        assert_eq!(normalize_and_validate_locale("en").unwrap(), "en");
        assert!(normalize_and_validate_locale("de").is_err());
        assert!(normalize_and_validate_locale("").is_err());
    }

    #[test]
    fn validates_birth_date_and_minimum_age() {
        let today = (2026, 12, 27);
        assert_eq!(
            parse_and_validate_birth_date("1995-05-14", today).unwrap(),
            (1995, 5, 14)
        );
        assert_eq!(
            parse_and_validate_birth_date("2010-12-27", today).unwrap(),
            (2010, 12, 27)
        );
        assert!(parse_and_validate_birth_date("2010-12-28", today).is_err());
        assert!(parse_and_validate_birth_date("2027-01-01", today).is_err());
        assert!(parse_and_validate_birth_date("2000-02-30", today).is_err());
        assert_eq!(
            parse_and_validate_birth_date("2000-02-29", today).unwrap(),
            (2000, 2, 29)
        );
        assert!(parse_and_validate_birth_date("2001-02-29", today).is_err());
    }

    #[test]
    fn validates_optional_phone_and_city() {
        assert_eq!(
            normalize_and_validate_optional_phone(Some("  +48  500 123 456 ")).unwrap(),
            Some("+48 500 123 456".to_string())
        );
        assert_eq!(normalize_and_validate_optional_phone(Some("   ")).unwrap(), None);
        assert!(normalize_and_validate_optional_phone(Some("123")).is_err());
        assert!(normalize_and_validate_optional_phone(Some("+48abc12345")).is_err());
        assert_eq!(
            normalize_and_validate_optional_city(Some("  Kraków ")).unwrap(),
            Some("Kraków".to_string())
        );
        assert!(normalize_and_validate_optional_city(Some("A")).is_err());
    }
}
