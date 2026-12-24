//! Shared marketplace DTOs, filter queries, validation, and display formatters
//! used by both the Axum API and the Leptos frontend.

use serde::{Deserialize, Serialize};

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

    pub const fn label_pl(self) -> &'static str {
        match self {
            Self::InPerson => "Stacjonarnie",
            Self::Online => "Online",
            Self::Hybrid => "Hybrydowo",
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

    pub const fn suffix_pl(self) -> &'static str {
        match self {
            Self::Session => "/ zajęcia",
            Self::Week => "/ tydzień",
            Self::Month => "/ miesiąc",
            Self::Year => "/ rok",
            Self::Course => "/ kurs",
            Self::Workshop => "/ warsztat",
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

impl ActivitySort {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Featured => "featured",
            Self::Nearest => "nearest",
            Self::Newest => "newest",
            Self::PriceAsc => "price_asc",
            Self::PriceDesc => "price_desc",
        }
    }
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
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerSummary {
    #[serde(default)]
    pub user_id: Option<String>,
    pub slug: String,
    pub display_name: String,
    pub bio: Option<String>,
    pub website_url: Option<String>,
    pub city: Option<String>,
    pub verified: bool,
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
    pub delivery_mode: DeliveryModeDto,
    pub currency: String,
    pub price_minor: i64,
    pub price_unit: PriceUnitDto,
    pub min_age_years: Option<i16>,
    pub max_age_years: Option<i16>,
    pub city: Option<String>,
    pub cover_image_url: Option<String>,
    pub is_featured: bool,
    pub next_schedule_label: Option<String>,
    pub active_group_count: i64,
    pub total_capacity: i64,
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
    pub upcoming_sessions: Vec<ActivitySessionDto>,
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
    pub locale: String,
    pub currency: String,
    pub price_minor: i64,
    pub price_unit: PriceUnitDto,
    pub min_age_years: Option<i16>,
    pub max_age_years: Option<i16>,
    pub country_code: String,
    pub city: Option<String>,
    pub address_line: Option<String>,
    pub timezone: String,
    pub cover_image_url: Option<String>,
    #[serde(default)]
    pub gallery_images: Vec<String>,
    pub is_featured: bool,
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
    pub avatar_url: Option<String>,
    pub average_rating: Option<f64>,
    pub reviews_count: i64,
    pub activities: Vec<ActivitySummary>,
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

/// Formats integer minor-unit monetary amounts cleanly for UI presentation.
pub fn format_price_minor(price_minor: i64, currency: &str) -> String {
    let major = price_minor / 100;
    let minor = (price_minor % 100).abs();
    let sign = if price_minor < 0 && major == 0 {
        "-"
    } else {
        ""
    };

    if currency.eq_ignore_ascii_case("PLN") {
        if minor == 0 {
            format!("{sign}{major} zł")
        } else {
            format!("{sign}{major},{minor:02} zł")
        }
    } else {
        let code = currency.to_ascii_uppercase();
        if minor == 0 {
            format!("{sign}{major} {code}")
        } else {
            format!("{sign}{major}.{minor:02} {code}")
        }
    }
}

/// Formats optional min/max age bounds into concise Polish display copy.
pub fn format_age_range_pl(min_age: Option<i16>, max_age: Option<i16>) -> Option<String> {
    match (min_age, max_age) {
        (Some(min), Some(max)) => Some(format!("{min}–{max} lat")),
        (Some(18), None) => Some("Dorośli 18+".to_string()),
        (Some(min), None) => Some(format!("{min}+ lat")),
        (None, Some(max)) => Some(format!("do {max} lat")),
        (None, None) => None,
    }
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

fn is_iso_date(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    bytes.len() == 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes
            .iter()
            .enumerate()
            .all(|(i, b)| i == 4 || i == 7 || b.is_ascii_digit())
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
    fn formats_pln_and_foreign_currencies() {
        assert_eq!(format_price_minor(9500, "PLN"), "95 zł");
        assert_eq!(format_price_minor(12950, "PLN"), "129,50 zł");
        assert_eq!(format_price_minor(0, "PLN"), "0 zł");
        assert_eq!(format_price_minor(2500, "EUR"), "25 EUR");
        assert_eq!(format_price_minor(2550, "eur"), "25.50 EUR");
    }

    #[test]
    fn formats_age_ranges_in_polish() {
        assert_eq!(
            format_age_range_pl(Some(6), Some(15)),
            Some("6–15 lat".to_string())
        );
        assert_eq!(
            format_age_range_pl(Some(18), None),
            Some("Dorośli 18+".to_string())
        );
        assert_eq!(
            format_age_range_pl(Some(16), None),
            Some("16+ lat".to_string())
        );
        assert_eq!(
            format_age_range_pl(None, Some(12)),
            Some("do 12 lat".to_string())
        );
        assert_eq!(format_age_range_pl(None, None), None);
    }

    #[test]
    fn normalizes_and_validates_list_query() {
        let query = ActivityListQuery {
            q: Some("  tenis  ".to_string()),
            category: Some(" SPORT ".to_string()),
            city: Some(" Online ".to_string()),
            per_page: Some(200),
            page: Some(0),
            ..Default::default()
        };

        let normalized = query.normalize("pl").expect("valid query");
        assert_eq!(normalized.search.as_deref(), Some("tenis"));
        assert_eq!(normalized.category_slug.as_deref(), Some("sport"));
        assert_eq!(normalized.city, None);
        assert_eq!(normalized.delivery_mode, Some(DeliveryModeDto::Online));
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
