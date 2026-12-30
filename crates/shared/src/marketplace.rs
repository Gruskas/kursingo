//! Shared marketplace DTOs, filter queries, and validation
//! for the Kursingo Axum API.

use serde::{Deserialize, Serialize};

use crate::commerce::{
    CancellationPolicyDto, OrganizerAccountType, PassOfferDto, PublicInstructorDto,
};

pub const DEFAULT_PAGE: u32 = 1;
pub const DEFAULT_PER_PAGE: u32 = 12;
pub const MAX_PER_PAGE: u32 = 48;
pub const MAX_SEARCH_QUERY_LEN: usize = 120;
pub const MAX_FILTER_TOKEN_LEN: usize = 80;

/// Delivery format exposed by public marketplace endpoints.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DeliveryModeDto {
    InPerson,
    Online,
    Hybrid,
}

impl DeliveryModeDto {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::InPerson => "in_person",
            Self::Online => "online",
            Self::Hybrid => "hybrid",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "in_person" => Some(Self::InPerson),
            "online" => Some(Self::Online),
            "hybrid" => Some(Self::Hybrid),
            _ => None,
        }
    }
}

/// Schedule lifecycle type exposed by public marketplace and organizer endpoints.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActivityScheduleType {
    /// Single-date event/workshop that auto-archives after it ends.
    OneTime,
    /// Ongoing recurring classes (tutoring, dance, sports, etc.) without a fixed end date.
    #[default]
    Recurring,
    /// Fixed-term course/program that auto-archives after finishing.
    FixedTerm,
}

impl ActivityScheduleType {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::OneTime => "one_time",
            Self::Recurring => "recurring",
            Self::FixedTerm => "fixed_term",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "one_time" => Some(Self::OneTime),
            "recurring" => Some(Self::Recurring),
            "fixed_term" => Some(Self::FixedTerm),
            _ => None,
        }
    }
}

/// Pricing cadence exposed by public marketplace endpoints.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PriceUnitDto {
    Session,
    Week,
    Month,
    Year,
    Course,
    Workshop,
}

impl PriceUnitDto {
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

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "session" => Some(Self::Session),
            "week" => Some(Self::Week),
            "month" => Some(Self::Month),
            "year" => Some(Self::Year),
            "course" => Some(Self::Course),
            "workshop" => Some(Self::Workshop),
            _ => None,
        }
    }
}

/// Supported catalog sort orders.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActivitySort {
    #[default]
    Featured,
    Nearest,
    Newest,
    PriceAsc,
    PriceDesc,
}

/// Autocomplete suggestion returned by `GET /api/v1/cities`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CitySuggestion {
    pub name: String,
    pub voivodeship: Option<String>,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub activity_count: i64,
}

/// Public category metadata with live published activity count.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CategorySummary {
    pub slug: String,
    pub icon_key: String,
    pub name: String,
    pub description: Option<String>,
    pub activity_count: i64,
}

/// Public organizer summary shown on activity detail pages.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OrganizerSummary {
    #[serde(default)]
    pub user_id: Option<String>,
    pub slug: String,
    pub display_name: String,
    #[serde(default)]
    pub account_type: OrganizerAccountType,
    pub bio: Option<String>,
    pub website_url: Option<String>,
    pub city: Option<String>,
    pub verified: bool,
    #[serde(default)]
    pub sibling_discount_percent: i16,
    #[serde(default)]
    pub average_rating: Option<f64>,
    #[serde(default)]
    pub reviews_count: i64,
}

/// Compact activity card representation returned by `GET /api/v1/activities`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ActivitySummary {
    pub id: String,
    pub slug: String,
    pub title: String,
    pub summary: String,
    pub category_slug: String,
    pub category_name: String,
    pub organizer_slug: String,
    pub organizer_name: String,
    pub organizer_verified: bool,
    #[serde(default)]
    pub organizer_account_type: OrganizerAccountType,
    #[serde(default)]
    pub organizer_average_rating: Option<f64>,
    #[serde(default)]
    pub organizer_reviews_count: i64,
    pub delivery_mode: DeliveryModeDto,
    #[serde(default)]
    pub schedule_type: ActivityScheduleType,
    #[serde(default)]
    pub schedule_ends_at: Option<String>,
    pub currency: String,
    pub price_minor: i64,
    pub price_unit: PriceUnitDto,
    pub min_age_years: Option<i16>,
    pub max_age_years: Option<i16>,
    pub city: Option<String>,
    #[serde(default)]
    pub address_line: Option<String>,
    #[serde(default)]
    pub latitude: Option<f64>,
    #[serde(default)]
    pub longitude: Option<f64>,
    pub cover_image_url: Option<String>,
    pub is_featured: bool,
    pub next_schedule_label: Option<String>,
    pub active_group_count: i64,
    pub total_capacity: i64,
    #[serde(default)]
    pub cancellation_policy: CancellationPolicyDto,
    #[serde(default)]
    pub free_cancellation_hours: i32,
    #[serde(default)]
    pub sibling_discount_percent: i16,
    #[serde(default)]
    pub has_passes: bool,
    #[serde(default)]
    pub has_series_enrollment: bool,
    #[serde(default)]
    pub average_rating: Option<f64>,
    #[serde(default)]
    pub reviews_count: i64,
    #[serde(default)]
    pub distance_km: Option<f64>,
}

/// Scheduled session occurrence within a group.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActivitySessionDto {
    pub id: String,
    pub starts_at: String,
    pub ends_at: String,
    pub capacity: i32,
    /// Seats already confirmed for this session.
    pub booked_count: i32,
    /// Remaining seats (`capacity - booked_count`, clamped at zero).
    pub seats_left: i32,
    pub status: String,
    #[serde(default)]
    pub instructor: Option<PublicInstructorDto>,
    #[serde(default)]
    pub rescheduled_from_starts_at: Option<String>,
}

/// Active group offered under an activity.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActivityGroupDto {
    pub id: String,
    pub name: String,
    pub schedule_label: Option<String>,
    pub capacity: i32,
    pub starts_on: Option<String>,
    pub ends_on: Option<String>,
    #[serde(default)]
    pub instructor: Option<PublicInstructorDto>,
    #[serde(default = "default_true_mp")]
    pub allow_single_session_booking: bool,
    #[serde(default)]
    pub allow_series_enrollment: bool,
    #[serde(default)]
    pub series_price_minor: Option<i64>,
    #[serde(default)]
    pub series_discount_percent: i16,
    #[serde(default)]
    pub computed_series_total_minor: Option<i64>,
    #[serde(default)]
    pub computed_series_sessions_count: i32,
    pub upcoming_sessions: Vec<ActivitySessionDto>,
}

const fn default_true_mp() -> bool {
    true
}

/// Full activity detail returned by `GET /api/v1/activities/{slug}`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ActivityDetail {
    pub id: String,
    pub slug: String,
    pub title: String,
    pub summary: String,
    pub description: String,
    pub category_slug: String,
    pub category_name: String,
    pub organizer: OrganizerSummary,
    pub delivery_mode: DeliveryModeDto,
    #[serde(default)]
    pub schedule_type: ActivityScheduleType,
    #[serde(default)]
    pub schedule_ends_at: Option<String>,
    pub locale: String,
    #[serde(default)]
    pub available_locales: Vec<String>,
    pub currency: String,
    pub price_minor: i64,
    pub price_unit: PriceUnitDto,
    pub min_age_years: Option<i16>,
    pub max_age_years: Option<i16>,
    pub country_code: String,
    pub city: Option<String>,
    pub address_line: Option<String>,
    #[serde(default)]
    pub latitude: Option<f64>,
    #[serde(default)]
    pub longitude: Option<f64>,
    pub timezone: String,
    pub cover_image_url: Option<String>,
    #[serde(default)]
    pub gallery_images: Vec<String>,
    pub is_featured: bool,
    #[serde(default)]
    pub cancellation_policy: CancellationPolicyDto,
    #[serde(default)]
    pub free_cancellation_hours: i32,
    #[serde(default)]
    pub cancellation_note: Option<String>,
    #[serde(default)]
    pub sibling_discount_percent: i16,
    #[serde(default)]
    pub has_online_meeting_info: bool,
    #[serde(default)]
    pub online_link_reveal_minutes: i32,
    #[serde(default)]
    pub pass_offers: Vec<PassOfferDto>,
    #[serde(default)]
    pub average_rating: Option<f64>,
    #[serde(default)]
    pub reviews_count: i64,
    pub groups: Vec<ActivityGroupDto>,
}

/// Upcoming session preview on a public organizer profile.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PublicOrganizerSession {
    pub activity_slug: String,
    pub activity_title: String,
    pub cover_image_url: Option<String>,
    pub group_name: String,
    pub starts_at: String,
    pub ends_at: String,
    pub spots_left: i64,
}

/// Recent review preview on a public organizer profile.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PublicOrganizerReview {
    pub id: String,
    pub author_name: String,
    pub author_avatar_url: Option<String>,
    pub rating: i16,
    pub comment: Option<String>,
    pub created_at: String,
    pub activity_slug: String,
    pub activity_title: String,
}

/// Public organizer profile returned by `GET /api/v1/organizers/{slug}`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PublicOrganizerProfile {
    pub slug: String,
    pub display_name: String,
    #[serde(default)]
    pub account_type: OrganizerAccountType,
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
    pub verified: bool,
    #[serde(default)]
    pub sibling_discount_percent: i16,
    pub avatar_url: Option<String>,
    pub average_rating: Option<f64>,
    pub reviews_count: i64,
    pub activities: Vec<ActivitySummary>,
    #[serde(default)]
    pub team_members: Vec<PublicInstructorDto>,
    #[serde(default)]
    pub pass_offers: Vec<PassOfferDto>,
    #[serde(default)]
    pub user_id: Option<String>,
    #[serde(default)]
    pub member_since: Option<String>,
    #[serde(default)]
    pub participants_count: i64,
    #[serde(default)]
    pub upcoming_sessions: Vec<PublicOrganizerSession>,
    #[serde(default)]
    pub recent_reviews: Vec<PublicOrganizerReview>,
}

/// Single review item for an activity.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActivityReviewDto {
    pub id: String,
    pub activity_id: String,
    pub user_id: String,
    pub author_name: String,
    pub author_avatar_url: Option<String>,
    pub rating: i16,
    pub comment: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub is_own: bool,
    #[serde(default)]
    pub verified_attendance: bool,
    #[serde(default)]
    pub organizer_reply: Option<String>,
    #[serde(default)]
    pub organizer_replied_at: Option<String>,
}

/// `GET /api/v1/activities/{slug}/reviews` response.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ActivityReviewsResponse {
    pub average_rating: Option<f64>,
    pub reviews_count: i64,
    pub can_review: bool,
    #[serde(default)]
    pub can_reply_as_organizer: bool,
    pub items: Vec<ActivityReviewDto>,
}

/// Single direct review item for an organizer profile.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerReviewDto {
    pub id: String,
    pub organizer_id: String,
    pub user_id: String,
    pub author_name: String,
    pub author_avatar_url: Option<String>,
    pub rating: i16,
    pub comment: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub is_own: bool,
    #[serde(default)]
    pub verified_attendance: bool,
    #[serde(default)]
    pub organizer_reply: Option<String>,
    #[serde(default)]
    pub organizer_replied_at: Option<String>,
}

/// `GET /api/v1/organizers/{slug}/reviews` response.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OrganizerReviewsResponse {
    pub average_rating: Option<f64>,
    pub reviews_count: i64,
    pub can_review: bool,
    #[serde(default)]
    pub can_reply_as_organizer: bool,
    pub items: Vec<OrganizerReviewDto>,
}

/// `PUT /api/v1/organizer/reviews/{review_id}/reply` payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReplyReviewRequest {
    #[serde(default)]
    pub reply: Option<String>,
}

impl ReplyReviewRequest {
    pub fn normalize(self) -> Result<Option<String>, &'static str> {
        let reply = trim_non_empty(self.reply);
        if let Some(ref text) = reply
            && text.chars().count() > 2000
        {
            return Err("Odpowiedź organizatora może mieć maksymalnie 2000 znaków.");
        }
        Ok(reply)
    }
}

/// `POST /api/v1/activities/{slug}/reviews` payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpsertReviewRequest {
    pub rating: i16,
    #[serde(default)]
    pub comment: Option<String>,
}

impl UpsertReviewRequest {
    pub fn normalize(self) -> Result<(i16, Option<String>), &'static str> {
        if !(1..=5).contains(&self.rating) {
            return Err("Ocena musi mieścić się w skali od 1 do 5.");
        }
        let comment = trim_non_empty(self.comment);
        if let Some(ref c) = comment
            && c.chars().count() > 2000
        {
            return Err("Treść opinii może mieć maksymalnie 2000 znaków.");
        }
        Ok((self.rating, comment))
    }
}

/// `GET /api/v1/favorites` response.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FavoriteListResponse {
    pub items: Vec<ActivitySummary>,
}

/// `GET /api/v1/favorites/ids` response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FavoriteIdsResponse {
    pub activity_ids: Vec<String>,
}

/// `POST /api/v1/waitlist` payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WaitlistJoinRequest {
    pub session_id: String,
    pub participant_id: String,
}

/// Entry on a session waitlist.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WaitlistEntryDto {
    pub id: String,
    pub activity_id: String,
    pub activity_slug: String,
    pub activity_title: String,
    pub organizer_name: String,
    pub group_name: String,
    pub session_id: String,
    pub session_starts_at: String,
    pub session_ends_at: String,
    pub participant_id: String,
    pub participant_name: String,
    pub seats_left: i32,
    pub created_at: String,
    #[serde(default)]
    pub notified_at: Option<String>,
    #[serde(default)]
    pub queue_position: i64,
}

/// `GET /api/v1/waitlist` response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WaitlistListResponse {
    pub items: Vec<WaitlistEntryDto>,
}

/// Query string parameters accepted by `GET /api/v1/activities`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ActivityListQuery {
    pub q: Option<String>,
    pub category: Option<String>,
    pub city: Option<String>,
    pub lat: Option<f64>,
    pub lon: Option<f64>,
    pub radius_km: Option<u16>,
    pub delivery_mode: Option<DeliveryModeDto>,
    pub schedule_type: Option<ActivityScheduleType>,
    pub min_price_minor: Option<i64>,
    pub max_price_minor: Option<i64>,
    pub age: Option<i16>,
    pub featured: Option<bool>,
    pub only_available: Option<bool>,
    /// ISO weekday (1 = Monday .. 7 = Sunday).
    pub day_of_week: Option<u8>,
    /// Inclusive start date (`YYYY-MM-DD`).
    pub date_from: Option<String>,
    /// Inclusive end date (`YYYY-MM-DD`).
    pub date_to: Option<String>,
    pub sort: Option<ActivitySort>,
    pub page: Option<u32>,
    pub per_page: Option<u32>,
    pub locale: Option<String>,
}

/// Sanitized, validated query ready for SQL execution.
#[derive(Debug, Clone, PartialEq)]
pub struct NormalizedActivityQuery {
    pub search: Option<String>,
    pub category_slug: Option<String>,
    pub city: Option<String>,
    pub origin_coords: Option<(f64, f64)>,
    pub radius_km: Option<u16>,
    pub delivery_mode: Option<DeliveryModeDto>,
    pub schedule_type: Option<ActivityScheduleType>,
    pub min_price_minor: Option<i64>,
    pub max_price_minor: Option<i64>,
    pub age: Option<i16>,
    pub featured: Option<bool>,
    pub only_available: bool,
    pub day_of_week: Option<u8>,
    pub date_from: Option<String>,
    pub date_to: Option<String>,
    pub sort: ActivitySort,
    pub page: u32,
    pub per_page: u32,
    pub locale: String,
}

impl ActivityListQuery {
    /// Normalizes, clamps pagination, and validates filter invariants.
    pub fn normalize(self, default_locale: &str) -> Result<NormalizedActivityQuery, &'static str> {
        let search = trim_non_empty(self.q);
        if let Some(ref s) = search
            && s.chars().count() > MAX_SEARCH_QUERY_LEN
        {
            return Err("Zapytanie wyszukiwania jest zbyt długie (maks. 120 znaków).");
        }

        let category_slug = trim_non_empty(self.category).map(|s| s.to_ascii_lowercase());
        if let Some(ref c) = category_slug
            && c.chars().count() > MAX_FILTER_TOKEN_LEN
        {
            return Err("Nieprawidłowy identyfikator kategorii.");
        }

        let raw_city = trim_non_empty(self.city);
        if let Some(ref c) = raw_city
            && c.chars().count() > MAX_FILTER_TOKEN_LEN
        {
            return Err("Nazwa miasta jest zbyt długa.");
        }

        // Treat "online" entered into the location box as an online delivery filter.
        let (city, delivery_mode) = match raw_city {
            Some(c) if c.eq_ignore_ascii_case("online") => (
                None,
                Some(self.delivery_mode.unwrap_or(DeliveryModeDto::Online)),
            ),
            other => (other, self.delivery_mode),
        };

        let origin_coords = match (self.lat, self.lon) {
            (Some(lat), Some(lon)) => {
                if !lat.is_finite()
                    || !lon.is_finite()
                    || !(-90.0..=90.0).contains(&lat)
                    || !(-180.0..=180.0).contains(&lon)
                {
                    return Err("Nieprawidłowe współrzędne geograficzne.");
                }
                Some((lat, lon))
            }
            (None, None) => None,
            _ => return Err("Współrzędne lokalizacji wymagają jednocześnie lat i lon."),
        };

        if let Some(radius) = self.radius_km
            && !(1..=500).contains(&radius)
        {
            return Err("Promień wyszukiwania musi mieścić się w przedziale 1–500 km.");
        }

        if let Some(min_p) = self.min_price_minor
            && min_p < 0
        {
            return Err("Minimalna cena nie może być ujemna.");
        }
        if let Some(max_p) = self.max_price_minor
            && max_p < 0
        {
            return Err("Maksymalna cena nie może być ujemna.");
        }
        if let (Some(min_p), Some(max_p)) = (self.min_price_minor, self.max_price_minor)
            && min_p > max_p
        {
            return Err("Cena minimalna nie może być większa niż maksymalna.");
        }

        if let Some(age) = self.age
            && !(0..=120).contains(&age)
        {
            return Err("Wiek uczestnika musi mieścić się w przedziale 0–120 lat.");
        }

        if let Some(dow) = self.day_of_week
            && !(1..=7).contains(&dow)
        {
            return Err("Nieprawidłowy dzień tygodnia (wybierz od poniedziałku do niedzieli).");
        }

        let date_from = trim_non_empty(self.date_from);
        let date_to = trim_non_empty(self.date_to);
        if let Some(ref d) = date_from
            && !is_iso_date(d)
        {
            return Err("Nieprawidłowy format daty początkowej (RRRR-MM-DD).");
        }
        if let Some(ref d) = date_to
            && !is_iso_date(d)
        {
            return Err("Nieprawidłowy format daty końcowej (RRRR-MM-DD).");
        }
        if let (Some(from), Some(to)) = (&date_from, &date_to)
            && from > to
        {
            return Err("Data początkowa nie może być późniejsza niż końcowa.");
        }

        let page = self.page.unwrap_or(DEFAULT_PAGE).max(1);
        let per_page = self
            .per_page
            .unwrap_or(DEFAULT_PER_PAGE)
            .clamp(1, MAX_PER_PAGE);

        let locale = trim_non_empty(self.locale)
            .filter(|l| l.len() <= 16)
            .map(|l| l.to_ascii_lowercase())
            .unwrap_or_else(|| default_locale.to_ascii_lowercase());

        Ok(NormalizedActivityQuery {
            search,
            category_slug,
            city,
            origin_coords,
            radius_km: self.radius_km,
            delivery_mode,
            schedule_type: self.schedule_type,
            min_price_minor: self.min_price_minor,
            max_price_minor: self.max_price_minor,
            age: self.age,
            featured: self.featured,
            only_available: self.only_available.unwrap_or(false),
            day_of_week: self.day_of_week,
            date_from,
            date_to,
            sort: self.sort.unwrap_or_default(),
            page,
            per_page,
            locale,
        })
    }
}

/// Paginated response returned by `GET /api/v1/activities`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ActivityListResponse {
    pub items: Vec<ActivitySummary>,
    pub total: i64,
    pub page: u32,
    pub per_page: u32,
    pub total_pages: u32,
    pub available_cities: Vec<String>,
}

/// Validates a public URL slug before querying the database.
pub fn is_valid_slug(slug: &str) -> bool {
    let len = slug.len();
    (1..=120).contains(&len)
        && slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && !slug.starts_with('-')
        && !slug.ends_with('-')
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

fn is_iso_date(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.len() != 10
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || !bytes
            .iter()
            .enumerate()
            .all(|(i, b)| i == 4 || i == 7 || b.is_ascii_digit())
    {
        return false;
    }
    let Ok(year) = raw[0..4].parse::<i32>() else {
        return false;
    };
    let Ok(month) = raw[5..7].parse::<u32>() else {
        return false;
    };
    let Ok(day) = raw[8..10].parse::<u32>() else {
        return false;
    };
    if !(1900..=2200).contains(&year) {
        return false;
    }
    days_in_month(year, month).is_some_and(|max_day| (1..=max_day).contains(&day))
}

fn trim_non_empty(value: Option<String>) -> Option<String> {
    value
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_and_validates_list_query() {
        let query = ActivityListQuery {
            q: Some("  tenis  ".to_string()),
            category: Some(" SPORT ".to_string()),
            city: Some(" Online ".to_string()),
            schedule_type: Some(ActivityScheduleType::OneTime),
            per_page: Some(200),
            page: Some(0),
            ..Default::default()
        };

        let normalized = query.normalize("pl").expect("valid query");
        assert_eq!(normalized.search.as_deref(), Some("tenis"));
        assert_eq!(normalized.category_slug.as_deref(), Some("sport"));
        assert_eq!(normalized.city, None);
        assert_eq!(normalized.delivery_mode, Some(DeliveryModeDto::Online));
        assert_eq!(normalized.schedule_type, Some(ActivityScheduleType::OneTime));
        assert_eq!(ActivityScheduleType::parse("fixed_term"), Some(ActivityScheduleType::FixedTerm));
        assert_eq!(ActivityScheduleType::parse("recurring"), Some(ActivityScheduleType::Recurring));
        assert_eq!(ActivityScheduleType::parse("one_time"), Some(ActivityScheduleType::OneTime));
        assert_eq!(ActivityScheduleType::parse("unknown"), None);
        assert_eq!(normalized.page, 1);
        assert_eq!(normalized.per_page, MAX_PER_PAGE);
        assert_eq!(normalized.sort, ActivitySort::Featured);
    }

    #[test]
    fn rejects_invalid_price_and_age_filters() {
        let inverted_price = ActivityListQuery {
            min_price_minor: Some(20000),
            max_price_minor: Some(10000),
            ..Default::default()
        };
        assert!(inverted_price.normalize("pl").is_err());

        let negative_price = ActivityListQuery {
            min_price_minor: Some(-100),
            ..Default::default()
        };
        assert!(negative_price.normalize("pl").is_err());

        let invalid_age = ActivityListQuery {
            age: Some(150),
            ..Default::default()
        };
        assert!(invalid_age.normalize("pl").is_err());

        let half_coords = ActivityListQuery {
            lat: Some(52.23),
            lon: None,
            ..Default::default()
        };
        assert!(half_coords.normalize("pl").is_err());

        let invalid_radius = ActivityListQuery {
            radius_km: Some(0),
            ..Default::default()
        };
        assert!(invalid_radius.normalize("pl").is_err());

        let valid_nearby = ActivityListQuery {
            lat: Some(52.2297),
            lon: Some(21.0122),
            radius_km: Some(20),
            sort: Some(ActivitySort::Nearest),
            ..Default::default()
        }
        .normalize("pl")
        .expect("valid proximity query");
        assert_eq!(valid_nearby.origin_coords, Some((52.2297, 21.0122)));
        assert_eq!(valid_nearby.radius_km, Some(20));
        assert_eq!(valid_nearby.sort, ActivitySort::Nearest);
    }

    #[test]
    fn validates_real_calendar_iso_dates() {
        assert!(is_iso_date("2024-02-29"));
        assert!(is_iso_date("2026-12-31"));
        assert!(!is_iso_date("2026-02-29"));
        assert!(!is_iso_date("2026-02-31"));
        assert!(!is_iso_date("9999-99-99"));
        assert!(!is_iso_date("2026-13-01"));
        assert!(!is_iso_date("2026-00-10"));
        assert!(!is_iso_date("1899-01-01"));

        let bad_date = ActivityListQuery {
            date_from: Some("2026-02-31".to_string()),
            ..Default::default()
        };
        assert!(bad_date.normalize("pl").is_err());
    }

    #[test]
    fn validates_public_slugs() {
        assert!(is_valid_slug("tenis-mokotow-2026"));
        assert!(!is_valid_slug(""));
        assert!(!is_valid_slug("-leading"));
        assert!(!is_valid_slug("UpperCase"));
        assert!(!is_valid_slug("has space"));
    }

    #[test]
    fn normalizes_organizer_review_reply() {
        assert_eq!(
            ReplyReviewRequest {
                reply: Some("  Dziękujemy za udział!  ".to_string())
            }
            .normalize(),
            Ok(Some("Dziękujemy za udział!".to_string()))
        );
        assert_eq!(
            ReplyReviewRequest {
                reply: Some("   ".to_string())
            }
            .normalize(),
            Ok(None)
        );
        assert_eq!(ReplyReviewRequest { reply: None }.normalize(), Ok(None));
        assert!(
            ReplyReviewRequest {
                reply: Some("a".repeat(2001))
            }
            .normalize()
            .is_err()
        );
    }
}
