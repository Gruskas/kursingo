//! Shared DTOs and validation for Kursingo organizations/teams, cancellation policies,
//! passes & cycle enrollments, promo codes & gift vouchers, invoices, online access, and schedules.

use serde::{Deserialize, Serialize};

// ---------------------------------------------------------------------------
// 1. Cancellation & refund policy
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CancellationPolicyDto {
    Flexible,
    #[default]
    #[serde(rename = "standard_24h")]
    Standard24h,
    #[serde(rename = "strict_48h")]
    Strict48h,
    CustomHours,
    NonRefundable,
}

impl CancellationPolicyDto {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Flexible => "flexible",
            Self::Standard24h => "standard_24h",
            Self::Strict48h => "strict_48h",
            Self::CustomHours => "custom_hours",
            Self::NonRefundable => "non_refundable",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "flexible" => Some(Self::Flexible),
            "standard_24h" => Some(Self::Standard24h),
            "strict_48h" => Some(Self::Strict48h),
            "custom_hours" => Some(Self::CustomHours),
            "non_refundable" => Some(Self::NonRefundable),
            _ => None,
        }
    }

    /// Resolves effective free-cancellation hours prior to session start.
    pub fn normalize_hours(self, custom_hours: Option<i32>) -> Result<i32, &'static str> {
        match self {
            Self::Flexible => Ok(0),
            Self::Standard24h => Ok(24),
            Self::Strict48h => Ok(48),
            Self::NonRefundable => Ok(0),
            Self::CustomHours => {
                let hours = custom_hours.unwrap_or(24);
                if !(1..=720).contains(&hours) {
                    return Err("Własny czas bezpłatnego anulowania musi wynosić od 1 do 720 godzin.");
                }
                Ok(hours)
            }
        }
    }
}

// ---------------------------------------------------------------------------
// 2. Organizer vs Organization & Team Members
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OrganizerAccountType {
    #[default]
    Individual,
    Organization,
}

impl OrganizerAccountType {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Individual => "individual",
            Self::Organization => "organization",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "individual" => Some(Self::Individual),
            "organization" => Some(Self::Organization),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OrganizationMemberRole {
    Owner,
    Manager,
    #[default]
    Instructor,
}

impl OrganizationMemberRole {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Manager => "manager",
            Self::Instructor => "instructor",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "owner" => Some(Self::Owner),
            "manager" => Some(Self::Manager),
            "instructor" => Some(Self::Instructor),
            _ => None,
        }
    }

    pub const fn can_manage_catalog(self) -> bool {
        matches!(self, Self::Owner | Self::Manager)
    }

    pub const fn can_manage_team(self) -> bool {
        matches!(self, Self::Owner | Self::Manager)
    }

    pub const fn can_manage_profile(self) -> bool {
        matches!(self, Self::Owner | Self::Manager)
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OrganizationMemberStatus {
    #[default]
    Active,
    Invited,
    Inactive,
}

impl OrganizationMemberStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Invited => "invited",
            Self::Inactive => "inactive",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "active" => Some(Self::Active),
            "invited" => Some(Self::Invited),
            "inactive" => Some(Self::Inactive),
            _ => None,
        }
    }
}

/// Public instructor card displayed on activity detail & public organization profile.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PublicInstructorDto {
    pub id: String,
    pub display_name: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub bio: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
    pub role: OrganizationMemberRole,
}

/// Full team member record managed inside `/organizer` -> Organizacja i zespół.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerMemberDto {
    pub id: String,
    pub organizer_id: String,
    #[serde(default)]
    pub user_id: Option<String>,
    pub role: OrganizationMemberRole,
    pub status: OrganizationMemberStatus,
    pub display_name: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub bio: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    pub is_public: bool,
    #[serde(default)]
    pub assigned_groups_count: i64,
    #[serde(default)]
    pub upcoming_sessions_count: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerMemberListResponse {
    pub account_type: OrganizerAccountType,
    pub my_role: OrganizationMemberRole,
    pub items: Vec<OrganizerMemberDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpsertOrganizerMemberRequest {
    pub display_name: String,
    pub role: OrganizationMemberRole,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub bio: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default = "default_true")]
    pub is_public: bool,
    #[serde(default)]
    pub status: Option<OrganizationMemberStatus>,
}

const fn default_true() -> bool {
    true
}

/// Organizer workspace accessible to the current user (own studio or organization membership).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerWorkspaceSummary {
    pub organizer_id: String,
    pub slug: String,
    pub display_name: String,
    pub account_type: OrganizerAccountType,
    pub role: OrganizationMemberRole,
    pub verified: bool,
    pub is_owner: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerWorkspaceListResponse {
    pub items: Vec<OrganizerWorkspaceSummary>,
}

// ---------------------------------------------------------------------------
// 3. Online / Hybrid private access
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OnlineAccessDto {
    pub available: bool,
    #[serde(default)]
    pub meeting_url: Option<String>,
    #[serde(default)]
    pub meeting_password: Option<String>,
    #[serde(default)]
    pub instructions: Option<String>,
    #[serde(default)]
    pub unlocks_at: Option<String>,
    pub reveal_minutes: i32,
}

/// Validates an optional HTTPS meeting URL (Zoom, Google Meet, Teams, Jitsi, etc.).
pub fn normalize_optional_meeting_url(raw: Option<String>) -> Result<Option<String>, &'static str> {
    let Some(trimmed) = raw.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if trimmed.chars().count() > 500 {
        return Err("Link do spotkania online może mieć maksymalnie 500 znaków.");
    }
    if trimmed.chars().any(char::is_whitespace) {
        return Err("Link do spotkania online nie może zawierać spacji.");
    }
    let lower = trimmed.to_ascii_lowercase();
    if !lower.starts_with("https://") {
        return Err("Link do spotkania online musi zaczynać się od https://.");
    }
    if trimmed.len() <= "https://".len() + 3 {
        return Err("Podaj poprawny adres URL spotkania online.");
    }
    Ok(Some(trimmed))
}

// ---------------------------------------------------------------------------
// 4. Activity Passes & Credit Ledger
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PassKindDto {
    #[default]
    Pack,
    Unlimited,
}

impl PassKindDto {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Pack => "pack",
            Self::Unlimited => "unlimited",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "pack" => Some(Self::Pack),
            "unlimited" => Some(Self::Unlimited),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UserPassStatusDto {
    #[default]
    Active,
    Exhausted,
    Expired,
    Cancelled,
}

impl UserPassStatusDto {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Exhausted => "exhausted",
            Self::Expired => "expired",
            Self::Cancelled => "cancelled",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "active" => Some(Self::Active),
            "exhausted" => Some(Self::Exhausted),
            "expired" => Some(Self::Expired),
            "cancelled" => Some(Self::Cancelled),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PassOfferDto {
    pub id: String,
    pub organizer_id: String,
    pub organizer_slug: String,
    pub organizer_name: String,
    #[serde(default)]
    pub activity_id: Option<String>,
    #[serde(default)]
    pub activity_slug: Option<String>,
    #[serde(default)]
    pub activity_title: Option<String>,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    pub pass_kind: PassKindDto,
    #[serde(default)]
    pub total_credits: Option<i32>,
    pub validity_days: i32,
    pub price_minor: i64,
    pub currency: String,
    pub is_active: bool,
    #[serde(default)]
    pub sold_count: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PassOfferListResponse {
    pub items: Vec<PassOfferDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PassOfferUpsertRequest {
    #[serde(default)]
    pub activity_id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    pub pass_kind: PassKindDto,
    #[serde(default)]
    pub total_credits: Option<i32>,
    pub validity_days: i32,
    pub price_minor: i64,
    #[serde(default = "default_true")]
    pub is_active: bool,
}

impl PassOfferUpsertRequest {
    pub fn validate(&self) -> Result<(), &'static str> {
        let name = self.name.trim();
        if name.is_empty() || name.chars().count() > 120 {
            return Err("Nazwa karnetu jest wymagana (maks. 120 znaków).");
        }
        if let Some(desc) = self.description.as_deref()
            && desc.trim().chars().count() > 500
        {
            return Err("Opis karnetu może mieć maksymalnie 500 znaków.");
        }
        match self.pass_kind {
            PassKindDto::Pack => {
                if !self
                    .total_credits
                    .is_some_and(|credits| (1..=500).contains(&credits))
                {
                    return Err("Pakiet wejść wymaga podania liczby wejść (1–500).");
                }
            }
            PassKindDto::Unlimited => {}
        }
        if !(1..=365).contains(&self.validity_days) {
            return Err("Ważność karnetu musi wynosić od 1 do 365 dni.");
        }
        if !(0..=10_000_000).contains(&self.price_minor) {
            return Err("Cena karnetu jest poza dopuszczalnym zakresem.");
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PassLedgerEntryDto {
    pub id: String,
    #[serde(default)]
    pub booking_id: Option<String>,
    pub delta: i32,
    pub reason: String,
    #[serde(default)]
    pub note: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UserPassDto {
    pub id: String,
    pub pass_offer_id: String,
    pub organizer_id: String,
    pub organizer_slug: String,
    pub organizer_name: String,
    #[serde(default)]
    pub activity_id: Option<String>,
    #[serde(default)]
    pub activity_slug: Option<String>,
    #[serde(default)]
    pub activity_title: Option<String>,
    #[serde(default)]
    pub participant_id: Option<String>,
    #[serde(default)]
    pub participant_name: Option<String>,
    #[serde(default)]
    pub order_id: Option<String>,
    pub name: String,
    pub pass_kind: PassKindDto,
    #[serde(default)]
    pub total_credits: Option<i32>,
    #[serde(default)]
    pub remaining_credits: Option<i32>,
    pub starts_at: String,
    pub expires_at: String,
    pub price_minor: i64,
    pub currency: String,
    pub status: UserPassStatusDto,
    pub usable_now: bool,
    #[serde(default)]
    pub ledger: Vec<PassLedgerEntryDto>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UserPassListResponse {
    pub items: Vec<UserPassDto>,
}

// ---------------------------------------------------------------------------
// 5. Promo codes & Gift Vouchers
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PromoCodeKindDto {
    #[default]
    PromoPercent,
    PromoFixed,
    GiftVoucher,
}

impl PromoCodeKindDto {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::PromoPercent => "promo_percent",
            Self::PromoFixed => "promo_fixed",
            Self::GiftVoucher => "gift_voucher",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "promo_percent" => Some(Self::PromoPercent),
            "promo_fixed" => Some(Self::PromoFixed),
            "gift_voucher" => Some(Self::GiftVoucher),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PromoCodeDto {
    pub id: String,
    #[serde(default)]
    pub organizer_id: Option<String>,
    #[serde(default)]
    pub activity_id: Option<String>,
    #[serde(default)]
    pub activity_title: Option<String>,
    pub code: String,
    pub kind: PromoCodeKindDto,
    #[serde(default)]
    pub discount_percent: Option<i16>,
    #[serde(default)]
    pub discount_minor: Option<i64>,
    #[serde(default)]
    pub initial_balance_minor: Option<i64>,
    #[serde(default)]
    pub remaining_balance_minor: Option<i64>,
    pub currency: String,
    pub min_order_minor: i64,
    #[serde(default)]
    pub max_uses: Option<i32>,
    pub used_count: i32,
    #[serde(default)]
    pub valid_from: Option<String>,
    #[serde(default)]
    pub valid_until: Option<String>,
    pub is_active: bool,
    #[serde(default)]
    pub note: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PromoCodeListResponse {
    pub items: Vec<PromoCodeDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PromoCodeUpsertRequest {
    pub code: String,
    pub kind: PromoCodeKindDto,
    #[serde(default)]
    pub activity_id: Option<String>,
    #[serde(default)]
    pub discount_percent: Option<i16>,
    #[serde(default)]
    pub discount_minor: Option<i64>,
    #[serde(default)]
    pub initial_balance_minor: Option<i64>,
    #[serde(default)]
    pub min_order_minor: i64,
    #[serde(default)]
    pub max_uses: Option<i32>,
    #[serde(default)]
    pub valid_from: Option<String>,
    #[serde(default)]
    pub valid_until: Option<String>,
    #[serde(default = "default_true")]
    pub is_active: bool,
    #[serde(default)]
    pub note: Option<String>,
}

pub fn normalize_promo_code(raw: &str) -> Result<String, &'static str> {
    let cleaned = raw.trim().to_ascii_uppercase();
    let len = cleaned.len();
    if !(3..=40).contains(&len) {
        return Err("Kod rabatowy lub voucher musi mieć od 3 do 40 znaków.");
    }
    if !cleaned
        .bytes()
        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
    {
        return Err("Kod może zawierać wyłącznie litery A–Z, cyfry, myślnik i podkreślenie.");
    }
    Ok(cleaned)
}

impl PromoCodeUpsertRequest {
    pub fn validate(&self) -> Result<String, &'static str> {
        let code = normalize_promo_code(&self.code)?;
        if self.min_order_minor < 0 || self.min_order_minor > 10_000_000 {
            return Err("Minimalna wartość zamówienia jest nieprawidłowa.");
        }
        if let Some(max_uses) = self.max_uses
            && !(1..=1_000_000).contains(&max_uses)
        {
            return Err("Limit użyć musi być większy od zera.");
        }
        if let Some(note) = self.note.as_deref()
            && note.trim().chars().count() > 240
        {
            return Err("Notatka może mieć maksymalnie 240 znaków.");
        }
        match self.kind {
            PromoCodeKindDto::PromoPercent => {
                if !self.discount_percent.is_some_and(|p| (1..=100).contains(&p)) {
                    return Err("Rabat procentowy musi wynosić od 1% do 100%.");
                }
            }
            PromoCodeKindDto::PromoFixed => {
                if !self
                    .discount_minor
                    .is_some_and(|m| (1..=10_000_000).contains(&m))
                {
                    return Err("Kwota rabatu musi być większa od zera.");
                }
            }
            PromoCodeKindDto::GiftVoucher => {
                if !self
                    .initial_balance_minor
                    .is_some_and(|m| (100..=10_000_000).contains(&m))
                {
                    return Err("Wartość vouchera musi wynosić co najmniej 1 zł.");
                }
            }
        }
        Ok(code)
    }
}

// ---------------------------------------------------------------------------
// 6. Checkout Cycles, Passes, Quotes & Invoices
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CheckoutSeriesRequest {
    pub group_id: String,
    pub participant_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CheckoutPassPurchaseRequest {
    pub pass_offer_id: String,
    #[serde(default)]
    pub participant_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InvoiceDetailsDto {
    pub buyer_name: String,
    #[serde(default)]
    pub tax_id: Option<String>,
    pub street: String,
    pub postal_code: String,
    pub city: String,
    #[serde(default = "default_country_pl")]
    pub country_code: String,
}

fn default_country_pl() -> String {
    "PL".to_string()
}

/// Validates Polish 10-digit NIP (including checksum) or EU VAT identifier (2 letters + 8-12 alnum).
pub fn normalize_optional_tax_id(raw: Option<&str>) -> Result<Option<String>, &'static str> {
    let Some(trimmed) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let compact: String = trimmed
        .chars()
        .filter(|c| !matches!(c, '-' | ' '))
        .map(|c| c.to_ascii_uppercase())
        .collect();
    if compact.len() == 10 && compact.bytes().all(|b| b.is_ascii_digit()) {
        let digits: Vec<u32> = compact.bytes().map(|b| u32::from(b - b'0')).collect();
        let weights = [6u32, 5, 7, 2, 3, 4, 5, 6, 7];
        let sum: u32 = weights
            .iter()
            .zip(digits.iter())
            .map(|(w, d)| w * d)
            .sum();
        if sum % 11 != digits[9] {
            return Err("Nieprawidłowa suma kontrolna numeru NIP.");
        }
        return Ok(Some(compact));
    }
    if (10..=14).contains(&compact.len())
        && compact.as_bytes()[0].is_ascii_uppercase()
        && compact.as_bytes()[1].is_ascii_uppercase()
        && compact[2..].bytes().all(|b| b.is_ascii_alphanumeric())
    {
        return Ok(Some(compact));
    }
    Err("Podaj poprawny 10-cyfrowy numer NIP lub numer VAT UE (np. PL1234567890).")
}

impl InvoiceDetailsDto {
    pub fn normalize(self) -> Result<Self, &'static str> {
        let buyer_name = self.buyer_name.trim().to_string();
        if buyer_name.is_empty() || buyer_name.chars().count() > 160 {
            return Err("Podaj nazwę nabywcy na fakturze (maks. 160 znaków).");
        }
        let tax_id = normalize_optional_tax_id(self.tax_id.as_deref())?;
        let street = self.street.trim().to_string();
        if street.is_empty() || street.chars().count() > 160 {
            return Err("Podaj ulicę i numer budynku do faktury.");
        }
        let postal_code = self.postal_code.trim().to_string();
        if postal_code.is_empty() || postal_code.chars().count() > 20 {
            return Err("Podaj kod pocztowy do faktury.");
        }
        let city = self.city.trim().to_string();
        if city.is_empty() || city.chars().count() > 100 {
            return Err("Podaj miasto do faktury.");
        }
        let country_code = self.country_code.trim().to_ascii_uppercase();
        if country_code.len() != 2 || !country_code.bytes().all(|b| b.is_ascii_uppercase()) {
            return Err("Nieprawidłowy kod kraju (np. PL).");
        }
        Ok(Self {
            buyer_name,
            tax_id,
            street,
            postal_code,
            city,
            country_code,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CheckoutQuoteRequest {
    #[serde(default)]
    pub items: Vec<crate::booking::CheckoutItemRequest>,
    #[serde(default)]
    pub series_enrollments: Vec<CheckoutSeriesRequest>,
    #[serde(default)]
    pub pass_purchases: Vec<CheckoutPassPurchaseRequest>,
    #[serde(default)]
    pub promo_code: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CheckoutQuoteLineDto {
    /// `"session"` | `"series"` | `"pass"`
    pub kind: String,
    pub title: String,
    pub subtitle: String,
    pub organizer_name: String,
    #[serde(default)]
    pub participant_name: Option<String>,
    pub original_minor: i64,
    pub sibling_discount_minor: i64,
    pub final_minor: i64,
    pub currency: String,
    #[serde(default)]
    pub sessions_count: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CheckoutQuoteResponse {
    pub lines: Vec<CheckoutQuoteLineDto>,
    pub subtotal_minor: i64,
    pub sibling_discount_minor: i64,
    pub promo_discount_minor: i64,
    pub total_minor: i64,
    pub currency: String,
    pub requires_guardian_consent: bool,
    #[serde(default)]
    pub applied_promo_code: Option<String>,
    #[serde(default)]
    pub applied_promo_kind: Option<PromoCodeKindDto>,
    #[serde(default)]
    pub applied_promo_label: Option<String>,
    #[serde(default)]
    pub promo_error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrderLineItemDto {
    pub kind: String,
    pub title: String,
    pub subtitle: String,
    pub organizer_name: String,
    #[serde(default)]
    pub participant_name: Option<String>,
    pub original_minor: i64,
    pub price_minor: i64,
    pub currency: String,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrderDetailResponse {
    pub order: crate::booking::OrderSummary,
    #[serde(default)]
    pub invoice_details: Option<InvoiceDetailsDto>,
    #[serde(default)]
    pub seller_names: Vec<String>,
    pub lines: Vec<OrderLineItemDto>,
}

// ---------------------------------------------------------------------------
// 7. Organizer Visual Schedule, Conflicts, Reschedule & Cancel
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScheduleSessionDto {
    pub session_id: String,
    pub activity_id: String,
    pub activity_slug: String,
    pub activity_title: String,
    pub delivery_mode: crate::marketplace::DeliveryModeDto,
    pub group_id: String,
    pub group_name: String,
    pub starts_at: String,
    pub ends_at: String,
    pub capacity: i32,
    pub booked_count: i64,
    pub status: String,
    #[serde(default)]
    pub instructor_member_id: Option<String>,
    #[serde(default)]
    pub instructor_name: Option<String>,
    pub has_meeting_url: bool,
    #[serde(default)]
    pub meeting_url: Option<String>,
    #[serde(default)]
    pub cancel_reason: Option<String>,
    #[serde(default)]
    pub rescheduled_from_starts_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScheduleConflictDto {
    /// `"instructor"` | `"group"`
    pub kind: String,
    pub session_a_id: String,
    pub session_b_id: String,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrganizerScheduleResponse {
    pub from: String,
    pub to: String,
    pub sessions: Vec<ScheduleSessionDto>,
    pub conflicts: Vec<ScheduleConflictDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RescheduleSessionRequest {
    pub starts_at: String,
    pub ends_at: String,
    #[serde(default)]
    pub reason: Option<String>,
    #[serde(default)]
    pub instructor_member_id: Option<String>,
    #[serde(default = "default_true")]
    pub notify_chat: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CancelSessionRequest {
    pub reason: String,
    #[serde(default = "default_true")]
    pub notify_chat: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CancelSessionResponse {
    pub session_id: String,
    pub status: String,
    pub cancelled_bookings_count: i64,
    pub refunded_passes_count: i64,
    pub notified_chat: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_polish_nip_checksum_and_eu_vat() {
        // 5261040828 -> 6*5+5*2+7*6+2*1+3*0+4*4+5*0+6*8+7*2 = 30+10+42+2+0+16+0+48+14 = 162; 162 % 11 = 8
        assert_eq!(
            normalize_optional_tax_id(Some("526-104-08-28")),
            Ok(Some("5261040828".to_string()))
        );
        assert!(normalize_optional_tax_id(Some("526-104-08-29")).is_err());
        assert_eq!(
            normalize_optional_tax_id(Some("pl 5261040828")),
            Ok(Some("PL5261040828".to_string()))
        );
        assert_eq!(normalize_optional_tax_id(Some("   ")), Ok(None));
    }

    #[test]
    fn validates_meeting_url_https_only() {
        assert!(normalize_optional_meeting_url(Some("https://meet.google.com/abc-defg-hij".into())).is_ok());
        assert!(normalize_optional_meeting_url(Some("http://insecure.example/room".into())).is_err());
        assert!(normalize_optional_meeting_url(Some("javascript:alert(1)".into())).is_err());
    }

    #[test]
    fn validates_cancellation_policy_hours() {
        assert_eq!(CancellationPolicyDto::Flexible.normalize_hours(None), Ok(0));
        assert_eq!(CancellationPolicyDto::Standard24h.normalize_hours(None), Ok(24));
        assert_eq!(CancellationPolicyDto::Strict48h.normalize_hours(None), Ok(48));
        assert_eq!(CancellationPolicyDto::CustomHours.normalize_hours(Some(12)), Ok(12));
        assert!(CancellationPolicyDto::CustomHours.normalize_hours(Some(0)).is_err());
    }
}
