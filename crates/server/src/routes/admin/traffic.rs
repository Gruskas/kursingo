//! `GET /api/v1/admin/traffic` — real-time presence, human vs. bot analytics, timelines, and breakdowns.

use axum::{
    Json,
    extract::{Query, State},
};
use chrono::{DateTime, Utc};
use kursingo_shared::traffic::{
    AdminTrafficResponse, TrafficActivePageRow, TrafficBotRow, TrafficBreakdownItem,
    TrafficLiveStats, TrafficRecentEventRow, TrafficSummaryStats, TrafficTimelinePoint,
    TrafficTopPageRow,
};
use serde::Deserialize;

use crate::{
    auth::extractors::AdminUser,
    error::AppError,
    routes::admin::common::require_pg,
    state::AppState,
};

const ACTIVE_WINDOW_MINUTES: u32 = 5;

#[derive(Debug, Deserialize)]
pub struct TrafficQuery {
    pub range: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TrafficRange {
    Hour1,
    Hours24,
    Days7,
    Days30,
}

impl TrafficRange {
    fn parse(raw: Option<&str>) -> Self {
        match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
            Some("1h") => Self::Hour1,
            Some("7d") => Self::Days7,
            Some("30d") => Self::Days30,
            _ => Self::Hours24,
        }
    }

    const fn as_str(self) -> &'static str {
        match self {
            Self::Hour1 => "1h",
            Self::Hours24 => "24h",
            Self::Days7 => "7d",
            Self::Days30 => "30d",
        }
    }

    const fn hours(self) -> i64 {
        match self {
            Self::Hour1 => 1,
            Self::Hours24 => 24,
            Self::Days7 => 24 * 7,
            Self::Days30 => 24 * 30,
        }
    }
}

fn round_one_decimal(value: f64) -> f64 {
    (value * 10.0).round() / 10.0
}

fn to_breakdown(rows: Vec<(String, i64)>) -> Vec<TrafficBreakdownItem> {
    let total: i64 = rows.iter().map(|(_, c)| *c).sum();
    rows.into_iter()
        .map(|(label, count)| {
            let share_percent = if total > 0 {
                round_one_decimal((count as f64 / total as f64) * 100.0)
            } else {
                0.0
            };
            TrafficBreakdownItem {
                label,
                count,
                share_percent,
            }
        })
        .collect()
}

/// `GET /api/v1/admin/traffic?range=1h|24h|7d|30d`
pub async fn get_traffic(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
    Query(query): Query<TrafficQuery>,
) -> Result<Json<AdminTrafficResponse>, AppError> {
    let pool = require_pg(&state)?;
    let range = TrafficRange::parse(query.range.as_deref());
    let range_hours = range.hours();
    let double_range_hours = range_hours * 2;

    #[derive(sqlx::FromRow)]
    struct LiveCountsRow {
        active_users_now: i64,
        active_guests_now: i64,
        active_bots_now: i64,
    }

    #[derive(sqlx::FromRow)]
    struct ActivePageDbRow {
        path: String,
        users_count: i64,
        guests_count: i64,
    }

    #[derive(sqlx::FromRow)]
    struct SummaryDbRow {
        human_pageviews: i64,
        prev_human_pageviews: i64,
        unique_logged_in_users: i64,
        unique_guests: i64,
        prev_unique_logged_in_users: i64,
        prev_unique_guests: i64,
        logged_in_pageviews: i64,
        guest_pageviews: i64,
        bot_hits: i64,
        prev_bot_hits: i64,
        unique_bots: i64,
    }

    #[derive(sqlx::FromRow)]
    struct TimelineDbRow {
        bucket_start: DateTime<Utc>,
        human_pageviews: i64,
        unique_humans: i64,
        logged_in_pageviews: i64,
        guest_pageviews: i64,
        bot_hits: i64,
    }

    #[derive(sqlx::FromRow)]
    struct TopPageDbRow {
        path: String,
        human_pageviews: i64,
        unique_humans: i64,
        logged_in_pageviews: i64,
        bot_hits: i64,
    }

    #[derive(sqlx::FromRow)]
    struct TopBotDbRow {
        bot_name: String,
        bot_category: String,
        hits: i64,
        unique_sources: i64,
        last_seen_at: DateTime<Utc>,
    }

    #[derive(sqlx::FromRow)]
    struct LabelCountRow {
        label: String,
        count: i64,
    }

    #[derive(sqlx::FromRow)]
    struct RecentEventDbRow {
        id: i64,
        occurred_at: DateTime<Utc>,
        visitor_kind: String,
        user_email: Option<String>,
        user_display_name: Option<String>,
        bot_name: Option<String>,
        bot_category: Option<String>,
        path: String,
        referrer_host: Option<String>,
        device_type: String,
        browser_family: String,
        os_family: String,
        source: String,
        user_agent_short: Option<String>,
    }

    let live_counts_fut = sqlx::query_as::<_, LiveCountsRow>(
        "WITH active AS (
            SELECT visitor_hash, user_id, is_bot
            FROM traffic_active_sessions
            WHERE last_seen_at >= NOW() - make_interval(mins => $1)
        ),
        logged_hashes AS (
            SELECT DISTINCT visitor_hash
            FROM active
            WHERE NOT is_bot AND user_id IS NOT NULL
        )
        SELECT
            (SELECT COUNT(DISTINCT user_id)::BIGINT FROM active WHERE NOT is_bot AND user_id IS NOT NULL) AS active_users_now,
            (SELECT COUNT(DISTINCT visitor_hash)::BIGINT FROM active
             WHERE NOT is_bot AND user_id IS NULL
               AND visitor_hash NOT IN (SELECT visitor_hash FROM logged_hashes)) AS active_guests_now,
            (SELECT COUNT(DISTINCT visitor_hash)::BIGINT FROM active WHERE is_bot) AS active_bots_now",
    )
    .bind(ACTIVE_WINDOW_MINUTES as i32)
    .fetch_one(pool);

    let active_pages_fut = sqlx::query_as::<_, ActivePageDbRow>(
        "WITH active AS (
            SELECT current_path, visitor_hash, user_id
            FROM traffic_active_sessions
            WHERE NOT is_bot
              AND last_seen_at >= NOW() - make_interval(mins => $1)
        ),
        logged_hashes AS (
            SELECT DISTINCT current_path, visitor_hash
            FROM active
            WHERE user_id IS NOT NULL
        )
        SELECT
            a.current_path AS path,
            COUNT(DISTINCT a.user_id) FILTER (WHERE a.user_id IS NOT NULL)::BIGINT AS users_count,
            COUNT(DISTINCT a.visitor_hash) FILTER (
                WHERE a.user_id IS NULL
                  AND NOT EXISTS (
                      SELECT 1 FROM logged_hashes lh
                      WHERE lh.current_path = a.current_path AND lh.visitor_hash = a.visitor_hash
                  )
            )::BIGINT AS guests_count
        FROM active a
        GROUP BY a.current_path
        ORDER BY (
            COUNT(DISTINCT a.user_id) FILTER (WHERE a.user_id IS NOT NULL)
            + COUNT(DISTINCT a.visitor_hash) FILTER (
                WHERE a.user_id IS NULL
                  AND NOT EXISTS (
                      SELECT 1 FROM logged_hashes lh
                      WHERE lh.current_path = a.current_path AND lh.visitor_hash = a.visitor_hash
                  )
            )
        ) DESC, a.current_path ASC
        LIMIT 8",
    )
    .bind(ACTIVE_WINDOW_MINUTES as i32)
    .fetch_all(pool);

    let summary_fut = sqlx::query_as::<_, SummaryDbRow>(
        "WITH curr AS (
            SELECT visitor_hash, user_id, is_bot
            FROM traffic_events
            WHERE occurred_at >= NOW() - make_interval(hours => $1)
        ),
        curr_logged_hashes AS (
            SELECT DISTINCT visitor_hash
            FROM curr
            WHERE NOT is_bot AND user_id IS NOT NULL
        ),
        prev AS (
            SELECT visitor_hash, user_id, is_bot
            FROM traffic_events
            WHERE occurred_at >= NOW() - make_interval(hours => $2)
              AND occurred_at < NOW() - make_interval(hours => $1)
        ),
        prev_logged_hashes AS (
            SELECT DISTINCT visitor_hash
            FROM prev
            WHERE NOT is_bot AND user_id IS NOT NULL
        )
        SELECT
            (SELECT COUNT(*)::BIGINT FROM curr WHERE NOT is_bot) AS human_pageviews,
            (SELECT COUNT(*)::BIGINT FROM prev WHERE NOT is_bot) AS prev_human_pageviews,
            (SELECT COUNT(DISTINCT user_id)::BIGINT FROM curr WHERE NOT is_bot AND user_id IS NOT NULL) AS unique_logged_in_users,
            (SELECT COUNT(DISTINCT visitor_hash)::BIGINT FROM curr
             WHERE NOT is_bot AND user_id IS NULL
               AND visitor_hash NOT IN (SELECT visitor_hash FROM curr_logged_hashes)) AS unique_guests,
            (SELECT COUNT(DISTINCT user_id)::BIGINT FROM prev WHERE NOT is_bot AND user_id IS NOT NULL) AS prev_unique_logged_in_users,
            (SELECT COUNT(DISTINCT visitor_hash)::BIGINT FROM prev
             WHERE NOT is_bot AND user_id IS NULL
               AND visitor_hash NOT IN (SELECT visitor_hash FROM prev_logged_hashes)) AS prev_unique_guests,
            (SELECT COUNT(*)::BIGINT FROM curr WHERE NOT is_bot AND user_id IS NOT NULL) AS logged_in_pageviews,
            (SELECT COUNT(*)::BIGINT FROM curr WHERE NOT is_bot AND user_id IS NULL) AS guest_pageviews,
            (SELECT COUNT(*)::BIGINT FROM curr WHERE is_bot) AS bot_hits,
            (SELECT COUNT(*)::BIGINT FROM prev WHERE is_bot) AS prev_bot_hits,
            (SELECT COUNT(DISTINCT visitor_hash)::BIGINT FROM curr WHERE is_bot) AS unique_bots",
    )
    .bind(range_hours as i32)
    .bind(double_range_hours as i32)
    .fetch_one(pool);

    let timeline_sql = match range {
        TrafficRange::Hour1 => {
            "WITH bounds AS (
                SELECT date_trunc('hour', NOW()) + floor(extract(minute FROM NOW()) / 5.0) * INTERVAL '5 minutes' AS end_bucket
            ),
            series AS (
                SELECT generate_series(
                    (SELECT end_bucket FROM bounds) - INTERVAL '55 minutes',
                    (SELECT end_bucket FROM bounds),
                    INTERVAL '5 minutes'
                ) AS bucket_start
            ),
            agg AS (
                SELECT
                    date_trunc('hour', occurred_at) + floor(extract(minute FROM occurred_at) / 5.0) * INTERVAL '5 minutes' AS bucket_start,
                    COUNT(*) FILTER (WHERE NOT is_bot)::BIGINT AS human_pageviews,
                    COUNT(DISTINCT COALESCE('u:' || user_id::text, visitor_hash)) FILTER (WHERE NOT is_bot)::BIGINT AS unique_humans,
                    COUNT(*) FILTER (WHERE NOT is_bot AND user_id IS NOT NULL)::BIGINT AS logged_in_pageviews,
                    COUNT(*) FILTER (WHERE NOT is_bot AND user_id IS NULL)::BIGINT AS guest_pageviews,
                    COUNT(*) FILTER (WHERE is_bot)::BIGINT AS bot_hits
                FROM traffic_events
                WHERE occurred_at >= (SELECT end_bucket FROM bounds) - INTERVAL '55 minutes'
                GROUP BY 1
            )
            SELECT
                s.bucket_start,
                COALESCE(a.human_pageviews, 0)::BIGINT AS human_pageviews,
                COALESCE(a.unique_humans, 0)::BIGINT AS unique_humans,
                COALESCE(a.logged_in_pageviews, 0)::BIGINT AS logged_in_pageviews,
                COALESCE(a.guest_pageviews, 0)::BIGINT AS guest_pageviews,
                COALESCE(a.bot_hits, 0)::BIGINT AS bot_hits
            FROM series s
            LEFT JOIN agg a ON a.bucket_start = s.bucket_start
            ORDER BY s.bucket_start ASC"
        }
        TrafficRange::Hours24 => {
            "WITH bounds AS (
                SELECT date_trunc('hour', NOW()) AS end_bucket
            ),
            series AS (
                SELECT generate_series(
                    (SELECT end_bucket FROM bounds) - INTERVAL '23 hours',
                    (SELECT end_bucket FROM bounds),
                    INTERVAL '1 hour'
                ) AS bucket_start
            ),
            agg AS (
                SELECT
                    date_trunc('hour', occurred_at) AS bucket_start,
                    COUNT(*) FILTER (WHERE NOT is_bot)::BIGINT AS human_pageviews,
                    COUNT(DISTINCT COALESCE('u:' || user_id::text, visitor_hash)) FILTER (WHERE NOT is_bot)::BIGINT AS unique_humans,
                    COUNT(*) FILTER (WHERE NOT is_bot AND user_id IS NOT NULL)::BIGINT AS logged_in_pageviews,
                    COUNT(*) FILTER (WHERE NOT is_bot AND user_id IS NULL)::BIGINT AS guest_pageviews,
                    COUNT(*) FILTER (WHERE is_bot)::BIGINT AS bot_hits
                FROM traffic_events
                WHERE occurred_at >= (SELECT end_bucket FROM bounds) - INTERVAL '23 hours'
                GROUP BY 1
            )
            SELECT
                s.bucket_start,
                COALESCE(a.human_pageviews, 0)::BIGINT AS human_pageviews,
                COALESCE(a.unique_humans, 0)::BIGINT AS unique_humans,
                COALESCE(a.logged_in_pageviews, 0)::BIGINT AS logged_in_pageviews,
                COALESCE(a.guest_pageviews, 0)::BIGINT AS guest_pageviews,
                COALESCE(a.bot_hits, 0)::BIGINT AS bot_hits
            FROM series s
            LEFT JOIN agg a ON a.bucket_start = s.bucket_start
            ORDER BY s.bucket_start ASC"
        }
        TrafficRange::Days7 => {
            "WITH bounds AS (
                SELECT date_trunc('day', NOW()) AS end_bucket
            ),
            series AS (
                SELECT generate_series(
                    (SELECT end_bucket FROM bounds) - INTERVAL '6 days',
                    (SELECT end_bucket FROM bounds),
                    INTERVAL '1 day'
                ) AS bucket_start
            ),
            agg AS (
                SELECT
                    date_trunc('day', occurred_at) AS bucket_start,
                    COUNT(*) FILTER (WHERE NOT is_bot)::BIGINT AS human_pageviews,
                    COUNT(DISTINCT COALESCE('u:' || user_id::text, visitor_hash)) FILTER (WHERE NOT is_bot)::BIGINT AS unique_humans,
                    COUNT(*) FILTER (WHERE NOT is_bot AND user_id IS NOT NULL)::BIGINT AS logged_in_pageviews,
                    COUNT(*) FILTER (WHERE NOT is_bot AND user_id IS NULL)::BIGINT AS guest_pageviews,
                    COUNT(*) FILTER (WHERE is_bot)::BIGINT AS bot_hits
                FROM traffic_events
                WHERE occurred_at >= (SELECT end_bucket FROM bounds) - INTERVAL '6 days'
                GROUP BY 1
            )
            SELECT
                s.bucket_start,
                COALESCE(a.human_pageviews, 0)::BIGINT AS human_pageviews,
                COALESCE(a.unique_humans, 0)::BIGINT AS unique_humans,
                COALESCE(a.logged_in_pageviews, 0)::BIGINT AS logged_in_pageviews,
                COALESCE(a.guest_pageviews, 0)::BIGINT AS guest_pageviews,
                COALESCE(a.bot_hits, 0)::BIGINT AS bot_hits
            FROM series s
            LEFT JOIN agg a ON a.bucket_start = s.bucket_start
            ORDER BY s.bucket_start ASC"
        }
        TrafficRange::Days30 => {
            "WITH bounds AS (
                SELECT date_trunc('day', NOW()) AS end_bucket
            ),
            series AS (
                SELECT generate_series(
                    (SELECT end_bucket FROM bounds) - INTERVAL '29 days',
                    (SELECT end_bucket FROM bounds),
                    INTERVAL '1 day'
                ) AS bucket_start
            ),
            agg AS (
                SELECT
                    date_trunc('day', occurred_at) AS bucket_start,
                    COUNT(*) FILTER (WHERE NOT is_bot)::BIGINT AS human_pageviews,
                    COUNT(DISTINCT COALESCE('u:' || user_id::text, visitor_hash)) FILTER (WHERE NOT is_bot)::BIGINT AS unique_humans,
                    COUNT(*) FILTER (WHERE NOT is_bot AND user_id IS NOT NULL)::BIGINT AS logged_in_pageviews,
                    COUNT(*) FILTER (WHERE NOT is_bot AND user_id IS NULL)::BIGINT AS guest_pageviews,
                    COUNT(*) FILTER (WHERE is_bot)::BIGINT AS bot_hits
                FROM traffic_events
                WHERE occurred_at >= (SELECT end_bucket FROM bounds) - INTERVAL '29 days'
                GROUP BY 1
            )
            SELECT
                s.bucket_start,
                COALESCE(a.human_pageviews, 0)::BIGINT AS human_pageviews,
                COALESCE(a.unique_humans, 0)::BIGINT AS unique_humans,
                COALESCE(a.logged_in_pageviews, 0)::BIGINT AS logged_in_pageviews,
                COALESCE(a.guest_pageviews, 0)::BIGINT AS guest_pageviews,
                COALESCE(a.bot_hits, 0)::BIGINT AS bot_hits
            FROM series s
            LEFT JOIN agg a ON a.bucket_start = s.bucket_start
            ORDER BY s.bucket_start ASC"
        }
    };

    let timeline_fut = sqlx::query_as::<_, TimelineDbRow>(timeline_sql).fetch_all(pool);

    let top_pages_fut = sqlx::query_as::<_, TopPageDbRow>(
        "SELECT
            path,
            COUNT(*) FILTER (WHERE NOT is_bot)::BIGINT AS human_pageviews,
            COUNT(DISTINCT COALESCE('u:' || user_id::text, visitor_hash)) FILTER (WHERE NOT is_bot)::BIGINT AS unique_humans,
            COUNT(*) FILTER (WHERE NOT is_bot AND user_id IS NOT NULL)::BIGINT AS logged_in_pageviews,
            COUNT(*) FILTER (WHERE is_bot)::BIGINT AS bot_hits
        FROM traffic_events
        WHERE occurred_at >= NOW() - make_interval(hours => $1)
        GROUP BY path
        ORDER BY human_pageviews DESC, bot_hits DESC, path ASC
        LIMIT 15",
    )
    .bind(range_hours as i32)
    .fetch_all(pool);

    let top_bots_fut = sqlx::query_as::<_, TopBotDbRow>(
        "SELECT
            COALESCE(bot_name, 'Inny bot') AS bot_name,
            COALESCE(bot_category, 'other_bot') AS bot_category,
            COUNT(*)::BIGINT AS hits,
            COUNT(DISTINCT visitor_hash)::BIGINT AS unique_sources,
            MAX(occurred_at) AS last_seen_at
        FROM traffic_events
        WHERE is_bot = TRUE
          AND occurred_at >= NOW() - make_interval(hours => $1)
        GROUP BY COALESCE(bot_name, 'Inny bot'), COALESCE(bot_category, 'other_bot')
        ORDER BY hits DESC, bot_name ASC
        LIMIT 15",
    )
    .bind(range_hours as i32)
    .fetch_all(pool);

    let bot_categories_fut = sqlx::query_as::<_, LabelCountRow>(
        "SELECT
            COALESCE(bot_category, 'other_bot') AS label,
            COUNT(*)::BIGINT AS count
        FROM traffic_events
        WHERE is_bot = TRUE
          AND occurred_at >= NOW() - make_interval(hours => $1)
        GROUP BY COALESCE(bot_category, 'other_bot')
        ORDER BY count DESC, label ASC",
    )
    .bind(range_hours as i32)
    .fetch_all(pool);

    let referrers_fut = sqlx::query_as::<_, LabelCountRow>(
        "SELECT
            COALESCE(referrer_host, 'direct') AS label,
            COUNT(*)::BIGINT AS count
        FROM traffic_events
        WHERE NOT is_bot
          AND occurred_at >= NOW() - make_interval(hours => $1)
        GROUP BY COALESCE(referrer_host, 'direct')
        ORDER BY count DESC, label ASC
        LIMIT 10",
    )
    .bind(range_hours as i32)
    .fetch_all(pool);

    let devices_fut = sqlx::query_as::<_, LabelCountRow>(
        "SELECT
            device_type AS label,
            COUNT(*)::BIGINT AS count
        FROM traffic_events
        WHERE NOT is_bot
          AND occurred_at >= NOW() - make_interval(hours => $1)
        GROUP BY device_type
        ORDER BY count DESC, label ASC",
    )
    .bind(range_hours as i32)
    .fetch_all(pool);

    let browsers_fut = sqlx::query_as::<_, LabelCountRow>(
        "SELECT
            browser_family AS label,
            COUNT(*)::BIGINT AS count
        FROM traffic_events
        WHERE NOT is_bot
          AND occurred_at >= NOW() - make_interval(hours => $1)
        GROUP BY browser_family
        ORDER BY count DESC, label ASC
        LIMIT 8",
    )
    .bind(range_hours as i32)
    .fetch_all(pool);

    let os_fut = sqlx::query_as::<_, LabelCountRow>(
        "SELECT
            os_family AS label,
            COUNT(*)::BIGINT AS count
        FROM traffic_events
        WHERE NOT is_bot
          AND occurred_at >= NOW() - make_interval(hours => $1)
        GROUP BY os_family
        ORDER BY count DESC, label ASC
        LIMIT 8",
    )
    .bind(range_hours as i32)
    .fetch_all(pool);

    let recent_fut = sqlx::query_as::<_, RecentEventDbRow>(
        "SELECT
            e.id,
            e.occurred_at,
            e.visitor_kind,
            u.email AS user_email,
            u.display_name AS user_display_name,
            e.bot_name,
            e.bot_category,
            e.path,
            e.referrer_host,
            e.device_type,
            e.browser_family,
            e.os_family,
            e.source,
            e.user_agent_short
        FROM traffic_events e
        LEFT JOIN users u ON u.id = e.user_id
        WHERE e.occurred_at >= NOW() - make_interval(hours => $1)
        ORDER BY e.occurred_at DESC, e.id DESC
        LIMIT 40",
    )
    .bind(range_hours as i32)
    .fetch_all(pool);

    let (
        live_counts,
        active_pages_rows,
        summary_row,
        timeline_rows,
        top_pages_rows,
        top_bots_rows,
        bot_cat_rows,
        referrer_rows,
        device_rows,
        browser_rows,
        os_rows,
        recent_rows,
    ) = tokio::try_join!(
        live_counts_fut,
        active_pages_fut,
        summary_fut,
        timeline_fut,
        top_pages_fut,
        top_bots_fut,
        bot_categories_fut,
        referrers_fut,
        devices_fut,
        browsers_fut,
        os_fut,
        recent_fut,
    )
    .map_err(|err| AppError::Internal(err.into()))?;

    let active_humans_now = live_counts.active_users_now + live_counts.active_guests_now;
    let active_pages = active_pages_rows
        .into_iter()
        .map(|row| TrafficActivePageRow {
            path: row.path,
            humans_count: row.users_count + row.guests_count,
            users_count: row.users_count,
            guests_count: row.guests_count,
        })
        .collect();

    let unique_human_visitors = summary_row.unique_logged_in_users + summary_row.unique_guests;
    let prev_unique_human_visitors =
        summary_row.prev_unique_logged_in_users + summary_row.prev_unique_guests;
    let total_hits = summary_row.human_pageviews + summary_row.bot_hits;
    let bot_share_percent = if total_hits > 0 {
        round_one_decimal((summary_row.bot_hits as f64 / total_hits as f64) * 100.0)
    } else {
        0.0
    };
    let avg_pages_per_human = if unique_human_visitors > 0 {
        round_one_decimal(summary_row.human_pageviews as f64 / unique_human_visitors as f64)
    } else {
        0.0
    };

    Ok(Json(AdminTrafficResponse {
        range: range.as_str().to_string(),
        range_hours,
        active_window_minutes: ACTIVE_WINDOW_MINUTES,
        generated_at: Utc::now().to_rfc3339(),
        live: TrafficLiveStats {
            active_humans_now,
            active_users_now: live_counts.active_users_now,
            active_guests_now: live_counts.active_guests_now,
            active_bots_now: live_counts.active_bots_now,
            active_pages,
        },
        summary: TrafficSummaryStats {
            total_hits,
            human_pageviews: summary_row.human_pageviews,
            prev_human_pageviews: summary_row.prev_human_pageviews,
            unique_human_visitors,
            prev_unique_human_visitors,
            unique_logged_in_users: summary_row.unique_logged_in_users,
            unique_guests: summary_row.unique_guests,
            logged_in_pageviews: summary_row.logged_in_pageviews,
            guest_pageviews: summary_row.guest_pageviews,
            bot_hits: summary_row.bot_hits,
            prev_bot_hits: summary_row.prev_bot_hits,
            unique_bots: summary_row.unique_bots,
            bot_share_percent,
            avg_pages_per_human,
        },
        timeline: timeline_rows
            .into_iter()
            .map(|r| TrafficTimelinePoint {
                bucket_start: r.bucket_start.to_rfc3339(),
                human_pageviews: r.human_pageviews,
                unique_humans: r.unique_humans,
                logged_in_pageviews: r.logged_in_pageviews,
                guest_pageviews: r.guest_pageviews,
                bot_hits: r.bot_hits,
            })
            .collect(),
        top_pages: top_pages_rows
            .into_iter()
            .map(|r| TrafficTopPageRow {
                path: r.path,
                human_pageviews: r.human_pageviews,
                unique_humans: r.unique_humans,
                logged_in_pageviews: r.logged_in_pageviews,
                bot_hits: r.bot_hits,
            })
            .collect(),
        top_bots: top_bots_rows
            .into_iter()
            .map(|r| TrafficBotRow {
                bot_name: r.bot_name,
                bot_category: r.bot_category,
                hits: r.hits,
                unique_sources: r.unique_sources,
                last_seen_at: r.last_seen_at.to_rfc3339(),
            })
            .collect(),
        bot_categories: to_breakdown(
            bot_cat_rows
                .into_iter()
                .map(|r| (r.label, r.count))
                .collect(),
        ),
        top_referrers: to_breakdown(
            referrer_rows
                .into_iter()
                .map(|r| (r.label, r.count))
                .collect(),
        ),
        devices: to_breakdown(
            device_rows
                .into_iter()
                .map(|r| (r.label, r.count))
                .collect(),
        ),
        browsers: to_breakdown(
            browser_rows
                .into_iter()
                .map(|r| (r.label, r.count))
                .collect(),
        ),
        operating_systems: to_breakdown(
            os_rows.into_iter().map(|r| (r.label, r.count)).collect(),
        ),
        recent_events: recent_rows
            .into_iter()
            .map(|r| TrafficRecentEventRow {
                id: r.id,
                occurred_at: r.occurred_at.to_rfc3339(),
                visitor_kind: r.visitor_kind,
                user_email: r.user_email,
                user_display_name: r.user_display_name,
                bot_name: r.bot_name,
                bot_category: r.bot_category,
                path: r.path,
                referrer_host: r.referrer_host,
                device_type: r.device_type,
                browser_family: r.browser_family,
                os_family: r.os_family,
                source: r.source,
                user_agent_short: r.user_agent_short,
            })
            .collect(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_traffic_range_safely() {
        assert_eq!(TrafficRange::parse(None), TrafficRange::Hours24);
        assert_eq!(TrafficRange::parse(Some("1h")), TrafficRange::Hour1);
        assert_eq!(TrafficRange::parse(Some("24h")), TrafficRange::Hours24);
        assert_eq!(TrafficRange::parse(Some("7d")), TrafficRange::Days7);
        assert_eq!(TrafficRange::parse(Some("30d")), TrafficRange::Days30);
        assert_eq!(TrafficRange::parse(Some("invalid")), TrafficRange::Hours24);
    }
}
