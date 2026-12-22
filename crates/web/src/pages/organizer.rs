//! Organizer workspace page (`/organizer`): profile, activity authoring, groups,
//! scheduled sessions, and activity rosters.
//!
//! All data loading happens after hydration; SSR renders a loading state so the
//! page never performs I/O while rendering on the server.

use kurs_shared::auth::{AccountMode, AccountRole, normalize_and_validate_display_name};
use kurs_shared::booking::BookingStatus;
use kurs_shared::marketplace::{
    CategorySummary, DeliveryModeDto, PriceUnitDto, format_age_range_pl, format_price_minor,
};
use kurs_shared::organizer::{
    ActivityStatusDto, ActivityUpsertRequest, GroupUpsertRequest, OrganizerActivityDetail,
    OrganizerActivitySummary, OrganizerGroupDto, OrganizerProfileDto, OrganizerProfileUpdate,
    OrganizerRosterEntry, OrganizerRosterResponse, OrganizerSessionDto, SessionCreateRequest,
};
#[cfg(target_arch = "wasm32")]
use kurs_shared::organizer::OrganizerActivityListResponse;
use leptos::prelude::*;
use leptos_meta::Title;
#[cfg(target_arch = "wasm32")]
use serde::de::DeserializeOwned;

use crate::auth::{AuthState, switch_account_mode, use_auth};
use crate::components::footer::Footer;
use crate::components::navbar::Navbar;
#[cfg(target_arch = "wasm32")]
use crate::data::api::{post_json, put_json};
use crate::data::format::{format_date_local_pl, format_datetime_local_pl, format_iso_date_pl};
use crate::design_system::{
    Badge, BadgeTone, ButtonSize, ButtonVariant, Card, CardPadding, Container, IconCalendar,
    IconCheckCircle, IconMapPin, IconMessage, IconShieldCheck, IconSwitchHorizontal, IconTrash,
    IconUpload, IconUsers, IconX, LinkButton, button::compose_button_classes,
};

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_name = Date)]
    type BrowserDate;

    #[wasm_bindgen(constructor)]
    fn new(value: &str) -> BrowserDate;

    #[wasm_bindgen(method, catch, js_name = toISOString)]
    fn to_iso_string(this: &BrowserDate) -> Result<String, wasm_bindgen::JsValue>;

    #[wasm_bindgen(js_namespace = window, js_name = confirm)]
    fn window_confirm(message: &str) -> bool;
}

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen(inline_js = r#"
export async function uploadImageFromEvent(event) {
    const dt = event && event.dataTransfer;
    const target = event && event.target;
    const files = (dt && dt.files && dt.files.length)
        ? dt.files
        : (target && target.files && target.files.length ? target.files : null);
    if (!files || !files.length) return '';
    const file = files[0];
    if (target && 'value' in target) {
        try { target.value = ''; } catch (_) {}
    }
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (file.type && !allowed.includes(file.type)) {
        throw new Error('Obsługiwane są tylko pliki graficzne JPG, PNG, WebP lub GIF.');
    }
    if (file.size > 5 * 1024 * 1024) {
        throw new Error('Zdjęcie jest za duże. Maksymalny rozmiar pliku to 5 MB.');
    }
    const response = await fetch('/api/v1/organizer/uploads', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file
    });
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch (_) {}
    if (!response.ok) {
        throw new Error((data && data.message) || 'Nie udało się przesłać zdjęcia. Spróbuj ponownie.');
    }
    if (!data || typeof data.url !== 'string' || !data.url) {
        throw new Error('Serwer nie zwrócił adresu przesłanego zdjęcia.');
    }
    return data.url;
}
"#)]
extern "C" {
    #[wasm_bindgen(js_name = uploadImageFromEvent)]
    fn js_upload_image_from_event(event: &wasm_bindgen::JsValue) -> js_sys::Promise;
}

#[cfg(target_arch = "wasm32")]
async fn upload_cover_from_js_event(event: wasm_bindgen::JsValue) -> Result<Option<String>, String> {
    let promise = js_upload_image_from_event(&event);
    match wasm_bindgen_futures::JsFuture::from(promise).await {
        Ok(val) => {
            let url = val.as_string().unwrap_or_default();
            if url.is_empty() {
                Ok(None)
            } else {
                Ok(Some(url))
            }
        }
        Err(err) => {
            let message = js_sys::Reflect::get(&err, &wasm_bindgen::JsValue::from_str("message"))
                .ok()
                .and_then(|v| v.as_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Nie udało się przesłać zdjęcia. Spróbuj ponownie.".to_string());
            Err(message)
        }
    }
}

const INPUT_CLASS: &str = "h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors duration-150 hover:border-brand-300 focus:border-brand-500 focus-ring";
const SELECT_CLASS: &str = "h-11 w-full appearance-none rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 pr-9 text-sm text-ink shadow-xs transition-colors duration-150 hover:border-brand-300 focus:border-brand-500 focus-ring cursor-pointer";
const TEXTAREA_CLASS: &str = "w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors duration-150 hover:border-brand-300 focus:border-brand-500 focus-ring";
const LABEL_CLASS: &str = "text-xs font-medium text-ink-secondary";

#[derive(Clone, Debug)]
struct LoadIssue {
    message: String,
    unavailable: bool,
}

impl LoadIssue {
    #[cfg(target_arch = "wasm32")]
    fn message(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            unavailable: false,
        }
    }

    #[cfg(target_arch = "wasm32")]
    fn unavailable(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            unavailable: true,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct InitialGroupDraft {
    key: u32,
    name: String,
    capacity: String,
    schedule_label: String,
}

#[derive(Clone, Debug)]
struct ActivityForm {
    id: Option<String>,
    slug: String,
    title: String,
    summary: String,
    description: String,
    category_slug: String,
    delivery_mode: String,
    price_zloty: String,
    price_unit: String,
    min_age: String,
    max_age: String,
    city: String,
    district: String,
    address_line: String,
    cover_image_url: String,
    status: String,
    initial_groups: Vec<InitialGroupDraft>,
}

impl ActivityForm {
    fn new(categories: &[CategorySummary]) -> Self {
        Self {
            id: None,
            slug: String::new(),
            title: String::new(),
            summary: String::new(),
            description: String::new(),
            category_slug: categories
                .first()
                .map(|category| category.slug.clone())
                .unwrap_or_default(),
            delivery_mode: DeliveryModeDto::InPerson.as_str().to_string(),
            price_zloty: String::new(),
            price_unit: PriceUnitDto::Session.as_str().to_string(),
            min_age: String::new(),
            max_age: String::new(),
            city: String::new(),
            district: String::new(),
            address_line: String::new(),
            cover_image_url: String::new(),
            status: ActivityStatusDto::Draft.as_str().to_string(),
            initial_groups: vec![InitialGroupDraft {
                key: 1,
                name: "Grupa 1".to_string(),
                capacity: "12".to_string(),
                schedule_label: String::new(),
            }],
        }
    }

    fn from_summary(activity: &OrganizerActivitySummary) -> Self {
        Self {
            id: Some(activity.id.clone()),
            slug: activity.slug.clone(),
            title: activity.title.clone(),
            summary: activity.summary.clone(),
            description: activity.description.clone(),
            category_slug: activity.category_slug.clone(),
            delivery_mode: activity.delivery_mode.as_str().to_string(),
            price_zloty: price_input_value(activity.price_minor),
            price_unit: activity.price_unit.as_str().to_string(),
            min_age: activity
                .min_age_years
                .map(|age| age.to_string())
                .unwrap_or_default(),
            max_age: activity
                .max_age_years
                .map(|age| age.to_string())
                .unwrap_or_default(),
            city: activity.city.clone().unwrap_or_default(),
            district: activity.district.clone().unwrap_or_default(),
            address_line: activity.address_line.clone().unwrap_or_default(),
            cover_image_url: activity.cover_image_url.clone().unwrap_or_default(),
            status: activity.status.as_str().to_string(),
            initial_groups: Vec::new(),
        }
    }

    fn into_request(self) -> Result<ActivityUpsertRequest, String> {
        let price_minor = parse_price_minor_input(&self.price_zloty)?;
        let min_age_years = parse_optional_age(&self.min_age)?;
        let max_age_years = parse_optional_age(&self.max_age)?;
        let delivery_mode =
            DeliveryModeDto::parse(&self.delivery_mode).unwrap_or(DeliveryModeDto::InPerson);
        let price_unit = PriceUnitDto::parse(&self.price_unit).unwrap_or(PriceUnitDto::Session);
        let status = ActivityStatusDto::parse(&self.status).unwrap_or_default();

        let mut initial_groups = Vec::new();
        if self.id.is_none() {
            for (idx, draft) in self.initial_groups.into_iter().enumerate() {
                let name = draft.name.trim().to_string();
                let schedule_label = trimmed_option(&draft.schedule_label);
                if name.is_empty() {
                    return Err(format!("Podaj nazwę grupy #{}.", idx + 1));
                }
                let capacity = parse_optional_positive_i32(&draft.capacity)?
                    .ok_or_else(|| format!("Podaj liczbę miejsc dla grupy „{name}”."))?;
                let group = GroupUpsertRequest {
                    name,
                    schedule_label,
                    capacity,
                    starts_on: None,
                    ends_on: None,
                    is_active: true,
                };
                group.validate().map_err(|msg| msg.to_string())?;
                initial_groups.push(group);
            }
        }

        let request = ActivityUpsertRequest {
            slug: trimmed_option(&self.slug),
            title: self.title,
            summary: self.summary,
            description: self.description,
            category_slug: self.category_slug,
            delivery_mode,
            price_minor,
            price_unit,
            min_age_years,
            max_age_years,
            city: trimmed_option(&self.city),
            district: trimmed_option(&self.district),
            address_line: trimmed_option(&self.address_line),
            cover_image_url: trimmed_option(&self.cover_image_url),
            status,
            initial_groups,
        };

        request
            .clone()
            .normalize()
            .map_err(|message| message.to_string())?;
        Ok(request)
    }
}

fn has_organizer_access(roles: &[AccountRole]) -> bool {
    roles
        .iter()
        .any(|role| matches!(role, AccountRole::Organizer | AccountRole::Admin))
}

fn trimmed_option(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}

fn parse_price_minor_input(raw: &str) -> Result<i64, String> {
    let normalized = raw
        .trim()
        .replace([' ', '\u{00a0}'], "")
        .replace("zł", "")
        .replace("ZŁ", "")
        .replace("pln", "")
        .replace("PLN", "");

    if normalized.is_empty() {
        return Err("Podaj cenę zajęć w PLN.".to_string());
    }
    if !normalized
        .chars()
        .all(|ch| ch.is_ascii_digit() || ch == ',' || ch == '.')
    {
        return Err("Podaj cenę w PLN, np. 95 lub 95,50.".to_string());
    }

    let mut parts = normalized.split(['.', ',']);
    let whole = parts.next().unwrap_or("");
    let fraction = parts.next();
    if parts.next().is_some() {
        return Err("Podaj cenę w PLN, np. 95 lub 95,50.".to_string());
    }
    if whole.is_empty() && fraction.is_none() {
        return Err("Podaj cenę zajęć w PLN.".to_string());
    }
    if !whole.chars().all(|ch| ch.is_ascii_digit()) {
        return Err("Podaj cenę w PLN, np. 95 lub 95,50.".to_string());
    }

    let major: i64 = if whole.is_empty() {
        0
    } else {
        whole
            .parse()
            .map_err(|_| "Cena jest zbyt duża.".to_string())?
    };

    let cents: i64 = match fraction {
        Some(raw_fraction) => {
            if !raw_fraction.chars().all(|ch| ch.is_ascii_digit()) || raw_fraction.len() > 2 {
                return Err("Część groszowa ceny może mieć maksymalnie 2 cyfry.".to_string());
            }
            if raw_fraction.is_empty() {
                0
            } else {
                let padded = format!("{raw_fraction:0<2}");
                padded
                    .parse()
                    .map_err(|_| "Podaj poprawną cenę zajęć.".to_string())?
            }
        }
        None => 0,
    };

    major
        .checked_mul(100)
        .and_then(|value| value.checked_add(cents))
        .ok_or_else(|| "Cena jest zbyt duża.".to_string())
}

fn parse_optional_age(raw: &str) -> Result<Option<i16>, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let age: i16 = trimmed
        .parse()
        .map_err(|_| "Wiek musi być liczbą całkowitą.".to_string())?;
    if !(0..=120).contains(&age) {
        return Err("Wiek uczestników musi mieścić się w przedziale 0–120 lat.".to_string());
    }
    Ok(Some(age))
}

fn parse_optional_positive_i32(raw: &str) -> Result<Option<i32>, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let value: i32 = trimmed
        .parse()
        .map_err(|_| "Liczba miejsc musi być liczbą całkowitą.".to_string())?;
    if value <= 0 || value > 10_000 {
        return Err("Liczba miejsc musi być większa od zera.".to_string());
    }
    Ok(Some(value))
}

fn price_input_value(price_minor: i64) -> String {
    let major = price_minor / 100;
    let cents = (price_minor % 100).abs();
    if cents == 0 {
        major.to_string()
    } else {
        format!("{major},{cents:02}")
    }
}

#[cfg(target_arch = "wasm32")]
fn activity_request_from_summary(
    activity: &OrganizerActivitySummary,
    status: ActivityStatusDto,
) -> Result<ActivityUpsertRequest, String> {
    let request = ActivityUpsertRequest {
        slug: Some(activity.slug.clone()),
        title: activity.title.clone(),
        summary: activity.summary.clone(),
        description: activity.description.clone(),
        category_slug: activity.category_slug.clone(),
        delivery_mode: activity.delivery_mode,
        price_minor: activity.price_minor,
        price_unit: activity.price_unit,
        min_age_years: activity.min_age_years,
        max_age_years: activity.max_age_years,
        city: activity.city.clone(),
        district: activity.district.clone(),
        address_line: activity.address_line.clone(),
        cover_image_url: activity.cover_image_url.clone(),
        status,
        initial_groups: Vec::new(),
    };
    request
        .clone()
        .normalize()
        .map_err(|message| message.to_string())?;
    Ok(request)
}

fn status_tone(status: ActivityStatusDto) -> BadgeTone {
    match status {
        ActivityStatusDto::Draft => BadgeTone::Warning,
        ActivityStatusDto::Published => BadgeTone::Success,
        ActivityStatusDto::Archived => BadgeTone::Neutral,
    }
}

fn session_status_label(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "scheduled" => "Zaplanowane".to_string(),
        "cancelled" | "canceled" => "Odwołane".to_string(),
        "completed" => "Zakończone".to_string(),
        other if other.is_empty() => "Zaplanowane".to_string(),
        other => other.to_string(),
    }
}

fn session_status_tone(raw: &str) -> BadgeTone {
    match raw.trim().to_ascii_lowercase().as_str() {
        "cancelled" | "canceled" => BadgeTone::Neutral,
        "completed" => BadgeTone::Outline,
        _ => BadgeTone::Success,
    }
}

fn roster_status_label(raw: &str) -> String {
    BookingStatus::parse(raw)
        .map(|status| status.label_pl().to_string())
        .unwrap_or_else(|| raw.to_string())
}

fn roster_status_tone(raw: &str) -> BadgeTone {
    match BookingStatus::parse(raw) {
        Some(BookingStatus::Confirmed) => BadgeTone::Success,
        Some(BookingStatus::Cancelled) => BadgeTone::Neutral,
        Some(BookingStatus::Attended) => BadgeTone::Brand,
        Some(BookingStatus::NoShow) => BadgeTone::Warning,
        None => BadgeTone::Outline,
    }
}

fn display_initial(name: &str) -> String {
    name.trim()
        .chars()
        .next()
        .map(|ch| ch.to_uppercase().to_string())
        .unwrap_or_else(|| "?".to_string())
}

fn commission_label(commission_bps: i32) -> String {
    let whole = commission_bps / 100;
    let fraction = (commission_bps % 100).abs();
    match fraction {
        0 => format!("{whole}%"),
        value if value % 10 == 0 => format!("{whole},{}%", value / 10),
        value => format!("{whole},{value:02}%"),
    }
}

fn safe_website_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let lower = trimmed.to_ascii_lowercase();
    (lower.starts_with("http://") || lower.starts_with("https://"))
        .then(|| trimmed.to_string())
}

fn price_label(activity: &OrganizerActivitySummary) -> String {
    format!(
        "{} {}",
        format_price_minor(activity.price_minor, &activity.currency),
        activity.price_unit.suffix_pl()
    )
}

fn filtered_roster_items(
    roster: &OrganizerRosterResponse,
    filter: &str,
) -> Vec<OrganizerRosterEntry> {
    if filter == "all" {
        roster.items.clone()
    } else {
        roster
            .items
            .iter()
            .filter(|item| item.status.eq_ignore_ascii_case(filter))
            .cloned()
            .collect()
    }
}

fn datetime_local_to_rfc3339(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }

    #[cfg(target_arch = "wasm32")]
    {
        BrowserDate::new(trimmed)
            .to_iso_string()
            .unwrap_or_else(|_| trimmed.to_string())
    }

    #[cfg(not(target_arch = "wasm32"))]
    {
        trimmed.to_string()
    }
}

fn request_confirmation(message: &str) -> bool {
    #[cfg(target_arch = "wasm32")]
    {
        window_confirm(message)
    }

    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = message;
        false
    }
}

#[cfg(target_arch = "wasm32")]
async fn fetch_organizer_json<T: DeserializeOwned>(url: &str) -> Result<T, LoadIssue> {
    use gloo_net::http::Request;

    let response = Request::get(url)
        .send()
        .await
        .map_err(|_| {
            LoadIssue::message("Brak połączenia z serwerem. Spróbuj ponownie.".to_string())
        })?;

    if response.ok() {
        response.json::<T>().await.map_err(|_| {
            LoadIssue::message("Otrzymano nieprawidłową odpowiedź serwera.".to_string())
        })
    } else {
        let status = response.status();
        let body = response.json::<kurs_shared::ApiErrorBody>().await.ok();
        let message = body
            .map(|error| error.message)
            .unwrap_or_else(|| "Nie udało się pobrać danych panelu.".to_string());
        if status == 503 {
            Err(LoadIssue::unavailable(message))
        } else {
            Err(LoadIssue::message(message))
        }
    }
}

#[cfg(target_arch = "wasm32")]
async fn delete_organizer_json<T: DeserializeOwned>(url: &str) -> Result<T, String> {
    use gloo_net::http::Request;

    let response = Request::delete(url)
        .send()
        .await
        .map_err(|_| "Brak połączenia z serwerem. Spróbuj ponownie.".to_string())?;

    if response.ok() {
        response
            .json::<T>()
            .await
            .map_err(|_| "Otrzymano nieprawidłową odpowiedź serwera.".to_string())
    } else {
        let fallback = "Nie udało się wykonać operacji. Spróbuj ponownie.".to_string();
        match response.json::<kurs_shared::ApiErrorBody>().await {
            Ok(error) => Err(error.message),
            Err(_) => Err(fallback),
        }
    }
}

#[component]
fn SessionLoadingCard() -> impl IntoView {
    view! {
        <Card padding=CardPadding::Lg class="text-center">
            <p class="text-sm text-ink-secondary">"Sprawdzanie sesji..."</p>
        </Card>
    }
}

#[component]
fn GuestPanel() -> impl IntoView {
    view! {
        <Card padding=CardPadding::Lg class="text-center">
            <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                <IconShieldCheck class="h-6 w-6"/>
            </div>
            <h1 class="mt-4 font-display text-2xl font-bold tracking-[-0.02em] text-ink">
                "Zaloguj się, aby zarządzać zajęciami"
            </h1>
            <p class="mt-2 text-sm leading-relaxed text-ink-secondary">
                "Panel organizatora pozwala publikować ofertę, tworzyć grupy i terminy oraz śledzić zapisy uczestników."
            </p>
            <div class="mt-6 flex flex-col gap-2.5">
                <LinkButton href="/logowanie" variant=ButtonVariant::Primary size=ButtonSize::Lg full_width=true>
                    "Zaloguj się"
                </LinkButton>
                <LinkButton href="/rejestracja" variant=ButtonVariant::Secondary size=ButtonSize::Md full_width=true>
                    "Załóż darmowe konto"
                </LinkButton>
            </div>
        </Card>
    }
}

#[component]
fn ActivateOrganizerPanel(auth: AuthState) -> impl IntoView {
    let (error_msg, set_error_msg) = signal(Option::<String>::None);

    let on_activate = move |_| {
        set_error_msg.set(None);
        switch_account_mode(auth, AccountMode::Organizer, move |result| {
            if let Err(message) = result {
                set_error_msg.set(Some(message));
            }
        });
    };

    view! {
        <Card padding=CardPadding::Lg class="mx-auto max-w-xl text-center">
            <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                <IconSwitchHorizontal class="h-6 w-6"/>
            </div>
            <h1 class="mt-4 font-display text-2xl font-bold tracking-[-0.02em] text-ink">
                "Utwórz konto organizatora"
            </h1>
            <p class="mt-2 text-sm leading-relaxed text-ink-secondary">
                "Domyślnie każde nowe konto jest kontem klienta. Utwórz konto organizatora, aby dodawać własne zajęcia, zarządzać grupami i przyjmować zapisy."
            </p>
            {move || error_msg.get().map(|message| view! {
                <div
                    role="alert"
                    class="mt-4 rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
                >
                    {message}
                </div>
            })}
            <div class="mt-6 flex flex-col gap-2.5">
                <button
                    type="button"
                    disabled=move || auth.switching_mode.get()
                    on:click=on_activate
                    class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Lg, true, "")
                >
                    <IconSwitchHorizontal class="h-4 w-4"/>
                    {move || if auth.switching_mode.get() { "Tworzenie konta organizatora..." } else { "Utwórz konto organizatora" }}
                </button>
                <LinkButton href="/konto" variant=ButtonVariant::Secondary size=ButtonSize::Md full_width=true>
                    "Wróć do mojego konta"
                </LinkButton>
            </div>
        </Card>
    }
}

#[component]
fn WorkspaceErrorCard(issue: LoadIssue, on_retry: Callback<()>) -> impl IntoView {
    view! {
        <Card padding=CardPadding::Lg class="border-danger-600/20 bg-danger-50/60">
            <div class="flex items-start gap-3">
                <span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-danger-50 text-danger-600">
                    <IconX class="h-4 w-4"/>
                </span>
                <div class="min-w-0">
                    <h2 class="text-sm font-semibold text-ink">
                        {if issue.unavailable {
                            "Panel wymaga bazy danych"
                        } else {
                            "Nie udało się pobrać panelu"
                        }}
                    </h2>
                    <p class="mt-1 text-sm text-ink-secondary">{issue.message}</p>
                    {issue.unavailable.then(|| view! {
                        <p class="mt-2 text-xs leading-relaxed text-ink-muted">
                            "Operacje zapisu wymagają PostgreSQL. Uruchom lokalną bazę przez "
                            <code class="rounded bg-surface px-1 py-0.5">".\\start.ps1"</code>
                            " lub ustaw "
                            <code class="rounded bg-surface px-1 py-0.5">"DATABASE_URL"</code>
                            ", a następnie spróbuj ponownie."
                        </p>
                    })}
                    <button
                        type="button"
                        on:click=move |_| on_retry.run(())
                        class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "mt-4")
                    >
                        "Spróbuj ponownie"
                    </button>
                </div>
            </div>
        </Card>
    }
}

#[component]
fn ProfileHeaderCard(
    profile: OrganizerProfileDto,
    email: String,
    on_saved: Callback<OrganizerProfileDto>,
) -> impl IntoView {
    let (editing, set_editing) = signal(false);
    let editor_profile = profile.clone();
    let website = profile
        .website_url
        .as_deref()
        .and_then(safe_website_url);

    view! {
        <Card padding=CardPadding::Lg>
            <div class="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                <div class="flex min-w-0 items-start gap-4">
                    <div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-500 font-display text-xl font-bold text-white shadow-card">
                        {display_initial(&profile.display_name)}
                    </div>
                    <div class="min-w-0">
                        <div class="flex flex-wrap items-center gap-2">
                            <h1 class="truncate font-display text-2xl font-bold tracking-[-0.02em] text-ink">
                                {profile.display_name.clone()}
                            </h1>
                            {profile.verified.then(|| view! {
                                <Badge tone=BadgeTone::Success>
                                    <IconShieldCheck class="h-3.5 w-3.5"/>
                                    "Zweryfikowany"
                                </Badge>
                            })}
                        </div>
                        <p class="mt-1 truncate text-sm text-ink-secondary">{email}</p>
                        <div class="mt-3 flex flex-wrap items-center gap-2">
                            <Badge tone=BadgeTone::Brand>
                                {format!("Prowizja platformy {}", commission_label(profile.commission_bps))}
                            </Badge>
                            {profile.city.as_ref().map(|city| view! {
                                <span class="inline-flex items-center gap-1 text-xs text-ink-secondary">
                                    <IconMapPin class="h-3.5 w-3.5 text-ink-muted"/>
                                    {city.clone()}
                                </span>
                            })}
                            {website.map(|href| view! {
                                <a
                                    href=href
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    class="text-xs font-medium text-brand-600 underline-offset-2 hover:underline"
                                >
                                    "Strona organizatora"
                                </a>
                            })}
                        </div>
                        {profile.bio.clone().map(|bio| view! {
                            <p class="mt-3 max-w-2xl text-sm leading-relaxed text-ink-secondary">
                                {bio}
                            </p>
                        })}
                    </div>
                </div>

                <button
                    type="button"
                    on:click=move |_| set_editing.update(|value| *value = !*value)
                    class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "shrink-0")
                >
                    {move || if editing.get() { "Zamknij edycję" } else { "Edytuj profil" }}
                </button>
            </div>

            <Show when=move || editing.get()>
                <div class="mt-6 border-t border-line pt-6">
                    <ProfileEditor profile=editor_profile.clone() on_saved=on_saved/>
                </div>
            </Show>
        </Card>
    }
}

#[component]
fn ProfileEditor(
    profile: OrganizerProfileDto,
    on_saved: Callback<OrganizerProfileDto>,
) -> impl IntoView {
    let (display_name, set_display_name) = signal(profile.display_name);
    let (bio, set_bio) = signal(profile.bio.unwrap_or_default());
    let (city, set_city) = signal(profile.city.unwrap_or_default());
    let (website, set_website) = signal(profile.website_url.unwrap_or_default());
    let (saving, set_saving) = signal(false);
    let (error_msg, set_error_msg) = signal(Option::<String>::None);

    let on_submit = move |event: leptos::ev::SubmitEvent| {
        event.prevent_default();
        if saving.get_untracked() {
            return;
        }

        let raw_name = display_name.get_untracked();
        let normalized_name = match normalize_and_validate_display_name(&raw_name) {
            Ok(name) => name,
            Err(message) => {
                set_error_msg.set(Some(message.to_string()));
                return;
            }
        };

        let payload = OrganizerProfileUpdate {
            display_name: normalized_name,
            bio: trimmed_option(&bio.get_untracked()),
            website_url: trimmed_option(&website.get_untracked()),
            city: trimmed_option(&city.get_untracked()),
        };

        set_error_msg.set(None);
        set_saving.set(true);

        #[cfg(target_arch = "wasm32")]
        {
            leptos::task::spawn_local(async move {
                match put_json::<OrganizerProfileUpdate, OrganizerProfileDto>(
                    "/api/v1/organizer/profile",
                    &payload,
                )
                .await
                {
                    Ok(updated) => on_saved.run(updated),
                    Err(message) => set_error_msg.set(Some(message)),
                }
                set_saving.set(false);
            });
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (&on_saved, &set_saving, &payload);
            set_saving.set(false);
        }
    };

    view! {
        <form novalidate=true on:submit=on_submit class="space-y-4">
            <div class="grid gap-4 sm:grid-cols-2">
                <div class="flex flex-col gap-1.5 sm:col-span-2">
                    <label for="organizer-profile-name" class=LABEL_CLASS>"Nazwa organizatora"</label>
                    <input
                        id="organizer-profile-name"
                        type="text"
                        required=true
                        prop:value=move || display_name.get()
                        on:input=move |event| set_display_name.set(event_target_value(&event))
                        class=INPUT_CLASS
                    />
                </div>
                <div class="flex flex-col gap-1.5 sm:col-span-2">
                    <label for="organizer-profile-bio" class=LABEL_CLASS>"Opis działalności"</label>
                    <textarea
                        id="organizer-profile-bio"
                        rows="3"
                        prop:value=move || bio.get()
                        on:input=move |event| set_bio.set(event_target_value(&event))
                        placeholder="Opisz swoją pracownię, doświadczenie i podejście do zajęć."
                        class=TEXTAREA_CLASS
                    ></textarea>
                </div>
                <div class="flex flex-col gap-1.5">
                    <label for="organizer-profile-city" class=LABEL_CLASS>"Miasto"</label>
                    <input
                        id="organizer-profile-city"
                        type="text"
                        prop:value=move || city.get()
                        on:input=move |event| set_city.set(event_target_value(&event))
                        class=INPUT_CLASS
                    />
                </div>
                <div class="flex flex-col gap-1.5">
                    <label for="organizer-profile-website" class=LABEL_CLASS>"Strona internetowa"</label>
                    <input
                        id="organizer-profile-website"
                        type="url"
                        prop:value=move || website.get()
                        on:input=move |event| set_website.set(event_target_value(&event))
                        placeholder="https://"
                        class=INPUT_CLASS
                    />
                </div>
            </div>

            <Show when=move || error_msg.get().is_some()>
                <div
                    role="alert"
                    class="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
                >
                    {move || error_msg.get().unwrap_or_default()}
                </div>
            </Show>

            <button
                type="submit"
                disabled=move || saving.get()
                class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Md, false, "")
            >
                {move || if saving.get() { "Zapisywanie..." } else { "Zapisz profil" }}
            </button>
        </form>
    }
}

#[component]
fn ActivityEditor(
    draft: ActivityForm,
    categories: Vec<CategorySummary>,
    notice: Option<String>,
    on_saved: Callback<OrganizerActivityDetail>,
    on_cancel: Callback<()>,
) -> impl IntoView {
    let editing_id = draft.id.clone();
    let heading = if editing_id.is_some() {
        "Edytuj zajęcia"
    } else {
        "Nowe zajęcia"
    };
    let (form, set_form) = signal(draft);
    let (saving, set_saving) = signal(false);
    #[allow(unused_variables)]
    let (uploading_cover, set_uploading_cover) = signal(false);
    let (dragging_cover, set_dragging_cover) = signal(false);
    let (upload_error, set_upload_error) = signal(Option::<String>::None);
    let (error_msg, set_error_msg) = signal(Option::<String>::None);

    let trigger_cover_upload = move |#[allow(unused_variables)] event: leptos::ev::Event| {
        if uploading_cover.get_untracked() {
            return;
        }
        #[cfg(target_arch = "wasm32")]
        {
            use wasm_bindgen::JsCast;
            let js_event: wasm_bindgen::JsValue = event.unchecked_into();
            set_upload_error.set(None);
            set_uploading_cover.set(true);
            leptos::task::spawn_local(async move {
                match upload_cover_from_js_event(js_event).await {
                    Ok(Some(url)) => set_form.update(|f| f.cover_image_url = url),
                    Ok(None) => {}
                    Err(message) => set_upload_error.set(Some(message)),
                }
                set_uploading_cover.set(false);
            });
        }
    };

    let on_cover_drop = move |event: leptos::ev::DragEvent| {
        event.prevent_default();
        set_dragging_cover.set(false);
        if uploading_cover.get_untracked() {
            return;
        }
        #[cfg(target_arch = "wasm32")]
        {
            use wasm_bindgen::JsCast;
            let js_event: wasm_bindgen::JsValue = event.unchecked_into();
            set_upload_error.set(None);
            set_uploading_cover.set(true);
            leptos::task::spawn_local(async move {
                match upload_cover_from_js_event(js_event).await {
                    Ok(Some(url)) => set_form.update(|f| f.cover_image_url = url),
                    Ok(None) => {}
                    Err(message) => set_upload_error.set(Some(message)),
                }
                set_uploading_cover.set(false);
            });
        }
    };

    let submit_editing_id = editing_id.clone();
    let on_submit = move |event: leptos::ev::SubmitEvent| {
        event.prevent_default();
        if saving.get_untracked() || uploading_cover.get_untracked() {
            return;
        }

        let payload = match form.get_untracked().into_request() {
            Ok(payload) => payload,
            Err(message) => {
                set_error_msg.set(Some(message));
                return;
            }
        };

        set_error_msg.set(None);
        set_saving.set(true);

        #[cfg(target_arch = "wasm32")]
        {
            let url = match submit_editing_id.as_deref() {
                Some(id) => format!("/api/v1/organizer/activities/{id}"),
                None => "/api/v1/organizer/activities".to_string(),
            };
            let is_edit = submit_editing_id.is_some();
            leptos::task::spawn_local(async move {
                let result: Result<OrganizerActivityDetail, String> = if is_edit {
                    put_json::<ActivityUpsertRequest, OrganizerActivityDetail>(&url, &payload).await
                } else {
                    post_json::<ActivityUpsertRequest, OrganizerActivityDetail>(&url, &payload).await
                };

                match result {
                    Ok(detail) => on_saved.run(detail),
                    Err(message) => set_error_msg.set(Some(message)),
                }
                set_saving.set(false);
            });
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (&on_saved, &submit_editing_id, &payload);
            set_saving.set(false);
        }
    };

    let summary_counter = move || {
        let length = form.get().summary.chars().count();
        format!("{length}/280")
    };

    // Opening "Edytuj" happens above the activity list, so on a scrolled page the
    // editor would mount off-screen and look like nothing happened. Bring it into view.
    let editor_ref = NodeRef::<leptos::html::Div>::new();
    #[cfg(target_arch = "wasm32")]
    Effect::new(move |_| {
        if let Some(element) = editor_ref.get() {
            element.scroll_into_view();
        }
    });

    view! {
        <div node_ref=editor_ref class="scroll-mt-20">
        <Card padding=CardPadding::Lg class="border-brand-200">
            <div class="flex items-start justify-between gap-4">
                <div>
                    <h2 class="font-display text-xl font-bold tracking-[-0.02em] text-ink">{heading}</h2>
                    <p class="mt-1 text-sm text-ink-secondary">
                        "Opisz zajęcia, ustal cenę i wybierz sposób prowadzenia."
                    </p>
                </div>
                <button
                    type="button"
                    aria-label="Zamknij edytor"
                    on:click=move |_| on_cancel.run(())
                    class="rounded-lg p-2 text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-ring"
                >
                    <IconX class="h-4 w-4"/>
                </button>
            </div>

            {notice.map(|message| view! {
                <div class="mt-4 rounded-[var(--radius-control)] border border-brand-200 bg-brand-50 px-3.5 py-2.5 text-xs font-medium text-brand-700">
                    {message}
                </div>
            })}

            <form novalidate=true on:submit=on_submit class="mt-6 space-y-6">
                <div class="grid gap-4 sm:grid-cols-2">
                    <div class="flex flex-col gap-1.5 sm:col-span-2">
                        <label for="activity-title" class=LABEL_CLASS>"Tytuł zajęć"</label>
                        <input
                            id="activity-title"
                            type="text"
                            required=true
                            maxlength="140"
                            prop:value=move || form.get().title
                            on:input=move |event| {
                                let value = event_target_value(&event);
                                set_form.update(|form| form.title = value);
                            }
                            placeholder="np. Ceramika dla dzieci — grupa początkująca"
                            class=INPUT_CLASS
                        />
                    </div>

                    <div class="flex flex-col gap-1.5 sm:col-span-2">
                        <div class="flex items-center justify-between gap-2">
                            <label for="activity-summary" class=LABEL_CLASS>"Krótki opis"</label>
                            <span class=move || {
                                if form.get().summary.chars().count() > 280 {
                                    "text-[11px] font-semibold text-danger-600"
                                } else {
                                    "text-[11px] text-ink-muted"
                                }
                            }>{summary_counter}</span>
                        </div>
                        <textarea
                            id="activity-summary"
                            rows="2"
                            maxlength="280"
                            required=true
                            prop:value=move || form.get().summary
                            on:input=move |event| {
                                let value = event_target_value(&event);
                                set_form.update(|form| form.summary = value);
                            }
                            placeholder="Jedno lub dwa zdania, które zobaczą uczestnicy na liście zajęć."
                            class=TEXTAREA_CLASS
                        ></textarea>
                    </div>

                    <div class="flex flex-col gap-1.5 sm:col-span-2">
                        <label for="activity-description" class=LABEL_CLASS>"Pełny opis"</label>
                        <textarea
                            id="activity-description"
                            rows="5"
                            required=true
                            prop:value=move || form.get().description
                            on:input=move |event| {
                                let value = event_target_value(&event);
                                set_form.update(|form| form.description = value);
                            }
                            placeholder="Program zajęć, dla kogo są przeznaczone, co zabrać ze sobą."
                            class=TEXTAREA_CLASS
                        ></textarea>
                    </div>

                    <div class="flex flex-col gap-1.5">
                        <label for="activity-category" class=LABEL_CLASS>"Kategoria"</label>
                        <select
                            id="activity-category"
                            required=true
                            prop:value=move || form.get().category_slug
                            on:change=move |event| {
                                let value = event_target_value(&event);
                                set_form.update(|form| form.category_slug = value);
                            }
                            class=SELECT_CLASS
                        >
                            {(categories.is_empty()).then(|| view! {
                                <option value="">"Brak dostępnych kategorii"</option>
                            })}
                            {categories.iter().map(|category| view! {
                                <option value=category.slug.clone()>{category.name.clone()}</option>
                            }).collect_view()}
                        </select>
                    </div>

                    <div class="flex flex-col gap-1.5">
                        <label for="activity-delivery" class=LABEL_CLASS>"Forma zajęć"</label>
                        <select
                            id="activity-delivery"
                            prop:value=move || form.get().delivery_mode
                            on:change=move |event| {
                                let value = event_target_value(&event);
                                set_form.update(|form| form.delivery_mode = value);
                            }
                            class=SELECT_CLASS
                        >
                            <option value="in_person">{DeliveryModeDto::InPerson.label_pl()}</option>
                            <option value="online">{DeliveryModeDto::Online.label_pl()}</option>
                            <option value="hybrid">{DeliveryModeDto::Hybrid.label_pl()}</option>
                        </select>
                    </div>

                    <div class="flex flex-col gap-1.5">
                        <label for="activity-price" class=LABEL_CLASS>"Cena (PLN)"</label>
                        <input
                            id="activity-price"
                            type="text"
                            inputmode="decimal"
                            required=true
                            prop:value=move || form.get().price_zloty
                            on:input=move |event| {
                                let value = event_target_value(&event);
                                set_form.update(|form| form.price_zloty = value);
                            }
                            placeholder="np. 95 lub 95,50"
                            class=INPUT_CLASS
                        />
                    </div>

                    <div class="flex flex-col gap-1.5">
                        <label for="activity-price-unit" class=LABEL_CLASS>"Cena za"</label>
                        <select
                            id="activity-price-unit"
                            prop:value=move || form.get().price_unit
                            on:change=move |event| {
                                let value = event_target_value(&event);
                                set_form.update(|form| form.price_unit = value);
                            }
                            class=SELECT_CLASS
                        >
                            <option value="session">"Zajęcia"</option>
                            <option value="course">"Kurs"</option>
                            <option value="month">"Miesiąc"</option>
                            <option value="workshop">"Warsztat"</option>
                        </select>
                    </div>

                    <div class="flex flex-col gap-1.5">
                        <label for="activity-min-age" class=LABEL_CLASS>"Wiek od (lata)"</label>
                        <input
                            id="activity-min-age"
                            type="number"
                            min="0"
                            max="120"
                            prop:value=move || form.get().min_age
                            on:input=move |event| {
                                let value = event_target_value(&event);
                                set_form.update(|form| form.min_age = value);
                            }
                            class=INPUT_CLASS
                        />
                    </div>

                    <div class="flex flex-col gap-1.5">
                        <label for="activity-max-age" class=LABEL_CLASS>"Wiek do (lata)"</label>
                        <input
                            id="activity-max-age"
                            type="number"
                            min="0"
                            max="120"
                            prop:value=move || form.get().max_age
                            on:input=move |event| {
                                let value = event_target_value(&event);
                                set_form.update(|form| form.max_age = value);
                            }
                            class=INPUT_CLASS
                        />
                    </div>

                    <div class="flex flex-col gap-1.5">
                        <label for="activity-city" class=LABEL_CLASS>"Miasto"</label>
                        <input
                            id="activity-city"
                            type="text"
                            prop:value=move || form.get().city
                            on:input=move |event| {
                                let value = event_target_value(&event);
                                set_form.update(|form| form.city = value);
                            }
                            class=INPUT_CLASS
                        />
                    </div>

                    <div class="flex flex-col gap-1.5 sm:col-span-2">
                        <label for="activity-address" class=LABEL_CLASS>"Adres"</label>
                        <input
                            id="activity-address"
                            type="text"
                            prop:value=move || form.get().address_line
                            on:input=move |event| {
                                let value = event_target_value(&event);
                                set_form.update(|form| form.address_line = value);
                            }
                            placeholder="np. ul. Kwiatowa 12"
                            class=INPUT_CLASS
                        />
                    </div>

                    <div class="flex flex-col gap-1.5 sm:col-span-2">
                        <span class=LABEL_CLASS>"Zdjęcie główne"</span>
                        <input
                            id="activity-cover-file"
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            disabled=move || uploading_cover.get()
                            on:change=trigger_cover_upload
                            class="sr-only"
                        />

                        {move || {
                            let cover_url = form.get().cover_image_url;
                            let is_uploading = uploading_cover.get();
                            let is_dragging = dragging_cover.get();

                            if !cover_url.is_empty() {
                                view! {
                                    <div
                                        on:dragover=move |ev: leptos::ev::DragEvent| {
                                            ev.prevent_default();
                                            set_dragging_cover.set(true);
                                        }
                                        on:dragleave=move |_| set_dragging_cover.set(false)
                                        on:drop=on_cover_drop
                                        class=move || {
                                            let ring = if is_dragging {
                                                "border-brand-500 ring-2 ring-brand-500/25"
                                            } else {
                                                "border-line-strong"
                                            };
                                            format!("overflow-hidden rounded-[var(--radius-card)] border bg-surface-subtle transition-colors {ring}")
                                        }
                                    >
                                        <div class="relative aspect-[16/9] max-h-56 w-full overflow-hidden bg-surface-muted">
                                            <img
                                                src=cover_url
                                                alt="Podgląd zdjęcia głównego zajęć"
                                                class="h-full w-full object-cover"
                                            />
                                            <Show when=move || uploading_cover.get()>
                                                <div class="absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-[2px]">
                                                    <span class="rounded-full bg-surface px-3.5 py-1.5 text-xs font-semibold text-ink shadow-card">
                                                        "Przesyłanie zdjęcia..."
                                                    </span>
                                                </div>
                                            </Show>
                                        </div>
                                        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-3.5 py-2.5">
                                            <span class="text-xs text-ink-muted">
                                                "Przeciągnij nowe zdjęcie lub użyj przycisku obok"
                                            </span>
                                            <div class="flex items-center gap-2">
                                                <label
                                                    for="activity-cover-file"
                                                    class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-xs font-medium text-ink transition-colors hover:border-brand-300 hover:bg-surface-subtle focus-ring"
                                                >
                                                    <IconUpload class="h-3.5 w-3.5 text-brand-500"/>
                                                    <span>"Zmień zdjęcie"</span>
                                                </label>
                                                <button
                                                    type="button"
                                                    disabled=is_uploading
                                                    on:click=move |_| {
                                                        set_upload_error.set(None);
                                                        set_form.update(|f| f.cover_image_url.clear());
                                                    }
                                                    class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] border border-danger-600/25 bg-danger-50 px-3 text-xs font-medium text-danger-600 transition-colors hover:bg-danger-600 hover:text-white disabled:opacity-50 focus-ring"
                                                >
                                                    <IconTrash class="h-3.5 w-3.5"/>
                                                    <span>"Usuń"</span>
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                }.into_any()
                            } else {
                                view! {
                                    <label
                                        for="activity-cover-file"
                                        on:dragover=move |ev: leptos::ev::DragEvent| {
                                            ev.prevent_default();
                                            set_dragging_cover.set(true);
                                        }
                                        on:dragleave=move |_| set_dragging_cover.set(false)
                                        on:drop=on_cover_drop
                                        class=move || {
                                            let state_cls = if is_dragging {
                                                "border-brand-500 bg-brand-50/70 dark:bg-brand-500/15"
                                            } else {
                                                "border-line-strong bg-surface-subtle/50 hover:border-brand-400 hover:bg-brand-50/40 dark:hover:bg-brand-500/10"
                                            };
                                            format!(
                                                "flex flex-col items-center justify-center gap-2 rounded-[var(--radius-card)] border-2 border-dashed px-5 py-7 text-center transition-colors cursor-pointer {state_cls}"
                                            )
                                        }
                                    >
                                        <span class="inline-flex h-11 w-11 items-center justify-center rounded-full bg-brand-100 text-brand-600 dark:bg-brand-500/20 dark:text-brand-400">
                                            <IconUpload class="h-5 w-5"/>
                                        </span>
                                        <div class="space-y-0.5">
                                            <p class="text-sm font-medium text-ink">
                                                {if is_uploading {
                                                    "Przesyłanie zdjęcia..."
                                                } else {
                                                    "Kliknij, aby wybrać zdjęcie z dysku lub upuść plik tutaj"
                                                }}
                                            </p>
                                            <p class="text-xs text-ink-muted">
                                                "JPG, PNG, WebP lub GIF · maksymalnie 5 MB"
                                            </p>
                                        </div>
                                    </label>
                                }.into_any()
                            }
                        }}

                        <Show when=move || upload_error.get().is_some()>
                            <p role="alert" class="text-xs font-medium text-danger-600">
                                {move || upload_error.get().unwrap_or_default()}
                            </p>
                        </Show>
                    </div>

                    <div class="flex flex-col gap-1.5">
                        <label for="activity-status" class=LABEL_CLASS>"Status publikacji"</label>
                        <select
                            id="activity-status"
                            prop:value=move || form.get().status
                            on:change=move |event| {
                                let value = event_target_value(&event);
                                set_form.update(|form| form.status = value);
                            }
                            class=SELECT_CLASS
                        >
                            <option value="draft">{ActivityStatusDto::Draft.label_pl()}</option>
                            <option value="published">{ActivityStatusDto::Published.label_pl()}</option>
                            <option value="archived">{ActivityStatusDto::Archived.label_pl()}</option>
                        </select>
                    </div>
                </div>

                {let is_creating = editing_id.is_none();
                is_creating.then(|| {
                    let (next_group_key, set_next_group_key) = signal(2u32);
                    view! {
                        <div class="space-y-3 rounded-[var(--radius-card)] border border-brand-200/80 bg-brand-50/40 p-4 sm:p-5">
                            <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                <div>
                                    <h3 class="font-display text-base font-semibold text-ink">
                                        "Grupy zajęciowe i czaty"
                                    </h3>
                                    <p class="mt-1 text-xs leading-relaxed text-ink-secondary">
                                        "Zajęcia automatycznie otrzymają 1 czat ogólny oraz osobny czat dla każdej utworzonej poniżej grupy. Kolejne grupy możesz też dodać później."
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    on:click=move |_| {
                                        let key = next_group_key.get_untracked();
                                        set_next_group_key.set(key + 1);
                                        set_form.update(|f| {
                                            let num = f.initial_groups.len() + 1;
                                            f.initial_groups.push(InitialGroupDraft {
                                                key,
                                                name: format!("Grupa {num}"),
                                                capacity: "12".to_string(),
                                                schedule_label: String::new(),
                                            });
                                        });
                                    }
                                    class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "shrink-0")
                                >
                                    "+ Dodaj kolejną grupę"
                                </button>
                            </div>

                            <Show
                                when=move || !form.get().initial_groups.is_empty()
                                fallback=|| view! {
                                    <p class="rounded-[var(--radius-control)] border border-dashed border-line-strong bg-surface px-3.5 py-3 text-xs text-ink-secondary">
                                        "Brak grup początkowych — zostanie utworzony sam czat ogólny. Możesz dodać grupy teraz lub później w szczegółach zajęć."
                                    </p>
                                }
                            >
                                <div class="space-y-2.5">
                                    <For
                                        each=move || form.get().initial_groups
                                        key=|group| group.key
                                        children=move |group| {
                                            let key = group.key;
                                            view! {
                                                <div class="grid gap-3 rounded-[var(--radius-control)] border border-line bg-surface p-3 sm:grid-cols-[1.2fr_0.55fr_1.15fr_auto] sm:items-end">
                                                    <div class="flex flex-col gap-1">
                                                        <label for=format!("init-group-name-{key}") class=LABEL_CLASS>
                                                            "Nazwa grupy"
                                                        </label>
                                                        <input
                                                            id=format!("init-group-name-{key}")
                                                            type="text"
                                                            maxlength="120"
                                                            placeholder="np. Grupa początkująca"
                                                            prop:value=move || {
                                                                form.get()
                                                                    .initial_groups
                                                                    .iter()
                                                                    .find(|g| g.key == key)
                                                                    .map(|g| g.name.clone())
                                                                    .unwrap_or_default()
                                                            }
                                                            on:input=move |event| {
                                                                let value = event_target_value(&event);
                                                                set_form.update(|f| {
                                                                    if let Some(g) = f.initial_groups.iter_mut().find(|g| g.key == key) {
                                                                        g.name = value;
                                                                    }
                                                                });
                                                            }
                                                            class=INPUT_CLASS
                                                        />
                                                    </div>
                                                    <div class="flex flex-col gap-1">
                                                        <label for=format!("init-group-cap-{key}") class=LABEL_CLASS>
                                                            "Limit miejsc"
                                                        </label>
                                                        <input
                                                            id=format!("init-group-cap-{key}")
                                                            type="number"
                                                            min="1"
                                                            max="10000"
                                                            placeholder="12"
                                                            prop:value=move || {
                                                                form.get()
                                                                    .initial_groups
                                                                    .iter()
                                                                    .find(|g| g.key == key)
                                                                    .map(|g| g.capacity.clone())
                                                                    .unwrap_or_default()
                                                            }
                                                            on:input=move |event| {
                                                                let value = event_target_value(&event);
                                                                set_form.update(|f| {
                                                                    if let Some(g) = f.initial_groups.iter_mut().find(|g| g.key == key) {
                                                                        g.capacity = value;
                                                                    }
                                                                });
                                                            }
                                                            class=INPUT_CLASS
                                                        />
                                                    </div>
                                                    <div class="flex flex-col gap-1">
                                                        <label for=format!("init-group-sched-{key}") class=LABEL_CLASS>
                                                            "Harmonogram (opcjonalnie)"
                                                        </label>
                                                        <input
                                                            id=format!("init-group-sched-{key}")
                                                            type="text"
                                                            maxlength="120"
                                                            placeholder="np. Wt. i czw., 17:00"
                                                            prop:value=move || {
                                                                form.get()
                                                                    .initial_groups
                                                                    .iter()
                                                                    .find(|g| g.key == key)
                                                                    .map(|g| g.schedule_label.clone())
                                                                    .unwrap_or_default()
                                                            }
                                                            on:input=move |event| {
                                                                let value = event_target_value(&event);
                                                                set_form.update(|f| {
                                                                    if let Some(g) = f.initial_groups.iter_mut().find(|g| g.key == key) {
                                                                        g.schedule_label = value;
                                                                    }
                                                                });
                                                            }
                                                            class=INPUT_CLASS
                                                        />
                                                    </div>
                                                    <button
                                                        type="button"
                                                        aria-label="Usuń grupę"
                                                        title="Usuń grupę"
                                                        on:click=move |_| {
                                                            set_form.update(|f| {
                                                                f.initial_groups.retain(|g| g.key != key);
                                                            });
                                                        }
                                                        class="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] border border-line text-ink-muted transition-colors hover:border-danger-600/30 hover:bg-danger-50 hover:text-danger-600 focus-ring cursor-pointer"
                                                    >
                                                        <IconTrash class="h-4 w-4"/>
                                                    </button>
                                                </div>
                                            }
                                        }
                                    />
                                </div>
                            </Show>
                        </div>
                    }
                })}

                <Show when=move || error_msg.get().is_some()>
                    <div
                        role="alert"
                        class="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
                    >
                        {move || error_msg.get().unwrap_or_default()}
                    </div>
                </Show>

                <div class="flex flex-col gap-2.5 border-t border-line pt-5 sm:flex-row sm:justify-end">
                    <button
                        type="button"
                        on:click=move |_| on_cancel.run(())
                        class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Md, false, "")
                    >
                        "Anuluj"
                    </button>
                    <button
                        type="submit"
                        disabled=move || saving.get() || uploading_cover.get()
                        class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Md, false, "")
                    >
                        {move || if uploading_cover.get() { "Przesyłanie zdjęcia..." } else if saving.get() { "Zapisywanie..." } else if editing_id.is_some() { "Zapisz zmiany" } else { "Utwórz zajęcia" }}
                    </button>
                </div>
            </form>
        </Card>
        </div>
    }
}

#[component]
fn ActivityRow(
    activity: OrganizerActivitySummary,
    status_busy: ReadSignal<Option<String>>,
    on_edit: Callback<OrganizerActivitySummary>,
    on_status: Callback<(OrganizerActivitySummary, ActivityStatusDto)>,
    on_roster: Callback<String>,
    on_select: Callback<String>,
) -> impl IntoView {
    let activity_id_for_busy = activity.id.clone();
    let is_busy =
        Signal::derive(move || status_busy.get().as_deref() == Some(activity_id_for_busy.as_str()));

    let select_id = activity.id.clone();
    let select_id_for_groups = activity.id.clone();
    let edit_activity = activity.clone();
    let publish_activity = activity.clone();
    let archive_activity = activity.clone();
    let roster_id = activity.id.clone();
    let status = activity.status;
    let published = status == ActivityStatusDto::Published;
    let archived = status == ActivityStatusDto::Archived;
    let location = match (activity.city.as_deref(), activity.district.as_deref()) {
        (Some(city), Some(district)) => format!("{city} · {district}"),
        (Some(city), None) => city.to_string(),
        (None, Some(district)) => district.to_string(),
        (None, None) => activity.delivery_mode.label_pl().to_string(),
    };
    let age_label = format_age_range_pl(activity.min_age_years, activity.max_age_years);

    view! {
        <Card padding=CardPadding::Md>
            <div class="flex flex-col gap-4">
                <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div class="min-w-0">
                        <div class="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                on:click=move |_| on_select.run(select_id.clone())
                                class="truncate text-left font-display text-lg font-semibold tracking-[-0.01em] text-ink hover:text-brand-600 focus-ring rounded"
                            >
                                {activity.title.clone()}
                            </button>
                            <Badge tone=status_tone(status)>{status.label_pl()}</Badge>
                        </div>
                        <p class="mt-1 text-sm text-ink-secondary">{activity.summary.clone()}</p>
                        <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-secondary">
                            <span>{activity.category_name.clone()}</span>
                            <span aria-hidden="true">"·"</span>
                            <span>{price_label(&activity)}</span>
                            <span aria-hidden="true">"·"</span>
                            <span class="inline-flex items-center gap-1">
                                <IconMapPin class="h-3.5 w-3.5 text-ink-muted"/>
                                {location}
                            </span>
                            {age_label.map(|label| view! {
                                <span aria-hidden="true">"·"</span>
                                <span>{label}</span>
                            })}
                        </div>
                    </div>
                    <p class="shrink-0 text-xs text-ink-muted">
                        {format!("Aktualizacja: {}", format_date_local_pl(&activity.updated_at))}
                    </p>
                </div>

                <div class="flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
                    <span class="rounded-full border border-line bg-canvas px-2.5 py-1">
                        {format!("Grupy: {}", activity.groups_count)}
                    </span>
                    <span class="rounded-full border border-line bg-canvas px-2.5 py-1">
                        {format!("Najbliższe terminy: {}", activity.upcoming_sessions_count)}
                    </span>
                    <span class="rounded-full border border-line bg-canvas px-2.5 py-1">
                        {format!("Zapisy: {}", activity.bookings_count)}
                    </span>
                </div>

                <div class="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                    <button
                        type="button"
                        on:click=move |_| on_edit.run(edit_activity.clone())
                        class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "")
                    >
                        "Edytuj"
                    </button>

                    {(!published).then(|| {
                        let publish_activity = publish_activity.clone();
                        view! {
                            <button
                                type="button"
                                disabled=move || is_busy.get()
                                on:click=move |_| on_status.run((publish_activity.clone(), ActivityStatusDto::Published))
                                class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Sm, false, "")
                            >
                                {move || if is_busy.get() { "Zapisywanie..." } else { "Opublikuj" }}
                            </button>
                        }
                    })}

                    {(!archived).then(|| {
                        let archive_activity = archive_activity.clone();
                        view! {
                            <button
                                type="button"
                                disabled=move || is_busy.get()
                                on:click=move |_| on_status.run((archive_activity.clone(), ActivityStatusDto::Archived))
                                class=compose_button_classes(ButtonVariant::Ghost, ButtonSize::Sm, false, "")
                            >
                                "Archiwum"
                            </button>
                        }
                    })}

                    {published.then(|| view! {
                        <a
                            href=format!("/zajecia/{}", activity.slug)
                            target="_blank"
                            rel="noopener noreferrer"
                            class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "")
                        >
                            "Podgląd"
                        </a>
                    })}

                    <button
                        type="button"
                        on:click=move |_| on_select.run(select_id_for_groups.clone())
                        class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "")
                    >
                        <IconCalendar class="h-4 w-4"/>
                        "Grupy i terminy"
                    </button>

                    <button
                        type="button"
                        on:click=move |_| on_roster.run(roster_id.clone())
                        class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "")
                    >
                        <IconUsers class="h-4 w-4"/>
                        "Zapisy"
                    </button>
                </div>
            </div>
        </Card>
    }
}

#[component]
fn ActivityDetailPanel(
    detail: OrganizerActivityDetail,
    status_busy: ReadSignal<Option<String>>,
    on_edit: Callback<OrganizerActivitySummary>,
    on_status: Callback<(OrganizerActivitySummary, ActivityStatusDto)>,
    on_roster: Callback<String>,
    on_detail: Callback<OrganizerActivityDetail>,
    on_close: Callback<()>,
) -> impl IntoView {
    let (creating_group, set_creating_group) = signal(false);
    let activity = detail.activity.clone();
    let activity_id = activity.id.clone();
    let activity_id_for_busy = activity.id.clone();
    let is_busy =
        Signal::derive(move || status_busy.get().as_deref() == Some(activity_id_for_busy.as_str()));
    let status = activity.status;
    let published = status == ActivityStatusDto::Published;
    let archived = status == ActivityStatusDto::Archived;

    let edit_activity = activity.clone();
    let publish_activity = activity.clone();
    let archive_activity = activity.clone();
    let roster_id = activity.id.clone();

    let on_group_saved = Callback::new(move |saved: OrganizerActivityDetail| {
        set_creating_group.set(false);
        on_detail.run(saved);
    });
    let cancel_group = Callback::new(move |_: ()| set_creating_group.set(false));
    let group_form_activity_id = activity_id.clone();
    let groups_count = detail.groups.len();

    let location = match (activity.city.as_deref(), activity.district.as_deref()) {
        (Some(city), Some(district)) => format!("{city} · {district}"),
        (Some(city), None) => city.to_string(),
        (None, Some(district)) => district.to_string(),
        (None, None) => activity.delivery_mode.label_pl().to_string(),
    };
    let age_label = format_age_range_pl(activity.min_age_years, activity.max_age_years);

    view! {
        <Card padding=CardPadding::Lg class="border-brand-200">
            <div class="flex items-start justify-between gap-4">
                <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                        <h2 class="font-display text-2xl font-bold tracking-[-0.02em] text-ink">
                            {activity.title.clone()}
                        </h2>
                        <Badge tone=status_tone(status)>{status.label_pl()}</Badge>
                    </div>
                    <p class="mt-1 text-sm text-ink-secondary">{activity.summary.clone()}</p>
                    <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-secondary">
                        <span>{activity.category_name.clone()}</span>
                        <span aria-hidden="true">"·"</span>
                        <span>{price_label(&activity)}</span>
                        <span aria-hidden="true">"·"</span>
                        <span>{location}</span>
                        {age_label.map(|label| view! {
                            <span aria-hidden="true">"·"</span>
                            <span>{label}</span>
                        })}
                        {activity.address_line.clone().map(|address| view! {
                            <span aria-hidden="true">"·"</span>
                            <span>{address}</span>
                        })}
                    </div>
                </div>
                <button
                    type="button"
                    aria-label="Zamknij szczegóły"
                    on:click=move |_| on_close.run(())
                    class="rounded-lg p-2 text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-ring"
                >
                    <IconX class="h-4 w-4"/>
                </button>
            </div>

            <p class="mt-4 whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
                {activity.description.clone()}
            </p>

            <div class="mt-4 flex flex-wrap gap-2 text-xs text-ink-secondary">
                <span class="rounded-full border border-line bg-canvas px-2.5 py-1">
                    {format!("Grupy: {}", activity.groups_count)}
                </span>
                <span class="rounded-full border border-line bg-canvas px-2.5 py-1">
                    {format!("Terminy: {}", activity.upcoming_sessions_count)}
                </span>
                <span class="rounded-full border border-line bg-canvas px-2.5 py-1">
                    {format!("Zapisy: {}", activity.bookings_count)}
                </span>
            </div>

            <div class="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
                <button
                    type="button"
                    on:click=move |_| on_edit.run(edit_activity.clone())
                    class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "")
                >
                    "Edytuj zajęcia"
                </button>
                {(!published).then(|| {
                    let publish_activity = publish_activity.clone();
                    view! {
                        <button
                            type="button"
                            disabled=move || is_busy.get()
                            on:click=move |_| on_status.run((publish_activity.clone(), ActivityStatusDto::Published))
                            class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Sm, false, "")
                        >
                            {move || if is_busy.get() { "Zapisywanie..." } else { "Opublikuj" }}
                        </button>
                    }
                })}
                {(!archived).then(|| {
                    let archive_activity = archive_activity.clone();
                    view! {
                        <button
                            type="button"
                            disabled=move || is_busy.get()
                            on:click=move |_| on_status.run((archive_activity.clone(), ActivityStatusDto::Archived))
                            class=compose_button_classes(ButtonVariant::Ghost, ButtonSize::Sm, false, "")
                        >
                            "Archiwum"
                        </button>
                    }
                })}
                <button
                    type="button"
                    on:click=move |_| on_roster.run(roster_id.clone())
                    class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "")
                >
                    <IconUsers class="h-4 w-4"/>
                    "Zapisy"
                </button>
                {detail.general_chat_thread_id.clone().map(|thread_id| view! {
                    <LinkButton
                        href=format!("/wiadomosci?watek={thread_id}")
                        variant=ButtonVariant::Soft
                        size=ButtonSize::Sm
                    >
                        <IconMessage class="h-4 w-4"/>
                        "Czat ogólny"
                    </LinkButton>
                })}
            </div>

            <div class="mt-6 border-t border-line pt-5">
                <div class="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h3 class="font-display text-lg font-semibold text-ink">"Grupy i terminy"</h3>
                        <p class="mt-1 text-xs text-ink-secondary">
                            "Grupa określa miejsca i harmonogram, a terminy to pojedyncze spotkania."
                        </p>
                    </div>
                    <button
                        type="button"
                        on:click=move |_| set_creating_group.update(|value| *value = !*value)
                        class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Sm, false, "")
                    >
                        "Dodaj grupę"
                    </button>
                </div>

                <Show when=move || creating_group.get()>
                    <div class="mt-4">
                        <GroupForm
                            activity_id=group_form_activity_id.clone()
                            group=None
                            heading="Nowa grupa"
                            on_saved=on_group_saved
                            on_cancel=cancel_group
                        />
                    </div>
                </Show>

                <Show when=move || groups_count == 0>
                    <p class="mt-4 rounded-[var(--radius-control)] border border-dashed border-line-strong bg-canvas px-4 py-5 text-sm text-ink-secondary">
                        "Nie masz jeszcze żadnej grupy. Dodaj grupę, aby zaplanować terminy i przyjmować zapisy."
                    </p>
                </Show>

                <div class="mt-4 space-y-3">
                    {detail.groups.iter().cloned().map(|group| view! {
                        <GroupCard
                            activity_id=activity_id.clone()
                            group=group
                            on_detail=on_detail
                        />
                    }).collect_view()}
                </div>
            </div>
        </Card>
    }
}

#[component]
fn GroupCard(
    activity_id: String,
    group: OrganizerGroupDto,
    on_detail: Callback<OrganizerActivityDetail>,
) -> impl IntoView {
    let (editing, set_editing) = signal(false);
    let (adding_session, set_adding_session) = signal(false);
    let (error_msg, set_error_msg) = signal(Option::<String>::None);
    let group_id = group.id.clone();
    let group_for_edit = group.clone();

    let on_form_saved = Callback::new(move |saved: OrganizerActivityDetail| {
        set_editing.set(false);
        set_adding_session.set(false);
        set_error_msg.set(None);
        on_detail.run(saved);
    });
    let cancel_edit = Callback::new(move |_: ()| set_editing.set(false));
    let cancel_session = Callback::new(move |_: ()| set_adding_session.set(false));
    let on_session_error = Callback::new(move |message: String| set_error_msg.set(Some(message)));

    let capacity_label = format!("{} miejsc", group.capacity);
    let schedule = group.schedule_label.clone();
    let sessions_count = group.sessions.len();
    let scheduled_sessions_count = group
        .sessions
        .iter()
        .filter(|session| session.status == "scheduled")
        .count();
    let has_sessions = sessions_count > 0;
    let dates = match (group.starts_on.as_deref(), group.ends_on.as_deref()) {
        (Some(start), Some(end)) => Some(format!(
            "{} – {}",
            format_iso_date_pl(start),
            format_iso_date_pl(end)
        )),
        (Some(start), None) => Some(format!("od {}", format_iso_date_pl(start))),
        (None, Some(end)) => Some(format!("do {}", format_iso_date_pl(end))),
        (None, None) => None,
    };

    view! {
        <div class="rounded-[var(--radius-card)] border border-line bg-canvas/60 p-4">
            <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                        <h4 class="font-display text-base font-semibold text-ink">{group.name.clone()}</h4>
                        <Badge tone=if group.is_active { BadgeTone::Success } else { BadgeTone::Neutral }>
                            {if group.is_active { "Aktywna" } else { "Nieaktywna" }}
                        </Badge>
                    </div>
                    <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-secondary">
                        <span class="inline-flex items-center gap-1">
                            <IconUsers class="h-3.5 w-3.5 text-ink-muted"/>
                            {capacity_label}
                        </span>
                        {schedule.map(|label| view! {
                            <span class="inline-flex items-center gap-1">
                                <IconCalendar class="h-3.5 w-3.5 text-ink-muted"/>
                                {label}
                            </span>
                        })}
                        {dates.map(|label| view! { <span>{label}</span> })}
                    </div>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                    {group.chat_thread_id.clone().map(|thread_id| view! {
                        <LinkButton
                            href=format!("/wiadomosci?watek={thread_id}")
                            variant=ButtonVariant::Soft
                            size=ButtonSize::Sm
                        >
                            <IconMessage class="h-4 w-4"/>
                            "Czat grupy"
                        </LinkButton>
                    })}
                    <button
                        type="button"
                        on:click=move |_| set_editing.update(|value| *value = !*value)
                        class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "")
                    >
                        "Edytuj grupę"
                    </button>
                    <button
                        type="button"
                        on:click=move |_| set_adding_session.update(|value| *value = !*value)
                        class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Sm, false, "")
                    >
                        "Dodaj termin"
                    </button>
                </div>
            </div>

            <Show when=move || editing.get()>
                <div class="mt-4">
                    <GroupForm
                        activity_id=activity_id.clone()
                        group=Some(group_for_edit.clone())
                        heading="Edytuj grupę"
                        on_saved=on_form_saved
                        on_cancel=cancel_edit
                    />
                </div>
            </Show>

            <Show when=move || adding_session.get()>
                <div class="mt-4">
                    <SessionForm
                        group_id=group_id.clone()
                        on_saved=on_form_saved
                        on_cancel=cancel_session
                    />
                </div>
            </Show>

            <Show when=move || error_msg.get().is_some()>
                <div
                    role="alert"
                    class="mt-3 rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
                >
                    {move || error_msg.get().unwrap_or_default()}
                </div>
            </Show>

            <div class="mt-4">
                <div class="flex items-center justify-between gap-2">
                    <h5 class="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                        "Terminy"
                    </h5>
                    <span class="text-[11px] text-ink-muted">
                        {format!("{scheduled_sessions_count} zaplanowanych")}
                    </span>
                </div>

                <Show when=move || !has_sessions>
                    <p class="mt-2 rounded-[var(--radius-control)] border border-dashed border-line-strong bg-surface px-3.5 py-3 text-xs text-ink-secondary">
                        "Brak terminów w tej grupie. Dodaj pierwszy termin, aby rozpocząć zapisy."
                    </p>
                </Show>

                {has_sessions.then(|| view! {
                    <div class="mt-2 overflow-x-auto rounded-[var(--radius-control)] border border-line bg-surface">
                        <table class="min-w-full text-left text-xs">
                            <thead class="bg-surface-subtle text-[11px] uppercase tracking-wide text-ink-muted">
                                <tr>
                                    <th class="px-3 py-2 font-medium">"Termin"</th>
                                    <th class="px-3 py-2 font-medium">"Limit"</th>
                                    <th class="px-3 py-2 font-medium">"Status"</th>
                                    <th class="px-3 py-2 font-medium">"Zapisy"</th>
                                    <th class="px-3 py-2 text-right font-medium">"Akcje"</th>
                                </tr>
                            </thead>
                            <tbody>
                                {group.sessions.iter().cloned().map(|session| view! {
                                    <SessionRow
                                        session=session
                                        on_saved=on_form_saved
                                        on_error=on_session_error
                                    />
                                }).collect_view()}
                            </tbody>
                        </table>
                    </div>
                })}
            </div>
        </div>
    }
}

#[component]
fn GroupForm(
    activity_id: String,
    group: Option<OrganizerGroupDto>,
    heading: &'static str,
    on_saved: Callback<OrganizerActivityDetail>,
    on_cancel: Callback<()>,
) -> impl IntoView {
    let group_id = group.as_ref().map(|group| group.id.clone());
    let (name, set_name) = signal(group.as_ref().map(|group| group.name.clone()).unwrap_or_default());
    let (schedule_label, set_schedule_label) = signal(
        group
            .as_ref()
            .and_then(|group| group.schedule_label.clone())
            .unwrap_or_default(),
    );
    let (capacity, set_capacity) = signal(
        group
            .as_ref()
            .map(|group| group.capacity.to_string())
            .unwrap_or_else(|| "12".to_string()),
    );
    let (starts_on, set_starts_on) = signal(
        group
            .as_ref()
            .and_then(|group| group.starts_on.clone())
            .unwrap_or_default(),
    );
    let (ends_on, set_ends_on) = signal(
        group
            .as_ref()
            .and_then(|group| group.ends_on.clone())
            .unwrap_or_default(),
    );
    let (is_active, set_is_active) = signal(group.as_ref().map(|group| group.is_active).unwrap_or(true));
    let (saving, set_saving) = signal(false);
    let (error_msg, set_error_msg) = signal(Option::<String>::None);

    let submit_group_id = group_id.clone();
    let on_submit = move |event: leptos::ev::SubmitEvent| {
        event.prevent_default();
        if saving.get_untracked() {
            return;
        }

        let capacity_value = match parse_optional_positive_i32(&capacity.get_untracked()) {
            Ok(Some(value)) => value,
            Ok(None) => {
                set_error_msg.set(Some("Liczba miejsc jest wymagana.".to_string()));
                return;
            }
            Err(message) => {
                set_error_msg.set(Some(message));
                return;
            }
        };

        let payload = GroupUpsertRequest {
            name: name.get_untracked(),
            schedule_label: trimmed_option(&schedule_label.get_untracked()),
            capacity: capacity_value,
            starts_on: trimmed_option(&starts_on.get_untracked()),
            ends_on: trimmed_option(&ends_on.get_untracked()),
            is_active: is_active.get_untracked(),
        };

        if let Err(message) = payload.validate() {
            set_error_msg.set(Some(message.to_string()));
            return;
        }

        set_error_msg.set(None);
        set_saving.set(true);

        #[cfg(target_arch = "wasm32")]
        {
            let url = match submit_group_id.as_deref() {
                Some(id) => format!("/api/v1/organizer/groups/{id}"),
                None => format!("/api/v1/organizer/activities/{activity_id}/groups"),
            };
            let is_edit = submit_group_id.is_some();
            leptos::task::spawn_local(async move {
                let result: Result<OrganizerActivityDetail, String> = if is_edit {
                    put_json::<GroupUpsertRequest, OrganizerActivityDetail>(&url, &payload).await
                } else {
                    post_json::<GroupUpsertRequest, OrganizerActivityDetail>(&url, &payload).await
                };

                match result {
                    Ok(detail) => on_saved.run(detail),
                    Err(message) => set_error_msg.set(Some(message)),
                }
                set_saving.set(false);
            });
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (&on_saved, &submit_group_id, &activity_id);
            set_saving.set(false);
        }
    };

    view! {
        <div class="rounded-[var(--radius-card)] border border-brand-200 bg-brand-50/40 p-4">
            <div class="flex items-center justify-between gap-3">
                <h4 class="font-display text-base font-semibold text-ink">{heading}</h4>
                <button
                    type="button"
                    aria-label="Zamknij formularz grupy"
                    on:click=move |_| on_cancel.run(())
                    class="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-ring"
                >
                    <IconX class="h-4 w-4"/>
                </button>
            </div>

            <form novalidate=true on:submit=on_submit class="mt-4 space-y-4">
                <div class="grid gap-4 sm:grid-cols-2">
                    <div class="flex flex-col gap-1.5">
                        <label for="group-name" class=LABEL_CLASS>"Nazwa grupy"</label>
                        <input
                            id="group-name"
                            type="text"
                            required=true
                            maxlength="120"
                            prop:value=move || name.get()
                            on:input=move |event| set_name.set(event_target_value(&event))
                            placeholder="np. Grupa początkująca"
                            class=INPUT_CLASS
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label for="group-schedule" class=LABEL_CLASS>"Harmonogram"</label>
                        <input
                            id="group-schedule"
                            type="text"
                            prop:value=move || schedule_label.get()
                            on:input=move |event| set_schedule_label.set(event_target_value(&event))
                            placeholder="np. poniedziałki 17:00–18:30"
                            class=INPUT_CLASS
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label for="group-capacity" class=LABEL_CLASS>"Liczba miejsc"</label>
                        <input
                            id="group-capacity"
                            type="number"
                            min="1"
                            max="10000"
                            required=true
                            prop:value=move || capacity.get()
                            on:input=move |event| set_capacity.set(event_target_value(&event))
                            class=INPUT_CLASS
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label for="group-starts-on" class=LABEL_CLASS>"Początek"</label>
                        <input
                            id="group-starts-on"
                            type="date"
                            prop:value=move || starts_on.get()
                            on:input=move |event| set_starts_on.set(event_target_value(&event))
                            class=INPUT_CLASS
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label for="group-ends-on" class=LABEL_CLASS>"Koniec"</label>
                        <input
                            id="group-ends-on"
                            type="date"
                            prop:value=move || ends_on.get()
                            on:input=move |event| set_ends_on.set(event_target_value(&event))
                            class=INPUT_CLASS
                        />
                    </div>
                    <label class="flex items-center gap-2 self-end pb-2 text-sm text-ink-secondary">
                        <input
                            type="checkbox"
                            prop:checked=move || is_active.get()
                            on:change=move |event| set_is_active.set(event_target_checked(&event))
                            class="h-4 w-4 rounded border-line-strong text-brand-500 focus-ring"
                        />
                        "Grupa aktywna"
                    </label>
                </div>

                <Show when=move || error_msg.get().is_some()>
                    <div
                        role="alert"
                        class="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
                    >
                        {move || error_msg.get().unwrap_or_default()}
                    </div>
                </Show>

                <div class="flex flex-wrap justify-end gap-2">
                    <button
                        type="button"
                        on:click=move |_| on_cancel.run(())
                        class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "")
                    >
                        "Anuluj"
                    </button>
                    <button
                        type="submit"
                        disabled=move || saving.get()
                        class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Sm, false, "")
                    >
                        {move || if saving.get() { "Zapisywanie..." } else { "Zapisz grupę" }}
                    </button>
                </div>
            </form>
        </div>
    }
}

#[component]
fn SessionForm(
    group_id: String,
    on_saved: Callback<OrganizerActivityDetail>,
    on_cancel: Callback<()>,
) -> impl IntoView {
    let (starts_at, set_starts_at) = signal(String::new());
    let (ends_at, set_ends_at) = signal(String::new());
    let (capacity_override, set_capacity_override) = signal(String::new());
    let (saving, set_saving) = signal(false);
    let (error_msg, set_error_msg) = signal(Option::<String>::None);

    let submit_group_id = group_id.clone();
    let on_submit = move |event: leptos::ev::SubmitEvent| {
        event.prevent_default();
        if saving.get_untracked() {
            return;
        }

        let starts = datetime_local_to_rfc3339(&starts_at.get_untracked());
        let ends = datetime_local_to_rfc3339(&ends_at.get_untracked());
        if starts.is_empty() || ends.is_empty() {
            set_error_msg.set(Some(
                "Podaj datę i godzinę rozpoczęcia oraz zakończenia.".to_string(),
            ));
            return;
        }
        if ends <= starts {
            set_error_msg.set(Some(
                "Zakończenie terminu musi być późniejsze niż rozpoczęcie.".to_string(),
            ));
            return;
        }

        let capacity = match parse_optional_positive_i32(&capacity_override.get_untracked()) {
            Ok(value) => value,
            Err(message) => {
                set_error_msg.set(Some(message));
                return;
            }
        };

        let payload = SessionCreateRequest {
            starts_at: starts,
            ends_at: ends,
            capacity_override: capacity,
        };

        set_error_msg.set(None);
        set_saving.set(true);

        #[cfg(target_arch = "wasm32")]
        {
            let url = format!("/api/v1/organizer/groups/{submit_group_id}/sessions");
            leptos::task::spawn_local(async move {
                match post_json::<SessionCreateRequest, OrganizerActivityDetail>(&url, &payload).await {
                    Ok(detail) => on_saved.run(detail),
                    Err(message) => set_error_msg.set(Some(message)),
                }
                set_saving.set(false);
            });
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (&on_saved, &submit_group_id, &payload);
            set_saving.set(false);
        }
    };

    view! {
        <div class="rounded-[var(--radius-card)] border border-brand-200 bg-surface p-4">
            <div class="flex items-center justify-between gap-3">
                <h4 class="font-display text-base font-semibold text-ink">"Nowy termin"</h4>
                <button
                    type="button"
                    aria-label="Zamknij formularz terminu"
                    on:click=move |_| on_cancel.run(())
                    class="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-ring"
                >
                    <IconX class="h-4 w-4"/>
                </button>
            </div>

            <form novalidate=true on:submit=on_submit class="mt-4 space-y-4">
                <div class="grid gap-4 sm:grid-cols-3">
                    <div class="flex flex-col gap-1.5">
                        <label for="session-starts" class=LABEL_CLASS>"Rozpoczęcie"</label>
                        <input
                            id="session-starts"
                            type="datetime-local"
                            required=true
                            prop:value=move || starts_at.get()
                            on:input=move |event| set_starts_at.set(event_target_value(&event))
                            class=INPUT_CLASS
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label for="session-ends" class=LABEL_CLASS>"Zakończenie"</label>
                        <input
                            id="session-ends"
                            type="datetime-local"
                            required=true
                            prop:value=move || ends_at.get()
                            on:input=move |event| set_ends_at.set(event_target_value(&event))
                            class=INPUT_CLASS
                        />
                    </div>
                    <div class="flex flex-col gap-1.5">
                        <label for="session-capacity" class=LABEL_CLASS>"Limit miejsc (opcjonalnie)"</label>
                        <input
                            id="session-capacity"
                            type="number"
                            min="1"
                            max="10000"
                            prop:value=move || capacity_override.get()
                            on:input=move |event| set_capacity_override.set(event_target_value(&event))
                            placeholder="Domyślnie jak w grupie"
                            class=INPUT_CLASS
                        />
                    </div>
                </div>

                <Show when=move || error_msg.get().is_some()>
                    <div
                        role="alert"
                        class="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
                    >
                        {move || error_msg.get().unwrap_or_default()}
                    </div>
                </Show>

                <div class="flex flex-wrap justify-end gap-2">
                    <button
                        type="button"
                        on:click=move |_| on_cancel.run(())
                        class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "")
                    >
                        "Anuluj"
                    </button>
                    <button
                        type="submit"
                        disabled=move || saving.get()
                        class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Sm, false, "")
                    >
                        {move || if saving.get() { "Dodawanie..." } else { "Dodaj termin" }}
                    </button>
                </div>
            </form>
        </div>
    }
}

#[component]
fn SessionRow(
    session: OrganizerSessionDto,
    on_saved: Callback<OrganizerActivityDetail>,
    on_error: Callback<String>,
) -> impl IntoView {
    let (cancelling, set_cancelling) = signal(false);
    let session_id = session.id.clone();

    let on_cancel = move |_| {
        if cancelling.get_untracked() {
            return;
        }
        if !request_confirmation("Czy na pewno odwołać ten termin? Tej operacji nie można cofnąć.") {
            return;
        }

        set_cancelling.set(true);

        #[cfg(target_arch = "wasm32")]
        {
            let url = format!("/api/v1/organizer/sessions/{session_id}");
            leptos::task::spawn_local(async move {
                match delete_organizer_json::<OrganizerActivityDetail>(&url).await {
                    Ok(detail) => on_saved.run(detail),
                    Err(message) => on_error.run(message),
                }
                set_cancelling.set(false);
            });
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (&on_saved, &on_error, &session_id);
            set_cancelling.set(false);
        }
    };

    view! {
        <tr class="border-t border-line align-top">
            <td class="px-3 py-2.5 text-ink">{format_datetime_local_pl(&session.starts_at)}</td>
            <td class="px-3 py-2.5 text-ink-secondary">
                {session.capacity_override.map(|value| value.to_string()).unwrap_or_else(|| "wg grupy".to_string())}
            </td>
            <td class="px-3 py-2.5">
                <Badge tone=session_status_tone(&session.status)>
                    {session_status_label(&session.status)}
                </Badge>
            </td>
            <td class="px-3 py-2.5 text-ink-secondary">
                {session.booked_count.to_string()}
            </td>
            <td class="px-3 py-2.5 text-right">
                <button
                    type="button"
                    disabled=move || cancelling.get()
                    on:click=on_cancel
                    class="rounded px-2 py-1 text-[11px] font-medium text-danger-600 transition-colors hover:bg-danger-50 focus-ring disabled:opacity-60"
                >
                    {move || if cancelling.get() { "Odwoływanie..." } else { "Odwołaj" }}
                </button>
            </td>
        </tr>
    }
}

#[component]
fn RosterPanel(roster: OrganizerRosterResponse, on_close: Callback<()>) -> impl IntoView {
    let (roster, _set_roster) = signal(roster);
    let (status_filter, set_status_filter) = signal("all".to_string());

    let filter_options = [
        BookingStatus::Confirmed,
        BookingStatus::Cancelled,
        BookingStatus::Attended,
        BookingStatus::NoShow,
    ];

    view! {
        <Card padding=CardPadding::Lg>
            <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <div class="flex flex-wrap items-center gap-2">
                        <h2 class="font-display text-xl font-bold tracking-[-0.02em] text-ink">
                            {format!("Zapisy: {}", roster.get().activity_title)}
                        </h2>
                        <Badge tone=BadgeTone::Brand>
                            {format!("{} zapisów", roster.get().items.len())}
                        </Badge>
                    </div>
                    <p class="mt-1 text-sm text-ink-secondary">
                        "Uczestnicy zapisani na zajęcia wraz ze statusem i terminem."
                    </p>
                </div>
                <button
                    type="button"
                    aria-label="Zamknij listę zapisów"
                    on:click=move |_| on_close.run(())
                    class="rounded-lg p-2 text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-ring"
                >
                    <IconX class="h-4 w-4"/>
                </button>
            </div>

            <div class="mt-4 flex flex-wrap items-center gap-3">
                <label for="roster-status" class=LABEL_CLASS>"Filtruj status"</label>
                <select
                    id="roster-status"
                    prop:value=move || status_filter.get()
                    on:change=move |event| set_status_filter.set(event_target_value(&event))
                    class="h-9 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2.5 text-xs text-ink shadow-xs focus:border-brand-500 focus-ring"
                >
                    <option value="all">"Wszystkie statusy"</option>
                    {filter_options.iter().map(|status| view! {
                        <option value=status.as_str()>{status.label_pl()}</option>
                    }).collect_view()}
                </select>
            </div>

            <Show when=move || roster.get().items.is_empty()>
                <p class="mt-4 rounded-[var(--radius-control)] border border-dashed border-line-strong bg-canvas px-4 py-5 text-sm text-ink-secondary">
                    "Nie ma jeszcze żadnych zapisów na te zajęcia."
                </p>
            </Show>

            <div class="mt-4 overflow-x-auto rounded-[var(--radius-control)] border border-line">
                <table class="min-w-full text-left text-xs">
                    <thead class="bg-surface-subtle text-[11px] uppercase tracking-wide text-ink-muted">
                        <tr>
                            <th class="px-3 py-2 font-medium">"Uczestnik"</th>
                            <th class="px-3 py-2 font-medium">"E-mail"</th>
                            <th class="px-3 py-2 font-medium">"Grupa"</th>
                            <th class="px-3 py-2 font-medium">"Termin"</th>
                            <th class="px-3 py-2 font-medium">"Status"</th>
                            <th class="px-3 py-2 font-medium">"Cena"</th>
                            <th class="px-3 py-2 font-medium">"Zapisano"</th>
                        </tr>
                    </thead>
                    <tbody>
                        {move || {
                            let items = filtered_roster_items(&roster.get(), &status_filter.get());
                            if items.is_empty() {
                                return view! {
                                    <tr>
                                        <td colspan="7" class="px-3 py-5 text-center text-ink-secondary">
                                            "Brak zapisów o wybranym statusie."
                                        </td>
                                    </tr>
                                }.into_any();
                            }
                            items.into_iter().map(|item| view! {
                                <tr class="border-t border-line align-top">
                                    <td class="px-3 py-2.5 font-medium text-ink">{item.participant_name}</td>
                                    <td class="px-3 py-2.5 text-ink-secondary">{item.account_email}</td>
                                    <td class="px-3 py-2.5 text-ink-secondary">{item.group_name}</td>
                                    <td class="px-3 py-2.5 text-ink-secondary">{format_datetime_local_pl(&item.session_starts_at)}</td>
                                    <td class="px-3 py-2.5">
                                        <Badge tone=roster_status_tone(&item.status)>
                                            {roster_status_label(&item.status)}
                                        </Badge>
                                    </td>
                                    <td class="px-3 py-2.5 text-ink-secondary">
                                        {format_price_minor(item.price_minor, &item.currency)}
                                    </td>
                                    <td class="px-3 py-2.5 text-ink-secondary">{format_date_local_pl(&item.created_at)}</td>
                                </tr>
                            }).collect_view().into_any()
                        }}
                    </tbody>
                </table>
            </div>
        </Card>
    }
}

#[component]
pub fn OrganizerPage() -> impl IntoView {
    let auth = use_auth();

    let (profile, set_profile) = signal(Option::<OrganizerProfileDto>::None);
    let (activities, set_activities) = signal(Option::<Vec<OrganizerActivitySummary>>::None);
    let (categories, set_categories) = signal(Vec::<CategorySummary>::new());
    let (loading, set_loading) = signal(true);
    let (load_error, set_load_error) = signal(Option::<LoadIssue>::None);
    let (reload, set_reload) = signal(0u32);

    let (editor, set_editor) = signal(Option::<ActivityForm>::None);
    let (editor_notice, set_editor_notice) = signal(Option::<String>::None);

    let (selected, set_selected) = signal(Option::<OrganizerActivityDetail>::None);
    let (detail_loading, set_detail_loading) = signal(false);
    let (detail_error, set_detail_error) = signal(Option::<String>::None);

    let (roster, set_roster) = signal(Option::<OrganizerRosterResponse>::None);
    let (roster_for, set_roster_for) = signal(Option::<String>::None);
    let (roster_loading, set_roster_loading) = signal(false);
    let (roster_error, set_roster_error) = signal(Option::<String>::None);

    let (status_busy, set_status_busy) = signal(Option::<String>::None);
    let (flash, set_flash) = signal(Option::<(bool, String)>::None);

    #[cfg(not(target_arch = "wasm32"))]
    let _ = (
        &set_activities,
        &set_categories,
        &set_loading,
        &set_load_error,
        &reload,
    );

    let open_detail = Callback::new(move |activity_id: String| {
        set_detail_loading.set(true);
        set_detail_error.set(None);
        set_roster.set(None);
        set_roster_for.set(None);
        set_roster_error.set(None);

        #[cfg(target_arch = "wasm32")]
        {
            let url = format!("/api/v1/organizer/activities/{activity_id}");
            leptos::task::spawn_local(async move {
                match fetch_organizer_json::<OrganizerActivityDetail>(&url).await {
                    Ok(detail) => set_selected.set(Some(detail)),
                    Err(issue) => {
                        set_selected.set(None);
                        set_detail_error.set(Some(issue.message));
                    }
                }
                set_detail_loading.set(false);
            });
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (activity_id, set_detail_loading);
        }
    });

    let open_roster = Callback::new(move |activity_id: String| {
        set_roster_for.set(Some(activity_id.clone()));
        set_roster.set(None);
        set_roster_error.set(None);
        set_roster_loading.set(true);

        #[cfg(target_arch = "wasm32")]
        {
            let url = format!("/api/v1/organizer/activities/{activity_id}/bookings");
            leptos::task::spawn_local(async move {
                match fetch_organizer_json::<OrganizerRosterResponse>(&url).await {
                    Ok(loaded) => set_roster.set(Some(loaded)),
                    Err(issue) => set_roster_error.set(Some(issue.message)),
                }
                set_roster_loading.set(false);
            });
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (activity_id, set_roster_loading);
        }
    });

    let on_detail = Callback::new(move |detail: OrganizerActivityDetail| {
        let activity_id = detail.activity.id.clone();
        let roster_is_open = roster_for.get_untracked().as_deref() == Some(activity_id.as_str());
        set_selected.set(Some(detail));
        set_reload.update(|value| *value = value.wrapping_add(1));
        if roster_is_open {
            open_roster.run(activity_id);
        }
    });

    let on_profile_saved = Callback::new(move |updated: OrganizerProfileDto| {
        auth.user.update(|maybe_user| {
            if let Some(user) = maybe_user {
                user.display_name = updated.display_name.clone();
            }
        });
        set_profile.set(Some(updated));
        set_flash.set(Some((false, "Zapisano profil organizatora.".to_string())));
    });

    let start_new_activity = Callback::new(move |_: ()| {
        set_editor.set(Some(ActivityForm::new(&categories.get_untracked())));
        set_editor_notice.set(None);
        set_flash.set(None);
    });

    let start_edit_activity = Callback::new(move |activity: OrganizerActivitySummary| {
        set_editor.set(Some(ActivityForm::from_summary(&activity)));
        set_editor_notice.set(None);
        set_flash.set(None);
    });

    let start_edit_activity_from_row =
        Callback::new(move |activity: OrganizerActivitySummary| {
            set_editor_notice.set(None);
            set_flash.set(None);

            #[cfg(target_arch = "wasm32")]
            {
                let activity_id = activity.id.clone();
                leptos::task::spawn_local(async move {
                    let url = format!("/api/v1/organizer/activities/{activity_id}");
                    match fetch_organizer_json::<OrganizerActivityDetail>(&url).await {
                        Ok(detail) => {
                            set_editor.set(Some(ActivityForm::from_summary(&detail.activity)));
                        }
                        Err(issue) => set_flash.set(Some((true, issue.message))),
                    }
                });
            }

            #[cfg(not(target_arch = "wasm32"))]
            {
                set_editor.set(Some(ActivityForm::from_summary(&activity)));
            }
        });

    let on_activity_saved = Callback::new(move |detail: OrganizerActivityDetail| {
        set_editor.set(None);
        set_editor_notice.set(None);
        set_flash.set(Some((false, "Zapisano zajęcia.".to_string())));
        on_detail.run(detail);
    });

    let change_status = Callback::new(
        move |(activity, target): (OrganizerActivitySummary, ActivityStatusDto)| {
            set_status_busy.set(Some(activity.id.clone()));
            set_flash.set(None);

            #[cfg(target_arch = "wasm32")]
            {
                let activity_id = activity.id.clone();
                leptos::task::spawn_local(async move {
                    let url = format!("/api/v1/organizer/activities/{activity_id}");
                    let detail = match fetch_organizer_json::<OrganizerActivityDetail>(&url).await {
                        Ok(detail) => detail,
                        Err(issue) => {
                            set_status_busy.set(None);
                            set_flash.set(Some((true, issue.message)));
                            return;
                        }
                    };
                    let payload = match activity_request_from_summary(&detail.activity, target) {
                        Ok(payload) => payload,
                        Err(message) => {
                            set_status_busy.set(None);
                            set_flash.set(Some((true, message)));
                            return;
                        }
                    };
                    match put_json::<ActivityUpsertRequest, OrganizerActivityDetail>(&url, &payload)
                        .await
                    {
                        Ok(detail) => {
                            set_flash.set(Some((
                                false,
                                "Zaktualizowano status zajęć.".to_string(),
                            )));
                            on_detail.run(detail);
                        }
                        Err(message) => set_flash.set(Some((true, message))),
                    }
                    set_status_busy.set(None);
                });
            }

            #[cfg(not(target_arch = "wasm32"))]
            {
                let _ = (activity, target, on_detail);
                set_status_busy.set(None);
            }
        },
    );

    let retry_load = Callback::new(move |_: ()| {
        set_reload.update(|value| *value = value.wrapping_add(1));
    });

    let close_detail = Callback::new(move |_: ()| {
        set_selected.set(None);
        set_detail_error.set(None);
    });

    let close_roster = Callback::new(move |_: ()| {
        set_roster.set(None);
        set_roster_for.set(None);
        set_roster_error.set(None);
    });

    #[cfg(target_arch = "wasm32")]
    Effect::new(move |_| {
        if !auth.loaded.get() {
            return;
        }
        let allowed = auth
            .user
            .get()
            .is_some_and(|user| has_organizer_access(&user.roles));
        if !allowed {
            return;
        }
        if auth.mode.get_untracked() != AccountMode::Organizer {
            auth.set_mode(AccountMode::Organizer);
        }

        let _ = reload.get();
        set_load_error.set(None);
        if profile.get_untracked().is_none() {
            set_loading.set(true);
        }

        leptos::task::spawn_local(async move {
            let result = async {
                let profile = fetch_organizer_json::<OrganizerProfileDto>(
                    "/api/v1/organizer/profile",
                )
                .await?;
                let activity_list = fetch_organizer_json::<OrganizerActivityListResponse>(
                    "/api/v1/organizer/activities",
                )
                .await?;
                let category_list =
                    fetch_organizer_json::<Vec<CategorySummary>>("/api/v1/categories").await?;
                Ok::<_, LoadIssue>((profile, activity_list, category_list))
            }
            .await;

            match result {
                Ok((loaded_profile, loaded_activities, loaded_categories)) => {
                    set_profile.set(Some(loaded_profile));
                    set_activities.set(Some(loaded_activities.items));
                    set_categories.set(loaded_categories);
                }
                Err(issue) => set_load_error.set(Some(issue)),
            }
            set_loading.set(false);
        });
    });

    view! {
        <Title text="Panel organizatora — Kursingo"/>
        <div class="min-h-screen flex flex-col bg-canvas">
            <Navbar/>
            <main class="flex-1 py-8 sm:py-12">
                <Container>
                    <Show
                        when=move || auth.loaded.get()
                        fallback=|| view! { <SessionLoadingCard/> }
                    >
                        <Show
                            when=move || auth.user.get().is_some()
                            fallback=|| view! { <GuestPanel/> }
                        >
                            <Show
                                when=move || auth.user.get().is_some_and(|user| has_organizer_access(&user.roles))
                                fallback=move || view! { <ActivateOrganizerPanel auth=auth/> }
                            >
                                <div class="space-y-6">
                                    {move || flash.get().map(|(is_error, message)| view! {
                                        <div
                                            role=if is_error { "alert" } else { "status" }
                                            class=if is_error {
                                                "flex items-start justify-between gap-3 rounded-[var(--radius-card)] border border-danger-600/20 bg-danger-50 px-4 py-3 text-sm font-medium text-danger-600"
                                            } else {
                                                "flex items-start justify-between gap-3 rounded-[var(--radius-card)] border border-success-600/20 bg-success-50 px-4 py-3 text-sm font-medium text-success-600"
                                            }
                                        >
                                            <span class="flex items-start gap-2">
                                                {(!is_error).then(|| view! {
                                                    <IconCheckCircle class="mt-0.5 h-4 w-4 shrink-0"/>
                                                })}
                                                {message}
                                            </span>
                                            <button
                                                type="button"
                                                aria-label="Zamknij komunikat"
                                                on:click=move |_| set_flash.set(None)
                                                class="rounded p-0.5 transition-opacity hover:opacity-70 focus-ring"
                                            >
                                                <IconX class="h-4 w-4"/>
                                            </button>
                                        </div>
                                    })}

                                    {move || {
                                        if let Some(issue) = load_error.get() {
                                            return view! {
                                                <WorkspaceErrorCard issue=issue on_retry=retry_load/>
                                            }.into_any();
                                        }

                                        if loading.get() || profile.get().is_none() {
                                            return view! {
                                                <Card padding=CardPadding::Lg class="text-center">
                                                    <p class="text-sm text-ink-secondary">
                                                        "Ładowanie panelu organizatora..."
                                                    </p>
                                                </Card>
                                            }.into_any();
                                        }

                                        let Some(profile_value) = profile.get() else {
                                            return ().into_any();
                                        };
                                        let email = auth
                                            .user
                                            .get()
                                            .map(|user| user.email)
                                            .unwrap_or_default();
                                        let activity_items = activities.get().unwrap_or_default();
                                        let has_activities = !activity_items.is_empty();

                                        view! {
                                            <div class="space-y-6">
                                                <div class="flex flex-wrap items-end justify-between gap-3">
                                                    <div>
                                                        <h1 class="font-display text-3xl font-bold tracking-[-0.02em] text-ink">
                                                            "Panel organizatora"
                                                        </h1>
                                                        <p class="mt-1 text-sm text-ink-secondary">
                                                            "Zarządzaj profilem, ofertą zajęć, grupami i zapisami uczestników."
                                                        </p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        on:click=move |_| start_new_activity.run(())
                                                        class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Md, false, "")
                                                    >
                                                        "Nowe zajęcia"
                                                    </button>
                                                </div>

                                                <ProfileHeaderCard
                                                    profile=profile_value
                                                    email=email
                                                    on_saved=on_profile_saved
                                                />

                                                {move || editor.get().map(|draft| view! {
                                                    <ActivityEditor
                                                        draft=draft
                                                        categories=categories.get()
                                                        notice=editor_notice.get()
                                                        on_saved=on_activity_saved
                                                        on_cancel=Callback::new(move |_: ()| set_editor.set(None))
                                                    />
                                                })}

                                                <section class="space-y-4">
                                                    <div>
                                                        <h2 class="font-display text-xl font-bold tracking-[-0.02em] text-ink">
                                                            "Twoje zajęcia"
                                                        </h2>
                                                        <p class="mt-1 text-sm text-ink-secondary">
                                                            "Publikuj nowe zajęcia, aktualizuj opisy i zarządzaj terminami."
                                                        </p>
                                                    </div>

                                                    <Show when=move || !has_activities>
                                                        <Card padding=CardPadding::Lg class="text-center">
                                                            <p class="text-sm text-ink-secondary">
                                                                "Nie masz jeszcze żadnych zajęć. Utwórz pierwsze zajęcia, aby zacząć przyjmować zapisy."
                                                            </p>
                                                        </Card>
                                                    </Show>

                                                    <div class="space-y-3">
                                                        {activity_items.into_iter().map(|activity| view! {
                                                             <ActivityRow
                                                                 activity=activity
                                                                 status_busy=status_busy
                                                                 on_edit=start_edit_activity_from_row
                                                                on_status=change_status
                                                                on_roster=open_roster
                                                                on_select=open_detail
                                                            />
                                                        }).collect_view()}
                                                    </div>
                                                </section>

                                                {move || {
                                                    if detail_loading.get() {
                                                        return view! {
                                                            <Card padding=CardPadding::Lg class="text-center">
                                                                <p class="text-sm text-ink-secondary">"Ładowanie szczegółów zajęć..."</p>
                                                            </Card>
                                                        }.into_any();
                                                    }
                                                    if let Some(message) = detail_error.get() {
                                                        return view! {
                                                            <Card padding=CardPadding::Md class="border-danger-600/20 bg-danger-50/60">
                                                                <p class="text-sm font-medium text-danger-600">{message}</p>
                                                            </Card>
                                                        }.into_any();
                                                    }
                                                    match selected.get() {
                                                        Some(detail) => view! {
                                                            <ActivityDetailPanel
                                                                detail=detail
                                                                status_busy=status_busy
                                                                on_edit=start_edit_activity
                                                                on_status=change_status
                                                                on_roster=open_roster
                                                                on_detail=on_detail
                                                                on_close=close_detail
                                                            />
                                                        }.into_any(),
                                                        None => ().into_any(),
                                                    }
                                                }}

                                                {move || {
                                                    if roster_loading.get() {
                                                        return view! {
                                                            <Card padding=CardPadding::Lg class="text-center">
                                                                <p class="text-sm text-ink-secondary">"Ładowanie zapisów..."</p>
                                                            </Card>
                                                        }.into_any();
                                                    }
                                                    if let Some(message) = roster_error.get() {
                                                        return view! {
                                                            <Card padding=CardPadding::Md class="border-danger-600/20 bg-danger-50/60">
                                                                <div class="flex items-start justify-between gap-3">
                                                                    <p class="text-sm font-medium text-danger-600">{message}</p>
                                                                    <button
                                                                        type="button"
                                                                        on:click=move |_| close_roster.run(())
                                                                        class="rounded p-1 text-ink-muted hover:text-ink focus-ring"
                                                                    >
                                                                        <IconX class="h-4 w-4"/>
                                                                    </button>
                                                                </div>
                                                            </Card>
                                                        }.into_any();
                                                    }
                                                    match roster.get() {
                                                        Some(loaded_roster) => view! {
                                                            <RosterPanel roster=loaded_roster on_close=close_roster/>
                                                        }.into_any(),
                                                        None => ().into_any(),
                                                    }
                                                }}
                                            </div>
                                        }.into_any()
                                    }}
                                </div>
                            </Show>
                        </Show>
                    </Show>
                </Container>
            </main>
            <Footer/>
        </div>
    }
}
