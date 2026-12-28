//! Organizer workspace API (`/api/v1/organizer/*`): profile, activities, groups,
//! sessions, and activity rosters.

use std::collections::HashMap;

use anyhow::anyhow;
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use chrono::{DateTime, Datelike, Duration, NaiveDate, NaiveDateTime, NaiveTime, Utc};
use kursingo_shared::{
    auth::{
        AccountRole, AuthUserResponse, contains_forbidden_invisible_chars,
        normalize_and_validate_email, normalize_and_validate_optional_phone,
    },
    booking::BookingStatus,
    marketplace::{DeliveryModeDto, PriceUnitDto, is_valid_slug},
    organizer::{
        ActivityStatusDto, ActivityTranslationDto, ActivityUpsertRequest, GroupUpsertRequest,
        MAX_BIO_CHARS, MAX_CITY_CHARS, NormalizedActivityUpsert, OrganizerActivityDetail,
        OrganizerActivityListResponse, OrganizerActivitySummary, OrganizerDailyBookings,
        OrganizerDashboardEvent, OrganizerDashboardKpis, OrganizerDashboardResponse,
        OrganizerDashboardSession, OrganizerGroupDto, OrganizerProfileDto, OrganizerProfileUpdate,
        OrganizerRosterEntry, OrganizerRosterResponse, OrganizerSessionDto,
        RecurringSessionsRequest, SessionCreateRequest, UpdateBookingStatusRequest,
        is_valid_public_image_url, slugify,
    },
};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    auth::extractors::{AuthenticatedUser, require_role},
    error::AppError,
    routes::{bookings as booking_routes, chat as chat_routes},
    state::AppState,
};

/// Upper bound on numeric slug suffixes before giving up.
pub(crate) const MAX_SLUG_ATTEMPTS: u32 = 1_000;

/// Longest generated base slug; leaves room for a numeric suffix within the 120-char limit.
const MAX_BASE_SLUG_LEN: usize = 100;
const MAX_ACTIVITIES_PER_ORGANIZER: i64 = 100;
const MAX_GROUPS_PER_ACTIVITY: i64 = 50;
const MAX_UPCOMING_SESSIONS_PER_GROUP: i64 = 500;

macro_rules! activity_summary_select {
    () => {
        "SELECT
    a.id,
    a.slug,
    a.locale,
    a.title,
    a.summary,
    a.description,
    a.status,
    c.slug AS category_slug,
    COALESCE(t_pl.name, c.slug) AS category_name,
    a.delivery_mode,
    a.price_unit,
    a.price_minor,
    a.currency,
    a.min_age_years,
    a.max_age_years,
    a.city,
    a.address_line,
    a.cover_image_url,
    ARRAY(
        SELECT ai.image_url
        FROM activity_images ai
        WHERE ai.activity_id = a.id
        ORDER BY ai.sort_order ASC, ai.created_at ASC
    ) AS gallery_images,
    a.is_featured,
    (
        SELECT COUNT(*)::BIGINT
        FROM activity_groups g
        WHERE g.activity_id = a.id
    ) AS groups_count,
    (
        SELECT COUNT(*)::BIGINT
        FROM activity_sessions s
        INNER JOIN activity_groups g ON g.id = s.group_id
        WHERE g.activity_id = a.id
          AND s.status = 'scheduled'
          AND s.starts_at > NOW()
    ) AS upcoming_sessions_count,
    (
        SELECT COUNT(*)::BIGINT
        FROM bookings b
        WHERE b.activity_id = a.id AND b.status IN ('confirmed', 'attended')
    ) AS bookings_count,
    a.published_at,
    a.updated_at
 FROM activities a
 INNER JOIN categories c ON c.id = a.category_id
 LEFT JOIN category_translations t_pl
    ON t_pl.category_id = c.id AND t_pl.locale = 'pl'"
    };
}

const ACTIVITY_LIST_QUERY: &str = concat!(
    activity_summary_select!(),
    " WHERE a.organizer_id = $1
      ORDER BY a.updated_at DESC, a.created_at DESC
      LIMIT 200"
);

const ACTIVITY_DETAIL_QUERY: &str = concat!(
    activity_summary_select!(),
    " WHERE a.id = $1 AND a.organizer_id = $2"
);

fn require_db(state: &AppState) -> Result<&PgPool, AppError> {
    state.db.as_ref().ok_or_else(|| {
        AppError::ServiceUnavailable(
            "Panel organizatora wymaga bazy danych, która nie jest obecnie skonfigurowana."
                .to_string(),
        )
    })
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

fn parse_user_id(raw: &str) -> Result<Uuid, AppError> {
    Uuid::parse_str(raw).map_err(|err| AppError::Internal(err.into()))
}

fn parse_path_id(raw: &str) -> Result<Uuid, AppError> {
    Uuid::parse_str(raw).map_err(|_| AppError::NotFound)
}

/// Builds the base slug for generated activity/organizer addresses, capped to a safe length.
pub(crate) fn base_slug(input: &str) -> String {
    let mut slug = slugify(input);
    if slug.len() > MAX_BASE_SLUG_LEN {
        slug.truncate(MAX_BASE_SLUG_LEN);
        while slug.ends_with('-') {
            slug.pop();
        }
    }
    if slug.is_empty() {
        "zajecia".to_string()
    } else {
        slug
    }
}

/// Returns the slug for a uniqueness attempt (`0` = base, `1` = `-2`, `2` = `-3`, ...).
pub(crate) fn slug_candidate(base: &str, attempt: u32) -> String {
    if attempt == 0 {
        base.to_string()
    } else {
        format!("{base}-{}", attempt + 1)
    }
}

fn trim_optional(value: Option<String>) -> Option<String> {
    value
        .map(|raw| raw.trim().to_string())
        .filter(|trimmed| !trimmed.is_empty())
}

#[derive(sqlx::FromRow)]
struct ProfileRow {
    id: Uuid,
    slug: String,
    display_name: String,
    tagline: Option<String>,
    bio: Option<String>,
    website_url: Option<String>,
    city: Option<String>,
    banner_image_url: Option<String>,
    phone: Option<String>,
    contact_email: Option<String>,
    instagram_url: Option<String>,
    facebook_url: Option<String>,
    verified: bool,
    verification_status: String,
    default_currency: String,
    commission_bps: i32,
    created_at: DateTime<Utc>,
}

fn require_organizer_not_suspended(profile: &ProfileRow) -> Result<(), AppError> {
    if matches!(profile.verification_status.as_str(), "suspended" | "rejected") {
        return Err(AppError::Forbidden(
            "Profil organizatora został zawieszony lub odrzucony przez administratora.".to_string(),
        ));
    }
    Ok(())
}

impl ProfileRow {
    fn into_dto(self) -> OrganizerProfileDto {
        OrganizerProfileDto {
            slug: self.slug,
            display_name: self.display_name,
            tagline: self.tagline,
            bio: self.bio,
            website_url: self.website_url,
            city: self.city,
            banner_image_url: self.banner_image_url,
            phone: self.phone,
            contact_email: self.contact_email,
            instagram_url: self.instagram_url,
            facebook_url: self.facebook_url,
            verified: self.verified,
            default_currency: self.default_currency,
            commission_bps: self.commission_bps,
            member_since: Some(self.created_at.to_rfc3339()),
        }
    }
}

async fn fetch_profile(pool: &PgPool, user_id: Uuid) -> Result<Option<ProfileRow>, AppError> {
    sqlx::query_as::<_, ProfileRow>(
        "SELECT
            id,
            slug,
            display_name,
            tagline,
            bio,
            website_url,
            city,
            banner_image_url,
            phone,
            contact_email,
            instagram_url,
            facebook_url,
            (verified_at IS NOT NULL) AS verified,
            verification_status,
            default_currency,
            commission_bps,
            created_at
         FROM organizer_profiles
         WHERE user_id = $1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))
}

/// Creates the organizer profile for an account that registered before organizers existed.
async fn create_profile(pool: &PgPool, user_id: Uuid, display_name: &str) -> Result<(), AppError> {
    let base = base_slug(display_name);
    for attempt in 0..MAX_SLUG_ATTEMPTS {
        let candidate = slug_candidate(&base, attempt);
        let result = sqlx::query(
            "INSERT INTO organizer_profiles
                (user_id, slug, display_name, city, country_code, default_currency, verified_at)
             VALUES ($1, $2, $3, NULL, 'PL', 'PLN', NULL)
             ON CONFLICT (user_id) DO NOTHING",
        )
        .bind(user_id)
        .bind(&candidate)
        .bind(display_name)
        .execute(pool)
        .await;

        match result {
            Ok(_) => return Ok(()),
            // Another organizer already owns this slug: try the next numeric suffix.
            Err(sqlx::Error::Database(db_err)) if db_err.code().as_deref() == Some("23505") => {
                continue;
            }
            Err(err) => return Err(AppError::Internal(err.into())),
        }
    }

    Err(AppError::Internal(anyhow!(
        "could not allocate a unique organizer slug"
    )))
}

async fn load_or_create_profile(
    pool: &PgPool,
    user: &AuthUserResponse,
) -> Result<ProfileRow, AppError> {
    let user_id = parse_user_id(&user.id)?;
    if let Some(profile) = fetch_profile(pool, user_id).await? {
        return Ok(profile);
    }

    create_profile(pool, user_id, &user.display_name).await?;
    fetch_profile(pool, user_id)
        .await?
        .ok_or_else(|| AppError::Internal(anyhow!("organizer profile missing after creation")))
}

/// `GET /api/v1/organizer/profile`
pub async fn get_profile(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<OrganizerProfileDto>, AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let profile = load_or_create_profile(pool, &user).await?;
    Ok(Json(profile.into_dto()))
}

struct NormalizedProfileUpdate {
    slug: Option<String>,
    display_name: String,
    tagline: Option<String>,
    bio: Option<String>,
    website_url: Option<String>,
    city: Option<String>,
    banner_image_url: Option<String>,
    phone: Option<String>,
    contact_email: Option<String>,
    instagram_url: Option<String>,
    facebook_url: Option<String>,
}

fn validate_http_url(
    raw: Option<String>,
    field_label: &str,
    allowed_domains: Option<&[&str]>,
) -> Result<Option<String>, AppError> {
    let trimmed = trim_optional(raw);
    if let Some(url) = &trimmed {
        if url.chars().count() > 300 {
            return Err(AppError::BadRequest(format!(
                "Adres {field_label} jest za długi (maks. 300 znaków)."
            )));
        }
        if url.chars().any(|ch| ch.is_control() || ch.is_whitespace()) {
            return Err(AppError::BadRequest(format!(
                "Adres {field_label} zawiera niedozwolone znaki."
            )));
        }
        let lower = url.to_ascii_lowercase();
        let rest = lower
            .strip_prefix("https://")
            .or_else(|| lower.strip_prefix("http://"))
            .ok_or_else(|| {
                AppError::BadRequest(format!(
                    "Adres {field_label} musi zaczynać się od http:// lub https://."
                ))
            })?;
        let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
        if authority.is_empty() || authority.contains('@') {
            return Err(AppError::BadRequest(format!(
                "Podaj poprawny adres {field_label}."
            )));
        }
        let host = authority.split(':').next().unwrap_or("");
        if host.is_empty() || !host.contains('.') || host.starts_with('.') || host.ends_with('.') {
            return Err(AppError::BadRequest(format!(
                "Podaj poprawny adres {field_label}."
            )));
        }
        if let Some(domains) = allowed_domains {
            let matches_domain = domains
                .iter()
                .any(|d| host == *d || host.ends_with(&format!(".{d}")));
            if !matches_domain {
                return Err(AppError::BadRequest(format!(
                    "Adres {field_label} musi wskazywać oficjalną domenę serwisu."
                )));
            }
        }
    }
    Ok(trimmed)
}

fn normalize_profile_update(
    payload: OrganizerProfileUpdate,
) -> Result<NormalizedProfileUpdate, AppError> {
    let display_name = payload.display_name.trim().to_string();
    if !(2..=100).contains(&display_name.chars().count()) {
        return Err(AppError::BadRequest(
            "Nazwa organizatora musi mieć od 2 do 100 znaków.".to_string(),
        ));
    }
    if contains_forbidden_invisible_chars(&display_name) {
        return Err(AppError::BadRequest(
            "Nazwa organizatora zawiera niedozwolone znaki sterujące.".to_string(),
        ));
    }

    let slug = trim_optional(payload.slug).map(|s| s.to_ascii_lowercase());
    if let Some(ref s) = slug
        && !is_valid_slug(s)
    {
        return Err(AppError::BadRequest(
            "Adres profilu (slug) może zawierać tylko małe litery, cyfry i myślniki.".to_string(),
        ));
    }

    let tagline = trim_optional(payload.tagline);
    if let Some(ref t) = tagline
        && t.chars().count() > 140
    {
        return Err(AppError::BadRequest(
            "Nagłówek może mieć maksymalnie 140 znaków.".to_string(),
        ));
    }

    let banner_image_url = trim_optional(payload.banner_image_url);
    if let Some(ref url) = banner_image_url
        && !is_valid_public_image_url(url)
    {
        return Err(AppError::BadRequest(
            "Nieprawidłowy adres obrazka banera.".to_string(),
        ));
    }

    let bio = trim_optional(payload.bio);
    if bio.as_ref().is_some_and(|b| b.chars().count() > MAX_BIO_CHARS) {
        return Err(AppError::BadRequest(
            "Opis organizatora może mieć maksymalnie 5 000 znaków.".to_string(),
        ));
    }

    let city = trim_optional(payload.city);
    if city.as_ref().is_some_and(|c| c.chars().count() > MAX_CITY_CHARS) {
        return Err(AppError::BadRequest(
            "Nazwa miasta może mieć maksymalnie 100 znaków.".to_string(),
        ));
    }

    let phone = normalize_and_validate_optional_phone(payload.phone.as_deref())
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    let contact_email = match trim_optional(payload.contact_email) {
        Some(raw) => {
            if raw.chars().count() > 160 {
                return Err(AppError::BadRequest(
                    "Podaj poprawny adres e-mail kontaktowy.".to_string(),
                ));
            }
            Some(
                normalize_and_validate_email(&raw)
                    .map_err(|_| AppError::BadRequest("Podaj poprawny adres e-mail kontaktowy.".to_string()))?,
            )
        }
        None => None,
    };

    let website_url = validate_http_url(payload.website_url, "strony internetowej", None)?;
    let instagram_url = validate_http_url(
        payload.instagram_url,
        "Instagram",
        Some(&["instagram.com", "instagr.am"]),
    )?;
    let facebook_url = validate_http_url(
        payload.facebook_url,
        "Facebook",
        Some(&["facebook.com", "fb.com", "fb.me"]),
    )?;

    Ok(NormalizedProfileUpdate {
        slug,
        display_name,
        tagline,
        bio,
        website_url,
        city,
        banner_image_url,
        phone,
        contact_email,
        instagram_url,
        facebook_url,
    })
}

/// `PUT /api/v1/organizer/profile`
pub async fn update_profile(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Json(payload): Json<OrganizerProfileUpdate>,
) -> Result<Json<OrganizerProfileDto>, AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let update = normalize_profile_update(payload)?;
    let existing = load_or_create_profile(pool, &user).await?;
    require_organizer_not_suspended(&existing)?;

    let next_slug = update.slug.unwrap_or_else(|| existing.slug.clone());
    if next_slug != existing.slug {
        let taken = sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM organizer_profiles WHERE slug = $1 AND id <> $2)",
        )
        .bind(&next_slug)
        .bind(existing.id)
        .fetch_one(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
        if taken {
            return Err(AppError::Conflict(
                "Ten adres profilu jest już zajęty.".to_string(),
            ));
        }
    }

    let updated = sqlx::query_as::<_, ProfileRow>(
        "UPDATE organizer_profiles
         SET slug = $2,
             display_name = $3,
             tagline = $4,
             bio = $5,
             website_url = $6,
             city = $7,
             banner_image_url = $8,
             phone = $9,
             contact_email = $10,
             instagram_url = $11,
             facebook_url = $12
         WHERE id = $1
         RETURNING
            id,
            slug,
            display_name,
            tagline,
            bio,
            website_url,
            city,
            banner_image_url,
            phone,
            contact_email,
            instagram_url,
            facebook_url,
            (verified_at IS NOT NULL) AS verified,
            verification_status,
            default_currency,
            commission_bps,
            created_at",
    )
    .bind(existing.id)
    .bind(&next_slug)
    .bind(&update.display_name)
    .bind(update.tagline)
    .bind(update.bio)
    .bind(update.website_url)
    .bind(update.city)
    .bind(update.banner_image_url)
    .bind(update.phone)
    .bind(update.contact_email)
    .bind(update.instagram_url)
    .bind(update.facebook_url)
    .fetch_one(pool)
    .await
    .map_err(|err| match err {
        sqlx::Error::Database(db_err) if db_err.code().as_deref() == Some("23505") => {
            AppError::Conflict("Ten adres profilu jest już zajęty.".to_string())
        }
        other => AppError::Internal(other.into()),
    })?;

    Ok(Json(updated.into_dto()))
}

#[derive(sqlx::FromRow)]
struct OrganizerActivityRow {
    id: Uuid,
    slug: String,
    locale: String,
    title: String,
    summary: String,
    description: String,
    status: String,
    category_slug: String,
    category_name: String,
    delivery_mode: String,
    price_unit: String,
    price_minor: i64,
    currency: String,
    min_age_years: Option<i16>,
    max_age_years: Option<i16>,
    city: Option<String>,
    address_line: Option<String>,
    cover_image_url: Option<String>,
    gallery_images: Vec<String>,
    is_featured: bool,
    groups_count: i64,
    upcoming_sessions_count: i64,
    bookings_count: i64,
    published_at: Option<DateTime<Utc>>,
    updated_at: DateTime<Utc>,
}

#[derive(sqlx::FromRow)]
struct ActivityTranslationRow {
    activity_id: Uuid,
    locale: String,
    title: String,
    summary: String,
    description: String,
}

fn map_activity_row(
    row: OrganizerActivityRow,
    translations: Vec<ActivityTranslationDto>,
) -> Result<OrganizerActivitySummary, AppError> {
    let status = ActivityStatusDto::parse(&row.status)
        .ok_or_else(|| AppError::Internal(anyhow!("invalid activity status in DB")))?;
    let delivery_mode = DeliveryModeDto::parse(&row.delivery_mode)
        .ok_or_else(|| AppError::Internal(anyhow!("invalid delivery_mode in DB")))?;
    let price_unit = PriceUnitDto::parse(&row.price_unit)
        .ok_or_else(|| AppError::Internal(anyhow!("invalid price_unit in DB")))?;

    Ok(OrganizerActivitySummary {
        id: row.id.to_string(),
        slug: row.slug,
        locale: row.locale,
        title: row.title,
        summary: row.summary,
        description: row.description,
        translations,
        status,
        category_slug: row.category_slug,
        category_name: row.category_name,
        delivery_mode,
        price_unit,
        price_minor: row.price_minor,
        currency: row.currency,
        min_age_years: row.min_age_years,
        max_age_years: row.max_age_years,
        city: row.city,
        address_line: row.address_line,
        cover_image_url: row.cover_image_url,
        gallery_images: row.gallery_images,
        is_featured: row.is_featured,
        groups_count: row.groups_count,
        upcoming_sessions_count: row.upcoming_sessions_count,
        bookings_count: row.bookings_count,
        published_at: row.published_at.map(|value| value.to_rfc3339()),
        updated_at: row.updated_at.to_rfc3339(),
    })
}

async fn replace_activity_gallery(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    activity_id: Uuid,
    gallery_images: &[String],
) -> Result<(), AppError> {
    sqlx::query("DELETE FROM activity_images WHERE activity_id = $1")
        .bind(activity_id)
        .execute(&mut **tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    for (idx, image_url) in gallery_images.iter().enumerate() {
        sqlx::query(
            "INSERT INTO activity_images (activity_id, image_url, sort_order)
             VALUES ($1, $2, $3)",
        )
        .bind(activity_id)
        .bind(image_url)
        .bind(i16::try_from(idx).unwrap_or(i16::MAX))
        .execute(&mut **tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    Ok(())
}

async fn load_activity_translations_map(
    pool: &PgPool,
    activity_ids: &[Uuid],
) -> Result<HashMap<Uuid, Vec<ActivityTranslationDto>>, AppError> {
    if activity_ids.is_empty() {
        return Ok(HashMap::new());
    }
    let rows = sqlx::query_as::<_, ActivityTranslationRow>(
        "SELECT activity_id, locale, title, summary, description
         FROM activity_translations
         WHERE activity_id = ANY($1)
         ORDER BY locale ASC",
    )
    .bind(activity_ids)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let mut map: HashMap<Uuid, Vec<ActivityTranslationDto>> = HashMap::new();
    for row in rows {
        map.entry(row.activity_id)
            .or_default()
            .push(ActivityTranslationDto {
                locale: row.locale,
                title: row.title,
                summary: row.summary,
                description: row.description,
            });
    }
    Ok(map)
}

async fn replace_activity_translations(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    activity_id: Uuid,
    translations: &[ActivityTranslationDto],
) -> Result<(), AppError> {
    sqlx::query("DELETE FROM activity_translations WHERE activity_id = $1")
        .bind(activity_id)
        .execute(&mut **tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    for item in translations {
        sqlx::query(
            "INSERT INTO activity_translations (activity_id, locale, title, summary, description)
             VALUES ($1, $2, $3, $4, $5)",
        )
        .bind(activity_id)
        .bind(&item.locale)
        .bind(&item.title)
        .bind(&item.summary)
        .bind(&item.description)
        .execute(&mut **tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;
    }

    Ok(())
}

async fn resolve_category_id(pool: &PgPool, slug: &str) -> Result<Uuid, AppError> {
    let category_id = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM categories WHERE slug = $1 AND is_active = TRUE",
    )
    .bind(slug)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    category_id.ok_or_else(|| {
        AppError::BadRequest("Wybrana kategoria zajęć jest nieprawidłowa.".to_string())
    })
}

async fn activity_slug_taken(
    pool: &PgPool,
    slug: &str,
    exclude_activity_id: Option<Uuid>,
) -> Result<bool, AppError> {
    sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(
            SELECT 1 FROM activities
            WHERE slug = $1 AND ($2::UUID IS NULL OR id <> $2)
         )",
    )
    .bind(slug)
    .bind(exclude_activity_id)
    .fetch_one(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))
}

async fn resolve_activity_slug(
    pool: &PgPool,
    requested: Option<String>,
    title: &str,
    exclude_activity_id: Option<Uuid>,
) -> Result<String, AppError> {
    if let Some(slug) = requested {
        if activity_slug_taken(pool, &slug, exclude_activity_id).await? {
            return Err(AppError::Conflict(
                "Ten adres (slug) zajęć jest już używany. Wybierz inny.".to_string(),
            ));
        }
        return Ok(slug);
    }

    let base = base_slug(title);
    for attempt in 0..MAX_SLUG_ATTEMPTS {
        let candidate = slug_candidate(&base, attempt);
        if !activity_slug_taken(pool, &candidate, exclude_activity_id).await? {
            return Ok(candidate);
        }
    }

    Err(AppError::Internal(anyhow!(
        "could not allocate a unique activity slug"
    )))
}

#[derive(sqlx::FromRow)]
struct OrganizerGroupRow {
    id: Uuid,
    name: String,
    schedule_label: Option<String>,
    capacity: i32,
    starts_on: Option<NaiveDate>,
    ends_on: Option<NaiveDate>,
    is_active: bool,
    chat_thread_id: Option<Uuid>,
}

#[derive(sqlx::FromRow)]
struct OrganizerSessionRow {
    id: Uuid,
    group_id: Uuid,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    capacity_override: Option<i32>,
    status: String,
    booked_count: i64,
}

async fn load_activity_detail(
    pool: &PgPool,
    organizer_id: Uuid,
    activity_id: Uuid,
) -> Result<OrganizerActivityDetail, AppError> {
    let row = sqlx::query_as::<_, OrganizerActivityRow>(ACTIVITY_DETAIL_QUERY)
        .bind(activity_id)
        .bind(organizer_id)
        .fetch_optional(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?
        .ok_or(AppError::NotFound)?;

    let activity_ids = [activity_id];
    let (translations_map, general_chat_thread_id, group_rows, session_rows) = tokio::try_join!(
        load_activity_translations_map(pool, &activity_ids),
        async {
            sqlx::query_scalar::<_, Uuid>(
                "SELECT id FROM chat_threads
                 WHERE activity_id = $1 AND thread_type = 'activity_general'",
            )
            .bind(activity_id)
            .fetch_optional(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
        async {
            sqlx::query_as::<_, OrganizerGroupRow>(
                "SELECT
                    g.id,
                    g.name,
                    g.schedule_label,
                    g.capacity,
                    g.starts_on,
                    g.ends_on,
                    g.is_active,
                    ct.id AS chat_thread_id
                 FROM activity_groups g
                 LEFT JOIN chat_threads ct
                     ON ct.group_id = g.id AND ct.thread_type = 'group'
                 WHERE g.activity_id = $1
                 ORDER BY g.created_at ASC",
            )
            .bind(activity_id)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
        async {
            sqlx::query_as::<_, OrganizerSessionRow>(
                "SELECT
                    s.id,
                    s.group_id,
                    s.starts_at,
                    s.ends_at,
                    s.capacity_override,
                    s.status,
                    (
                        SELECT COUNT(*)::BIGINT
                        FROM bookings b
                        WHERE b.session_id = s.id AND b.status = 'confirmed'
                    ) AS booked_count
                 FROM activity_sessions s
                 INNER JOIN activity_groups g ON g.id = s.group_id
                 WHERE g.activity_id = $1
                 ORDER BY s.starts_at ASC",
            )
            .bind(activity_id)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
    )?;

    let mut sessions_by_group: HashMap<Uuid, Vec<OrganizerSessionDto>> = HashMap::new();
    for session in session_rows {
        sessions_by_group
            .entry(session.group_id)
            .or_default()
            .push(OrganizerSessionDto {
                id: session.id.to_string(),
                starts_at: session.starts_at.to_rfc3339(),
                ends_at: session.ends_at.to_rfc3339(),
                capacity_override: session.capacity_override,
                status: session.status,
                booked_count: session.booked_count,
            });
    }

    let groups = group_rows
        .into_iter()
        .map(|group| OrganizerGroupDto {
            id: group.id.to_string(),
            name: group.name,
            schedule_label: group.schedule_label,
            capacity: group.capacity,
            starts_on: group.starts_on.map(|date| date.to_string()),
            ends_on: group.ends_on.map(|date| date.to_string()),
            is_active: group.is_active,
            chat_thread_id: group.chat_thread_id.map(|id| id.to_string()),
            sessions: sessions_by_group.remove(&group.id).unwrap_or_default(),
        })
        .collect();

    let translations = translations_map.get(&activity_id).cloned().unwrap_or_default();
    let activity = map_activity_row(row, translations)?;

    Ok(OrganizerActivityDetail {
        activity,
        general_chat_thread_id: general_chat_thread_id.map(|id| id.to_string()),
        groups,
    })
}

/// `GET /api/v1/organizer/activities`
pub async fn list_activities(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<OrganizerActivityListResponse>, AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let profile = load_or_create_profile(pool, &user).await?;

    let rows = sqlx::query_as::<_, OrganizerActivityRow>(ACTIVITY_LIST_QUERY)
        .bind(profile.id)
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let ids: Vec<Uuid> = rows.iter().map(|r| r.id).collect();
    let mut translations_map = load_activity_translations_map(pool, &ids).await?;

    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        let translations = translations_map.remove(&row.id).unwrap_or_default();
        items.push(map_activity_row(row, translations)?);
    }

    Ok(Json(OrganizerActivityListResponse { items }))
}

fn validate_activity_payload(
    payload: ActivityUpsertRequest,
) -> Result<NormalizedActivityUpsert, AppError> {
    payload
        .normalize()
        .map_err(|msg| AppError::BadRequest(msg.to_string()))
}

/// `POST /api/v1/organizer/activities`
pub async fn create_activity(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Json(payload): Json<ActivityUpsertRequest>,
) -> Result<(StatusCode, Json<OrganizerActivityDetail>), AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let user_id = parse_user_id(&user.id)?;
    let profile = load_or_create_profile(pool, &user).await?;
    require_organizer_not_suspended(&profile)?;
    let activity = validate_activity_payload(payload)?;
    let mut normalized_groups = Vec::with_capacity(activity.initial_groups.len());
    for group_req in activity.initial_groups {
        normalized_groups.push(normalize_group(group_req)?);
    }
    if normalized_groups.len() as i64 > MAX_GROUPS_PER_ACTIVITY {
        return Err(AppError::BadRequest(format!(
            "Jedna oferta może mieć maksymalnie {MAX_GROUPS_PER_ACTIVITY} grup."
        )));
    }
    let category_id = resolve_category_id(pool, &activity.category_slug).await?;
    let slug = resolve_activity_slug(pool, activity.slug, &activity.title, None).await?;
    let published_at = (activity.status == ActivityStatusDto::Published).then(Utc::now);

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    sqlx::query("SELECT id FROM organizer_profiles WHERE id = $1 FOR UPDATE")
        .bind(profile.id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let existing_activities: i64 =
        sqlx::query_scalar("SELECT COUNT(*)::BIGINT FROM activities WHERE organizer_id = $1")
            .bind(profile.id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    if existing_activities >= MAX_ACTIVITIES_PER_ORGANIZER {
        return Err(AppError::Conflict(format!(
            "Osiągnięto limit {MAX_ACTIVITIES_PER_ORGANIZER} ofert zajęć na jednym koncie organizatora."
        )));
    }

    let activity_id = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO activities
            (organizer_id, category_id, slug, title, summary, description, status,
             delivery_mode, locale, currency, price_minor, price_unit, min_age_years,
             max_age_years, country_code, city, address_line, timezone,
             cover_image_url, published_at)
         VALUES
             ($1, $2, $3, $4, $5, $6, $7,
              $8, $9, 'PLN', $10, $11, $12,
              $13, 'PL', $14, $15, 'Europe/Warsaw',
              $16, $17)
         RETURNING id",
    )
    .bind(profile.id)
    .bind(category_id)
    .bind(&slug)
    .bind(&activity.title)
    .bind(&activity.summary)
    .bind(&activity.description)
    .bind(activity.status.as_str())
    .bind(activity.delivery_mode.as_str())
    .bind(&activity.locale)
    .bind(activity.price_minor)
    .bind(activity.price_unit.as_str())
    .bind(activity.min_age_years)
    .bind(activity.max_age_years)
    .bind(&activity.city)
    .bind(&activity.address_line)
    .bind(&activity.cover_image_url)
    .bind(published_at)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    replace_activity_translations(&mut tx, activity_id, &activity.translations).await?;
    replace_activity_gallery(&mut tx, activity_id, &activity.gallery_images).await?;

    chat_routes::ensure_general_thread(&mut tx, activity_id, user_id).await?;

    for group in normalized_groups {
        let group_id = sqlx::query_scalar::<_, Uuid>(
            "INSERT INTO activity_groups
                (activity_id, name, schedule_label, capacity, starts_on, ends_on, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING id",
        )
        .bind(activity_id)
        .bind(&group.name)
        .bind(&group.schedule_label)
        .bind(group.capacity)
        .bind(group.starts_on)
        .bind(group.ends_on)
        .bind(group.is_active)
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        chat_routes::ensure_group_thread(&mut tx, activity_id, group_id, &group.name, user_id)
            .await?;
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let detail = load_activity_detail(pool, profile.id, activity_id).await?;
    Ok((StatusCode::CREATED, Json(detail)))
}

/// `GET /api/v1/organizer/activities/{id}`
pub async fn get_activity(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(activity_id): Path<String>,
) -> Result<Json<OrganizerActivityDetail>, AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let profile = load_or_create_profile(pool, &user).await?;
    let activity_id = parse_path_id(&activity_id)?;

    Ok(Json(
        load_activity_detail(pool, profile.id, activity_id).await?,
    ))
}

/// `PUT /api/v1/organizer/activities/{id}`
pub async fn update_activity(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(activity_id): Path<String>,
    Json(payload): Json<ActivityUpsertRequest>,
) -> Result<Json<OrganizerActivityDetail>, AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let profile = load_or_create_profile(pool, &user).await?;
    require_organizer_not_suspended(&profile)?;
    let activity_id = parse_path_id(&activity_id)?;
    let activity = validate_activity_payload(payload)?;
    let category_id = resolve_category_id(pool, &activity.category_slug).await?;
    let slug =
        resolve_activity_slug(pool, activity.slug, &activity.title, Some(activity_id)).await?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let moderation_locked_at: Option<Option<DateTime<Utc>>> = sqlx::query_scalar(
        "SELECT moderation_locked_at FROM activities WHERE id = $1 AND organizer_id = $2 FOR UPDATE",
    )
    .bind(activity_id)
    .bind(profile.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let Some(moderation_locked_at) = moderation_locked_at else {
        return Err(AppError::NotFound);
    };

    if moderation_locked_at.is_some() && activity.status == ActivityStatusDto::Published {
        return Err(AppError::Forbidden(
            "Ta oferta została ukryta przez administratora i nie może zostać ponownie opublikowana samodzielnie."
                .to_string(),
        ));
    }

    let updated_id = sqlx::query_scalar::<_, Uuid>(
        "UPDATE activities
         SET category_id = $3,
             slug = $4,
             locale = $5,
             title = $6,
             summary = $7,
             description = $8,
             status = $9,
             delivery_mode = $10,
             price_minor = $11,
             price_unit = $12,
             min_age_years = $13,
             max_age_years = $14,
             city = $15,
             address_line = $16,
             cover_image_url = $17,
             published_at = CASE
                 WHEN $9 = 'published' AND published_at IS NULL THEN NOW()
                 ELSE published_at
             END
         WHERE id = $1 AND organizer_id = $2
         RETURNING id",
    )
    .bind(activity_id)
    .bind(profile.id)
    .bind(category_id)
    .bind(&slug)
    .bind(&activity.locale)
    .bind(&activity.title)
    .bind(&activity.summary)
    .bind(&activity.description)
    .bind(activity.status.as_str())
    .bind(activity.delivery_mode.as_str())
    .bind(activity.price_minor)
    .bind(activity.price_unit.as_str())
    .bind(activity.min_age_years)
    .bind(activity.max_age_years)
    .bind(&activity.city)
    .bind(&activity.address_line)
    .bind(&activity.cover_image_url)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    replace_activity_translations(&mut tx, updated_id, &activity.translations).await?;
    replace_activity_gallery(&mut tx, updated_id, &activity.gallery_images).await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(
        load_activity_detail(pool, profile.id, updated_id).await?,
    ))
}

/// `DELETE /api/v1/organizer/activities/{id}` — deletes an activity if it has no bookings.
pub async fn delete_activity(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(activity_id): Path<String>,
) -> Result<StatusCode, AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let profile = load_or_create_profile(pool, &user).await?;
    let activity_id = parse_path_id(&activity_id)?;

    if !activity_belongs_to(pool, activity_id, profile.id).await? {
        return Err(AppError::NotFound);
    }

    let has_bookings = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM bookings WHERE activity_id = $1)",
    )
    .bind(activity_id)
    .fetch_one(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if has_bookings {
        return Err(AppError::Conflict(
            "Nie można usunąć zajęć, na które istnieją rezerwacje. Zamiast tego zarchiwizuj ofertę."
                .to_string(),
        ));
    }

    sqlx::query("DELETE FROM activities WHERE id = $1 AND organizer_id = $2")
        .bind(activity_id)
        .bind(profile.id)
        .execute(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(StatusCode::NO_CONTENT)
}

struct NormalizedGroup {
    name: String,
    schedule_label: Option<String>,
    capacity: i32,
    starts_on: Option<NaiveDate>,
    ends_on: Option<NaiveDate>,
    is_active: bool,
}

fn parse_optional_date(raw: Option<&str>) -> Result<Option<NaiveDate>, AppError> {
    match raw.map(str::trim).filter(|value| !value.is_empty()) {
        Some(value) => NaiveDate::parse_from_str(value, "%Y-%m-%d")
            .map(Some)
            .map_err(|_| {
                AppError::BadRequest(
                    "Nieprawidłowy format daty (oczekiwano RRRR-MM-DD).".to_string(),
                )
            }),
        None => Ok(None),
    }
}

fn normalize_group(payload: GroupUpsertRequest) -> Result<NormalizedGroup, AppError> {
    payload
        .validate()
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    let starts_on = parse_optional_date(payload.starts_on.as_deref())?;
    let ends_on = parse_optional_date(payload.ends_on.as_deref())?;
    if let (Some(starts_on), Some(ends_on)) = (starts_on, ends_on)
        && starts_on > ends_on
    {
        return Err(AppError::BadRequest(
            "Data rozpoczęcia nie może być późniejsza niż data zakończenia.".to_string(),
        ));
    }

    Ok(NormalizedGroup {
        name: payload.name.trim().to_string(),
        schedule_label: trim_optional(payload.schedule_label),
        capacity: payload.capacity,
        starts_on,
        ends_on,
        is_active: payload.is_active,
    })
}

#[derive(sqlx::FromRow)]
struct GroupActivityRow {
    activity_id: Uuid,
}

async fn find_group_activity(
    pool: &PgPool,
    group_id: Uuid,
    organizer_id: Uuid,
) -> Result<Uuid, AppError> {
    sqlx::query_as::<_, GroupActivityRow>(
        "SELECT g.activity_id
         FROM activity_groups g
         INNER JOIN activities a ON a.id = g.activity_id
         WHERE g.id = $1 AND a.organizer_id = $2",
    )
    .bind(group_id)
    .bind(organizer_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .map(|row| row.activity_id)
    .ok_or(AppError::NotFound)
}

async fn activity_belongs_to(
    pool: &PgPool,
    activity_id: Uuid,
    organizer_id: Uuid,
) -> Result<bool, AppError> {
    sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(
            SELECT 1 FROM activities WHERE id = $1 AND organizer_id = $2
         )",
    )
    .bind(activity_id)
    .bind(organizer_id)
    .fetch_one(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))
}

/// `POST /api/v1/organizer/activities/{id}/groups`
pub async fn create_group(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(activity_id): Path<String>,
    Json(payload): Json<GroupUpsertRequest>,
) -> Result<(StatusCode, Json<OrganizerActivityDetail>), AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let user_id = parse_user_id(&user.id)?;
    let profile = load_or_create_profile(pool, &user).await?;
    require_organizer_not_suspended(&profile)?;
    let activity_id = parse_path_id(&activity_id)?;
    let group = normalize_group(payload)?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let owned = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM activities WHERE id = $1 AND organizer_id = $2 FOR UPDATE",
    )
    .bind(activity_id)
    .bind(profile.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;
    if owned.is_none() {
        return Err(AppError::NotFound);
    }

    let existing_groups: i64 =
        sqlx::query_scalar("SELECT COUNT(*)::BIGINT FROM activity_groups WHERE activity_id = $1")
            .bind(activity_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    if existing_groups >= MAX_GROUPS_PER_ACTIVITY {
        return Err(AppError::Conflict(format!(
            "Osiągnięto limit {MAX_GROUPS_PER_ACTIVITY} grup dla jednej oferty zajęć."
        )));
    }

    let group_id = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO activity_groups
            (activity_id, name, schedule_label, capacity, starts_on, ends_on, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id",
    )
    .bind(activity_id)
    .bind(&group.name)
    .bind(&group.schedule_label)
    .bind(group.capacity)
    .bind(group.starts_on)
    .bind(group.ends_on)
    .bind(group.is_active)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    chat_routes::ensure_general_thread(&mut tx, activity_id, user_id).await?;
    chat_routes::ensure_group_thread(&mut tx, activity_id, group_id, &group.name, user_id).await?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let detail = load_activity_detail(pool, profile.id, activity_id).await?;
    Ok((StatusCode::CREATED, Json(detail)))
}

/// `PUT /api/v1/organizer/groups/{group_id}`
pub async fn update_group(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(group_id): Path<String>,
    Json(payload): Json<GroupUpsertRequest>,
) -> Result<Json<OrganizerActivityDetail>, AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let profile = load_or_create_profile(pool, &user).await?;
    require_organizer_not_suspended(&profile)?;
    let group_id = parse_path_id(&group_id)?;
    let group = normalize_group(payload)?;
    let activity_id = find_group_activity(pool, group_id, profile.id).await?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let old_capacity: i32 = sqlx::query_scalar(
        "SELECT capacity FROM activity_groups WHERE id = $1 FOR UPDATE",
    )
    .bind(group_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let inheriting_sessions: Vec<Uuid> = sqlx::query_scalar(
        "SELECT id
         FROM activity_sessions
         WHERE group_id = $1
           AND capacity_override IS NULL
           AND status = 'scheduled'
           AND starts_at > NOW()
         ORDER BY id ASC
         FOR UPDATE",
    )
    .bind(group_id)
    .fetch_all(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if group.capacity < old_capacity && !inheriting_sessions.is_empty() {
        let max_booked: i64 = sqlx::query_scalar(
            "SELECT COALESCE(MAX(cnt), 0)::BIGINT
             FROM (
                 SELECT COUNT(*) AS cnt
                 FROM bookings
                 WHERE session_id = ANY($1)
                   AND status IN ('confirmed', 'attended')
                 GROUP BY session_id
             ) sub",
        )
        .bind(&inheriting_sessions)
        .fetch_one(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        if i64::from(group.capacity) < max_booked {
            return Err(AppError::Conflict(format!(
                "Limit miejsc grupy ({}) nie może być mniejszy niż liczba zapisanych uczestników ({max_booked}) na nadchodzących terminach.",
                group.capacity
            )));
        }
    }

    sqlx::query(
        "UPDATE activity_groups
         SET name = $2,
             schedule_label = $3,
             capacity = $4,
             starts_on = $5,
             ends_on = $6,
             is_active = $7
         WHERE id = $1",
    )
    .bind(group_id)
    .bind(&group.name)
    .bind(&group.schedule_label)
    .bind(group.capacity)
    .bind(group.starts_on)
    .bind(group.ends_on)
    .bind(group.is_active)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if group.capacity > old_capacity {
        let added_seats = (group.capacity - old_capacity) as usize;
        for session_id in inheriting_sessions {
            for _ in 0..added_seats {
                if !crate::routes::engagement::promote_next_waitlist_entry(&mut tx, session_id)
                    .await?
                {
                    break;
                }
            }
        }
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(
        load_activity_detail(pool, profile.id, activity_id).await?,
    ))
}

/// `DELETE /api/v1/organizer/groups/{group_id}` — deletes an empty group with no bookings.
pub async fn delete_group(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(group_id): Path<String>,
) -> Result<Json<OrganizerActivityDetail>, AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let profile = load_or_create_profile(pool, &user).await?;
    let group_id = parse_path_id(&group_id)?;
    let activity_id = find_group_activity(pool, group_id, profile.id).await?;

    let has_bookings =
        sqlx::query_scalar::<_, bool>("SELECT EXISTS(SELECT 1 FROM bookings WHERE group_id = $1)")
            .bind(group_id)
            .fetch_one(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    if has_bookings {
        return Err(AppError::Conflict(
            "Nie można usunąć grupy, która ma zapisanych uczestników. Możesz zamknąć na nią zapisy."
                .to_string(),
        ));
    }

    sqlx::query("DELETE FROM activity_groups WHERE id = $1")
        .bind(group_id)
        .execute(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(
        load_activity_detail(pool, profile.id, activity_id).await?,
    ))
}

fn parse_clock_time(raw: &str, label: &str) -> Result<NaiveTime, AppError> {
    NaiveTime::parse_from_str(raw.trim(), "%H:%M")
        .map_err(|_| AppError::BadRequest(format!("Nieprawidłowy format godziny {label} (GG:MM).")))
}

/// `POST /api/v1/organizer/groups/{group_id}/sessions/recurring`
pub async fn create_recurring_sessions(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(group_id): Path<String>,
    Json(payload): Json<RecurringSessionsRequest>,
) -> Result<(StatusCode, Json<OrganizerActivityDetail>), AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let profile = load_or_create_profile(pool, &user).await?;
    require_organizer_not_suspended(&profile)?;
    let group_id = parse_path_id(&group_id)?;
    let activity_id = find_group_activity(pool, group_id, profile.id).await?;

    let start_date =
        NaiveDate::parse_from_str(payload.start_date.trim(), "%Y-%m-%d").map_err(|_| {
            AppError::BadRequest("Nieprawidłowa data początkowa (RRRR-MM-DD).".to_string())
        })?;
    let end_date =
        NaiveDate::parse_from_str(payload.end_date.trim(), "%Y-%m-%d").map_err(|_| {
            AppError::BadRequest("Nieprawidłowa data końcowa (RRRR-MM-DD).".to_string())
        })?;
    if end_date < start_date {
        return Err(AppError::BadRequest(
            "Data końcowa nie może być wcześniejsza niż początkowa.".to_string(),
        ));
    }
    if (end_date - start_date).num_days() > 366 {
        return Err(AppError::BadRequest(
            "Jednorazowo można wygenerować terminy na maksymalnie 12 miesięcy.".to_string(),
        ));
    }
    if payload.weekdays.is_empty() || payload.weekdays.iter().any(|d| !(1..=7).contains(d)) {
        return Err(AppError::BadRequest(
            "Wybierz co najmniej jeden dzień tygodnia.".to_string(),
        ));
    }
    let start_time = parse_clock_time(&payload.start_time, "rozpoczęcia")?;
    let end_time = parse_clock_time(&payload.end_time, "zakończenia")?;
    if end_time <= start_time {
        return Err(AppError::BadRequest(
            "Godzina zakończenia musi być późniejsza niż rozpoczęcia.".to_string(),
        ));
    }
    if let Some(capacity) = payload.capacity_override
        && !(1..=10_000).contains(&capacity)
    {
        return Err(AppError::BadRequest(
            "Liczba miejsc musi mieścić się w przedziale 1–10000.".to_string(),
        ));
    }
    if payload.timezone_offset_minutes.abs() > 14 * 60 {
        return Err(AppError::BadRequest(
            "Nieprawidłowe przesunięcie strefy czasowej.".to_string(),
        ));
    }

    let timezone: String = sqlx::query_scalar(
        "SELECT COALESCE(NULLIF(btrim(timezone), ''), 'Europe/Warsaw')
         FROM activities
         WHERE id = $1",
    )
    .bind(activity_id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .unwrap_or_else(|| "Europe/Warsaw".to_string());

    let mut local_starts: Vec<NaiveDateTime> = Vec::new();
    let mut local_ends: Vec<NaiveDateTime> = Vec::new();
    let mut day = start_date;
    while day <= end_date {
        let iso_dow = day.weekday().number_from_monday() as u8;
        if payload.weekdays.contains(&iso_dow) {
            local_starts.push(day.and_time(start_time));
            local_ends.push(day.and_time(end_time));
            if local_starts.len() > 60 {
                return Err(AppError::BadRequest(
                    "Jednorazowo możesz wygenerować maksymalnie 52 terminy. Skróć zakres dat."
                        .to_string(),
                ));
            }
        }
        day += Duration::days(1);
    }

    if local_starts.is_empty() {
        return Err(AppError::BadRequest(
            "W podanym zakresie dat nie znaleziono żadnych terminów dla wybranych dni.".to_string(),
        ));
    }

    let resolved_slots: Vec<(DateTime<Utc>, DateTime<Utc>)> = sqlx::query_as(
        "SELECT
            (u.local_start AT TIME ZONE $3) AS starts_at,
            (u.local_end AT TIME ZONE $3) AS ends_at
         FROM UNNEST($1::TIMESTAMP[], $2::TIMESTAMP[]) AS u(local_start, local_end)
         WHERE (u.local_start AT TIME ZONE $3) > NOW()
         ORDER BY 1 ASC",
    )
    .bind(&local_starts)
    .bind(&local_ends)
    .bind(&timezone)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if resolved_slots.is_empty() {
        return Err(AppError::BadRequest(
            "W podanym zakresie dat nie znaleziono żadnych przyszłych terminów dla wybranych dni."
                .to_string(),
        ));
    }
    if resolved_slots.len() > 52 {
        return Err(AppError::BadRequest(
            "Jednorazowo możesz wygenerować maksymalnie 52 terminy. Skróć zakres dat.".to_string(),
        ));
    }

    let (starts_vec, ends_vec): (Vec<DateTime<Utc>>, Vec<DateTime<Utc>>) =
        resolved_slots.into_iter().unzip();

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    sqlx::query("SELECT id FROM activity_groups WHERE id = $1 FOR UPDATE")
        .bind(group_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let existing_upcoming: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT
         FROM activity_sessions
         WHERE group_id = $1 AND status = 'scheduled' AND starts_at > NOW()",
    )
    .bind(group_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if existing_upcoming + starts_vec.len() as i64 > MAX_UPCOMING_SESSIONS_PER_GROUP {
        return Err(AppError::Conflict(format!(
            "Osiągnięto limit {MAX_UPCOMING_SESSIONS_PER_GROUP} nadchodzących terminów w jednej grupie."
        )));
    }

    sqlx::query(
        "INSERT INTO activity_sessions (group_id, starts_at, ends_at, capacity_override)
         SELECT $1, u.starts_at, u.ends_at, $4
         FROM UNNEST($2::TIMESTAMPTZ[], $3::TIMESTAMPTZ[]) AS u(starts_at, ends_at)",
    )
    .bind(group_id)
    .bind(&starts_vec)
    .bind(&ends_vec)
    .bind(payload.capacity_override)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let detail = load_activity_detail(pool, profile.id, activity_id).await?;
    Ok((StatusCode::CREATED, Json(detail)))
}

/// `PUT /api/v1/organizer/sessions/{session_id}` — edits session time and/or capacity override.
pub async fn update_session(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(session_id): Path<String>,
    Json(payload): Json<SessionCreateRequest>,
) -> Result<Json<OrganizerActivityDetail>, AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let profile = load_or_create_profile(pool, &user).await?;
    require_organizer_not_suspended(&profile)?;
    let session_id = parse_path_id(&session_id)?;

    let starts_at = parse_session_time(&payload.starts_at, "rozpoczęcia zajęć")?;
    let ends_at = parse_session_time(&payload.ends_at, "zakończenia zajęć")?;
    if ends_at <= starts_at {
        return Err(AppError::BadRequest(
            "Zakończenie zajęć musi być późniejsze niż rozpoczęcie.".to_string(),
        ));
    }
    if let Some(capacity) = payload.capacity_override
        && !(1..=10_000).contains(&capacity)
    {
        return Err(AppError::BadRequest(
            "Liczba miejsc musi mieścić się w przedziale 1–10000.".to_string(),
        ));
    }

    #[derive(sqlx::FromRow)]
    struct SessionMetaRow {
        activity_id: Uuid,
        group_capacity: i32,
        capacity_override: Option<i32>,
        starts_at: DateTime<Utc>,
        status: String,
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let meta = sqlx::query_as::<_, SessionMetaRow>(
        "SELECT g.activity_id, g.capacity AS group_capacity, s.capacity_override, s.starts_at, s.status
         FROM activity_sessions s
         INNER JOIN activity_groups g ON g.id = s.group_id
         INNER JOIN activities a ON a.id = g.activity_id
         WHERE s.id = $1 AND a.organizer_id = $2
         FOR UPDATE OF s",
    )
    .bind(session_id)
    .bind(profile.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    if meta.status == "cancelled" {
        return Err(AppError::Conflict(
            "Nie można edytować odwołanego terminu.".to_string(),
        ));
    }

    let now = Utc::now();
    if meta.starts_at > now && starts_at <= now {
        return Err(AppError::Conflict(
            "Nie można przesunąć nadchodzącego terminu w przeszłość.".to_string(),
        ));
    }

    let active_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT FROM bookings WHERE session_id = $1 AND status IN ('confirmed', 'attended')",
    )
    .bind(session_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let old_capacity = meta.capacity_override.unwrap_or(meta.group_capacity);
    let effective_capacity = payload.capacity_override.unwrap_or(meta.group_capacity);
    if i64::from(effective_capacity) < active_count {
        return Err(AppError::Conflict(format!(
            "Limit miejsc ({effective_capacity}) nie może być mniejszy niż liczba zapisanych uczestników ({active_count})."
        )));
    }

    sqlx::query(
        "UPDATE activity_sessions
         SET starts_at = $2, ends_at = $3, capacity_override = $4
         WHERE id = $1",
    )
    .bind(session_id)
    .bind(starts_at)
    .bind(ends_at)
    .bind(payload.capacity_override)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if effective_capacity > old_capacity {
        let added = (effective_capacity - old_capacity) as usize;
        for _ in 0..added {
            if !crate::routes::engagement::promote_next_waitlist_entry(&mut tx, session_id).await? {
                break;
            }
        }
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(
        load_activity_detail(pool, profile.id, meta.activity_id).await?,
    ))
}

/// `PUT /api/v1/organizer/bookings/{booking_id}/status` — mark attendance or cancel booking.
pub async fn update_booking_status(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(booking_id): Path<String>,
    Json(payload): Json<UpdateBookingStatusRequest>,
) -> Result<Json<OrganizerRosterResponse>, AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let profile = load_or_create_profile(pool, &user).await?;
    let booking_id = parse_path_id(&booking_id)?;

    #[derive(sqlx::FromRow)]
    struct BookingMetaRow {
        activity_id: Uuid,
        group_id: Uuid,
        session_id: Uuid,
        user_id: Uuid,
        order_id: Option<Uuid>,
        status: String,
        payment_status: String,
        price_minor: i64,
        session_starts_at: DateTime<Utc>,
    }

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let meta = sqlx::query_as::<_, BookingMetaRow>(
        "SELECT
            b.activity_id,
            b.group_id,
            b.session_id,
            b.user_id,
            b.order_id,
            b.status,
            b.payment_status,
            b.price_minor,
            s.starts_at AS session_starts_at
         FROM bookings b
         INNER JOIN activities a ON a.id = b.activity_id
         INNER JOIN activity_sessions s ON s.id = b.session_id
         WHERE b.id = $1 AND a.organizer_id = $2
         FOR UPDATE OF b",
    )
    .bind(booking_id)
    .bind(profile.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let new_status = payload.status;
    if meta.status == "cancelled" && new_status != BookingStatus::Cancelled {
        return Err(AppError::Conflict(
            "Anulowanej rezerwacji nie można przywrócić — uczestnik musi zapisać się ponownie."
                .to_string(),
        ));
    }

    if matches!(new_status, BookingStatus::Attended | BookingStatus::NoShow)
        && meta.session_starts_at > Utc::now()
    {
        return Err(AppError::Conflict(
            "Obecność lub nieobecność można oznaczyć dopiero po rozpoczęciu zajęć.".to_string(),
        ));
    }

    let cancelled_at: Option<DateTime<Utc>> =
        (new_status == BookingStatus::Cancelled).then(Utc::now);

    let will_refund = new_status == BookingStatus::Cancelled
        && meta.payment_status == "paid"
        && meta.price_minor > 0;

    sqlx::query(
        "UPDATE bookings
         SET status = $2,
             payment_status = CASE
                 WHEN $2 = 'cancelled' AND payment_status = 'paid' AND price_minor > 0 THEN 'refunded'
                 ELSE payment_status
             END,
             cancelled_at = CASE WHEN $2 = 'cancelled' THEN COALESCE(cancelled_at, $3) ELSE NULL END,
             updated_at = NOW()
         WHERE id = $1",
    )
    .bind(booking_id)
    .bind(new_status.as_str())
    .bind(cancelled_at)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if new_status == BookingStatus::Cancelled {
        if will_refund
            && let Some(order_id) = meta.order_id
        {
            booking_routes::settle_order_refund_if_all_paid_cancelled(&mut tx, order_id).await?;
        }
        chat_routes::revoke_chat_access_if_no_active_booking(
            &mut tx,
            meta.activity_id,
            meta.group_id,
            meta.user_id,
        )
        .await?;
        let _ = crate::routes::engagement::promote_next_waitlist_entry(&mut tx, meta.session_id)
            .await?;
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    list_activity_bookings(
        AuthenticatedUser(user),
        State(state),
        Path(meta.activity_id.to_string()),
    )
    .await
}

fn parse_session_time(raw: &str, label: &str) -> Result<DateTime<Utc>, AppError> {
    DateTime::parse_from_rfc3339(raw.trim())
        .map(|value| value.with_timezone(&Utc))
        .map_err(|_| AppError::BadRequest(format!("Nieprawidłowy format daty {label}.")))
}

/// `POST /api/v1/organizer/groups/{group_id}/sessions`
pub async fn create_session(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(group_id): Path<String>,
    Json(payload): Json<SessionCreateRequest>,
) -> Result<(StatusCode, Json<OrganizerActivityDetail>), AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let profile = load_or_create_profile(pool, &user).await?;
    require_organizer_not_suspended(&profile)?;
    let group_id = parse_path_id(&group_id)?;

    let starts_at = parse_session_time(&payload.starts_at, "rozpoczęcia zajęć")?;
    let ends_at = parse_session_time(&payload.ends_at, "zakończenia zajęć")?;
    if ends_at <= starts_at {
        return Err(AppError::BadRequest(
            "Zakończenie zajęć musi być późniejsze niż rozpoczęcie.".to_string(),
        ));
    }
    if starts_at <= Utc::now() {
        return Err(AppError::BadRequest(
            "Termin zajęć musi być w przyszłości.".to_string(),
        ));
    }
    if let Some(capacity) = payload.capacity_override
        && !(1..=10_000).contains(&capacity)
    {
        return Err(AppError::BadRequest(
            "Liczba miejsc musi mieścić się w przedziale 1–10000.".to_string(),
        ));
    }

    let activity_id = find_group_activity(pool, group_id, profile.id).await?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    sqlx::query("SELECT id FROM activity_groups WHERE id = $1 FOR UPDATE")
        .bind(group_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let existing_upcoming: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::BIGINT
         FROM activity_sessions
         WHERE group_id = $1 AND status = 'scheduled' AND starts_at > NOW()",
    )
    .bind(group_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    if existing_upcoming >= MAX_UPCOMING_SESSIONS_PER_GROUP {
        return Err(AppError::Conflict(format!(
            "Osiągnięto limit {MAX_UPCOMING_SESSIONS_PER_GROUP} nadchodzących terminów w jednej grupie."
        )));
    }

    sqlx::query(
        "INSERT INTO activity_sessions
            (group_id, starts_at, ends_at, capacity_override)
         VALUES ($1, $2, $3, $4)",
    )
    .bind(group_id)
    .bind(starts_at)
    .bind(ends_at)
    .bind(payload.capacity_override)
    .execute(&mut *tx)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let detail = load_activity_detail(pool, profile.id, activity_id).await?;
    Ok((StatusCode::CREATED, Json(detail)))
}

#[derive(sqlx::FromRow)]
struct SessionActivityRow {
    activity_id: Uuid,
}

/// `DELETE /api/v1/organizer/sessions/{session_id}`
pub async fn delete_session(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(session_id): Path<String>,
) -> Result<Json<OrganizerActivityDetail>, AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let profile = load_or_create_profile(pool, &user).await?;
    let session_id = parse_path_id(&session_id)?;

    let activity_id = sqlx::query_as::<_, SessionActivityRow>(
        "SELECT g.activity_id
         FROM activity_sessions s
         INNER JOIN activity_groups g ON g.id = s.group_id
         INNER JOIN activities a ON a.id = g.activity_id
         WHERE s.id = $1 AND a.organizer_id = $2",
    )
    .bind(session_id)
    .bind(profile.id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .map(|row| row.activity_id)
    .ok_or(AppError::NotFound)?;

    let mut tx = pool
        .begin()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    let locked =
        sqlx::query_scalar::<_, Uuid>("SELECT id FROM activity_sessions WHERE id = $1 FOR UPDATE")
            .bind(session_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    if locked.is_none() {
        return Err(AppError::NotFound);
    }

    let booking_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*)::BIGINT FROM bookings WHERE session_id = $1")
            .bind(session_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

    if booking_count > 0 {
        sqlx::query("UPDATE activity_sessions SET status = 'cancelled' WHERE id = $1")
            .bind(session_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;

        let cancelled_rows: Vec<(Uuid, Uuid, Option<Uuid>, String)> = sqlx::query_as(
            "UPDATE bookings
             SET status = 'cancelled',
                 payment_status = CASE
                     WHEN payment_status = 'paid' AND price_minor > 0 THEN 'refunded'
                     ELSE payment_status
                 END,
                 cancelled_at = NOW(),
                 updated_at = NOW()
             WHERE session_id = $1 AND status IN ('confirmed', 'attended')
             RETURNING user_id, group_id, order_id, payment_status",
        )
        .bind(session_id)
        .fetch_all(&mut *tx)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        let mut seen_users = std::collections::HashSet::new();
        let mut refunded_orders = std::collections::HashSet::new();
        for (affected_user_id, group_id, order_id, payment_status) in cancelled_rows {
            if payment_status == "refunded"
                && let Some(oid) = order_id
                && refunded_orders.insert(oid)
            {
                booking_routes::settle_order_refund_if_all_paid_cancelled(&mut tx, oid).await?;
            }
            if seen_users.insert((affected_user_id, group_id)) {
                chat_routes::revoke_chat_access_if_no_active_booking(
                    &mut tx,
                    activity_id,
                    group_id,
                    affected_user_id,
                )
                .await?;
            }
        }
    } else {
        sqlx::query("DELETE FROM activity_sessions WHERE id = $1")
            .bind(session_id)
            .execute(&mut *tx)
            .await
            .map_err(|err| AppError::Internal(err.into()))?;
    }

    tx.commit()
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

    Ok(Json(
        load_activity_detail(pool, profile.id, activity_id).await?,
    ))
}

#[derive(sqlx::FromRow)]
struct RosterRow {
    booking_id: Uuid,
    activity_title: String,
    group_name: String,
    participant_id: Uuid,
    participant_name: String,
    account_email: String,
    session_starts_at: DateTime<Utc>,
    session_ends_at: DateTime<Utc>,
    status: String,
    payment_method: String,
    payment_status: String,
    price_minor: i64,
    currency: String,
    created_at: DateTime<Utc>,
}

/// `GET /api/v1/organizer/activities/{id}/bookings`
pub async fn list_activity_bookings(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
    Path(activity_id): Path<String>,
) -> Result<Json<OrganizerRosterResponse>, AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let profile = load_or_create_profile(pool, &user).await?;
    let activity_id = parse_path_id(&activity_id)?;

    let activity_title = sqlx::query_scalar::<_, String>(
        "SELECT title FROM activities WHERE id = $1 AND organizer_id = $2",
    )
    .bind(activity_id)
    .bind(profile.id)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .ok_or(AppError::NotFound)?;

    let rows = sqlx::query_as::<_, RosterRow>(
        "SELECT
            b.id AS booking_id,
            a.title AS activity_title,
            g.name AS group_name,
            b.participant_id,
            TRIM(CONCAT_WS(' ', p.first_name, p.last_name)) AS participant_name,
            u.email AS account_email,
            s.starts_at AS session_starts_at,
            s.ends_at AS session_ends_at,
            b.status,
            b.payment_method,
            b.payment_status,
            b.price_minor,
            b.currency,
            b.created_at
         FROM bookings b
         INNER JOIN activities a ON a.id = b.activity_id
         INNER JOIN activity_groups g ON g.id = b.group_id
         INNER JOIN activity_sessions s ON s.id = b.session_id
         INNER JOIN participants p ON p.id = b.participant_id
         INNER JOIN users u ON u.id = b.user_id
         WHERE b.activity_id = $1 AND a.organizer_id = $2
         ORDER BY s.starts_at DESC, b.created_at DESC
         LIMIT 500",
    )
    .bind(activity_id)
    .bind(profile.id)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let items = rows
        .into_iter()
        .map(|row| OrganizerRosterEntry {
            booking_id: row.booking_id.to_string(),
            activity_title: row.activity_title,
            group_name: row.group_name,
            participant_id: row.participant_id.to_string(),
            participant_name: row.participant_name,
            account_email: row.account_email,
            session_starts_at: row.session_starts_at.to_rfc3339(),
            session_ends_at: row.session_ends_at.to_rfc3339(),
            status: row.status,
            payment_method: row.payment_method,
            payment_status: row.payment_status,
            price_minor: row.price_minor,
            currency: row.currency.trim().to_string(),
            created_at: row.created_at.to_rfc3339(),
        })
        .collect();

    Ok(Json(OrganizerRosterResponse {
        activity_id: activity_id.to_string(),
        activity_title,
        items,
    }))
}

#[derive(sqlx::FromRow)]
struct DashboardSessionRow {
    session_id: Uuid,
    activity_id: Uuid,
    activity_slug: String,
    activity_title: String,
    cover_image_url: Option<String>,
    group_name: String,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    capacity: i64,
    booked_count: i64,
}

#[derive(sqlx::FromRow)]
struct DashboardEventRow {
    kind: String,
    booking_id: Uuid,
    occurred_at: DateTime<Utc>,
    participant_name: String,
    activity_id: Uuid,
    activity_title: String,
    session_starts_at: DateTime<Utc>,
}

#[derive(sqlx::FromRow)]
struct DashboardMoneyRow {
    revenue_minor: i64,
    revenue_30d_minor: i64,
    bookings_7d: i64,
    bookings_prev_7d: i64,
    currency: String,
}

#[derive(sqlx::FromRow)]
struct DashboardCapacityRow {
    upcoming_capacity: i64,
    upcoming_booked: i64,
}

#[derive(sqlx::FromRow)]
struct DashboardDailyRow {
    day: NaiveDate,
    count: i64,
}

/// `GET /api/v1/organizer/dashboard`
pub async fn get_dashboard(
    AuthenticatedUser(user): AuthenticatedUser,
    State(state): State<AppState>,
) -> Result<Json<OrganizerDashboardResponse>, AppError> {
    require_organizer(&user)?;
    let pool = require_db(&state)?;
    let profile = load_or_create_profile(pool, &user).await?;

    let (upcoming_rows, event_rows, money, cap, daily_rows) = tokio::try_join!(
        async {
            sqlx::query_as::<_, DashboardSessionRow>(
                "SELECT
                    s.id AS session_id,
                    a.id AS activity_id,
                    a.slug AS activity_slug,
                    a.title AS activity_title,
                    a.cover_image_url,
                    g.name AS group_name,
                    s.starts_at,
                    s.ends_at,
                    COALESCE(s.capacity_override, g.capacity)::BIGINT AS capacity,
                    (
                        SELECT COUNT(*)::BIGINT
                        FROM bookings b
                        WHERE b.session_id = s.id AND b.status IN ('confirmed', 'attended')
                    ) AS booked_count
                 FROM activity_sessions s
                 INNER JOIN activity_groups g ON g.id = s.group_id
                 INNER JOIN activities a ON a.id = g.activity_id
                 WHERE a.organizer_id = $1
                   AND s.status = 'scheduled'
                   AND s.ends_at > NOW()
                   AND s.starts_at < NOW() + INTERVAL '7 days'
                 ORDER BY s.starts_at ASC
                 LIMIT 30",
            )
            .bind(profile.id)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
        async {
            sqlx::query_as::<_, DashboardEventRow>(
                "SELECT kind, booking_id, occurred_at, participant_name, activity_id, activity_title, session_starts_at
                 FROM (
                    SELECT
                        'booked'::TEXT AS kind,
                        b.id AS booking_id,
                        b.created_at AS occurred_at,
                        TRIM(CONCAT_WS(' ', p.first_name, p.last_name)) AS participant_name,
                        a.id AS activity_id,
                        a.title AS activity_title,
                        s.starts_at AS session_starts_at
                    FROM bookings b
                    INNER JOIN activities a ON a.id = b.activity_id
                    INNER JOIN activity_sessions s ON s.id = b.session_id
                    INNER JOIN participants p ON p.id = b.participant_id
                    WHERE a.organizer_id = $1
                      AND b.created_at > NOW() - INTERVAL '30 days'
                    UNION ALL
                    SELECT
                        'cancelled'::TEXT AS kind,
                        b.id AS booking_id,
                        b.cancelled_at AS occurred_at,
                        TRIM(CONCAT_WS(' ', p.first_name, p.last_name)) AS participant_name,
                        a.id AS activity_id,
                        a.title AS activity_title,
                        s.starts_at AS session_starts_at
                    FROM bookings b
                    INNER JOIN activities a ON a.id = b.activity_id
                    INNER JOIN activity_sessions s ON s.id = b.session_id
                    INNER JOIN participants p ON p.id = b.participant_id
                    WHERE a.organizer_id = $1
                      AND b.status = 'cancelled'
                      AND b.cancelled_at IS NOT NULL
                      AND b.cancelled_at > NOW() - INTERVAL '30 days'
                 ) ev
                 ORDER BY occurred_at DESC
                 LIMIT 12",
            )
            .bind(profile.id)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
        async {
            sqlx::query_as::<_, DashboardMoneyRow>(
                "SELECT
                    COALESCE(SUM(b.price_minor) FILTER (WHERE b.status IN ('confirmed', 'attended')), 0)::BIGINT AS revenue_minor,
                    COALESCE(SUM(b.price_minor) FILTER (
                        WHERE b.status IN ('confirmed', 'attended')
                          AND b.created_at > NOW() - INTERVAL '30 days'
                    ), 0)::BIGINT AS revenue_30d_minor,
                    COUNT(*) FILTER (WHERE b.created_at > NOW() - INTERVAL '7 days')::BIGINT AS bookings_7d,
                    COUNT(*) FILTER (
                        WHERE b.created_at <= NOW() - INTERVAL '7 days'
                          AND b.created_at > NOW() - INTERVAL '14 days'
                    )::BIGINT AS bookings_prev_7d,
                    COALESCE(MAX(b.currency)::TEXT, 'PLN') AS currency
                 FROM bookings b
                 INNER JOIN activities a ON a.id = b.activity_id
                 WHERE a.organizer_id = $1",
            )
            .bind(profile.id)
            .fetch_one(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
        async {
            sqlx::query_as::<_, DashboardCapacityRow>(
                "SELECT
                    COALESCE(SUM(COALESCE(s.capacity_override, g.capacity)), 0)::BIGINT AS upcoming_capacity,
                    COALESCE(SUM(bc.c), 0)::BIGINT AS upcoming_booked
                 FROM activity_sessions s
                 INNER JOIN activity_groups g ON g.id = s.group_id
                 INNER JOIN activities a ON a.id = g.activity_id
                 LEFT JOIN LATERAL (
                    SELECT COUNT(*) AS c
                    FROM bookings b
                    WHERE b.session_id = s.id AND b.status IN ('confirmed', 'attended')
                 ) bc ON TRUE
                 WHERE a.organizer_id = $1
                   AND s.status = 'scheduled'
                   AND s.starts_at > NOW()",
            )
            .bind(profile.id)
            .fetch_one(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
        async {
            sqlx::query_as::<_, DashboardDailyRow>(
                "WITH recent_bookings AS (
                    SELECT (b.created_at AT TIME ZONE 'Europe/Warsaw')::date AS day
                    FROM bookings b
                    INNER JOIN activities a ON a.id = b.activity_id
                    WHERE a.organizer_id = $1
                      AND b.created_at >= NOW() - INTERVAL '31 days'
                 )
                 SELECT d::date AS day, COUNT(rb.day)::BIGINT AS count
                 FROM generate_series(
                    (NOW() AT TIME ZONE 'Europe/Warsaw')::date - 29,
                    (NOW() AT TIME ZONE 'Europe/Warsaw')::date,
                    INTERVAL '1 day'
                 ) AS d
                 LEFT JOIN recent_bookings rb ON rb.day = d::date
                 GROUP BY d
                 ORDER BY d",
            )
            .bind(profile.id)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
    )?;

    let upcoming_sessions = upcoming_rows
        .into_iter()
        .map(|row| OrganizerDashboardSession {
            session_id: row.session_id.to_string(),
            activity_id: row.activity_id.to_string(),
            activity_slug: row.activity_slug,
            activity_title: row.activity_title,
            cover_image_url: row.cover_image_url,
            group_name: row.group_name,
            starts_at: row.starts_at.to_rfc3339(),
            ends_at: row.ends_at.to_rfc3339(),
            capacity: row.capacity,
            booked_count: row.booked_count,
        })
        .collect();

    let recent_events = event_rows
        .into_iter()
        .map(|row| OrganizerDashboardEvent {
            kind: row.kind,
            booking_id: row.booking_id.to_string(),
            participant_name: row.participant_name,
            activity_id: row.activity_id.to_string(),
            activity_title: row.activity_title,
            session_starts_at: row.session_starts_at.to_rfc3339(),
            occurred_at: row.occurred_at.to_rfc3339(),
        })
        .collect();

    let daily_bookings = daily_rows
        .into_iter()
        .map(|row| OrganizerDailyBookings {
            date: row.day.format("%Y-%m-%d").to_string(),
            count: row.count,
        })
        .collect();

    Ok(Json(OrganizerDashboardResponse {
        kpis: OrganizerDashboardKpis {
            currency: money.currency,
            revenue_minor: money.revenue_minor,
            revenue_30d_minor: money.revenue_30d_minor,
            bookings_7d: money.bookings_7d,
            bookings_prev_7d: money.bookings_prev_7d,
            upcoming_capacity: cap.upcoming_capacity,
            upcoming_booked: cap.upcoming_booked,
        },
        upcoming_sessions,
        recent_events,
        daily_bookings,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_numeric_slug_suffixes() {
        assert_eq!(slug_candidate("tenis", 0), "tenis");
        assert_eq!(slug_candidate("tenis", 1), "tenis-2");
        assert_eq!(slug_candidate("tenis", 2), "tenis-3");
        assert_eq!(slug_candidate("tenis", 9), "tenis-10");
    }

    #[test]
    fn builds_ascii_base_slugs_without_trailing_dashes() {
        assert_eq!(
            base_slug("Zajęcia z języka polskiego"),
            "zajecia-z-jezyka-polskiego"
        );
        assert_eq!(base_slug("!!!"), "zajecia");
        assert_eq!(base_slug("  Piłka nożna  "), "pilka-nozna");
    }

    #[test]
    fn truncates_long_base_slugs_below_limit() {
        let long = "a".repeat(140);
        let slug = base_slug(&long);
        assert!(slug.len() <= MAX_BASE_SLUG_LEN);
        assert!(!slug.ends_with('-'));
        assert_eq!(slug_candidate(&slug, 1).len(), slug.len() + 2);
    }
}
