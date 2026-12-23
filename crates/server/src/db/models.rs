//! Database row models mirroring the PostgreSQL schema defined in `migrations/`.

#![allow(dead_code)] // Consumed incrementally by Phases 5–8 repositories and handlers.

use std::str::FromStr;

use chrono::{DateTime, NaiveDate, Utc};
use sqlx::FromRow;
use uuid::Uuid;

/// Supported account roles stored in `user_roles.role`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UserRole {
    Customer,
    Organizer,
    Admin,
}

impl UserRole {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Customer => "customer",
            Self::Organizer => "organizer",
            Self::Admin => "admin",
        }
    }
}

impl FromStr for UserRole {
    type Err = ParseEnumError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "customer" => Ok(Self::Customer),
            "organizer" => Ok(Self::Organizer),
            "admin" => Ok(Self::Admin),
            other => Err(ParseEnumError::new("UserRole", other)),
        }
    }
}

/// Publication status stored in `activities.status`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ActivityStatus {
    Draft,
    Published,
    Archived,
}

impl ActivityStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "draft",
            Self::Published => "published",
            Self::Archived => "archived",
        }
    }
}

impl FromStr for ActivityStatus {
    type Err = ParseEnumError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "draft" => Ok(Self::Draft),
            "published" => Ok(Self::Published),
            "archived" => Ok(Self::Archived),
            other => Err(ParseEnumError::new("ActivityStatus", other)),
        }
    }
}

/// Delivery format stored in `activities.delivery_mode`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeliveryMode {
    InPerson,
    Online,
    Hybrid,
}

impl DeliveryMode {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::InPerson => "in_person",
            Self::Online => "online",
            Self::Hybrid => "hybrid",
        }
    }
}

impl FromStr for DeliveryMode {
    type Err = ParseEnumError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "in_person" => Ok(Self::InPerson),
            "online" => Ok(Self::Online),
            "hybrid" => Ok(Self::Hybrid),
            other => Err(ParseEnumError::new("DeliveryMode", other)),
        }
    }
}

/// Pricing cadence stored in `activities.price_unit`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PriceUnit {
    Session,
    Week,
    Month,
    Year,
    Course,
    Workshop,
}

impl PriceUnit {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Session => "session",
            Self::Week => "week",
            Self::Month => "month",
            Self::Year => "year",
            Self::Course => "course",
            Self::Workshop => "workshop",
        }
    }
}

impl FromStr for PriceUnit {
    type Err = ParseEnumError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "session" => Ok(Self::Session),
            "week" => Ok(Self::Week),
            "month" => Ok(Self::Month),
            "year" => Ok(Self::Year),
            "course" => Ok(Self::Course),
            "workshop" => Ok(Self::Workshop),
            other => Err(ParseEnumError::new("PriceUnit", other)),
        }
    }
}

/// Occurrence status stored in `activity_sessions.status`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SessionStatus {
    Scheduled,
    Cancelled,
    Completed,
}

impl SessionStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Scheduled => "scheduled",
            Self::Cancelled => "cancelled",
            Self::Completed => "completed",
        }
    }
}

impl FromStr for SessionStatus {
    type Err = ParseEnumError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "scheduled" => Ok(Self::Scheduled),
            "cancelled" => Ok(Self::Cancelled),
            "completed" => Ok(Self::Completed),
            other => Err(ParseEnumError::new("SessionStatus", other)),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("invalid {kind} value: '{value}'")]
pub struct ParseEnumError {
    kind: &'static str,
    value: String,
}

impl ParseEnumError {
    fn new(kind: &'static str, value: &str) -> Self {
        Self {
            kind,
            value: value.to_string(),
        }
    }
}

#[derive(Debug, Clone, FromRow)]
pub struct UserRow {
    pub id: Uuid,
    pub email: String,
    pub password_hash: String,
    pub display_name: String,
    pub preferred_locale: String,
    pub is_active: bool,
    pub email_verified_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow)]
pub struct ParticipantRow {
    pub id: Uuid,
    pub owner_user_id: Uuid,
    pub first_name: String,
    pub last_name: Option<String>,
    pub birth_year: Option<i16>,
    pub is_self: bool,
    pub notes: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow)]
pub struct OrganizerProfileRow {
    pub id: Uuid,
    pub user_id: Uuid,
    pub slug: String,
    pub display_name: String,
    pub bio: Option<String>,
    pub website_url: Option<String>,
    pub city: Option<String>,
    pub country_code: String,
    pub default_currency: String,
    pub commission_bps: i32,
    pub verified_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow)]
pub struct CategoryRow {
    pub id: Uuid,
    pub slug: String,
    pub icon_key: String,
    pub sort_order: i16,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow)]
pub struct CategoryTranslationRow {
    pub category_id: Uuid,
    pub locale: String,
    pub name: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, FromRow)]
pub struct ActivityRow {
    pub id: Uuid,
    pub organizer_id: Uuid,
    pub category_id: Uuid,
    pub slug: String,
    pub title: String,
    pub summary: String,
    pub description: String,
    pub status: String,
    pub delivery_mode: String,
    pub locale: String,
    pub currency: String,
    pub price_minor: i64,
    pub price_unit: String,
    pub min_age_years: Option<i16>,
    pub max_age_years: Option<i16>,
    pub country_code: String,
    pub city: Option<String>,
    pub address_line: Option<String>,
    pub timezone: String,
    pub cover_image_url: Option<String>,
    pub is_featured: bool,
    pub published_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow)]
pub struct ActivityGroupRow {
    pub id: Uuid,
    pub activity_id: Uuid,
    pub name: String,
    pub schedule_label: Option<String>,
    pub capacity: i32,
    pub starts_on: Option<NaiveDate>,
    pub ends_on: Option<NaiveDate>,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow)]
pub struct ActivitySessionRow {
    pub id: Uuid,
    pub group_id: Uuid,
    pub starts_at: DateTime<Utc>,
    pub ends_at: DateTime<Utc>,
    pub capacity_override: Option<i32>,
    pub status: String,
    pub created_at: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_schema_enums_and_rejects_unknown() {
        assert_eq!(
            UserRole::from_str("organizer").unwrap(),
            UserRole::Organizer
        );
        assert!(UserRole::from_str("superadmin").is_err());

        assert_eq!(
            ActivityStatus::from_str("published").unwrap(),
            ActivityStatus::Published
        );
        assert_eq!(
            DeliveryMode::from_str("in_person").unwrap(),
            DeliveryMode::InPerson
        );
        assert_eq!(
            PriceUnit::from_str("workshop").unwrap(),
            PriceUnit::Workshop
        );
        assert_eq!(PriceUnit::from_str("week").unwrap(), PriceUnit::Week);
        assert_eq!(PriceUnit::from_str("year").unwrap(), PriceUnit::Year);
        assert_eq!(
            SessionStatus::from_str("scheduled").unwrap(),
            SessionStatus::Scheduled
        );
        assert!(SessionStatus::from_str("paused").is_err());
    }
}
