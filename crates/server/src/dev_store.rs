//! Strictly development-only in-memory store used when `APP_ENV=dev` and `DATABASE_URL` is unset.
//!
//! Keeps authentication and marketplace API endpoints behaving just like production
//! (Argon2id password hashing, SHA-256 opaque session tokens, `HttpOnly` cookies,
//! live filtering/pagination/sorting, and accurate HTTP status codes) without requiring
//! PostgreSQL to be running during local UI development.

use std::collections::{BTreeSet, HashMap};
use std::sync::RwLock;

use chrono::{DateTime, Duration, Utc};
use kursingo_shared::auth::{AccountRole, AuthUserResponse};
use kursingo_shared::cities::{find_city_coords, haversine_km, normalize_pl, search_polish_cities};
use kursingo_shared::commerce::{CancellationPolicyDto, OrganizerAccountType};
use kursingo_shared::marketplace::{
    ActivityDetail, ActivityGroupDto, ActivityListResponse, ActivityScheduleType,
    ActivitySessionDto, ActivitySort, ActivitySummary, CategorySummary, CitySuggestion,
    DeliveryModeDto, NormalizedActivityQuery, OrganizerSummary, PriceUnitDto,
};
use uuid::Uuid;

use crate::db::seed::{DEMO_ACTIVITIES, DEMO_ORGANIZERS};
use crate::error::AppError;

const MAX_UPCOMING_SESSIONS: usize = 4;

struct DevCategory {
    slug: &'static str,
    icon_key: &'static str,
    name: &'static str,
    description: &'static str,
}

const DEV_CATEGORIES: [DevCategory; 7] = [
    DevCategory {
        slug: "sport",
        icon_key: "dumbbell",
        name: "Sport i ruch",
        description: "Tenis, pływanie, wspinaczka, joga",
    },
    DevCategory {
        slug: "languages",
        icon_key: "globe",
        name: "Języki obce",
        description: "Konwersacje, egzaminy, zajęcia 1:1",
    },
    DevCategory {
        slug: "music",
        icon_key: "music",
        name: "Muzyka",
        description: "Pianino, gitara, wokal, produkcja",
    },
    DevCategory {
        slug: "dance",
        icon_key: "activity",
        name: "Taniec",
        description: "Współczesny, salsa, hip-hop, balet",
    },
    DevCategory {
        slug: "art",
        icon_key: "palette",
        name: "Sztuka i rękodzieło",
        description: "Ceramika, rysunek, malarstwo, foto",
    },
    DevCategory {
        slug: "coding",
        icon_key: "code",
        name: "Technologia i nauka",
        description: "Programowanie, robotyka, korepetycje",
    },
    DevCategory {
        slug: "cooking",
        icon_key: "utensils",
        name: "Warsztaty kulinarne",
        description: "Kuchnia świata, piekarstwo, kawa",
    },
];

struct DevUser {
    id: Uuid,
    email: String,
    password_hash: String,
    display_name: String,
    first_name: Option<String>,
    last_name: Option<String>,
    date_of_birth: Option<String>,
    phone: Option<String>,
    city: Option<String>,
    marketing_consent: bool,
    preferred_locale: String,
    roles: Vec<AccountRole>,
    is_active: bool,
}

impl DevUser {
    fn to_response(&self) -> AuthUserResponse {
        AuthUserResponse {
            id: self.id.to_string(),
            email: self.email.clone(),
            display_name: self.display_name.clone(),
            first_name: self.first_name.clone(),
            last_name: self.last_name.clone(),
            date_of_birth: self.date_of_birth.clone(),
            phone: self.phone.clone(),
            city: self.city.clone(),
            marketing_consent: self.marketing_consent,
            preferred_locale: self.preferred_locale.clone(),
            roles: self.roles.clone(),
            avatar_url: None,
        }
    }
}

struct DevSession {
    user_id: Uuid,
    created_at: DateTime<Utc>,
    expires_at: DateTime<Utc>,
    revoked_at: Option<DateTime<Utc>>,
}

#[derive(Debug)]
struct DevCatalogRecord {
    detail: ActivityDetail,
    schedule_label: String,
    total_capacity: i64,
    order_index: usize,
}

#[derive(Default)]
struct DevStateInner {
    users_by_email: HashMap<String, Uuid>,
    users_by_id: HashMap<Uuid, DevUser>,
    sessions_by_hash: HashMap<[u8; 32], DevSession>,
}

/// In-memory development backing store for auth and public marketplace endpoints.
#[derive(Debug)]
pub struct DevStore {
    inner: RwLock<DevStateInner>,
    catalog: Vec<DevCatalogRecord>,
}

impl std::fmt::Debug for DevStateInner {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("DevStateInner")
            .field("user_count", &self.users_by_id.len())
            .field("session_count", &self.sessions_by_hash.len())
            .finish()
    }
}

impl Default for DevStore {
    fn default() -> Self {
        Self::new()
    }
}

impl DevStore {
    pub fn new() -> Self {
        let now = Utc::now();
        let catalog = build_seed_catalog(now);
        Self {
            inner: RwLock::new(DevStateInner::default()),
            catalog,
        }
    }

    #[cfg_attr(not(test), allow(dead_code))]
    pub fn register_user(
        &self,
        email: String,
        password_hash: String,
        display_name: String,
        preferred_locale: String,
        role: AccountRole,
    ) -> Result<AuthUserResponse, AppError> {
        self.register_user_with_profile(
            email,
            password_hash,
            display_name,
            None,
            None,
            None,
            None,
            None,
            false,
            preferred_locale,
            vec![role],
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn register_user_with_profile(
        &self,
        email: String,
        password_hash: String,
        display_name: String,
        first_name: Option<String>,
        last_name: Option<String>,
        date_of_birth: Option<String>,
        phone: Option<String>,
        city: Option<String>,
        marketing_consent: bool,
        preferred_locale: String,
        roles: Vec<AccountRole>,
    ) -> Result<AuthUserResponse, AppError> {
        let mut inner = self
            .inner
            .write()
            .map_err(|_| AppError::Internal(anyhow::anyhow!("dev store lock poisoned")))?;

        let email_key = email.to_ascii_lowercase();
        if inner.users_by_email.contains_key(&email_key) {
            return Err(AppError::Conflict(
                "Konto z tym adresem e-mail już istnieje.".to_string(),
            ));
        }

        let id = Uuid::new_v4();
        let user = DevUser {
            id,
            email,
            password_hash,
            display_name,
            first_name,
            last_name,
            date_of_birth,
            phone,
            city,
            marketing_consent,
            preferred_locale,
            roles,
            is_active: true,
        };
        let response = user.to_response();
        inner.users_by_email.insert(email_key, id);
        inner.users_by_id.insert(id, user);

        Ok(response)
    }

    pub fn find_user_for_login(
        &self,
        email: &str,
    ) -> Result<Option<(AuthUserResponse, String)>, AppError> {
        let inner = self
            .inner
            .read()
            .map_err(|_| AppError::Internal(anyhow::anyhow!("dev store lock poisoned")))?;

        let email_key = email.to_ascii_lowercase();
        let Some(user_id) = inner.users_by_email.get(&email_key) else {
            return Ok(None);
        };
        let Some(user) = inner.users_by_id.get(user_id) else {
            return Ok(None);
        };
        if !user.is_active {
            return Ok(None);
        }

        Ok(Some((user.to_response(), user.password_hash.clone())))
    }

    pub fn create_session(
        &self,
        user_id: Uuid,
        token_hash: [u8; 32],
        _user_agent: Option<String>,
        expires_at: DateTime<Utc>,
    ) -> Result<(), AppError> {
        self.create_session_with_created_at(user_id, token_hash, Utc::now(), expires_at)
    }

    pub fn create_session_with_created_at(
        &self,
        user_id: Uuid,
        token_hash: [u8; 32],
        created_at: DateTime<Utc>,
        expires_at: DateTime<Utc>,
    ) -> Result<(), AppError> {
        let mut inner = self
            .inner
            .write()
            .map_err(|_| AppError::Internal(anyhow::anyhow!("dev store lock poisoned")))?;

        inner.sessions_by_hash.insert(
            token_hash,
            DevSession {
                user_id,
                created_at,
                expires_at,
                revoked_at: None,
            },
        );
        Ok(())
    }

    pub fn get_session_auth_by_hash(
        &self,
        token_hash: &[u8; 32],
    ) -> Result<Option<(AuthUserResponse, DateTime<Utc>, DateTime<Utc>)>, AppError> {
        let inner = self
            .inner
            .read()
            .map_err(|_| AppError::Internal(anyhow::anyhow!("dev store lock poisoned")))?;

        let Some(session) = inner.sessions_by_hash.get(token_hash) else {
            return Ok(None);
        };
        if session.revoked_at.is_some() || session.expires_at <= Utc::now() {
            return Ok(None);
        }
        let Some(user) = inner.users_by_id.get(&session.user_id) else {
            return Ok(None);
        };
        if !user.is_active {
            return Ok(None);
        }

        Ok(Some((
            user.to_response(),
            session.created_at,
            session.expires_at,
        )))
    }

    pub fn get_user_by_session_hash(
        &self,
        token_hash: &[u8; 32],
    ) -> Result<Option<AuthUserResponse>, AppError> {
        Ok(self
            .get_session_auth_by_hash(token_hash)?
            .map(|(user, _, _)| user))
    }

    pub fn revoke_session_hash(&self, token_hash: &[u8; 32]) -> Result<(), AppError> {
        let mut inner = self
            .inner
            .write()
            .map_err(|_| AppError::Internal(anyhow::anyhow!("dev store lock poisoned")))?;

        if let Some(session) = inner.sessions_by_hash.get_mut(token_hash)
            && session.revoked_at.is_none()
        {
            session.revoked_at = Some(Utc::now());
        }
        Ok(())
    }

    pub fn grant_role(
        &self,
        user_id: Uuid,
        role: AccountRole,
    ) -> Result<AuthUserResponse, AppError> {
        let mut inner = self
            .inner
            .write()
            .map_err(|_| AppError::Internal(anyhow::anyhow!("dev store lock poisoned")))?;

        let Some(user) = inner.users_by_id.get_mut(&user_id) else {
            return Err(AppError::Unauthorized(
                "Sesja wygasła lub jest nieprawidłowa.".to_string(),
            ));
        };
        if !user.is_active {
            return Err(AppError::Unauthorized(
                "Sesja wygasła lub jest nieprawidłowa.".to_string(),
            ));
        }

        if !user.roles.contains(&role) {
            user.roles.push(role);
        }

        Ok(user.to_response())
    }

    pub fn list_categories(&self) -> Vec<CategorySummary> {
        DEV_CATEGORIES
            .iter()
            .map(|cat| {
                let count = self
                    .catalog
                    .iter()
                    .filter(|r| r.detail.category_slug == cat.slug)
                    .count() as i64;
                CategorySummary {
                    slug: cat.slug.to_string(),
                    icon_key: cat.icon_key.to_string(),
                    name: cat.name.to_string(),
                    description: Some(cat.description.to_string()),
                    activity_count: count,
                }
            })
            .collect()
    }

    pub fn search_cities(&self, query: &str, limit: usize) -> Vec<CitySuggestion> {
        let mut counts: HashMap<String, i64> = HashMap::new();
        for rec in &self.catalog {
            if let Some(ref city) = rec.detail.city {
                *counts.entry(normalize_pl(city)).or_insert(0) += 1;
            }
        }
        search_polish_cities(query, limit)
            .into_iter()
            .map(|c| CitySuggestion {
                name: c.name.to_string(),
                voivodeship: Some(c.voivodeship.to_string()),
                latitude: Some(c.lat),
                longitude: Some(c.lon),
                activity_count: *counts.get(&normalize_pl(c.name)).unwrap_or(&0),
            })
            .collect()
    }

    pub fn list_activities(&self, filter: &NormalizedActivityQuery) -> ActivityListResponse {
        let available_cities: Vec<String> = self
            .catalog
            .iter()
            .filter_map(|r| r.detail.city.clone())
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect();

        let search_norm = filter.search.as_deref().map(normalize_pl);
        let city_norm = filter.city.as_deref().map(normalize_pl);
        let proximity_origin = filter.origin_coords.or_else(|| {
            if filter.radius_km.is_some() {
                filter.city.as_deref().and_then(find_city_coords)
            } else {
                None
            }
        });

        let mut matched: Vec<(&DevCatalogRecord, Option<f64>)> = self
            .catalog
            .iter()
            .filter_map(|rec| {
                let d = &rec.detail;
                if let Some(ref cat) = filter.category_slug
                    && d.category_slug != *cat
                {
                    return None;
                }
                if let Some(mode) = filter.delivery_mode
                    && d.delivery_mode != mode
                {
                    return None;
                }
                if let Some(stype) = filter.schedule_type
                    && d.schedule_type != stype
                {
                    return None;
                }

                let distance_km = proximity_origin.and_then(|(olat, olon)| {
                    d.city
                        .as_deref()
                        .and_then(find_city_coords)
                        .map(|(clat, clon)| {
                            (haversine_km(olat, olon, clat, clon) * 10.0).round() / 10.0
                        })
                });

                if let Some((_olat, _olon)) = proximity_origin {
                    if let Some(radius) = filter.radius_km {
                        let exact_city_match = city_norm.as_deref().is_some_and(|cn| {
                            d.city.as_deref().map(normalize_pl).as_deref() == Some(cn)
                        });
                        let within_radius =
                            distance_km.is_some_and(|dist| dist <= f64::from(radius));
                        if !(exact_city_match || within_radius) {
                            return None;
                        }
                    }
                } else if let Some(ref city_q) = city_norm {
                    let matches_city = d
                        .city
                        .as_deref()
                        .map(|c| normalize_pl(c) == *city_q)
                        .unwrap_or(false);
                    if !matches_city {
                        return None;
                    }
                }

                if let Some(min_p) = filter.min_price_minor
                    && d.price_minor < min_p
                {
                    return None;
                }
                if let Some(max_p) = filter.max_price_minor
                    && d.price_minor > max_p
                {
                    return None;
                }
                if let Some(age) = filter.age {
                    if let Some(min_age) = d.min_age_years
                        && age < min_age
                    {
                        return None;
                    }
                    if let Some(max_age) = d.max_age_years
                        && age > max_age
                    {
                        return None;
                    }
                }
                if let Some(featured) = filter.featured
                    && d.is_featured != featured
                {
                    return None;
                }
                if let Some(ref q) = search_norm {
                    let in_title = normalize_pl(&d.title).contains(q);
                    let in_summary = normalize_pl(&d.summary).contains(q);
                    let in_org = normalize_pl(&d.organizer.display_name).contains(q);
                    let in_cat = normalize_pl(&d.category_name).contains(q);
                    let in_city = d
                        .city
                        .as_deref()
                        .map(|c| normalize_pl(c).contains(q))
                        .unwrap_or(false);
                    if !(in_title || in_summary || in_org || in_cat || in_city) {
                        return None;
                    }
                }
                Some((rec, distance_km))
            })
            .collect();

        match filter.sort {
            ActivitySort::Featured => matched.sort_by(|(a, _), (b, _)| {
                b.detail
                    .is_featured
                    .cmp(&a.detail.is_featured)
                    .then_with(|| a.order_index.cmp(&b.order_index))
            }),
            ActivitySort::Nearest => matched.sort_by(|(a, da), (b, db)| {
                match (da, db) {
                    (Some(x), Some(y)) => x.total_cmp(y),
                    (Some(_), None) => std::cmp::Ordering::Less,
                    (None, Some(_)) => std::cmp::Ordering::Greater,
                    (None, None) => std::cmp::Ordering::Equal,
                }
                .then_with(|| b.detail.is_featured.cmp(&a.detail.is_featured))
                .then_with(|| a.order_index.cmp(&b.order_index))
            }),
            ActivitySort::Newest => matched.sort_by_key(|(a, _)| std::cmp::Reverse(a.order_index)),
            ActivitySort::PriceAsc => matched.sort_by(|(a, _), (b, _)| {
                a.detail
                    .price_minor
                    .cmp(&b.detail.price_minor)
                    .then_with(|| a.order_index.cmp(&b.order_index))
            }),
            ActivitySort::PriceDesc => matched.sort_by(|(a, _), (b, _)| {
                b.detail
                    .price_minor
                    .cmp(&a.detail.price_minor)
                    .then_with(|| a.order_index.cmp(&b.order_index))
            }),
        }

        let total = matched.len() as i64;
        let per_page = filter.per_page.max(1);
        let total_pages = if total <= 0 {
            0
        } else {
            ((total + i64::from(per_page) - 1) / i64::from(per_page)) as u32
        };
        let offset = ((filter.page.saturating_sub(1)) as usize).saturating_mul(per_page as usize);

        let items = matched
            .into_iter()
            .skip(offset)
            .take(per_page as usize)
            .map(|(rec, distance_km)| {
                let d = &rec.detail;
                ActivitySummary {
                    id: d.id.clone(),
                    slug: d.slug.clone(),
                    title: d.title.clone(),
                    summary: d.summary.clone(),
                    category_slug: d.category_slug.clone(),
                    category_name: d.category_name.clone(),
                    organizer_slug: d.organizer.slug.clone(),
                    organizer_name: d.organizer.display_name.clone(),
                    organizer_verified: d.organizer.verified,
                    organizer_account_type: d.organizer.account_type,
                    organizer_average_rating: d.organizer.average_rating,
                    organizer_reviews_count: d.organizer.reviews_count,
                    delivery_mode: d.delivery_mode,
                    schedule_type: d.schedule_type,
                    schedule_ends_at: d.schedule_ends_at.clone(),
                    currency: d.currency.clone(),
                    price_minor: d.price_minor,
                    price_unit: d.price_unit,
                    min_age_years: d.min_age_years,
                    max_age_years: d.max_age_years,
                    city: d.city.clone(),
                    address_line: d.address_line.clone(),
                    latitude: d.latitude,
                    longitude: d.longitude,
                    cover_image_url: d.cover_image_url.clone(),
                    is_featured: d.is_featured,
                    next_schedule_label: Some(rec.schedule_label.clone()),
                    active_group_count: d.groups.len() as i64,
                    total_capacity: rec.total_capacity,
                    cancellation_policy: d.cancellation_policy,
                    free_cancellation_hours: d.free_cancellation_hours,
                    sibling_discount_percent: d.sibling_discount_percent,
                    has_passes: !d.pass_offers.is_empty(),
                    has_series_enrollment: d.groups.iter().any(|g| g.allow_series_enrollment),
                    average_rating: d.average_rating,
                    reviews_count: d.reviews_count,
                    distance_km,
                }
            })
            .collect();

        ActivityListResponse {
            items,
            total,
            page: filter.page,
            per_page,
            total_pages,
            available_cities,
        }
    }

    pub fn get_activity(&self, slug: &str) -> Option<ActivityDetail> {
        self.catalog
            .iter()
            .find(|r| r.detail.slug == slug)
            .map(|r| r.detail.clone())
    }
}

fn build_seed_catalog(now: DateTime<Utc>) -> Vec<DevCatalogRecord> {
    let base_day = now
        .date_naive()
        .and_hms_opt(0, 0, 0)
        .expect("valid midnight")
        .and_utc();

    DEMO_ACTIVITIES
        .iter()
        .enumerate()
        .map(|(idx, act)| {
            let org = DEMO_ORGANIZERS
                .iter()
                .find(|o| o.slug == act.organizer_slug)
                .expect("demo activity organizer exists");
            let cat = DEV_CATEGORIES
                .iter()
                .find(|c| c.slug == act.category_slug)
                .expect("demo activity category exists");

            let delivery_mode =
                DeliveryModeDto::parse(act.delivery_mode).unwrap_or(DeliveryModeDto::InPerson);
            let price_unit = PriceUnitDto::parse(act.price_unit).unwrap_or(PriceUnitDto::Session);

            let upcoming_sessions = (0..MAX_UPCOMING_SESSIONS)
                .map(|week| {
                    let starts_at = base_day
                        + Duration::days(act.first_session_in_days + (week as i64) * 7)
                        + Duration::hours(act.session_hour_utc);
                    let ends_at = starts_at + Duration::minutes(act.duration_minutes);
                    ActivitySessionDto {
                        id: Uuid::new_v4().to_string(),
                        starts_at: starts_at.to_rfc3339(),
                        ends_at: ends_at.to_rfc3339(),
                        capacity: act.capacity,
                        booked_count: 0,
                        seats_left: act.capacity,
                        status: "scheduled".to_string(),
                        instructor: None,
                        rescheduled_from_starts_at: None,
                    }
                })
                .collect();

            let group = ActivityGroupDto {
                id: Uuid::new_v4().to_string(),
                name: act.group_name.to_string(),
                schedule_label: Some(act.schedule_label.to_string()),
                capacity: act.capacity,
                starts_on: Some(now.date_naive().to_string()),
                ends_on: None,
                instructor: None,
                allow_single_session_booking: true,
                allow_series_enrollment: false,
                series_price_minor: None,
                series_discount_percent: 0,
                computed_series_total_minor: None,
                computed_series_sessions_count: MAX_UPCOMING_SESSIONS as i32,
                upcoming_sessions,
            };

            let coords = act.city.and_then(find_city_coords);

            DevCatalogRecord {
                detail: ActivityDetail {
                    id: Uuid::new_v4().to_string(),
                    slug: act.slug.to_string(),
                    title: act.title.to_string(),
                    summary: act.summary.to_string(),
                    description: act.description.to_string(),
                    category_slug: cat.slug.to_string(),
                    category_name: cat.name.to_string(),
                    organizer: OrganizerSummary {
                        user_id: None,
                        slug: org.slug.to_string(),
                        display_name: org.display_name.to_string(),
                        account_type: OrganizerAccountType::Individual,
                        bio: Some(org.bio.to_string()),
                        website_url: None,
                        city: Some(org.city.to_string()),
                        verified: org.verified,
                        sibling_discount_percent: 0,
                        average_rating: None,
                        reviews_count: 0,
                    },
                    delivery_mode,
                    schedule_type: match price_unit {
                        PriceUnitDto::Workshop => ActivityScheduleType::OneTime,
                        PriceUnitDto::Course => ActivityScheduleType::FixedTerm,
                        _ => ActivityScheduleType::Recurring,
                    },
                    schedule_ends_at: None,
                    locale: "pl".to_string(),
                    available_locales: vec!["pl".to_string()],
                    currency: "PLN".to_string(),
                    price_minor: act.price_minor,
                    price_unit,
                    min_age_years: act.min_age,
                    max_age_years: act.max_age,
                    country_code: "PL".to_string(),
                    city: act.city.map(str::to_string),
                    address_line: act.address_line.map(str::to_string),
                    latitude: coords.map(|(lat, _)| lat),
                    longitude: coords.map(|(_, lon)| lon),
                    timezone: "Europe/Warsaw".to_string(),
                    cover_image_url: act.cover_image_url.map(str::to_string),
                    gallery_images: Vec::new(),
                    is_featured: act.is_featured,
                    cancellation_policy: CancellationPolicyDto::Standard24h,
                    free_cancellation_hours: 24,
                    cancellation_note: None,
                    sibling_discount_percent: 0,
                    has_online_meeting_info: false,
                    online_link_reveal_minutes: 30,
                    pass_offers: Vec::new(),
                    average_rating: None,
                    reviews_count: 0,
                    groups: vec![group],
                },
                schedule_label: act.schedule_label.to_string(),
                total_capacity: i64::from(act.capacity),
                order_index: idx,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use kursingo_shared::marketplace::ActivityListQuery;

    #[test]
    fn auth_lifecycle_works_in_memory() {
        let store = DevStore::new();
        let user = store
            .register_user(
                "anna@example.pl".to_string(),
                "hash123".to_string(),
                "Anna".to_string(),
                "pl".to_string(),
                AccountRole::Customer,
            )
            .unwrap();
        assert_eq!(user.email, "anna@example.pl");

        let dup = store.register_user(
            "ANNA@example.pl".to_string(),
            "hash456".to_string(),
            "Anna 2".to_string(),
            "pl".to_string(),
            AccountRole::Customer,
        );
        assert!(matches!(dup, Err(AppError::Conflict(_))));

        let (found, hash) = store
            .find_user_for_login("ANNA@example.pl")
            .unwrap()
            .unwrap();
        assert_eq!(found.id, user.id);
        assert_eq!(hash, "hash123");

        let uid = Uuid::parse_str(&user.id).unwrap();
        let tok_hash = [7u8; 32];
        store
            .create_session(uid, tok_hash, None, Utc::now() + Duration::hours(1))
            .unwrap();
        assert_eq!(
            store
                .get_user_by_session_hash(&tok_hash)
                .unwrap()
                .unwrap()
                .id,
            user.id
        );

        store.revoke_session_hash(&tok_hash).unwrap();
        assert!(store.get_user_by_session_hash(&tok_hash).unwrap().is_none());

        let upgraded = store.grant_role(uid, AccountRole::Organizer).unwrap();
        assert!(upgraded.roles.contains(&AccountRole::Customer));
        assert!(upgraded.roles.contains(&AccountRole::Organizer));
        // Granting the same role again is idempotent.
        let again = store.grant_role(uid, AccountRole::Organizer).unwrap();
        assert_eq!(again.roles.len(), 2);
    }

    #[test]
    fn marketplace_filters_and_details_work() {
        let store = DevStore::new();
        let cats = store.list_categories();
        assert_eq!(cats.len(), 7);
        assert!(cats.iter().all(|c| c.activity_count >= 1));
        assert_eq!(cats.iter().map(|c| c.activity_count).sum::<i64>(), 8);

        let q = ActivityListQuery {
            q: Some("tenis".to_string()),
            ..Default::default()
        }
        .normalize("pl")
        .unwrap();
        let res = store.list_activities(&q);
        assert_eq!(res.total, 1);
        assert_eq!(res.items[0].category_slug, "sport");

        let detail = store.get_activity(&res.items[0].slug).unwrap();
        assert_eq!(detail.groups.len(), 1);
        assert_eq!(
            detail.groups[0].upcoming_sessions.len(),
            MAX_UPCOMING_SESSIONS
        );

        // Proximity search around Warsaw within 50 km should only return Warsaw activities.
        let nearby_q = ActivityListQuery {
            lat: Some(52.2297),
            lon: Some(21.0122),
            radius_km: Some(50),
            sort: Some(ActivitySort::Nearest),
            ..Default::default()
        }
        .normalize("pl")
        .unwrap();
        let nearby_res = store.list_activities(&nearby_q);
        assert!(nearby_res.total >= 1);
        assert!(
            nearby_res
                .items
                .iter()
                .all(|a| a.city.as_deref() == Some("Warszawa"))
        );
        assert!(nearby_res.items.iter().all(|a| a.distance_km.is_some()));

        // City autocomplete returns nothing under 2 characters, matches Polish cities at >=2 chars.
        assert!(store.search_cities("w", 8).is_empty());
        let city_hits = store.search_cities("war", 8);
        assert!(
            city_hits
                .iter()
                .any(|c| c.name == "Warszawa" && c.activity_count >= 1)
        );
    }
}
