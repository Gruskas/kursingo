//! `GET /api/v1/admin/overview` — operational KPIs, attention queues, and recent audit activity.

use axum::{
    Json,
    extract::{Query, State},
};
use kursingo_shared::admin::AdminOverviewResponse;
use serde::Deserialize;

use crate::{
    auth::extractors::AdminUser,
    error::AppError,
    routes::admin::common::{AuditDbRow, require_pg},
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct OverviewQuery {
    pub range: Option<String>,
}

fn parse_range_days(raw: Option<&str>) -> u32 {
    match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
        Some("30d") | Some("30") => 30,
        _ => 7,
    }
}

/// `GET /api/v1/admin/overview?range=7d|30d`
pub async fn overview(
    AdminUser(_admin): AdminUser,
    State(state): State<AppState>,
    Query(query): Query<OverviewQuery>,
) -> Result<Json<AdminOverviewResponse>, AppError> {
    let pool = require_pg(&state)?;
    let range_days = parse_range_days(query.range.as_deref());

    #[derive(sqlx::FromRow)]
    struct CountsRow {
        users_count: i64,
        active_users_count: i64,
        new_users_in_range: i64,
        organizers_count: i64,
        verified_organizers_count: i64,
        pending_organizers_count: i64,
        stale_pending_organizers_count: i64,
        published_activities_count: i64,
        draft_activities_count: i64,
        draft_without_sessions_count: i64,
        bookings_count: i64,
        new_bookings_in_range: i64,
        orders_count: i64,
        new_orders_in_range: i64,
        gross_revenue_minor_in_range: i64,
        failed_or_stale_orders_count: i64,
        reviews_count: i64,
        open_reports_count: i64,
        active_humans_now: i64,
        active_bots_now: i64,
        unique_human_visitors_in_range: i64,
        human_pageviews_in_range: i64,
        bot_hits_in_range: i64,
    }

    let row = sqlx::query_as::<_, CountsRow>(
        "SELECT
            (SELECT COUNT(*)::BIGINT FROM users) AS users_count,
            (SELECT COUNT(*)::BIGINT FROM users WHERE is_active = TRUE) AS active_users_count,
            (SELECT COUNT(*)::BIGINT FROM users WHERE created_at >= NOW() - make_interval(days => $1)) AS new_users_in_range,
            (SELECT COUNT(*)::BIGINT FROM organizer_profiles) AS organizers_count,
            (SELECT COUNT(*)::BIGINT FROM organizer_profiles WHERE verification_status = 'verified') AS verified_organizers_count,
            (SELECT COUNT(*)::BIGINT FROM organizer_profiles WHERE verification_status IN ('pending', 'needs_info')) AS pending_organizers_count,
            (SELECT COUNT(*)::BIGINT FROM organizer_profiles WHERE verification_status = 'pending' AND created_at < NOW() - INTERVAL '48 hours') AS stale_pending_organizers_count,
            (SELECT COUNT(*)::BIGINT FROM activities WHERE status = 'published') AS published_activities_count,
            (SELECT COUNT(*)::BIGINT FROM activities WHERE status = 'draft') AS draft_activities_count,
            (SELECT COUNT(*)::BIGINT FROM activities a
             WHERE a.status = 'draft'
               AND NOT EXISTS (
                   SELECT 1 FROM activity_groups g
                   INNER JOIN activity_sessions s ON s.group_id = g.id
                   WHERE g.activity_id = a.id AND s.status = 'scheduled' AND s.starts_at > NOW()
               )) AS draft_without_sessions_count,
            (SELECT COUNT(*)::BIGINT FROM bookings) AS bookings_count,
            (SELECT COUNT(*)::BIGINT FROM bookings WHERE created_at >= NOW() - make_interval(days => $1)) AS new_bookings_in_range,
            (SELECT COUNT(*)::BIGINT FROM orders) AS orders_count,
            (SELECT COUNT(*)::BIGINT FROM orders WHERE created_at >= NOW() - make_interval(days => $1)) AS new_orders_in_range,
            (SELECT COALESCE(SUM(total_minor), 0)::BIGINT FROM orders
             WHERE payment_status = 'paid' AND created_at >= NOW() - make_interval(days => $1)) AS gross_revenue_minor_in_range,
            (SELECT COUNT(*)::BIGINT FROM orders
             WHERE payment_status = 'failed'
                OR (payment_status = 'pending' AND created_at < NOW() - INTERVAL '24 hours')) AS failed_or_stale_orders_count,
            (SELECT (SELECT COUNT(*) FROM activity_reviews) + (SELECT COUNT(*) FROM organizer_reviews))::BIGINT AS reviews_count,
            (SELECT COUNT(*)::BIGINT FROM moderation_reports WHERE status = 'open') AS open_reports_count,
            (SELECT (
                (SELECT COUNT(DISTINCT user_id)::BIGINT FROM traffic_active_sessions
                 WHERE NOT is_bot AND user_id IS NOT NULL AND last_seen_at >= NOW() - INTERVAL '5 minutes')
                +
                (SELECT COUNT(DISTINCT visitor_hash)::BIGINT FROM traffic_active_sessions
                 WHERE NOT is_bot AND user_id IS NULL AND last_seen_at >= NOW() - INTERVAL '5 minutes'
                   AND visitor_hash NOT IN (
                       SELECT DISTINCT visitor_hash FROM traffic_active_sessions
                       WHERE NOT is_bot AND user_id IS NOT NULL AND last_seen_at >= NOW() - INTERVAL '5 minutes'
                   ))
            ))::BIGINT AS active_humans_now,
            (SELECT COUNT(DISTINCT visitor_hash)::BIGINT FROM traffic_active_sessions
             WHERE is_bot AND last_seen_at >= NOW() - INTERVAL '5 minutes') AS active_bots_now,
            (SELECT (
                (SELECT COUNT(DISTINCT user_id)::BIGINT FROM traffic_events
                 WHERE NOT is_bot AND user_id IS NOT NULL AND occurred_at >= NOW() - make_interval(days => $1))
                +
                (SELECT COUNT(DISTINCT visitor_hash)::BIGINT FROM traffic_events
                 WHERE NOT is_bot AND user_id IS NULL AND occurred_at >= NOW() - make_interval(days => $1)
                   AND visitor_hash NOT IN (
                       SELECT DISTINCT visitor_hash FROM traffic_events
                       WHERE NOT is_bot AND user_id IS NOT NULL AND occurred_at >= NOW() - make_interval(days => $1)
                   ))
            ))::BIGINT AS unique_human_visitors_in_range,
            (SELECT COUNT(*)::BIGINT FROM traffic_events
             WHERE NOT is_bot AND occurred_at >= NOW() - make_interval(days => $1)) AS human_pageviews_in_range,
            (SELECT COUNT(*)::BIGINT FROM traffic_events
             WHERE is_bot AND occurred_at >= NOW() - make_interval(days => $1)) AS bot_hits_in_range",
    )
    .bind(range_days as i32)
    .fetch_one(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?;

    let recent_audit = sqlx::query_as::<_, AuditDbRow>(
        "SELECT
            id, actor_user_id, actor_email, action, target_type, target_id,
            reason, before_state, after_state, ip_address, created_at
         FROM admin_audit_log
         ORDER BY created_at DESC
         LIMIT 8",
    )
    .fetch_all(pool)
    .await
    .map_err(|err| AppError::Internal(err.into()))?
    .into_iter()
    .map(AuditDbRow::into_dto)
    .collect();

    Ok(Json(AdminOverviewResponse {
        range_days,
        users_count: row.users_count,
        active_users_count: row.active_users_count,
        new_users_in_range: row.new_users_in_range,
        organizers_count: row.organizers_count,
        verified_organizers_count: row.verified_organizers_count,
        pending_organizers_count: row.pending_organizers_count,
        stale_pending_organizers_count: row.stale_pending_organizers_count,
        published_activities_count: row.published_activities_count,
        draft_activities_count: row.draft_activities_count,
        draft_without_sessions_count: row.draft_without_sessions_count,
        bookings_count: row.bookings_count,
        new_bookings_in_range: row.new_bookings_in_range,
        orders_count: row.orders_count,
        new_orders_in_range: row.new_orders_in_range,
        gross_revenue_minor_in_range: row.gross_revenue_minor_in_range,
        failed_or_stale_orders_count: row.failed_or_stale_orders_count,
        reviews_count: row.reviews_count,
        open_reports_count: row.open_reports_count,
        active_humans_now: row.active_humans_now,
        active_bots_now: row.active_bots_now,
        unique_human_visitors_in_range: row.unique_human_visitors_in_range,
        human_pageviews_in_range: row.human_pageviews_in_range,
        bot_hits_in_range: row.bot_hits_in_range,
        recent_audit,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_overview_range_days_safely() {
        assert_eq!(parse_range_days(None), 7);
        assert_eq!(parse_range_days(Some("7d")), 7);
        assert_eq!(parse_range_days(Some("30d")), 30);
        assert_eq!(parse_range_days(Some("999d")), 7);
    }
}
