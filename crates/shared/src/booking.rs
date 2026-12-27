//! Booking contracts for the Kursingo Axum API.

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
}

/// Payment method chosen by the customer during booking or cart checkout.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PaymentMethod {
    Blik,
    Card,
    Transfer,
    #[default]
    OnSite,
    Free,
}

impl PaymentMethod {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Blik => "blik",
            Self::Card => "card",
            Self::Transfer => "transfer",
            Self::OnSite => "on_site",
            Self::Free => "free",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "blik" => Some(Self::Blik),
            "card" => Some(Self::Card),
            "transfer" => Some(Self::Transfer),
            "on_site" => Some(Self::OnSite),
            "free" => Some(Self::Free),
            _ => None,
        }
    }

    pub const fn is_online(self) -> bool {
        matches!(self, Self::Blik | Self::Card | Self::Transfer)
    }
}

/// Settlement state stored on `orders.payment_status` and `bookings.payment_status`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PaymentStatus {
    Pending,
    Paid,
    #[default]
    PayOnSite,
    Refunded,
    Failed,
}

impl PaymentStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Paid => "paid",
            Self::PayOnSite => "pay_on_site",
            Self::Refunded => "refunded",
            Self::Failed => "failed",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "pending" => Some(Self::Pending),
            "paid" => Some(Self::Paid),
            "pay_on_site" => Some(Self::PayOnSite),
            "refunded" => Some(Self::Refunded),
            "failed" => Some(Self::Failed),
            _ => None,
        }
    }
}

/// Request body for `POST /api/v1/bookings`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CreateBookingRequest {
    pub session_id: String,
    pub participant_id: String,
    #[serde(default)]
    pub payment_method: Option<PaymentMethod>,
    #[serde(default)]
    pub expected_price_minor: Option<i64>,
}

/// Cart item submitted to `POST /api/v1/bookings/checkout`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CheckoutItemRequest {
    pub session_id: String,
    pub participant_id: String,
}

/// Multi-item cart checkout request (`POST /api/v1/bookings/checkout`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CheckoutRequest {
    pub items: Vec<CheckoutItemRequest>,
    pub payment_method: PaymentMethod,
    #[serde(default)]
    pub expected_total_minor: Option<i64>,
}

/// Order receipt summary returned at checkout and by `GET /api/v1/orders`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrderSummary {
    pub id: String,
    pub order_number: String,
    pub total_minor: i64,
    pub currency: String,
    pub payment_method: PaymentMethod,
    pub payment_provider: String,
    pub payment_status: PaymentStatus,
    pub items_count: i64,
    #[serde(default)]
    pub paid_at: Option<String>,
    pub created_at: String,
}

/// `GET /api/v1/orders` response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrderListResponse {
    pub items: Vec<OrderSummary>,
}

/// `POST /api/v1/bookings/checkout` response (includes optional `redirect_url` for future uPay redirect).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CheckoutResponse {
    pub order: OrderSummary,
    pub bookings: Vec<BookingSummary>,
    #[serde(default)]
    pub redirect_url: Option<String>,
}

/// Booking representation returned to the account owner.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BookingSummary {
    pub id: String,
    pub activity_slug: String,
    pub activity_title: String,
    #[serde(default)]
    pub organizer_slug: String,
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
    #[serde(default)]
    pub order_id: Option<String>,
    #[serde(default)]
    pub payment_method: PaymentMethod,
    #[serde(default)]
    pub payment_status: PaymentStatus,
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
        }
        assert_eq!(
            BookingStatus::parse(" CONFIRMED "),
            Some(BookingStatus::Confirmed)
        );
        assert_eq!(BookingStatus::parse("paused"), None);
        for method in [
            PaymentMethod::Blik,
            PaymentMethod::Card,
            PaymentMethod::Transfer,
            PaymentMethod::OnSite,
            PaymentMethod::Free,
        ] {
            assert_eq!(PaymentMethod::parse(method.as_str()), Some(method));
        }
        for pstatus in [
            PaymentStatus::Pending,
            PaymentStatus::Paid,
            PaymentStatus::PayOnSite,
            PaymentStatus::Refunded,
            PaymentStatus::Failed,
        ] {
            assert_eq!(PaymentStatus::parse(pstatus.as_str()), Some(pstatus));
        }
    }
}
