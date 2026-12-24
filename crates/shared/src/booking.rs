//! Booking contracts shared by the Axum API and the Leptos frontend.

use serde::{Deserialize, Serialize};

/// Lifecycle status stored in `bookings.status`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BookingStatus {
    #[default]
    Confirmed,
    Cancelled,
    Attended,
    NoShow,
}

impl BookingStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Confirmed => "confirmed",
            Self::Cancelled => "cancelled",
            Self::Attended => "attended",
            Self::NoShow => "no_show",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "confirmed" => Some(Self::Confirmed),
            "cancelled" => Some(Self::Cancelled),
            "attended" => Some(Self::Attended),
            "no_show" => Some(Self::NoShow),
            _ => None,
        }
    }

    pub const fn label_pl(self) -> &'static str {
        match self {
            Self::Confirmed => "Potwierdzona",
            Self::Cancelled => "Anulowana",
            Self::Attended => "Odbyta",
            Self::NoShow => "Nieobecność",
        }
    }
}

/// Request body for `POST /api/v1/bookings`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CreateBookingRequest {
    pub session_id: String,
    pub participant_id: String,
}

/// Booking representation returned to the account owner.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BookingSummary {
    pub id: String,
    pub activity_slug: String,
    pub activity_title: String,
    pub organizer_name: String,
    #[serde(default)]
    pub group_id: String,
    pub group_name: String,
    #[serde(default)]
    pub session_id: String,
    pub participant_id: String,
    pub participant_name: String,
    /// Activity general chat the account owner was enrolled in by this booking.
    pub chat_thread_id: Option<String>,
    /// Specific group chat the account owner was enrolled in by this booking.
    #[serde(default)]
    pub group_chat_thread_id: Option<String>,
    pub session_starts_at: String,
    pub session_ends_at: String,
    pub status: BookingStatus,
    pub price_minor: i64,
    pub currency: String,
    pub cover_image_url: Option<String>,
    pub created_at: String,
    /// True when the owner may still cancel (confirmed and the session is in the future).
    pub cancellable: bool,
}

/// `GET /api/v1/bookings` response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BookingListResponse {
    pub items: Vec<BookingSummary>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parsing_and_labels_cover_all_statuses() {
        for status in [
            BookingStatus::Confirmed,
            BookingStatus::Cancelled,
            BookingStatus::Attended,
            BookingStatus::NoShow,
        ] {
            assert_eq!(BookingStatus::parse(status.as_str()), Some(status));
            assert!(!status.label_pl().is_empty());
        }
        assert_eq!(
            BookingStatus::parse(" CONFIRMED "),
            Some(BookingStatus::Confirmed)
        );
        assert_eq!(BookingStatus::parse("paused"), None);
    }
}
