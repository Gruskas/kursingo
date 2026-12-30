//! Organizer workspace contracts: profile, activity authoring, groups, sessions, rosters.

use serde::{Deserialize, Serialize};

use crate::{
    booking::BookingStatus,
    commerce::{
        CancellationPolicyDto, OrganizationMemberRole, OrganizerAccountType,
        normalize_optional_meeting_url,
    },
    marketplace::{ActivityScheduleType, DeliveryModeDto, PriceUnitDto},
};

/// Publication status exposed to organizers.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActivityStatusDto {
    #[default]
    Draft,
    Published,
    Archived,
}

impl ActivityStatusDto {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "draft",
            Self::Published => "published",
            Self::Archived => "archived",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "draft" => Some(Self::Draft),
            "published" => Some(Self::Published),
            "archived" => Some(Self::Archived),
            _ => None,
        }
    }
}

/// Public organizer profile plus commercial defaults.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerProfileDto {
    #[serde(default)]
    pub id: String,
    pub slug: String,
    pub display_name: String,
    #[serde(default)]
    pub account_type: OrganizerAccountType,
    #[serde(default)]
    pub member_role: OrganizationMemberRole,
    #[serde(default)]
    pub tagline: Option<String>,
    pub bio: Option<String>,
    pub website_url: Option<String>,
    pub city: Option<String>,
    #[serde(default)]
    pub banner_image_url: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub contact_email: Option<String>,
    #[serde(default)]
    pub instagram_url: Option<String>,
    #[serde(default)]
    pub facebook_url: Option<String>,
    #[serde(default)]
    pub legal_name: Option<String>,
    #[serde(default)]
    pub tax_id: Option<String>,
    #[serde(default)]
    pub invoice_street: Option<String>,
    #[serde(default)]
    pub invoice_postal_code: Option<String>,
    #[serde(default)]
    pub invoice_city: Option<String>,
    #[serde(default)]
    pub default_cancellation_policy: CancellationPolicyDto,
    #[serde(default = "default_cancel_hours")]
    pub default_free_cancellation_hours: i32,
    #[serde(default)]
    pub sibling_discount_percent: i16,
    pub verified: bool,
    pub default_currency: String,
    pub commission_bps: i32,
    #[serde(default)]
    pub member_since: Option<String>,
}

const fn default_cancel_hours() -> i32 {
    24
}

const fn default_reveal_minutes() -> i32 {
    30
}

/// `POST /api/v1/organizer/uploads` response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UploadedImageResponse {
    pub url: String,
}

/// Request body for `PUT /api/v1/organizer/profile`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerProfileUpdate {
    pub display_name: String,
    #[serde(default)]
    pub account_type: Option<OrganizerAccountType>,
    #[serde(default)]
    pub slug: Option<String>,
    #[serde(default)]
    pub tagline: Option<String>,
    #[serde(default)]
    pub bio: Option<String>,
    #[serde(default)]
    pub website_url: Option<String>,
    #[serde(default)]
    pub city: Option<String>,
    #[serde(default)]
    pub banner_image_url: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub contact_email: Option<String>,
    #[serde(default)]
    pub instagram_url: Option<String>,
    #[serde(default)]
    pub facebook_url: Option<String>,
    #[serde(default)]
    pub legal_name: Option<String>,
    #[serde(default)]
    pub tax_id: Option<String>,
    #[serde(default)]
    pub invoice_street: Option<String>,
    #[serde(default)]
    pub invoice_postal_code: Option<String>,
    #[serde(default)]
    pub invoice_city: Option<String>,
    #[serde(default)]
    pub default_cancellation_policy: Option<CancellationPolicyDto>,
    #[serde(default)]
    pub default_free_cancellation_hours: Option<i32>,
    #[serde(default)]
    pub sibling_discount_percent: Option<i16>,
}

/// Translated text fields for an activity in a secondary language.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActivityTranslationDto {
    pub locale: String,
    pub title: String,
    pub summary: String,
    pub description: String,
}

fn default_locale_pl() -> String {
    "pl".to_string()
}

/// Validates supported activity locales (`pl` or `en`).
pub fn is_valid_activity_locale(raw: &str) -> bool {
    matches!(raw, "pl" | "en")
}

/// Full-replacement payload for organizer activity create/update.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ActivityUpsertRequest {
    #[serde(default)]
    pub slug: Option<String>,
    #[serde(default)]
    pub locale: Option<String>,
    pub title: String,
    pub summary: String,
    pub description: String,
    #[serde(default)]
    pub translations: Vec<ActivityTranslationDto>,
    pub category_slug: String,
    pub delivery_mode: DeliveryModeDto,
    #[serde(default)]
    pub schedule_type: ActivityScheduleType,
    /// Optional explicit end timestamp (RFC 3339) for `one_time` or `fixed_term` activities.
    #[serde(default)]
    pub schedule_ends_at: Option<String>,
    /// Optional initial session start (RFC 3339) when creating a `one_time` activity.
    #[serde(default)]
    pub one_time_starts_at: Option<String>,
    /// Optional initial session end (RFC 3339) when creating a `one_time` activity.
    #[serde(default)]
    pub one_time_ends_at: Option<String>,
    pub price_minor: i64,
    pub price_unit: PriceUnitDto,
    #[serde(default)]
    pub min_age_years: Option<i16>,
    #[serde(default)]
    pub max_age_years: Option<i16>,
    #[serde(default)]
    pub city: Option<String>,
    #[serde(default)]
    pub address_line: Option<String>,
    #[serde(default)]
    pub latitude: Option<f64>,
    #[serde(default)]
    pub longitude: Option<f64>,
    #[serde(default)]
    pub cover_image_url: Option<String>,
    #[serde(default)]
    pub gallery_images: Vec<String>,
    #[serde(default)]
    pub cancellation_policy: CancellationPolicyDto,
    #[serde(default)]
    pub free_cancellation_hours: Option<i32>,
    #[serde(default)]
    pub cancellation_note: Option<String>,
    #[serde(default)]
    pub sibling_discount_percent: i16,
    #[serde(default)]
    pub online_meeting_url: Option<String>,
    #[serde(default)]
    pub online_meeting_password: Option<String>,
    #[serde(default)]
    pub online_meeting_instructions: Option<String>,
    #[serde(default = "default_reveal_minutes")]
    pub online_link_reveal_minutes: i32,
    #[serde(default)]
    pub status: ActivityStatusDto,
    /// Optional groups created atomically alongside a new activity.
    #[serde(default)]
    pub initial_groups: Vec<GroupUpsertRequest>,
}

/// Trimmed and validated activity authoring payload.
#[derive(Debug, Clone, PartialEq)]
pub struct NormalizedActivityUpsert {
    pub slug: Option<String>,
    pub locale: String,
    pub title: String,
    pub summary: String,
    pub description: String,
    pub translations: Vec<ActivityTranslationDto>,
    pub category_slug: String,
    pub delivery_mode: DeliveryModeDto,
    pub schedule_type: ActivityScheduleType,
    pub schedule_ends_at: Option<String>,
    pub one_time_starts_at: Option<String>,
    pub one_time_ends_at: Option<String>,
    pub price_minor: i64,
    pub price_unit: PriceUnitDto,
    pub min_age_years: Option<i16>,
    pub max_age_years: Option<i16>,
    pub city: Option<String>,
    pub address_line: Option<String>,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub cover_image_url: Option<String>,
    pub gallery_images: Vec<String>,
    pub cancellation_policy: CancellationPolicyDto,
    pub free_cancellation_hours: i32,
    pub cancellation_note: Option<String>,
    pub sibling_discount_percent: i16,
    pub online_meeting_url: Option<String>,
    pub online_meeting_password: Option<String>,
    pub online_meeting_instructions: Option<String>,
    pub online_link_reveal_minutes: i32,
    pub status: ActivityStatusDto,
    pub initial_groups: Vec<GroupUpsertRequest>,
}

pub const MAX_ACTIVITY_DESCRIPTION_CHARS: usize = 15_000;
pub const MAX_ACTIVITY_TRANSLATIONS: usize = 15;
pub const MAX_CITY_CHARS: usize = 100;
pub const MAX_ADDRESS_LINE_CHARS: usize = 200;
pub const MAX_BIO_CHARS: usize = 5_000;
pub const MAX_PRICE_MINOR: i64 = 10_000_000;

/// Validates that an organizer-supplied image URL points only to a safe local
/// public asset (`/uploads/<filename>` excluding private `chat-*` files, or
/// `/images/<filename>`). Blocks `data:`, `javascript:`, internal `/api/...`
/// endpoints, and third-party tracking URLs.
pub fn is_valid_public_image_url(url: &str) -> bool {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.len() > 300 {
        return false;
    }
    let filename = if let Some(rest) = trimmed.strip_prefix("/uploads/") {
        if rest.starts_with("chat-") {
            return false;
        }
        rest
    } else if let Some(rest) = trimmed.strip_prefix("/images/") {
        rest
    } else {
        return false;
    };

    if filename.is_empty()
        || filename.len() > 128
        || filename.contains('/')
        || filename.contains('\\')
        || filename.contains("..")
    {
        return false;
    }

    let Some((stem, ext)) = filename.rsplit_once('.') else {
        return false;
    };
    if stem.is_empty()
        || !stem
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
    {
        return false;
    }

    matches!(ext, "jpg" | "jpeg" | "png" | "webp" | "gif")
}

impl ActivityUpsertRequest {
    /// Validates and trims organizer-authored activity fields.
    pub fn normalize(self) -> Result<NormalizedActivityUpsert, &'static str> {
        let title = self.title.trim().to_string();
        if title.is_empty() || title.chars().count() > 140 {
            return Err("Tytuł zajęć jest wymagany (maks. 140 znaków).");
        }

        let summary = self.summary.trim().to_string();
        if summary.is_empty() || summary.chars().count() > 280 {
            return Err("Krótki opis jest wymagany (maks. 280 znaków).");
        }

        let description = self.description.trim().to_string();
        if description.is_empty() {
            return Err("Pełny opis zajęć jest wymagany.");
        }
        if description.chars().count() > MAX_ACTIVITY_DESCRIPTION_CHARS {
            return Err("Pełny opis zajęć może mieć maksymalnie 15 000 znaków.");
        }

        let category_slug = self.category_slug.trim().to_ascii_lowercase();
        if category_slug.is_empty() {
            return Err("Wybierz kategorię zajęć.");
        }

        if self.price_minor < 0 {
            return Err("Cena nie może być ujemna.");
        }
        if self.price_minor > MAX_PRICE_MINOR {
            return Err("Cena przekracza maksymalny dopuszczalny limit (100 000 zł).");
        }

        let city = trim_non_empty(self.city);
        if city.as_ref().is_some_and(|c| c.chars().count() > MAX_CITY_CHARS) {
            return Err("Nazwa miasta może mieć maksymalnie 100 znaków.");
        }

        let address_line = trim_non_empty(self.address_line);
        if address_line
            .as_ref()
            .is_some_and(|a| a.chars().count() > MAX_ADDRESS_LINE_CHARS)
        {
            return Err("Adres może mieć maksymalnie 200 znaków.");
        }

        let (latitude, longitude) = match (self.latitude, self.longitude) {
            (Some(lat), Some(lon)) => {
                if !lat.is_finite()
                    || !lon.is_finite()
                    || !(-90.0..=90.0).contains(&lat)
                    || !(-180.0..=180.0).contains(&lon)
                {
                    return Err("Nieprawidłowe współrzędne geograficzne zajęć.");
                }
                (Some(lat), Some(lon))
            }
            (None, None) => (None, None),
            _ => return Err("Podaj jednocześnie szerokość i długość geograficzną (lub zostaw oba pola puste)."),
        };

        let free_cancellation_hours = self
            .cancellation_policy
            .normalize_hours(self.free_cancellation_hours)?;
        let cancellation_note = trim_non_empty(self.cancellation_note);
        if cancellation_note
            .as_ref()
            .is_some_and(|n| n.chars().count() > 500)
        {
            return Err("Notatka o polityce anulowania może mieć maksymalnie 500 znaków.");
        }

        if !(0..=50).contains(&self.sibling_discount_percent) {
            return Err("Zniżka dla rodzeństwa musi mieścić się w przedziale 0–50%.");
        }

        let online_meeting_url = normalize_optional_meeting_url(self.online_meeting_url)?;
        let online_meeting_password = trim_non_empty(self.online_meeting_password);
        if online_meeting_password
            .as_ref()
            .is_some_and(|p| p.chars().count() > 64)
        {
            return Err("Hasło spotkania online może mieć maksymalnie 64 znaki.");
        }
        let online_meeting_instructions = trim_non_empty(self.online_meeting_instructions);
        if online_meeting_instructions
            .as_ref()
            .is_some_and(|i| i.chars().count() > 1000)
        {
            return Err("Instrukcje spotkania online mogą mieć maksymalnie 1000 znaków.");
        }
        if !(0..=10_080).contains(&self.online_link_reveal_minutes) {
            return Err("Czas odblokowania linku online musi mieścić się między 0 a 10 080 min.");
        }

        if let (Some(min), Some(max)) = (self.min_age_years, self.max_age_years)
            && min > max
        {
            return Err("Wiek minimalny nie może być większy niż maksymalny.");
        }
        if self.min_age_years.is_some_and(|v| !(0..=120).contains(&v))
            || self.max_age_years.is_some_and(|v| !(0..=120).contains(&v))
        {
            return Err("Wiek uczestników musi mieścić się w przedziale 0–120 lat.");
        }

        let slug = self
            .slug
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());
        if let Some(ref slug) = slug
            && !crate::marketplace::is_valid_slug(slug)
        {
            return Err("Adres (slug) może zawierać tylko małe litery, cyfry i myślniki.");
        }

        if self.initial_groups.len() > 50 {
            return Err("Jednorazowo możesz utworzyć maksymalnie 50 grup.");
        }
        for group in &self.initial_groups {
            group.validate()?;
        }

        let cover_image_url = trim_non_empty(self.cover_image_url);
        if let Some(ref url) = cover_image_url
            && !is_valid_public_image_url(url)
        {
            return Err("Nieprawidłowy adres zdjęcia głównego zajęć.");
        }

        let gallery_images: Vec<String> = self
            .gallery_images
            .into_iter()
            .map(|url| url.trim().to_string())
            .filter(|url| !url.is_empty())
            .collect();
        if gallery_images.len() > 10 {
            return Err("Galeria może zawierać maksymalnie 10 zdjęć.");
        }
        if gallery_images.iter().any(|url| !is_valid_public_image_url(url)) {
            return Err("Galeria zawiera nieprawidłowy adres zdjęcia.");
        }

        let locale = self
            .locale
            .map(|l| l.trim().to_ascii_lowercase())
            .filter(|l| !l.is_empty())
            .unwrap_or_else(default_locale_pl);
        if !is_valid_activity_locale(&locale) {
            return Err("Nieprawidłowy kod języka głównego zajęć.");
        }

        if self.translations.len() > MAX_ACTIVITY_TRANSLATIONS {
            return Err("Możesz dodać maksymalnie 15 dodatkowych wersji językowych.");
        }
        let mut seen_locales = std::collections::HashSet::with_capacity(self.translations.len() + 1);
        seen_locales.insert(locale.clone());
        let mut translations = Vec::with_capacity(self.translations.len());
        for entry in self.translations {
            let tr_locale = entry.locale.trim().to_ascii_lowercase();
            if !is_valid_activity_locale(&tr_locale) {
                return Err("Nieprawidłowy kod języka tłumaczenia.");
            }
            if !seen_locales.insert(tr_locale.clone()) {
                return Err("Każdy język może zostać dodany tylko raz.");
            }
            let tr_title = entry.title.trim().to_string();
            if tr_title.is_empty() || tr_title.chars().count() > 140 {
                return Err("Tytuł w dodatkowej wersji językowej jest wymagany (maks. 140 znaków).");
            }
            let tr_summary = entry.summary.trim().to_string();
            if tr_summary.is_empty() || tr_summary.chars().count() > 280 {
                return Err("Krótki opis w dodatkowej wersji językowej jest wymagany (maks. 280 znaków).");
            }
            let tr_description = entry.description.trim().to_string();
            if tr_description.is_empty() {
                return Err("Pełny opis w dodatkowej wersji językowej jest wymagany.");
            }
            if tr_description.chars().count() > MAX_ACTIVITY_DESCRIPTION_CHARS {
                return Err("Pełny opis w dodatkowej wersji językowej może mieć maksymalnie 15 000 znaków.");
            }
            translations.push(ActivityTranslationDto {
                locale: tr_locale,
                title: tr_title,
                summary: tr_summary,
                description: tr_description,
            });
        }

        let (schedule_ends_at, one_time_starts_at, one_time_ends_at) = match self.schedule_type {
            ActivityScheduleType::Recurring => (None, None, None),
            ActivityScheduleType::FixedTerm => (trim_non_empty(self.schedule_ends_at), None, None),
            ActivityScheduleType::OneTime => {
                let starts = trim_non_empty(self.one_time_starts_at);
                let ends = trim_non_empty(self.one_time_ends_at);
                if starts.is_some() != ends.is_some() {
                    return Err(
                        "Podaj jednocześnie początek i koniec terminu zajęć jednorazowych.",
                    );
                }
                let explicit_end = trim_non_empty(self.schedule_ends_at).or_else(|| ends.clone());
                (explicit_end, starts, ends)
            }
        };

        Ok(NormalizedActivityUpsert {
            slug,
            locale,
            title,
            summary,
            description,
            translations,
            category_slug,
            delivery_mode: self.delivery_mode,
            schedule_type: self.schedule_type,
            schedule_ends_at,
            one_time_starts_at,
            one_time_ends_at,
            price_minor: self.price_minor,
            price_unit: self.price_unit,
            min_age_years: self.min_age_years,
            max_age_years: self.max_age_years,
            city,
            address_line,
            latitude,
            longitude,
            cover_image_url,
            gallery_images,
            cancellation_policy: self.cancellation_policy,
            free_cancellation_hours,
            cancellation_note,
            sibling_discount_percent: self.sibling_discount_percent,
            online_meeting_url,
            online_meeting_password,
            online_meeting_instructions,
            online_link_reveal_minutes: self.online_link_reveal_minutes,
            status: self.status,
            initial_groups: self.initial_groups,
        })
    }
}

/// Activity row shown in the organizer dashboard.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OrganizerActivitySummary {
    pub id: String,
    pub slug: String,
    #[serde(default = "default_locale_pl")]
    pub locale: String,
    pub title: String,
    pub summary: String,
    pub description: String,
    #[serde(default)]
    pub translations: Vec<ActivityTranslationDto>,
    pub status: ActivityStatusDto,
    pub category_slug: String,
    pub category_name: String,
    pub delivery_mode: DeliveryModeDto,
    #[serde(default)]
    pub schedule_type: ActivityScheduleType,
    #[serde(default)]
    pub schedule_ends_at: Option<String>,
    #[serde(default)]
    pub auto_archived_at: Option<String>,
    pub price_unit: PriceUnitDto,
    pub price_minor: i64,
    pub currency: String,
    pub min_age_years: Option<i16>,
    pub max_age_years: Option<i16>,
    pub city: Option<String>,
    pub address_line: Option<String>,
    #[serde(default)]
    pub latitude: Option<f64>,
    #[serde(default)]
    pub longitude: Option<f64>,
    pub cover_image_url: Option<String>,
    #[serde(default)]
    pub gallery_images: Vec<String>,
    #[serde(default)]
    pub cancellation_policy: CancellationPolicyDto,
    #[serde(default = "default_cancel_hours")]
    pub free_cancellation_hours: i32,
    #[serde(default)]
    pub cancellation_note: Option<String>,
    #[serde(default)]
    pub sibling_discount_percent: i16,
    #[serde(default)]
    pub online_meeting_url: Option<String>,
    #[serde(default)]
    pub online_meeting_password: Option<String>,
    #[serde(default)]
    pub online_meeting_instructions: Option<String>,
    #[serde(default = "default_reveal_minutes")]
    pub online_link_reveal_minutes: i32,
    pub is_featured: bool,
    pub groups_count: i64,
    pub upcoming_sessions_count: i64,
    pub bookings_count: i64,
    pub published_at: Option<String>,
    pub updated_at: String,
}

/// `GET /api/v1/organizer/activities` response.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OrganizerActivityListResponse {
    pub items: Vec<OrganizerActivitySummary>,
}

/// Scheduled session as managed by its organizer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerSessionDto {
    pub id: String,
    pub starts_at: String,
    pub ends_at: String,
    pub capacity_override: Option<i32>,
    pub status: String,
    pub booked_count: i64,
    #[serde(default)]
    pub instructor_member_id: Option<String>,
    #[serde(default)]
    pub instructor_name: Option<String>,
    #[serde(default)]
    pub meeting_url: Option<String>,
    #[serde(default)]
    pub meeting_password: Option<String>,
    #[serde(default)]
    pub meeting_instructions: Option<String>,
    #[serde(default)]
    pub cancel_reason: Option<String>,
    #[serde(default)]
    pub rescheduled_from_starts_at: Option<String>,
}

/// Group managed by the organizer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerGroupDto {
    pub id: String,
    pub name: String,
    pub schedule_label: Option<String>,
    pub capacity: i32,
    pub starts_on: Option<String>,
    pub ends_on: Option<String>,
    pub is_active: bool,
    #[serde(default)]
    pub instructor_member_id: Option<String>,
    #[serde(default)]
    pub instructor_name: Option<String>,
    #[serde(default = "default_true")]
    pub allow_single_session_booking: bool,
    #[serde(default)]
    pub allow_series_enrollment: bool,
    #[serde(default)]
    pub series_price_minor: Option<i64>,
    #[serde(default)]
    pub series_discount_percent: i16,
    #[serde(default)]
    pub meeting_url: Option<String>,
    #[serde(default)]
    pub meeting_password: Option<String>,
    #[serde(default)]
    pub meeting_instructions: Option<String>,
    #[serde(default)]
    pub chat_thread_id: Option<String>,
    pub sessions: Vec<OrganizerSessionDto>,
}

/// `GET /api/v1/organizer/activities/{id}` response.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OrganizerActivityDetail {
    pub activity: OrganizerActivitySummary,
    #[serde(default)]
    pub general_chat_thread_id: Option<String>,
    pub groups: Vec<OrganizerGroupDto>,
}

/// Request body for creating/updating a group.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GroupUpsertRequest {
    pub name: String,
    #[serde(default)]
    pub schedule_label: Option<String>,
    pub capacity: i32,
    #[serde(default)]
    pub starts_on: Option<String>,
    #[serde(default)]
    pub ends_on: Option<String>,
    #[serde(default = "default_true")]
    pub is_active: bool,
    #[serde(default)]
    pub instructor_member_id: Option<String>,
    #[serde(default = "default_true")]
    pub allow_single_session_booking: bool,
    #[serde(default)]
    pub allow_series_enrollment: bool,
    #[serde(default)]
    pub series_price_minor: Option<i64>,
    #[serde(default)]
    pub series_discount_percent: i16,
    #[serde(default)]
    pub meeting_url: Option<String>,
    #[serde(default)]
    pub meeting_password: Option<String>,
    #[serde(default)]
    pub meeting_instructions: Option<String>,
}

const fn default_true() -> bool {
    true
}

impl GroupUpsertRequest {
    /// Validates group fields, returning the trimmed group name.
    pub fn validate(&self) -> Result<(), &'static str> {
        let name = self.name.trim();
        if name.is_empty() || name.chars().count() > 120 {
            return Err("Nazwa grupy jest wymagana (maks. 120 znaków).");
        }
        if self.capacity <= 0 || self.capacity > 10_000 {
            return Err("Liczba miejsc musi być większa od zera.");
        }
        if let Some(label) = self.schedule_label.as_deref()
            && label.chars().count() > 120
        {
            return Err("Etykieta harmonogramu może mieć maksymalnie 120 znaków.");
        }
        if !self.allow_single_session_booking && !self.allow_series_enrollment {
            return Err("Grupa musi umożliwiać zapisy na pojedyncze terminy lub na cały cykl.");
        }
        if let Some(price) = self.series_price_minor
            && !(0..=MAX_PRICE_MINOR).contains(&price)
        {
            return Err("Cena za cały cykl jest poza dopuszczalnym zakresem.");
        }
        if !(0..=90).contains(&self.series_discount_percent) {
            return Err("Rabat za cały cykl musi mieścić się w przedziale 0–90%.");
        }
        normalize_optional_meeting_url(self.meeting_url.clone())?;
        if let Some(pw) = self.meeting_password.as_deref()
            && pw.trim().chars().count() > 64
        {
            return Err("Hasło spotkania online grupy może mieć maksymalnie 64 znaki.");
        }
        if let Some(instr) = self.meeting_instructions.as_deref()
            && instr.trim().chars().count() > 1000
        {
            return Err("Instrukcje spotkania online grupy mogą mieć maksymalnie 1000 znaków.");
        }
        Ok(())
    }
}

/// Request body for adding or updating a session in a group.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionCreateRequest {
    /// RFC 3339 timestamp, e.g. `2026-03-02T18:30:00Z`.
    pub starts_at: String,
    /// RFC 3339 timestamp.
    pub ends_at: String,
    #[serde(default)]
    pub capacity_override: Option<i32>,
    #[serde(default)]
    pub instructor_member_id: Option<String>,
    #[serde(default)]
    pub meeting_url: Option<String>,
    #[serde(default)]
    pub meeting_password: Option<String>,
    #[serde(default)]
    pub meeting_instructions: Option<String>,
}

/// Request body for generating recurring sessions (`POST /api/v1/organizer/groups/{group_id}/sessions/recurring`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecurringSessionsRequest {
    /// First date to include (`YYYY-MM-DD`).
    pub start_date: String,
    /// Last date to include (`YYYY-MM-DD`).
    pub end_date: String,
    /// ISO weekdays (1 = Monday .. 7 = Sunday).
    pub weekdays: Vec<u8>,
    /// Start clock time (`HH:MM`).
    pub start_time: String,
    /// End clock time (`HH:MM`).
    pub end_time: String,
    /// Browser UTC offset in minutes (`Date.prototype.getTimezoneOffset()`: e.g. -60 for UTC+1).
    #[serde(default)]
    pub timezone_offset_minutes: i32,
    #[serde(default)]
    pub capacity_override: Option<i32>,
    #[serde(default)]
    pub instructor_member_id: Option<String>,
}

/// Request body for `PUT /api/v1/organizer/bookings/{booking_id}/status`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpdateBookingStatusRequest {
    pub status: BookingStatus,
}

/// Roster entry for an organizer activity.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerRosterEntry {
    pub booking_id: String,
    pub activity_title: String,
    pub group_name: String,
    pub participant_id: String,
    pub participant_name: String,
    pub account_email: String,
    pub session_starts_at: String,
    pub session_ends_at: String,
    pub status: String,
    #[serde(default)]
    pub payment_method: String,
    #[serde(default)]
    pub payment_status: String,
    pub price_minor: i64,
    pub currency: String,
    pub created_at: String,
}

/// `GET /api/v1/organizer/activities/{id}/bookings` response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerRosterResponse {
    pub activity_id: String,
    pub activity_title: String,
    pub items: Vec<OrganizerRosterEntry>,
}

/// Upcoming session item for the organizer dashboard timeline.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerDashboardSession {
    pub session_id: String,
    pub activity_id: String,
    pub activity_slug: String,
    pub activity_title: String,
    pub cover_image_url: Option<String>,
    pub group_name: String,
    pub starts_at: String,
    pub ends_at: String,
    pub capacity: i64,
    pub booked_count: i64,
}

/// Recent booking or cancellation event for the organizer dashboard feed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerDashboardEvent {
    pub kind: String,
    pub booking_id: String,
    pub participant_name: String,
    pub activity_id: String,
    pub activity_title: String,
    pub session_starts_at: String,
    pub occurred_at: String,
}

/// Daily bookings count point for the 30-day sparkline.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerDailyBookings {
    pub date: String,
    pub count: i64,
}

/// Aggregate KPI metrics returned by `GET /api/v1/organizer/dashboard`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerDashboardKpis {
    pub currency: String,
    pub revenue_minor: i64,
    pub revenue_30d_minor: i64,
    pub bookings_7d: i64,
    pub bookings_prev_7d: i64,
    pub upcoming_capacity: i64,
    pub upcoming_booked: i64,
}

/// `GET /api/v1/organizer/dashboard` response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerDashboardResponse {
    pub kpis: OrganizerDashboardKpis,
    pub upcoming_sessions: Vec<OrganizerDashboardSession>,
    pub recent_events: Vec<OrganizerDashboardEvent>,
    pub daily_bookings: Vec<OrganizerDailyBookings>,
}

/// Builds a URL-safe ASCII slug from arbitrary display text (Polish diacritics included).
pub fn slugify(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut pending_dash = false;

    for ch in input.chars() {
        let mapped = match ch {
            'ą' | 'Ą' => Some('a'),
            'ć' | 'Ć' => Some('c'),
            'ę' | 'Ę' => Some('e'),
            'ł' | 'Ł' => Some('l'),
            'ń' | 'Ń' => Some('n'),
            'ó' | 'Ó' => Some('o'),
            'ś' | 'Ś' => Some('s'),
            'ź' | 'Ź' => Some('z'),
            'ż' | 'Ż' => Some('z'),
            other => Some(other),
        };

        match mapped {
            Some(c) if c.is_ascii_alphanumeric() => {
                if pending_dash && !out.is_empty() {
                    out.push('-');
                }
                pending_dash = false;
                out.push(c.to_ascii_lowercase());
            }
            Some(_) => pending_dash = true,
            None => pending_dash = true,
        }
    }

    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "zajecia".to_string()
    } else {
        trimmed
    }
}

fn trim_non_empty(value: Option<String>) -> Option<String> {
    value
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_request() -> ActivityUpsertRequest {
        ActivityUpsertRequest {
            slug: None,
            locale: None,
            title: "  Ceramika dla dzieci ".to_string(),
            summary: "Kreatywne warsztaty".to_string(),
            description: "Opis".to_string(),
            translations: Vec::new(),
            category_slug: " ART ".to_string(),
            delivery_mode: DeliveryModeDto::InPerson,
            schedule_type: ActivityScheduleType::OneTime,
            schedule_ends_at: None,
            one_time_starts_at: None,
            one_time_ends_at: None,
            price_minor: 9500,
            price_unit: PriceUnitDto::Workshop,
            min_age_years: Some(6),
            max_age_years: Some(12),
            city: Some(" Kraków ".to_string()),
            address_line: None,
            latitude: None,
            longitude: None,
            cover_image_url: None,
            gallery_images: Vec::new(),
            cancellation_policy: CancellationPolicyDto::Standard24h,
            free_cancellation_hours: None,
            cancellation_note: None,
            sibling_discount_percent: 0,
            online_meeting_url: None,
            online_meeting_password: None,
            online_meeting_instructions: None,
            online_link_reveal_minutes: 30,
            status: ActivityStatusDto::Draft,
            initial_groups: Vec::new(),
        }
    }

    #[test]
    fn slugify_transliterates_polish_text() {
        assert_eq!(
            slugify("Zajęcia dla dzieci — Łódź"),
            "zajecia-dla-dzieci-lodz"
        );
        assert_eq!(slugify("  "), "zajecia");
        assert_eq!(slugify("ABC"), "abc");
    }

    #[test]
    fn normalizes_activity_authoring_payload() {
        let normalized = sample_request().normalize().expect("valid payload");
        assert_eq!(normalized.title, "Ceramika dla dzieci");
        assert_eq!(normalized.category_slug, "art");
        assert_eq!(normalized.city.as_deref(), Some("Kraków"));
        assert_eq!(normalized.status, ActivityStatusDto::Draft);
    }

    #[test]
    fn rejects_invalid_activity_authoring_payload() {
        let mut invalid_age = sample_request();
        invalid_age.min_age_years = Some(18);
        invalid_age.max_age_years = Some(6);
        assert!(invalid_age.normalize().is_err());

        let mut invalid_slug = sample_request();
        invalid_slug.slug = Some("Bad Slug!".to_string());
        assert!(invalid_slug.normalize().is_err());

        let mut negative_price = sample_request();
        negative_price.price_minor = -1;
        assert!(negative_price.normalize().is_err());
    }

    #[test]
    fn validates_group_capacity() {
        let valid = GroupUpsertRequest {
            name: "Grupa A".to_string(),
            schedule_label: None,
            capacity: 8,
            starts_on: None,
            ends_on: None,
            is_active: true,
            instructor_member_id: None,
            allow_single_session_booking: true,
            allow_series_enrollment: false,
            series_price_minor: None,
            series_discount_percent: 0,
            meeting_url: None,
            meeting_password: None,
            meeting_instructions: None,
        };
        assert!(valid.validate().is_ok());

        let zero = GroupUpsertRequest {
            capacity: 0,
            ..valid
        };
        assert!(zero.validate().is_err());
    }

    #[test]
    fn validates_public_image_urls_and_text_bounds() {
        assert!(is_valid_public_image_url("/uploads/550e8400-e29b-41d4-a716-446655440000.jpg"));
        assert!(is_valid_public_image_url("/images/activity-tennis.jpg"));
        assert!(!is_valid_public_image_url("/uploads/chat-abc-123.jpg"));
        assert!(!is_valid_public_image_url("https://tracker.example/pixel.png"));
        assert!(!is_valid_public_image_url("data:image/png;base64,AAAA"));
        assert!(!is_valid_public_image_url("/api/v1/auth/logout"));
        assert!(!is_valid_public_image_url("/uploads/../secret.jpg"));

        let mut oversized_city = sample_request();
        oversized_city.city = Some("a".repeat(101));
        assert!(oversized_city.normalize().is_err());

        let mut oversized_price = sample_request();
        oversized_price.price_minor = MAX_PRICE_MINOR + 1;
        assert!(oversized_price.normalize().is_err());

        let mut bad_cover = sample_request();
        bad_cover.cover_image_url = Some("https://evil.example/track.jpg".to_string());
        assert!(bad_cover.normalize().is_err());
    }

    #[test]
    fn validates_activity_translations() {
        let mut with_en = sample_request();
        with_en.locale = Some(" PL ".to_string());
        with_en.translations = vec![ActivityTranslationDto {
            locale: " EN ".to_string(),
            title: " Ceramics for kids ".to_string(),
            summary: " Creative workshop ".to_string(),
            description: " Full description ".to_string(),
        }];
        let normalized = with_en.normalize().expect("valid translation");
        assert_eq!(normalized.locale, "pl");
        assert_eq!(normalized.translations.len(), 1);
        assert_eq!(normalized.translations[0].locale, "en");
        assert_eq!(normalized.translations[0].title, "Ceramics for kids");

        // Duplicate primary locale rejected
        let mut dup_primary = sample_request();
        dup_primary.translations = vec![ActivityTranslationDto {
            locale: "pl".to_string(),
            title: "T".to_string(),
            summary: "S".to_string(),
            description: "D".to_string(),
        }];
        assert!(dup_primary.normalize().is_err());

        // Invalid locale code rejected
        let mut bad_locale = sample_request();
        bad_locale.translations = vec![ActivityTranslationDto {
            locale: "english".to_string(),
            title: "T".to_string(),
            summary: "S".to_string(),
            description: "D".to_string(),
        }];
        assert!(bad_locale.normalize().is_err());

        // Missing description rejected
        let mut empty_desc = sample_request();
        empty_desc.translations = vec![ActivityTranslationDto {
            locale: "en".to_string(),
            title: "T".to_string(),
            summary: "S".to_string(),
            description: "   ".to_string(),
        }];
        assert!(empty_desc.normalize().is_err());
    }
}
