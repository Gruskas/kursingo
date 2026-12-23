//! Admin panel and moderation report contracts shared by the Axum API and frontend.

use serde::{Deserialize, Serialize};

use crate::{auth::AccountRole, organizer::ActivityStatusDto};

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

/// `PUT /api/v1/admin/reports/{id}` payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResolveModerationReportRequest {
    pub status: String,
    #[serde(default)]
    pub resolution_note: Option<String>,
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
    pub created_at: String,
    pub resolved_at: Option<String>,
}

/// `GET /api/v1/admin/overview` metrics.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminOverviewResponse {
    pub users_count: i64,
    pub active_users_count: i64,
    pub organizers_count: i64,
    pub verified_organizers_count: i64,
    pub published_activities_count: i64,
    pub draft_activities_count: i64,
    pub bookings_count: i64,
    pub reviews_count: i64,
    pub open_reports_count: i64,
}

/// User row in admin panel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminUserRow {
    pub id: String,
    pub email: String,
    pub display_name: String,
    pub is_active: bool,
    pub roles: Vec<AccountRole>,
    pub created_at: String,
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
    pub activities_count: i64,
    pub created_at: String,
}

/// Activity row in admin panel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminActivityRow {
    pub id: String,
    pub slug: String,
    pub title: String,
    pub organizer_name: String,
    pub category_name: String,
    pub status: ActivityStatusDto,
    pub is_featured: bool,
    pub bookings_count: i64,
    pub reviews_count: i64,
    pub created_at: String,
}

/// Category row in admin panel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminCategoryRow {
    pub id: String,
    pub slug: String,
    pub icon_key: String,
    pub sort_order: i16,
    pub is_active: bool,
    pub name: String,
    pub description: Option<String>,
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
}

const fn default_true() -> bool {
    true
}

/// Boolean toggle request used by admin verification / active / featured endpoints.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminToggleRequest {
    pub value: bool,
}

/// Status update request for admin activity moderation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdminActivityStatusRequest {
    pub status: ActivityStatusDto,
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
}
