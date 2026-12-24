//! Chat thread contracts shared by the Axum API and the Leptos frontend.
//!
//! Each activity has:
//! - one `activity_general` thread for all participants and the organizer,
//! - one `group` thread per `activity_groups` row,
//! - optional `direct` 1-on-1 threads between a logged-in user and the organizer.

use serde::{Deserialize, Serialize};

/// Maximum accepted message length in characters (matches the SQL CHECK constraint).
pub const MAX_CHAT_MESSAGE_CHARS: usize = 2000;

/// Kind of chat thread stored in `chat_threads.thread_type`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChatThreadKind {
    #[default]
    ActivityGeneral,
    Group,
    Direct,
}

impl ChatThreadKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::ActivityGeneral => "activity_general",
            Self::Group => "group",
            Self::Direct => "direct",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "activity_general" => Some(Self::ActivityGeneral),
            "group" => Some(Self::Group),
            "direct" => Some(Self::Direct),
            _ => None,
        }
    }

    pub const fn label_pl(self) -> &'static str {
        match self {
            Self::ActivityGeneral => "Ogólny",
            Self::Group => "Grupa",
            Self::Direct => "Prywatna",
        }
    }
}

/// Trims and validates a chat message body.
pub fn normalize_chat_message(raw: &str) -> Result<String, &'static str> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Wpisz treść wiadomości.");
    }
    if trimmed.chars().count() > MAX_CHAT_MESSAGE_CHARS {
        return Err("Wiadomość może mieć maksymalnie 2000 znaków.");
    }
    Ok(trimmed.to_string())
}

/// One participant of an activity chat.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatMemberDto {
    pub user_id: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    /// True for the activity organizer (and admins), false for attendees.
    pub is_organizer: bool,
}

/// A single message in a thread. System messages have no author.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatMessageDto {
    pub id: String,
    pub thread_id: String,
    pub author_user_id: Option<String>,
    pub author_name: String,
    pub author_avatar_url: Option<String>,
    pub body: String,
    pub is_system: bool,
    pub created_at: String,
    #[serde(default)]
    pub edited_at: Option<String>,
    #[serde(default)]
    pub deleted_at: Option<String>,
    #[serde(default)]
    pub attachment_url: Option<String>,
    #[serde(default)]
    pub attachment_name: Option<String>,
}

/// Thread card used in the chat inbox and header badge.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatThreadSummary {
    pub id: String,
    #[serde(default)]
    pub kind: ChatThreadKind,
    #[serde(default)]
    pub group_id: Option<String>,
    #[serde(default)]
    pub group_name: Option<String>,
    #[serde(default)]
    pub direct_peer_name: Option<String>,
    #[serde(default)]
    pub direct_peer_avatar_url: Option<String>,
    pub activity_slug: String,
    pub activity_title: String,
    pub organizer_name: String,
    pub cover_image_url: Option<String>,
    pub member_count: i64,
    pub unread_count: i64,
    pub last_message: Option<ChatMessageDto>,
    pub last_message_at: Option<String>,
    pub created_at: String,
}

/// `POST /api/v1/chat/activities/{slug}/direct` request body.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct StartDirectChatRequest {
    #[serde(default)]
    pub initial_message: Option<String>,
}

/// `GET /api/v1/chat/threads` response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatThreadListResponse {
    pub items: Vec<ChatThreadSummary>,
    pub unread_total: i64,
}

/// `GET /api/v1/chat/threads/{id}` response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatThreadDetailResponse {
    pub thread: ChatThreadSummary,
    pub members: Vec<ChatMemberDto>,
}

/// `GET /api/v1/chat/threads/{id}/messages` query parameters.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatMessagesQuery {
    #[serde(default)]
    pub before: Option<String>,
    #[serde(default)]
    pub limit: Option<u32>,
}

/// `GET /api/v1/chat/threads/{id}/messages` response (oldest first within the returned window).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatMessageListResponse {
    pub items: Vec<ChatMessageDto>,
    #[serde(default)]
    pub has_more: bool,
    #[serde(default)]
    pub next_cursor: Option<String>,
}

/// `POST /api/v1/chat/threads/{id}/messages` request body.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SendChatMessageRequest {
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub attachment_url: Option<String>,
    #[serde(default)]
    pub attachment_name: Option<String>,
}

/// `PUT /api/v1/chat/messages/{id}` request body.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EditChatMessageRequest {
    pub body: String,
}

/// Real-time SSE event payload broadcast on `GET /api/v1/chat/events`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatStreamEvent {
    pub kind: String,
    pub thread_id: String,
    #[serde(default)]
    pub message_id: Option<String>,
}

/// `GET /api/v1/chat/unread` response powering the header badge.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatUnreadResponse {
    pub unread_total: i64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_valid_messages() {
        assert_eq!(normalize_chat_message("  Cześć!  ").unwrap(), "Cześć!");
        assert_eq!(
            normalize_chat_message(&"a".repeat(2000)).unwrap().len(),
            2000
        );
    }

    #[test]
    fn rejects_empty_and_oversized_messages() {
        assert_eq!(
            normalize_chat_message("   ").unwrap_err(),
            "Wpisz treść wiadomości."
        );
        assert!(normalize_chat_message(&"a".repeat(2001)).is_err());
    }

    #[test]
    fn round_trips_thread_list_json() {
        let payload = ChatThreadListResponse {
            items: vec![ChatThreadSummary {
                id: "t".to_string(),
                kind: ChatThreadKind::Group,
                group_id: Some("g".to_string()),
                group_name: Some("Grupa A".to_string()),
                direct_peer_name: None,
                direct_peer_avatar_url: None,
                activity_slug: "hiszpanski".to_string(),
                activity_title: "Hiszpański".to_string(),
                organizer_name: "Lingua".to_string(),
                cover_image_url: None,
                member_count: 3,
                unread_count: 1,
                last_message: None,
                last_message_at: None,
                created_at: "2026-12-22T10:00:00Z".to_string(),
            }],
            unread_total: 1,
        };
        let json = serde_json::to_string(&payload).unwrap();
        let parsed: ChatThreadListResponse = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed, payload);
    }
}
