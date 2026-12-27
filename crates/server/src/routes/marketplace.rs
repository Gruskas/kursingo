//! Public marketplace discovery endpoints mounted under `/api/v1`.
//!
//! Endpoints:
//! - `GET /api/v1/categories`
//! - `GET /api/v1/activities`
//! - `GET /api/v1/activities/{slug}`

use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

use anyhow::anyhow;
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderValue, header},
    response::{IntoResponse, Response},
};
use chrono::{DateTime, NaiveDate, Utc};
use kursingo_shared::cities::{find_city_coords, normalize_pl};
use kursingo_shared::marketplace::{
    ActivityDetail, ActivityGroupDto, ActivityListQuery, ActivityListResponse, ActivitySessionDto,
    ActivitySort, ActivitySummary, CategorySummary, CitySuggestion, DeliveryModeDto,
    NormalizedActivityQuery, OrganizerSummary, PriceUnitDto, is_valid_slug,
};
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, Postgres, QueryBuilder};
use uuid::Uuid;

use crate::{
    config::AppEnv,
    error::AppError,
    state::{AppState, CitiesCacheEntry, PublishedCityCount},
};

const MAX_UPCOMING_SESSIONS_PER_GROUP: usize = 12;
const CITIES_CACHE_TTL: Duration = Duration::from_secs(60);

async fn load_cached_cities(state: &AppState, pool: &PgPool) -> Result<CitiesCacheEntry, AppError> {
    {
        let guard = state.cities_cache.read().await;
        if let Some(entry) = guard.as_ref()
            && entry.fetched_at.elapsed() < CITIES_CACHE_TTL
        {
            return Ok(entry.clone());
        }
    }

    #[derive(sqlx::FromRow)]
    struct PublishedCityRow {
        norm_city: String,
        display_city: String,
        activity_count: i64,
    }

    let rows = sqlx::query_as::<_, PublishedCityRow>(
        "SELECT
            normalize_pl_search(a.city) AS norm_city,
            MIN(btrim(a.city)) AS display_city,
            COUNT(*)::BIGINT AS activity_count
         FROM activities a
         INNER JOIN organizer_profiles o ON o.id = a.organizer_id
         INNER JOIN users u ON u.id = o.user_id AND u.is_active = TRUE
         WHERE a.status = 'published'
           AND o.verification_status NOT IN ('suspended', 'rejected')
           AND a.city IS NOT NULL
           AND char_length(btrim(a.city)) > 0
         GROUP BY normalize_pl_search(a.city)
         ORDER BY MIN(btrim(a.city)) ASC",
    )
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let mut available_cities: Vec<String> = rows.iter().map(|r| r.display_city.clone()).collect();
    available_cities.sort();
    available_cities.dedup();

    let published_counts: Vec<PublishedCityCount> = rows
        .into_iter()
        .map(|r| PublishedCityCount {
            norm_city: r.norm_city,
            display_city: r.display_city,
            activity_count: r.activity_count,
        })
        .collect();

    let entry = CitiesCacheEntry {
        fetched_at: Instant::now(),
        available_cities,
        published_counts,
    };
    *state.cities_cache.write().await = Some(entry.clone());
    Ok(entry)
}

fn cached_json<T: serde::Serialize>(
    state: &AppState,
    payload: T,
    prod_cache_control: &'static str,
) -> Response {
    let mut resp = Json(payload).into_response();
    if state.config.env != AppEnv::Dev {
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static(prod_cache_control),
        );
    }
    resp
}

fn require_db(state: &AppState) -> Result<&PgPool, AppError> {
    state.db.as_ref().ok_or_else(|| {
        AppError::ServiceUnavailable("Baza danych nie jest obecnie skonfigurowana.".to_string())
    })
}

/// Escapes SQL `ILIKE` wildcards (`\`, `%`, `_`) so user search input is matched literally.
fn escape_ilike_pattern(raw: &str) -> String {
    let mut escaped = String::with_capacity(raw.len() + 2);
    escaped.push('%');
    for ch in raw.chars() {
        match ch {
            '\\' | '%' | '_' => {
                escaped.push('\\');
                escaped.push(ch);
            }
            other => escaped.push(other),
        }
    }
    escaped.push('%');
    escaped
}

fn compute_total_pages(total: i64, per_page: u32) -> u32 {
    if total <= 0 || per_page == 0 {
        return 0;
    }
    let per_page_i64 = i64::from(per_page);
    ((total + per_page_i64 - 1) / per_page_i64) as u32
}

#[derive(Debug, Deserialize)]
pub struct LocaleQuery {
    pub locale: Option<String>,
}

pub(crate) fn resolve_locale(requested: Option<&str>, default_locale: &str) -> String {
    requested
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 16)
        .map(str::to_ascii_lowercase)
        .unwrap_or_else(|| default_locale.to_ascii_lowercase())
}

#[derive(sqlx::FromRow)]
struct CategoryQueryRow {
    slug: String,
    icon_key: String,
    name: String,
    description: Option<String>,
    activity_count: i64,
}

/// `GET /api/v1/categories`
pub async fn list_categories(
    State(state): State<AppState>,
    Query(params): Query<LocaleQuery>,
) -> Result<Response, AppError> {
    if state.db.is_none()
        && let Some(dev_store) = state.dev_store.as_ref()
    {
        return Ok(cached_json(
            &state,
            dev_store.list_categories(),
            "public, max-age=60, stale-while-revalidate=300",
        ));
    }
    let pool = require_db(&state)?;
    let locale = resolve_locale(params.locale.as_deref(), &state.config.default_locale);

    let rows = sqlx::query_as::<_, CategoryQueryRow>(
        "SELECT
            c.slug,
            c.icon_key,
            COALESCE(t_req.name, t_pl.name, c.slug) AS name,
            COALESCE(t_req.description, t_pl.description) AS description,
            COUNT(DISTINCT CASE
                WHEN a.id IS NOT NULL
                 AND o.verification_status NOT IN ('suspended', 'rejected')
                 AND ou.is_active = TRUE
                THEN a.id
            END)::BIGINT AS activity_count
         FROM categories c
         LEFT JOIN category_translations t_req
            ON t_req.category_id = c.id AND t_req.locale = $1
         LEFT JOIN category_translations t_pl
            ON t_pl.category_id = c.id AND t_pl.locale = 'pl'
         LEFT JOIN activities a
            ON a.category_id = c.id AND a.status = 'published'
         LEFT JOIN organizer_profiles o
            ON o.id = a.organizer_id
         LEFT JOIN users ou
            ON ou.id = o.user_id
         WHERE c.is_active = TRUE
         GROUP BY c.id, c.slug, c.icon_key, c.sort_order, t_req.name, t_pl.name, t_req.description, t_pl.description
         ORDER BY c.sort_order ASC, c.slug ASC",
    )
    .bind(&locale)
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let categories: Vec<CategorySummary> = rows
        .into_iter()
        .map(|row| CategorySummary {
            slug: row.slug,
            icon_key: row.icon_key,
            name: row.name,
            description: row.description,
            activity_count: row.activity_count,
        })
        .collect();

    Ok(cached_json(
        &state,
        categories,
        "public, max-age=60, stale-while-revalidate=300",
    ))
}

#[derive(Debug, Deserialize)]
pub struct CitySearchQuery {
    pub q: Option<String>,
    pub limit: Option<u8>,
}

/// `GET /api/v1/cities?q=...` — returns city suggestions only once at least 2 characters are typed.
pub async fn list_cities(
    State(state): State<AppState>,
    Query(params): Query<CitySearchQuery>,
) -> Result<Response, AppError> {
    let raw = params.q.unwrap_or_default();
    if raw.chars().count() > 80 {
        return Err(AppError::BadRequest("Nazwa miasta jest zbyt długa.".to_string()));
    }
    let needle = normalize_pl(&raw);
    if needle.chars().count() < 2 {
        return Ok(cached_json(
            &state,
            Vec::<CitySuggestion>::new(),
            "public, max-age=60, stale-while-revalidate=300",
        ));
    }
    let limit = i64::from(params.limit.unwrap_or(8).clamp(1, 20));

    if state.db.is_none()
        && let Some(dev_store) = state.dev_store.as_ref()
    {
        return Ok(cached_json(
            &state,
            dev_store.search_cities(&raw, limit as usize),
            "public, max-age=60, stale-while-revalidate=300",
        ));
    }
    let pool = require_db(&state)?;

    let mut escaped = String::with_capacity(needle.len());
    for ch in needle.chars() {
        match ch {
            '\\' | '%' | '_' => {
                escaped.push('\\');
                escaped.push(ch);
            }
            other => escaped.push(other),
        }
    }
    let contains_pattern = format!("%{escaped}%");

    #[derive(sqlx::FromRow)]
    struct KnownCityRow {
        name: String,
        voivodeship: Option<String>,
        latitude: Option<f64>,
        longitude: Option<f64>,
        normalized_name: String,
    }

    let (cities_cache, known_rows) = tokio::try_join!(
        load_cached_cities(&state, pool),
        async {
            sqlx::query_as::<_, KnownCityRow>(
                "SELECT
                    cc.name,
                    cc.voivodeship::TEXT AS voivodeship,
                    cc.latitude::DOUBLE PRECISION AS latitude,
                    cc.longitude::DOUBLE PRECISION AS longitude,
                    cc.normalized_name
                 FROM city_coordinates cc
                 WHERE cc.normalized_name LIKE $1 ESCAPE '\\'",
            )
            .bind(&contains_pattern)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        }
    )?;

    let counts_by_norm: HashMap<&str, &PublishedCityCount> = cities_cache
        .published_counts
        .iter()
        .map(|entry| (entry.norm_city.as_str(), entry))
        .collect();

    struct CombinedCity {
        suggestion: CitySuggestion,
        norm_name: String,
        is_known_city: bool,
    }

    let mut seen_known: HashSet<String> = HashSet::with_capacity(known_rows.len());
    let mut combined: Vec<CombinedCity> = Vec::with_capacity(known_rows.len() + 8);

    for row in known_rows {
        let activity_count = counts_by_norm
            .get(row.normalized_name.as_str())
            .map(|c| c.activity_count)
            .unwrap_or(0);
        seen_known.insert(row.normalized_name.clone());
        combined.push(CombinedCity {
            suggestion: CitySuggestion {
                name: row.name,
                voivodeship: row.voivodeship,
                latitude: row.latitude,
                longitude: row.longitude,
                activity_count,
            },
            norm_name: row.normalized_name,
            is_known_city: true,
        });
    }

    for entry in &cities_cache.published_counts {
        if entry.norm_city.contains(&needle) && !seen_known.contains(&entry.norm_city) {
            combined.push(CombinedCity {
                suggestion: CitySuggestion {
                    name: entry.display_city.clone(),
                    voivodeship: None,
                    latitude: None,
                    longitude: None,
                    activity_count: entry.activity_count,
                },
                norm_name: entry.norm_city.clone(),
                is_known_city: false,
            });
        }
    }

    combined.sort_by(|a, b| {
        (b.norm_name == needle)
            .cmp(&(a.norm_name == needle))
            .then_with(|| b.norm_name.starts_with(&needle).cmp(&a.norm_name.starts_with(&needle)))
            .then_with(|| b.is_known_city.cmp(&a.is_known_city))
            .then_with(|| {
                (b.suggestion.activity_count > 0).cmp(&(a.suggestion.activity_count > 0))
            })
            .then_with(|| b.suggestion.activity_count.cmp(&a.suggestion.activity_count))
            .then_with(|| a.suggestion.name.cmp(&b.suggestion.name))
    });

    let suggestions: Vec<CitySuggestion> = combined
        .into_iter()
        .take(limit.max(0) as usize)
        .map(|c| c.suggestion)
        .collect();

    Ok(cached_json(
        &state,
        suggestions,
        "public, max-age=60, stale-while-revalidate=300",
    ))
}

#[derive(sqlx::FromRow)]
struct ActivityListRow {
    id: Uuid,
    slug: String,
    title: String,
    summary: String,
    category_slug: String,
    category_name: String,
    organizer_slug: String,
    organizer_name: String,
    organizer_verified: bool,
    organizer_average_rating: Option<f64>,
    organizer_reviews_count: i64,
    delivery_mode: String,
    currency: String,
    price_minor: i64,
    price_unit: String,
    min_age_years: Option<i16>,
    max_age_years: Option<i16>,
    city: Option<String>,
    cover_image_url: Option<String>,
    is_featured: bool,
    next_schedule_label: Option<String>,
    active_group_count: i64,
    total_capacity: i64,
    average_rating: Option<f64>,
    reviews_count: i64,
    distance_km: Option<f64>,
}

/// Resolves proximity search origin coordinates when user geolocation or city+radius is active.
fn resolve_proximity_origin(filter: &NormalizedActivityQuery) -> Option<(f64, f64)> {
    if let Some(coords) = filter.origin_coords {
        return Some(coords);
    }
    if filter.radius_km.is_some()
        && let Some(ref city) = filter.city
    {
        return find_city_coords(city);
    }
    None
}

fn push_activity_filters(
    qb: &mut QueryBuilder<Postgres>,
    filter: &NormalizedActivityQuery,
    escaped_search: Option<&str>,
    proximity_origin: Option<(f64, f64)>,
) {
    qb.push(" WHERE a.status = 'published' AND o.verification_status NOT IN ('suspended', 'rejected')");

    if let Some(pattern) = escaped_search {
        qb.push(" AND (normalize_pl_search(a.title) LIKE normalize_pl_search(");
        qb.push_bind(pattern.to_string());
        qb.push(") ESCAPE '\\' OR normalize_pl_search(a.summary) LIKE normalize_pl_search(");
        qb.push_bind(pattern.to_string());
        qb.push(
            ") ESCAPE '\\' OR normalize_pl_search(COALESCE(a.city, '')) LIKE normalize_pl_search(",
        );
        qb.push_bind(pattern.to_string());
        qb.push(") ESCAPE '\\' OR normalize_pl_search(o.display_name) LIKE normalize_pl_search(");
        qb.push_bind(pattern.to_string());
        qb.push(
            ") ESCAPE '\\' OR EXISTS (SELECT 1 FROM activity_translations at_s WHERE at_s.activity_id = a.id AND (normalize_pl_search(at_s.title) LIKE normalize_pl_search(",
        );
        qb.push_bind(pattern.to_string());
        qb.push(") ESCAPE '\\' OR normalize_pl_search(at_s.summary) LIKE normalize_pl_search(");
        qb.push_bind(pattern.to_string());
        qb.push(") ESCAPE '\\')))");
    }

    if let Some(ref cat_slug) = filter.category_slug {
        qb.push(" AND c.slug = ");
        qb.push_bind(cat_slug.clone());
    }

    if let Some((origin_lat, origin_lon)) = proximity_origin {
        if let Some(radius_km) = filter.radius_km {
            if let Some(ref city) = filter.city {
                qb.push(" AND (normalize_pl_search(COALESCE(a.city, '')) = normalize_pl_search(");
                qb.push_bind(city.clone());
                qb.push(") OR (cc.latitude IS NOT NULL AND haversine_km(");
                qb.push_bind(origin_lat);
                qb.push(", ");
                qb.push_bind(origin_lon);
                qb.push(", cc.latitude, cc.longitude) <= ");
                qb.push_bind(f64::from(radius_km));
                qb.push("))");
            } else {
                qb.push(" AND cc.latitude IS NOT NULL AND haversine_km(");
                qb.push_bind(origin_lat);
                qb.push(", ");
                qb.push_bind(origin_lon);
                qb.push(", cc.latitude, cc.longitude) <= ");
                qb.push_bind(f64::from(radius_km));
            }
        }
    } else if let Some(ref city) = filter.city {
        qb.push(" AND normalize_pl_search(COALESCE(a.city, '')) = normalize_pl_search(");
        qb.push_bind(city.clone());
        qb.push(")");
    }

    if let Some(mode) = filter.delivery_mode {
        qb.push(" AND a.delivery_mode = ");
        qb.push_bind(mode.as_str());
    }

    if let Some(min_price) = filter.min_price_minor {
        qb.push(" AND a.price_minor >= ");
        qb.push_bind(min_price);
    }

    if let Some(max_price) = filter.max_price_minor {
        qb.push(" AND a.price_minor <= ");
        qb.push_bind(max_price);
    }

    if let Some(age) = filter.age {
        qb.push(" AND (a.min_age_years IS NULL OR a.min_age_years <= ");
        qb.push_bind(age);
        qb.push(") AND (a.max_age_years IS NULL OR a.max_age_years >= ");
        qb.push_bind(age);
        qb.push(")");
    }

    if let Some(featured) = filter.featured {
        qb.push(" AND a.is_featured = ");
        qb.push_bind(featured);
    }

    if filter.only_available
        || filter.day_of_week.is_some()
        || filter.date_from.is_some()
        || filter.date_to.is_some()
    {
        qb.push(
            " AND EXISTS (
                SELECT 1
                FROM activity_sessions s
                INNER JOIN activity_groups g ON g.id = s.group_id
                WHERE g.activity_id = a.id
                  AND g.is_active = TRUE
                  AND s.status = 'scheduled'
                  AND s.starts_at > NOW()",
        );
        if filter.only_available {
            qb.push(
                " AND COALESCE(s.capacity_override, g.capacity) > (
                    SELECT COUNT(*) FROM bookings b
                    WHERE b.session_id = s.id AND b.status IN ('confirmed', 'attended')
                )",
            );
        }
        if let Some(dow) = filter.day_of_week {
            qb.push(" AND EXTRACT(ISODOW FROM (s.starts_at AT TIME ZONE a.timezone))::INT = ");
            qb.push_bind(i32::from(dow));
        }
        if let Some(ref date_from) = filter.date_from {
            qb.push(" AND (s.starts_at AT TIME ZONE a.timezone)::DATE >= ");
            qb.push_bind(date_from.clone());
            qb.push("::DATE");
        }
        if let Some(ref date_to) = filter.date_to {
            qb.push(" AND (s.starts_at AT TIME ZONE a.timezone)::DATE <= ");
            qb.push_bind(date_to.clone());
            qb.push("::DATE");
        }
        qb.push(")");
    }
}

/// `GET /api/v1/activities`
pub async fn list_activities(
    State(state): State<AppState>,
    Query(raw_query): Query<ActivityListQuery>,
) -> Result<Response, AppError> {
    let filter = raw_query
        .normalize(&state.config.default_locale)
        .map_err(|msg| AppError::BadRequest(msg.to_string()))?;

    if state.db.is_none()
        && let Some(dev_store) = state.dev_store.as_ref()
    {
        return Ok(cached_json(
            &state,
            dev_store.list_activities(&filter),
            "public, max-age=30, stale-while-revalidate=120",
        ));
    }
    let pool = require_db(&state)?;

    let escaped_search = filter.search.as_deref().map(escape_ilike_pattern);
    let proximity_origin = resolve_proximity_origin(&filter);

    // 1. Total matching rows for pagination metadata (join city_coordinates only for proximity).
    let mut count_qb: QueryBuilder<Postgres> = QueryBuilder::new(
        "SELECT COUNT(*)::BIGINT
         FROM activities a
         INNER JOIN categories c ON c.id = a.category_id
         INNER JOIN organizer_profiles o ON o.id = a.organizer_id
         INNER JOIN users ou ON ou.id = o.user_id AND ou.is_active = TRUE",
    );
    if proximity_origin.is_some() {
        count_qb.push(
            " LEFT JOIN city_coordinates cc
                ON cc.normalized_name = normalize_pl_search(COALESCE(a.city, ''))",
        );
    }
    push_activity_filters(
        &mut count_qb,
        &filter,
        escaped_search.as_deref(),
        proximity_origin,
    );

    // 2. Paginated activity summary rows.
    let mut list_qb: QueryBuilder<Postgres> = QueryBuilder::new(
        "SELECT
            a.id,
            a.slug,
            COALESCE(at_req.title, a.title) AS title,
            COALESCE(at_req.summary, a.summary) AS summary,
            c.slug AS category_slug,
            COALESCE(t_req.name, t_pl.name, c.slug) AS category_name,
            o.slug AS organizer_slug,
            o.display_name AS organizer_name,
            (o.verified_at IS NOT NULL) AS organizer_verified,
            org_r_agg.organizer_average_rating,
            COALESCE(org_r_agg.organizer_reviews_count, 0)::BIGINT AS organizer_reviews_count,
            a.delivery_mode,
            a.currency,
            a.price_minor,
            a.price_unit,
            a.min_age_years,
            a.max_age_years,
            a.city,
            a.cover_image_url,
            a.is_featured,
            COALESCE(g_agg.next_schedule_label, NULL) AS next_schedule_label,
            COALESCE(g_agg.active_group_count, 0)::BIGINT AS active_group_count,
            COALESCE(g_agg.total_capacity, 0)::BIGINT AS total_capacity,
            r_agg.average_rating,
            COALESCE(r_agg.reviews_count, 0)::BIGINT AS reviews_count, ",
    );
    if let Some((origin_lat, origin_lon)) = proximity_origin {
        list_qb.push("CASE WHEN cc.latitude IS NOT NULL THEN ROUND(haversine_km(");
        list_qb.push_bind(origin_lat);
        list_qb.push(", ");
        list_qb.push_bind(origin_lon);
        list_qb.push(", cc.latitude, cc.longitude)::NUMERIC, 1)::DOUBLE PRECISION ELSE NULL END AS distance_km");
    } else {
        list_qb.push("NULL::DOUBLE PRECISION AS distance_km");
    }
    list_qb.push(
        " FROM activities a
         INNER JOIN categories c ON c.id = a.category_id
         INNER JOIN organizer_profiles o ON o.id = a.organizer_id
         INNER JOIN users ou ON ou.id = o.user_id AND ou.is_active = TRUE",
    );
    if proximity_origin.is_some() {
        list_qb.push(
            " LEFT JOIN city_coordinates cc
                ON cc.normalized_name = normalize_pl_search(COALESCE(a.city, ''))",
        );
    }
    list_qb.push(
        " LEFT JOIN activity_translations at_req
            ON at_req.activity_id = a.id AND at_req.locale = ",
    );
    list_qb.push_bind(filter.locale.clone());
    list_qb.push(
        " LEFT JOIN category_translations t_req
            ON t_req.category_id = c.id AND t_req.locale = ",
    );
    list_qb.push_bind(filter.locale.clone());
    list_qb.push(
        " LEFT JOIN category_translations t_pl
            ON t_pl.category_id = c.id AND t_pl.locale = 'pl'
          LEFT JOIN LATERAL (
            SELECT
                COUNT(*)::BIGINT AS active_group_count,
                COALESCE(SUM(g.capacity), 0)::BIGINT AS total_capacity,
                (
                    SELECT g2.schedule_label
                    FROM activity_groups g2
                    WHERE g2.activity_id = a.id
                      AND g2.is_active = TRUE
                      AND g2.schedule_label IS NOT NULL
                    ORDER BY g2.created_at ASC
                    LIMIT 1
                ) AS next_schedule_label
            FROM activity_groups g
            WHERE g.activity_id = a.id AND g.is_active = TRUE
          ) g_agg ON TRUE
          LEFT JOIN LATERAL (
            SELECT
                AVG(ar.rating)::DOUBLE PRECISION AS average_rating,
                COUNT(*)::BIGINT AS reviews_count
            FROM activity_reviews ar
            WHERE ar.activity_id = a.id
          ) r_agg ON TRUE
          LEFT JOIN LATERAL (
            SELECT
                AVG(combined.rating)::DOUBLE PRECISION AS organizer_average_rating,
                COUNT(*)::BIGINT AS organizer_reviews_count
            FROM (
                SELECT ar2.rating
                FROM activity_reviews ar2
                INNER JOIN activities a2 ON a2.id = ar2.activity_id
                WHERE a2.organizer_id = o.id AND a2.status = 'published'
                UNION ALL
                SELECT orv.rating
                FROM organizer_reviews orv
                WHERE orv.organizer_id = o.id
            ) combined
          ) org_r_agg ON TRUE",
    );

    push_activity_filters(
        &mut list_qb,
        &filter,
        escaped_search.as_deref(),
        proximity_origin,
    );

    let order_clause = match filter.sort {
        ActivitySort::Featured => {
            " ORDER BY a.is_featured DESC, a.published_at DESC NULLS LAST, a.created_at DESC, a.id ASC"
        }
        ActivitySort::Nearest if proximity_origin.is_some() => {
            " ORDER BY distance_km ASC NULLS LAST, a.is_featured DESC, a.published_at DESC NULLS LAST, a.id ASC"
        }
        ActivitySort::Nearest => {
            " ORDER BY a.is_featured DESC, a.published_at DESC NULLS LAST, a.created_at DESC, a.id ASC"
        }
        ActivitySort::Newest => {
            " ORDER BY a.published_at DESC NULLS LAST, a.created_at DESC, a.id ASC"
        }
        ActivitySort::PriceAsc => " ORDER BY a.price_minor ASC, a.created_at DESC, a.id ASC",
        ActivitySort::PriceDesc => " ORDER BY a.price_minor DESC, a.created_at DESC, a.id ASC",
    };
    list_qb.push(order_clause);

    let limit = i64::from(filter.per_page);
    let offset = i64::from(filter.page.saturating_sub(1)) * limit;
    list_qb.push(" LIMIT ");
    list_qb.push_bind(limit);
    list_qb.push(" OFFSET ");
    list_qb.push_bind(offset);

    let (total, rows, cities_cache) = tokio::try_join!(
        async {
            count_qb
                .build_query_scalar::<i64>()
                .fetch_one(pool)
                .await
                .map_err(|err| AppError::Internal(err.into()))
        },
        async {
            list_qb
                .build_query_as::<ActivityListRow>()
                .fetch_all(pool)
                .await
                .map_err(|err| AppError::Internal(err.into()))
        },
        load_cached_cities(&state, pool),
    )?;
    let available_cities = cities_cache.available_cities;

    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        let delivery_mode = DeliveryModeDto::parse(&row.delivery_mode)
            .ok_or_else(|| AppError::Internal(anyhow!("invalid delivery_mode in DB")))?;
        let price_unit = PriceUnitDto::parse(&row.price_unit)
            .ok_or_else(|| AppError::Internal(anyhow!("invalid price_unit in DB")))?;

        items.push(ActivitySummary {
            id: row.id.to_string(),
            slug: row.slug,
            title: row.title,
            summary: row.summary,
            category_slug: row.category_slug,
            category_name: row.category_name,
            organizer_slug: row.organizer_slug,
            organizer_name: row.organizer_name,
            organizer_verified: row.organizer_verified,
            organizer_average_rating: row.organizer_average_rating,
            organizer_reviews_count: row.organizer_reviews_count,
            delivery_mode,
            currency: row.currency,
            price_minor: row.price_minor,
            price_unit,
            min_age_years: row.min_age_years,
            max_age_years: row.max_age_years,
            city: row.city,
            cover_image_url: row.cover_image_url,
            is_featured: row.is_featured,
            next_schedule_label: row.next_schedule_label,
            active_group_count: row.active_group_count,
            total_capacity: row.total_capacity,
            average_rating: row.average_rating,
            reviews_count: row.reviews_count,
            distance_km: row.distance_km,
        });
    }

    let total_pages = compute_total_pages(total, filter.per_page);

    Ok(cached_json(
        &state,
        ActivityListResponse {
            items,
            total,
            page: filter.page,
            per_page: filter.per_page,
            total_pages,
            available_cities,
        },
        "public, max-age=30, stale-while-revalidate=120",
    ))
}

#[derive(sqlx::FromRow)]
struct ActivityDetailRow {
    id: Uuid,
    slug: String,
    title: String,
    summary: String,
    description: String,
    category_slug: String,
    category_name: String,
    organizer_slug: String,
    organizer_user_id: Uuid,
    organizer_name: String,
    organizer_bio: Option<String>,
    organizer_website_url: Option<String>,
    organizer_city: Option<String>,
    organizer_verified: bool,
    delivery_mode: String,
    locale: String,
    currency: String,
    price_minor: i64,
    price_unit: String,
    min_age_years: Option<i16>,
    max_age_years: Option<i16>,
    country_code: String,
    city: Option<String>,
    address_line: Option<String>,
    timezone: String,
    cover_image_url: Option<String>,
    is_featured: bool,
    average_rating: Option<f64>,
    reviews_count: i64,
    organizer_average_rating: Option<f64>,
    organizer_reviews_count: i64,
}

#[derive(sqlx::FromRow)]
struct GroupRow {
    id: Uuid,
    name: String,
    schedule_label: Option<String>,
    capacity: i32,
    starts_on: Option<NaiveDate>,
    ends_on: Option<NaiveDate>,
}

#[derive(sqlx::FromRow)]
struct SessionRow {
    id: Uuid,
    group_id: Uuid,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    capacity_override: Option<i32>,
    status: String,
    booked_count: i32,
}

/// `GET /api/v1/activities/{slug}`
pub async fn get_activity(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    Query(params): Query<LocaleQuery>,
) -> Result<Response, AppError> {
    if !is_valid_slug(&slug) {
        return Err(AppError::NotFound);
    }

    if state.db.is_none()
        && let Some(dev_store) = state.dev_store.as_ref()
    {
        return dev_store
            .get_activity(&slug)
            .map(|detail| {
                cached_json(
                    &state,
                    detail,
                    "public, max-age=30, stale-while-revalidate=120",
                )
            })
            .ok_or(AppError::NotFound);
    }
    let pool = require_db(&state)?;

    let locale = resolve_locale(params.locale.as_deref(), &state.config.default_locale);

    let row = sqlx::query_as::<_, ActivityDetailRow>(
        "SELECT
            a.id,
            a.slug,
            COALESCE(at_req.title, a.title) AS title,
            COALESCE(at_req.summary, a.summary) AS summary,
            COALESCE(at_req.description, a.description) AS description,
            c.slug AS category_slug,
            COALESCE(t_req.name, t_pl.name, c.slug) AS category_name,
            o.slug AS organizer_slug,
            o.user_id AS organizer_user_id,
            o.display_name AS organizer_name,
            o.bio AS organizer_bio,
            o.website_url AS organizer_website_url,
            o.city AS organizer_city,
            (o.verified_at IS NOT NULL) AS organizer_verified,
            a.delivery_mode,
            COALESCE(at_req.locale, a.locale) AS locale,
            a.currency,
            a.price_minor,
            a.price_unit,
            a.min_age_years,
            a.max_age_years,
            a.country_code,
            a.city,
            a.address_line,
            a.timezone,
            a.cover_image_url,
            a.is_featured,
            r_agg.average_rating,
            COALESCE(r_agg.reviews_count, 0)::BIGINT AS reviews_count,
            org_r_agg.organizer_average_rating,
            COALESCE(org_r_agg.organizer_reviews_count, 0)::BIGINT AS organizer_reviews_count
         FROM activities a
         INNER JOIN categories c ON c.id = a.category_id
         INNER JOIN organizer_profiles o ON o.id = a.organizer_id
         INNER JOIN users ou ON ou.id = o.user_id AND ou.is_active = TRUE
         LEFT JOIN activity_translations at_req
            ON at_req.activity_id = a.id AND at_req.locale = $2
         LEFT JOIN category_translations t_req
            ON t_req.category_id = c.id AND t_req.locale = $2
         LEFT JOIN category_translations t_pl
            ON t_pl.category_id = c.id AND t_pl.locale = 'pl'
         LEFT JOIN LATERAL (
            SELECT
                AVG(ar.rating)::DOUBLE PRECISION AS average_rating,
                COUNT(*)::BIGINT AS reviews_count
            FROM activity_reviews ar
            WHERE ar.activity_id = a.id
         ) r_agg ON TRUE
         LEFT JOIN LATERAL (
            SELECT
                AVG(combined.rating)::DOUBLE PRECISION AS organizer_average_rating,
                COUNT(*)::BIGINT AS organizer_reviews_count
            FROM (
                SELECT ar2.rating
                FROM activity_reviews ar2
                INNER JOIN activities a2 ON a2.id = ar2.activity_id
                WHERE a2.organizer_id = o.id AND a2.status = 'published'
                UNION ALL
                SELECT orv.rating
                FROM organizer_reviews orv
                WHERE orv.organizer_id = o.id
            ) combined
         ) org_r_agg ON TRUE
         WHERE a.slug = $1
           AND a.status = 'published'
           AND o.verification_status NOT IN ('suspended', 'rejected')",
    )
    .bind(&slug)
    .bind(&locale)
    .fetch_optional(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let Some(row) = row else {
        return Err(AppError::NotFound);
    };

    let delivery_mode = DeliveryModeDto::parse(&row.delivery_mode)
        .ok_or_else(|| AppError::Internal(anyhow!("invalid delivery_mode in DB")))?;
    let price_unit = PriceUnitDto::parse(&row.price_unit)
        .ok_or_else(|| AppError::Internal(anyhow!("invalid price_unit in DB")))?;

    let (group_rows, gallery_images, extra_locales) = tokio::try_join!(
        async {
            sqlx::query_as::<_, GroupRow>(
                "SELECT id, name, schedule_label, capacity, starts_on, ends_on
                 FROM activity_groups
                 WHERE activity_id = $1 AND is_active = TRUE
                 ORDER BY created_at ASC",
            )
            .bind(row.id)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
        async {
            sqlx::query_scalar::<_, String>(
                "SELECT image_url
                 FROM activity_images
                 WHERE activity_id = $1
                 ORDER BY sort_order ASC, created_at ASC",
            )
            .bind(row.id)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
        async {
            sqlx::query_scalar::<_, String>(
                "SELECT locale FROM activities WHERE id = $1
                 UNION
                 SELECT locale FROM activity_translations WHERE activity_id = $1
                 ORDER BY locale ASC",
            )
            .bind(row.id)
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
    )?;

    let group_ids: Vec<Uuid> = group_rows.iter().map(|g| g.id).collect();
    let mut sessions_by_group: HashMap<Uuid, Vec<ActivitySessionDto>> = HashMap::new();

    if !group_ids.is_empty() {
        let session_rows = sqlx::query_as::<_, SessionRow>(
            "WITH ranked_sessions AS (
                SELECT
                    s.id,
                    s.group_id,
                    s.starts_at,
                    s.ends_at,
                    s.capacity_override,
                    s.status,
                    ROW_NUMBER() OVER (PARTITION BY s.group_id ORDER BY s.starts_at ASC) AS rn
                FROM activity_sessions s
                WHERE s.group_id = ANY($1)
                  AND s.status = 'scheduled'
                  AND s.starts_at >= NOW()
             )
             SELECT
                rs.id,
                rs.group_id,
                rs.starts_at,
                rs.ends_at,
                rs.capacity_override,
                rs.status,
                (
                    SELECT COUNT(*)::INT
                    FROM bookings b
                    WHERE b.session_id = rs.id AND b.status IN ('confirmed', 'attended')
                ) AS booked_count
             FROM ranked_sessions rs
             WHERE rs.rn <= $2
             ORDER BY rs.starts_at ASC",
        )
        .bind(&group_ids)
        .bind(MAX_UPCOMING_SESSIONS_PER_GROUP as i64)
        .fetch_all(pool)
        .await
        .map_err(|err| AppError::Internal(err.into()))?;

        let group_capacities: HashMap<Uuid, i32> =
            group_rows.iter().map(|g| (g.id, g.capacity)).collect();

        for s in session_rows {
            let entry = sessions_by_group.entry(s.group_id).or_default();
            let effective_capacity = s
                .capacity_override
                .unwrap_or_else(|| *group_capacities.get(&s.group_id).unwrap_or(&0));
            entry.push(ActivitySessionDto {
                id: s.id.to_string(),
                starts_at: s.starts_at.to_rfc3339(),
                ends_at: s.ends_at.to_rfc3339(),
                capacity: effective_capacity,
                booked_count: s.booked_count,
                seats_left: (effective_capacity - s.booked_count).max(0),
                status: s.status,
            });
        }
    }

    let groups = group_rows
        .into_iter()
        .map(|g| ActivityGroupDto {
            id: g.id.to_string(),
            name: g.name,
            schedule_label: g.schedule_label,
            capacity: g.capacity,
            starts_on: g.starts_on.map(|d| d.to_string()),
            ends_on: g.ends_on.map(|d| d.to_string()),
            upcoming_sessions: sessions_by_group.remove(&g.id).unwrap_or_default(),
        })
        .collect();

    Ok(cached_json(
        &state,
        ActivityDetail {
            id: row.id.to_string(),
            slug: row.slug,
            title: row.title,
            summary: row.summary,
            description: row.description,
            category_slug: row.category_slug,
            category_name: row.category_name,
            organizer: OrganizerSummary {
                user_id: Some(row.organizer_user_id.to_string()),
                slug: row.organizer_slug,
                display_name: row.organizer_name,
                bio: row.organizer_bio,
                website_url: row.organizer_website_url,
                city: row.organizer_city,
                verified: row.organizer_verified,
                average_rating: row.organizer_average_rating,
                reviews_count: row.organizer_reviews_count,
            },
            delivery_mode,
            locale: row.locale,
            available_locales: extra_locales,
            currency: row.currency,
            price_minor: row.price_minor,
            price_unit,
            min_age_years: row.min_age_years,
            max_age_years: row.max_age_years,
            country_code: row.country_code,
            city: row.city,
            address_line: row.address_line,
            timezone: row.timezone,
            cover_image_url: row.cover_image_url,
            gallery_images,
            is_featured: row.is_featured,
            average_rating: row.average_rating,
            reviews_count: row.reviews_count,
            groups,
        },
        "public, max-age=30, stale-while-revalidate=120",
    ))
}

#[derive(Debug, Serialize)]
pub struct SitemapResponse {
    pub activity_slugs: Vec<String>,
    pub organizer_slugs: Vec<String>,
}

/// `GET /api/v1/sitemap` — lightweight slug listing for Next.js `sitemap.ts` (`PERF-03`).
pub async fn get_sitemap(State(state): State<AppState>) -> Result<Response, AppError> {
    if state.db.is_none() {
        return Ok(cached_json(
            &state,
            SitemapResponse {
                activity_slugs: Vec::new(),
                organizer_slugs: Vec::new(),
            },
            "public, max-age=300, stale-while-revalidate=600",
        ));
    }
    let pool = require_db(&state)?;

    let (activity_slugs, organizer_slugs) = tokio::try_join!(
        async {
            sqlx::query_scalar::<_, String>(
                "SELECT a.slug
                 FROM activities a
                 INNER JOIN organizer_profiles o ON o.id = a.organizer_id
                 INNER JOIN users u ON u.id = o.user_id AND u.is_active = TRUE
                 WHERE a.status = 'published'
                   AND o.verification_status NOT IN ('suspended', 'rejected')
                 ORDER BY a.published_at DESC NULLS LAST, a.id ASC
                 LIMIT 5000",
            )
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        },
        async {
            sqlx::query_scalar::<_, String>(
                "SELECT DISTINCT o.slug
                 FROM organizer_profiles o
                 INNER JOIN users u ON u.id = o.user_id AND u.is_active = TRUE
                 INNER JOIN activities a ON a.organizer_id = o.id AND a.status = 'published'
                 WHERE o.verification_status NOT IN ('suspended', 'rejected')
                 ORDER BY o.slug ASC
                 LIMIT 2000",
            )
            .fetch_all(pool)
            .await
            .map_err(|err| AppError::Internal(err.into()))
        }
    )?;

    Ok(cached_json(
        &state,
        SitemapResponse {
            activity_slugs,
            organizer_slugs,
        },
        "public, max-age=300, stale-while-revalidate=600",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_ilike_wildcards_safely() {
        assert_eq!(escape_ilike_pattern("tenis"), "%tenis%");
        assert_eq!(escape_ilike_pattern("100%_test\\x"), "%100\\%\\_test\\\\x%");
    }

    #[test]
    fn computes_pagination_total_pages_accurately() {
        assert_eq!(compute_total_pages(0, 12), 0);
        assert_eq!(compute_total_pages(1, 12), 1);
        assert_eq!(compute_total_pages(12, 12), 1);
        assert_eq!(compute_total_pages(13, 12), 2);
        assert_eq!(compute_total_pages(24, 12), 2);
    }

    #[test]
    fn resolves_locale_with_fallback() {
        assert_eq!(resolve_locale(Some(" PL "), "pl"), "pl");
        assert_eq!(resolve_locale(Some("en"), "pl"), "en");
        assert_eq!(resolve_locale(Some("   "), "pl"), "pl");
        assert_eq!(resolve_locale(None, "PL"), "pl");
    }
}
