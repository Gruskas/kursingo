//! Admin console and moderation contracts shared by the Axum API and frontend.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{auth::AccountRole, organizer::ActivityStatusDto};

pub const ADMIN_DEFAULT_PAGE_SIZE: u32 = 25;
pub const ADMIN_MAX_PAGE_SIZE: u32 = 100;
pub const ADMIN_REASON_MIN_CHARS: usize = 3;
pub const ADMIN_REASON_MAX_CHARS: usize = 500;

/// Clamps pagination parameters to safe server-side bounds (`page >= 1`, `1 <= page_size <= 100`).
pub fn clamp_page_params(page: Option<u32>, page_size: Option<u32>) -> (u32, u32) {
    let p = page.unwrap_or(1).max(1);
    let ps = page_size
        .unwrap_or(ADMIN_DEFAULT_PAGE_SIZE)
        .clamp(1, ADMIN_MAX_PAGE_SIZE);
    (p, ps)
}

/// Validates a mandatory administrative reason (3..=500 chars, no disallowed control characters).
pub fn validate_admin_reason(raw: &str) -> Result<String, &'static str> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if !(ADMIN_REASON_MIN_CHARS..=ADMIN_REASON_MAX_CHARS).contains(&len) {
        return Err("Podaj uzasadnienie decyzji (od 3 do 500 znaków).");
    }
    if trimmed
        .chars()
        .any(|c| c.is_control() && c != '\n' && c != '\r' && c != '\t')
    {
        return Err("Uzasadnienie zawiera niedozwolone znaki sterujące.");
    }
    Ok(trimmed.to_string())
}

/// Validates an optional administrative note up to `max_len` characters.
pub fn validate_optional_note(
    raw: Option<String>,
    max_len: usize,
) -> Result<Option<String>, &'static str> {
    let Some(val) = raw else {
        return Ok(None);
    };
    let trimmed = val.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.chars().count() > max_len {
        return Err("Notatka przekracza maksymalną dozwoloną długość.");
    }
    if trimmed
        .chars()
        .any(|c| c.is_control() && c != '\n' && c != '\r' && c != '\t')
    {
        return Err("Notatka zawiera niedozwolone znaki sterujące.");
    }
    Ok(Some(trimmed.to_string()))
}

/// Generic paginated response returned by all admin list endpoints.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminPageResponse<T> {
    pub items: Vec<T>,
    pub total: i64,
    pub page: u32,
    pub page_size: u32,
}

/// `POST /api/v1/reports` payload for reporting abusive messages, activities, or users.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CreateModerationReportRequest {
    pub target_type: String,
    pub target_id: String,
    pub reason: String,
}

impl CreateModerationReportRequest {
    pub fn normalize(self) -> Result<(String, String, String), &'static str> {
        let target_type = self.target_type.trim().to_ascii_lowercase();
        if !matches!(target_type.as_str(), "chat_message" | "activity" | "user") {
            return Err("Nieprawidłowy typ zgłoszenia.");
        }
        let target_id = self.target_id.trim().to_string();
        if target_id.is_empty() {
            return Err("Brak identyfikatora zgłaszanego zasobu.");
        }
        let reason = self.reason.trim().to_string();
        let len = reason.chars().count();
        if !(3..=1000).contains(&len) {
            return Err("Opisz powód zgłoszenia (od 3 do 1000 znaków).");
        }
        Ok((target_type, target_id, reason))
    }
}

/// Structured action executed atomically alongside resolving a moderation report.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ModerationResolutionAction {
    #[default]
    None,
    SoftDeleteMessage,
    ArchiveActivity,
    DraftActivity,
    SuspendUser,
}

impl ModerationResolutionAction {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::SoftDeleteMessage => "soft_delete_message",
            Self::ArchiveActivity => "archive_activity",
            Self::DraftActivity => "draft_activity",
            Self::SuspendUser => "suspend_user",
        }
    }
}

/// `POST /api/v1/admin/reports/{id}/resolve` payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResolveModerationReportRequest {
    pub status: String,
    #[serde(default)]
    pub resolution_note: Option<String>,
    #[serde(default)]
    pub action: ModerationResolutionAction,
}

/// `PUT /api/v1/admin/reports/{id}/assign` payload.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AssignModerationReportRequest {
    pub assign_to_self: bool,
}

/// Admin view of a moderation report.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ModerationReportDto {
    pub id: String,
    pub reporter_name: String,
    pub reporter_email: String,
    pub target_type: String,
    pub target_id: String,
    pub target_preview: Option<String>,
    pub reason: String,
    pub status: String,
    pub resolution_note: Option<String>,
    pub resolution_action: Option<String>,
    pub assigned_to_id: Option<String>,
    pub assigned_to_email: Option<String>,
    pub resolved_by_email: Option<String>,
    pub created_at: String,
    pub resolved_at: Option<String>,
}

/// Rich target context shown on the moderation report detail screen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ModerationReportTargetContext {
    pub target_exists: bool,
    pub title: String,
    pub subtitle: Option<String>,
    pub body_excerpt: Option<String>,
    pub status: Option<String>,
    pub owner_user_id: Option<String>,
    pub owner_email: Option<String>,
    pub owner_is_active: Option<bool>,
    pub public_href: Option<String>,
}

/// `GET /api/v1/admin/reports/{id}` response.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ModerationReportDetailResponse {
    pub report: ModerationReportDto,
    pub target_context: ModerationReportTargetContext,
    pub prior_reports_on_target_count: i64,
    pub recent_audit: Vec<AdminAuditLogRow>,
}

/// Structured organizer verification lifecycle state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OrganizerVerificationStatus {
    Pending,
    NeedsInfo,
    Verified,
    Rejected,
    Suspended,
}

impl OrganizerVerificationStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::NeedsInfo => "needs_info",
            Self::Verified => "verified",
            Self::Rejected => "rejected",
            Self::Suspended => "suspended",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "pending" => Some(Self::Pending),
            "needs_info" => Some(Self::NeedsInfo),
            "verified" => Some(Self::Verified),
            "rejected" => Some(Self::Rejected),
            "suspended" => Some(Self::Suspended),
            _ => None,
        }
    }
}

/// `PUT /api/v1/admin/organizers/{id}/verification` payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminOrganizerVerificationRequest {
    pub status: OrganizerVerificationStatus,
    #[serde(default)]
    pub note: Option<String>,
}

/// Immutable audit log entry returned by `GET /api/v1/admin/audit` and entity detail screens.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AdminAuditLogRow {
    pub id: String,
    pub actor_user_id: Option<String>,
    pub actor_email: String,
    pub action: String,
    pub target_type: String,
    pub target_id: Option<String>,
    pub reason: Option<String>,
    pub before_state: Option<Value>,
    pub after_state: Option<Value>,
    pub ip_address: Option<String>,
    pub created_at: String,
}

/// `GET /api/v1/admin/overview?range=7d|30d` metrics & attention queues.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AdminOverviewResponse {
    pub range_days: u32,
    pub users_count: i64,
    pub active_users_count: i64,
    pub new_users_in_range: i64,
    pub organizers_count: i64,
    pub verified_organizers_count: i64,
    pub pending_organizers_count: i64,
    pub stale_pending_organizers_count: i64,
    pub published_activities_count: i64,
    pub draft_activities_count: i64,
    pub draft_without_sessions_count: i64,
    pub bookings_count: i64,
    pub new_bookings_in_range: i64,
    pub orders_count: i64,
    pub new_orders_in_range: i64,
    pub gross_revenue_minor_in_range: i64,
    pub failed_or_stale_orders_count: i64,
    pub reviews_count: i64,
    pub open_reports_count: i64,
    #[serde(default)]
    pub active_humans_now: i64,
    #[serde(default)]
    pub active_bots_now: i64,
    #[serde(default)]
    pub unique_human_visitors_in_range: i64,
    #[serde(default)]
    pub human_pageviews_in_range: i64,
    #[serde(default)]
    pub bot_hits_in_range: i64,
    pub recent_audit: Vec<AdminAuditLogRow>,
}

/// User row in admin panel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminUserRow {
    pub id: String,
    pub email: String,
    pub display_name: String,
    pub is_active: bool,
    pub roles: Vec<AccountRole>,
    pub active_sessions_count: i64,
    pub reports_against_count: i64,
    pub created_at: String,
}

/// Sanitized active session metadata (never includes raw tokens or hashes).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminUserSessionDto {
    pub id: String,
    pub user_agent: Option<String>,
    pub created_at: String,
    pub expires_at: String,
}

/// `GET /api/v1/admin/users/{id}` detail payload (intentionally excludes child/participant PII).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AdminUserDetailResponse {
    pub user: AdminUserRow,
    pub preferred_locale: String,
    pub organizer_id: Option<String>,
    pub organizer_slug: Option<String>,
    pub active_sessions: Vec<AdminUserSessionDto>,
    pub bookings_count: i64,
    pub orders_count: i64,
    pub reports_filed_count: i64,
    pub recent_audit: Vec<AdminAuditLogRow>,
}

/// `PUT /api/v1/admin/users/{id}/active` payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminSetUserActiveRequest {
    pub value: bool,
    pub reason: String,
    /// Required (step-up confirmation) when suspending another administrator account.
    #[serde(default)]
    pub current_password: Option<String>,
}

/// `PUT /api/v1/admin/users/{id}/roles` payload (always requires step-up password confirmation).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminSetUserRolesRequest {
    pub roles: Vec<AccountRole>,
    pub reason: String,
    pub current_password: String,
}

/// `POST /api/v1/admin/users/{id}/sessions/revoke` payload (requires step-up password confirmation).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminRevokeSessionsRequest {
    pub reason: String,
    #[serde(default)]
    pub current_password: String,
}

/// Organizer row in admin panel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminOrganizerRow {
    pub id: String,
    pub user_id: String,
    pub slug: String,
    pub display_name: String,
    pub email: String,
    pub city: Option<String>,
    pub verified: bool,
    pub verification_status: OrganizerVerificationStatus,
    pub verification_note: Option<String>,
    pub activities_count: i64,
    pub published_activities_count: i64,
    pub created_at: String,
}

/// Compact activity entry inside organizer details.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminOrganizerActivitySummary {
    pub id: String,
    pub slug: String,
    pub title: String,
    pub status: ActivityStatusDto,
    pub is_featured: bool,
    pub bookings_count: i64,
    pub created_at: String,
}

/// `GET /api/v1/admin/organizers/{id}` detail payload.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AdminOrganizerDetailResponse {
    pub organizer: AdminOrganizerRow,
    pub bio: Option<String>,
    pub website_url: Option<String>,
    pub contact_email: Option<String>,
    pub contact_phone: Option<String>,
    pub avatar_url: Option<String>,
    pub commission_bps: i32,
    pub reviews_count: i64,
    pub average_rating: Option<f64>,
    pub activities: Vec<AdminOrganizerActivitySummary>,
    pub recent_audit: Vec<AdminAuditLogRow>,
}

/// Activity row in admin panel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminActivityRow {
    pub id: String,
    pub slug: String,
    pub title: String,
    pub organizer_id: String,
    pub organizer_name: String,
    pub category_name: String,
    pub status: ActivityStatusDto,
    pub is_featured: bool,
    pub city: Option<String>,
    pub delivery_mode: String,
    pub price_minor: i64,
    pub currency: String,
    pub bookings_count: i64,
    pub reviews_count: i64,
    pub open_reports_count: i64,
    pub created_at: String,
}

/// `GET /api/v1/admin/activities/{id}` detail payload with quality warnings.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AdminActivityDetailResponse {
    pub activity: AdminActivityRow,
    pub organizer_slug: String,
    pub summary: String,
    pub cover_image_url: Option<String>,
    pub groups_count: i64,
    pub upcoming_sessions_count: i64,
    pub active_bookings_count: i64,
    pub warnings: Vec<String>,
    pub recent_audit: Vec<AdminAuditLogRow>,
}

/// `PUT /api/v1/admin/activities/{id}/status` payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminActivityStatusRequest {
    pub status: ActivityStatusDto,
    pub reason: String,
}

/// `PUT /api/v1/admin/activities/{id}/featured` payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminActivityFeaturedRequest {
    pub value: bool,
    #[serde(default)]
    pub reason: Option<String>,
}

/// Read-only order row in `/admin/platnosci`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminOrderRow {
    pub id: String,
    pub order_number: String,
    pub user_id: String,
    pub user_email: String,
    pub user_name: String,
    pub total_minor: i64,
    pub currency: String,
    pub payment_method: String,
    pub payment_provider: String,
    pub payment_status: String,
    pub external_payment_id: Option<String>,
    pub bookings_count: i64,
    pub paid_at: Option<String>,
    pub created_at: String,
}

/// Booking line item attached to an order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminOrderBookingItem {
    pub booking_id: String,
    pub activity_title: String,
    pub activity_slug: String,
    pub group_name: String,
    pub session_starts_at: String,
    pub status: String,
    pub payment_status: String,
    pub price_minor: i64,
    pub currency: String,
}

/// `GET /api/v1/admin/orders/{id}` read-only detail payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminOrderDetailResponse {
    pub order: AdminOrderRow,
    pub is_sandbox: bool,
    pub items: Vec<AdminOrderBookingItem>,
}

/// Review kind for `/api/v1/admin/reviews`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AdminReviewKind {
    Activity,
    Organizer,
}

impl AdminReviewKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Activity => "activity",
            Self::Organizer => "organizer",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "activity" => Some(Self::Activity),
            "organizer" => Some(Self::Organizer),
            _ => None,
        }
    }
}

/// Review moderation row (covers both activity and organizer reviews).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminReviewRow {
    pub id: String,
    pub kind: AdminReviewKind,
    pub author_user_id: String,
    pub author_name: String,
    pub author_email: String,
    pub target_id: String,
    pub target_slug: String,
    pub target_title: String,
    pub rating: i16,
    pub comment: Option<String>,
    pub organizer_reply: Option<String>,
    pub created_at: String,
}

/// `DELETE /api/v1/admin/reviews/{kind}/{id}` payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminDeleteReviewRequest {
    pub reason: String,
}

/// Category row in admin panel (bilingual PL + EN).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminCategoryRow {
    pub id: String,
    pub slug: String,
    pub icon_key: String,
    pub sort_order: i16,
    pub is_active: bool,
    pub name: String,
    pub description: Option<String>,
    pub name_en: Option<String>,
    pub description_en: Option<String>,
    pub activity_count: i64,
}

/// Create/update payload for admin category management.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminCategoryUpsertRequest {
    pub slug: String,
    pub icon_key: String,
    #[serde(default)]
    pub sort_order: i16,
    #[serde(default = "default_true")]
    pub is_active: bool,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub name_en: Option<String>,
    #[serde(default)]
    pub description_en: Option<String>,
}

/// `DELETE /api/v1/admin/categories/{id}` payload (requires step-up password confirmation).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminDeleteCategoryRequest {
    pub reason: String,
    #[serde(default)]
    pub reassign_to_category_id: Option<String>,
    #[serde(default)]
    pub current_password: String,
}

const fn default_true() -> bool {
    true
}

/// Legacy boolean toggle request retained for simple endpoints.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminToggleRequest {
    pub value: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_moderation_report_request() {
        let ok = CreateModerationReportRequest {
            target_type: "CHAT_MESSAGE".to_string(),
            target_id: "123".to_string(),
            reason: "  Spam i reklama  ".to_string(),
        }
        .normalize()
        .unwrap();
        assert_eq!(ok.0, "chat_message");
        assert_eq!(ok.2, "Spam i reklama");

        let bad = CreateModerationReportRequest {
            target_type: "unknown".to_string(),
            target_id: "123".to_string(),
            reason: "Powód".to_string(),
        };
        assert!(bad.normalize().is_err());
    }

    #[test]
    fn clamps_page_params_safely() {
        assert_eq!(clamp_page_params(None, None), (1, ADMIN_DEFAULT_PAGE_SIZE));
        assert_eq!(clamp_page_params(Some(0), Some(0)), (1, 1));
        assert_eq!(
            clamp_page_params(Some(5), Some(9999)),
            (5, ADMIN_MAX_PAGE_SIZE)
        );
    }

    #[test]
    fn validates_admin_reason_strictly() {
        assert!(validate_admin_reason("  ").is_err());
        assert!(validate_admin_reason("ab").is_err());
        assert!(validate_admin_reason(&"x".repeat(501)).is_err());
        assert!(validate_admin_reason("bad\u{0000}byte").is_err());
        assert_eq!(
            validate_admin_reason("  Naruszenie regulaminu  ").unwrap(),
            "Naruszenie regulaminu"
        );
    }

    #[test]
    fn parses_verification_and_review_enums() {
        assert_eq!(
            OrganizerVerificationStatus::parse("NEEDS_INFO"),
            Some(OrganizerVerificationStatus::NeedsInfo)
        );
        assert_eq!(OrganizerVerificationStatus::parse("bogus"), None);
        assert_eq!(
            AdminReviewKind::parse("organizer"),
            Some(AdminReviewKind::Organizer)
        );
        assert_eq!(AdminReviewKind::parse("other"), None);
    }
}
