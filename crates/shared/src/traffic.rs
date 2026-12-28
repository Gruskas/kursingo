//! Site traffic monitoring, live presence, and bot analytics contracts.

use serde::{Deserialize, Serialize};

/// Type of telemetry event sent to `POST /api/v1/traffic/event`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrafficEventKind {
    Pageview,
    Heartbeat,
}

/// Origin of a telemetry event (`client` JS beacon vs `server` Next.js proxy hit).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrafficEventSource {
    #[default]
    Client,
    Server,
}

/// Payload accepted by `POST /api/v1/traffic/event`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrafficEventRequest {
    pub kind: TrafficEventKind,
    pub path: String,
    #[serde(default)]
    pub referrer: Option<String>,
    #[serde(default)]
    pub visitor_id: Option<String>,
    #[serde(default)]
    pub source: TrafficEventSource,
    #[serde(default)]
    pub is_webdriver: bool,
    #[serde(default)]
    pub suspected_bot: bool,
    #[serde(default)]
    pub viewport_width: Option<u32>,
}

/// Live active page currently being viewed by human visitors.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrafficActivePageRow {
    pub path: String,
    pub humans_count: i64,
    pub users_count: i64,
    pub guests_count: i64,
}

/// Real-time browsing statistics over the recent active window (default: 5 minutes).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrafficLiveStats {
    pub active_humans_now: i64,
    pub active_users_now: i64,
    pub active_guests_now: i64,
    pub active_bots_now: i64,
    pub active_pages: Vec<TrafficActivePageRow>,
}

/// Aggregated traffic metrics for the selected time range (with previous-period comparison).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TrafficSummaryStats {
    pub total_hits: i64,
    pub human_pageviews: i64,
    pub prev_human_pageviews: i64,
    pub unique_human_visitors: i64,
    pub prev_unique_human_visitors: i64,
    pub unique_logged_in_users: i64,
    pub unique_guests: i64,
    pub logged_in_pageviews: i64,
    pub guest_pageviews: i64,
    pub bot_hits: i64,
    pub prev_bot_hits: i64,
    pub unique_bots: i64,
    pub bot_share_percent: f64,
    pub avg_pages_per_human: f64,
}

/// Single time-series bucket for traffic charts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrafficTimelinePoint {
    pub bucket_start: String,
    pub human_pageviews: i64,
    pub unique_humans: i64,
    pub logged_in_pageviews: i64,
    pub guest_pageviews: i64,
    pub bot_hits: i64,
}

/// Most visited paths in the selected window.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrafficTopPageRow {
    pub path: String,
    pub human_pageviews: i64,
    pub unique_humans: i64,
    pub logged_in_pageviews: i64,
    pub bot_hits: i64,
}

/// Detected bot / crawler breakdown entry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrafficBotRow {
    pub bot_name: String,
    pub bot_category: String,
    pub hits: i64,
    pub unique_sources: i64,
    pub last_seen_at: String,
}

/// Generic key/count/share breakdown item (referrers, devices, browsers, OS, bot categories).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TrafficBreakdownItem {
    pub label: String,
    pub count: i64,
    pub share_percent: f64,
}

/// Recent page hit entry shown in the live activity log.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrafficRecentEventRow {
    pub id: i64,
    pub occurred_at: String,
    pub visitor_kind: String,
    pub user_email: Option<String>,
    pub user_display_name: Option<String>,
    pub bot_name: Option<String>,
    pub bot_category: Option<String>,
    pub path: String,
    pub referrer_host: Option<String>,
    pub device_type: String,
    pub browser_family: String,
    pub os_family: String,
    pub source: String,
    pub user_agent_short: Option<String>,
}

/// Complete response returned by `GET /api/v1/admin/traffic?range=1h|24h|7d|30d`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AdminTrafficResponse {
    pub range: String,
    pub range_hours: i64,
    pub active_window_minutes: u32,
    pub generated_at: String,
    pub live: TrafficLiveStats,
    pub summary: TrafficSummaryStats,
    pub timeline: Vec<TrafficTimelinePoint>,
    pub top_pages: Vec<TrafficTopPageRow>,
    pub top_bots: Vec<TrafficBotRow>,
    pub bot_categories: Vec<TrafficBreakdownItem>,
    pub top_referrers: Vec<TrafficBreakdownItem>,
    pub devices: Vec<TrafficBreakdownItem>,
    pub browsers: Vec<TrafficBreakdownItem>,
    pub operating_systems: Vec<TrafficBreakdownItem>,
    pub recent_events: Vec<TrafficRecentEventRow>,
}
