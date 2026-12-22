//! Account dashboard page (`/konto`): profile, participants, and bookings.

use kurs_shared::auth::{AccountMode, AccountRole};
#[cfg(target_arch = "wasm32")]
use kurs_shared::auth::AuthUserResponse;
use kurs_shared::booking::{BookingStatus, BookingSummary};
use kurs_shared::marketplace::format_price_minor;
use kurs_shared::participants::{
    MAX_PARTICIPANT_NAME_LEN, MAX_PARTICIPANT_NOTES_LEN, MIN_BIRTH_YEAR, ParticipantDto,
};
use leptos::prelude::*;
use leptos_meta::Title;
use leptos_router::hooks::use_navigate;

use crate::auth::{AuthState, switch_account_mode, use_auth, user_has_organizer_access};
use crate::components::footer::Footer;
use crate::components::navbar::Navbar;
use crate::data::format::{
    format_date_local_pl, format_datetime_local_pl, participant_display_name,
};
use crate::design_system::{
    Badge, BadgeTone, ButtonSize, ButtonVariant, Card, CardPadding, Container, IconCalendar,
    IconShieldCheck, IconSparkles, IconSwitchHorizontal, IconUsers, LinkButton,
    button::compose_button_classes,
};

#[cfg(target_arch = "wasm32")]
use kurs_shared::booking::BookingListResponse;
#[cfg(target_arch = "wasm32")]
use kurs_shared::participants::ParticipantListResponse;
#[cfg(target_arch = "wasm32")]
use crate::data::api::{delete, delete_json, get_json, post_json, put_json};

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen(inline_js = r#"
export async function uploadAvatarFromEvent(event) {
    const target = event && event.target;
    const files = target && target.files && target.files.length ? target.files : null;
    if (!files) return '';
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
    const response = await fetch('/api/v1/account/avatar', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file
    });
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch (_) {}
    if (!response.ok) {
        throw new Error((data && data.message) || 'Nie udało się zapisać zdjęcia. Spróbuj ponownie.');
    }
    return text;
}
"#)]
extern "C" {
    #[wasm_bindgen(js_name = uploadAvatarFromEvent)]
    fn js_upload_avatar_from_event(event: &wasm_bindgen::JsValue) -> js_sys::Promise;
}

#[cfg(target_arch = "wasm32")]
async fn upload_avatar_from_js_event(
    event: wasm_bindgen::JsValue,
) -> Result<AuthUserResponse, String> {
    let promise = js_upload_avatar_from_event(&event);
    match wasm_bindgen_futures::JsFuture::from(promise).await {
        Ok(value) => {
            let text = value.as_string().unwrap_or_default();
            if text.is_empty() {
                return Err("Nie wybrano pliku graficznego.".to_string());
            }
            serde_json::from_str::<AuthUserResponse>(&text)
                .map_err(|_| "Otrzymano nieprawidłową odpowiedź serwera.".to_string())
        }
        Err(err) => {
            let message = js_sys::Reflect::get(&err, &wasm_bindgen::JsValue::from_str("message"))
                .ok()
                .and_then(|value| value.as_string())
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| "Nie udało się zapisać zdjęcia. Spróbuj ponownie.".to_string());
            Err(message)
        }
    }
}

fn role_label_pl(role: AccountRole) -> &'static str {
    match role {
        AccountRole::Customer => "Klient",
        AccountRole::Organizer => "Organizator",
        AccountRole::Admin => "Administrator",
    }
}

fn initial_of(name: &str) -> String {
    name.chars()
        .next()
        .map(|first| first.to_uppercase().to_string())
        .unwrap_or_else(|| "?".to_string())
}

/// Current calendar year; `std` clocks are unsupported on wasm32, so the browser
/// clock is used after hydration and the system clock during SSR.
#[cfg(target_arch = "wasm32")]
fn current_year() -> i16 {
    js_sys::Date::new_0().get_full_year() as i16
}

#[cfg(not(target_arch = "wasm32"))]
fn current_year() -> i16 {
    let seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs() as i64)
        .unwrap_or(0);
    civil_year_from_unix_days(seconds.div_euclid(86_400))
}

/// Converts days since `1970-01-01` into a calendar year (Howard Hinnant's algorithm).
#[cfg(not(target_arch = "wasm32"))]
fn civil_year_from_unix_days(days: i64) -> i16 {
    let shifted = days + 719_468;
    let era = shifted.div_euclid(146_097);
    let day_of_era = shifted - era * 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_index = (5 * day_of_year + 2) / 153;
    let month = if month_index < 10 {
        month_index + 3
    } else {
        month_index - 9
    };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    year as i16
}

fn age_label_pl(birth_year: i16, current_year: i16) -> Option<String> {
    let age = current_year - birth_year;
    if age < 0 {
        return None;
    }
    Some(match age {
        1 => "1 rok".to_string(),
        2..=4 => format!("{age} lata"),
        _ => format!("{age} lat"),
    })
}

fn birth_info_label_pl(birth_year: Option<i16>, current_year: i16) -> String {
    match birth_year {
        Some(year) => match age_label_pl(year, current_year) {
            Some(age) => format!("Rok urodzenia: {year} · {age}"),
            None => format!("Rok urodzenia: {year}"),
        },
        None => "Brak roku urodzenia".to_string(),
    }
}

#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
fn booking_rank(booking: &BookingSummary) -> u8 {
    match booking.status {
        BookingStatus::Confirmed if booking.cancellable => 0,
        BookingStatus::Confirmed => 1,
        BookingStatus::Attended => 2,
        BookingStatus::NoShow => 3,
        BookingStatus::Cancelled => 4,
    }
}

/// Upcoming confirmed reservations first, then past and cancelled ones (newest first).
#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
fn sort_bookings(items: &mut [BookingSummary]) {
    items.sort_by(|left, right| {
        let left_rank = booking_rank(left);
        let right_rank = booking_rank(right);
        left_rank.cmp(&right_rank).then_with(|| {
            if left_rank == 0 {
                left.session_starts_at.cmp(&right.session_starts_at)
            } else {
                right.session_starts_at.cmp(&left.session_starts_at)
            }
        })
    });
}

fn status_badge(status: BookingStatus) -> AnyView {
    match status {
        BookingStatus::Confirmed => {
            view! { <Badge tone=BadgeTone::Success>{status.label_pl()}</Badge> }.into_any()
        }
        BookingStatus::Cancelled => view! {
            <Badge tone=BadgeTone::Neutral class="text-danger-600">{status.label_pl()}</Badge>
        }
        .into_any(),
        BookingStatus::Attended => view! {
            <Badge tone=BadgeTone::Outline class="border-success-600/30 text-success-600">
                {status.label_pl()}
            </Badge>
        }
        .into_any(),
        BookingStatus::NoShow => {
            view! { <Badge tone=BadgeTone::Warning>{status.label_pl()}</Badge> }.into_any()
        }
    }
}

fn danger_button_classes() -> &'static str {
    "inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] bg-danger-600 dark:bg-[#dc2626] px-3.5 text-sm font-medium text-white shadow-xs transition-all duration-150 hover:bg-danger-600/90 dark:hover:bg-[#ef4444] focus-ring disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
}

fn outline_danger_button_classes() -> &'static str {
    "inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] border border-danger-600/30 bg-surface px-3.5 text-sm font-medium text-danger-600 transition-all duration-150 hover:bg-danger-50 focus-ring disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
}

#[component]
fn GuestPanel() -> impl IntoView {
    view! {
        <Card padding=CardPadding::Lg class="mx-auto max-w-xl text-center">
            <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                <IconUsers class="h-6 w-6"/>
            </div>
            <h1 class="mt-4 font-display text-2xl font-bold tracking-[-0.02em] text-ink">
                "Twoje konto"
            </h1>
            <p class="mt-2 text-sm leading-relaxed text-ink-secondary">
                "Zaloguj się, aby zobaczyć swoje rezerwacje, profile uczestników i dane konta."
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
fn AvatarEditor(auth: AuthState) -> impl IntoView {
    let (busy, set_busy) = signal(false);
    let (error_msg, set_error_msg) = signal(Option::<String>::None);
    let (success_msg, set_success_msg) = signal(Option::<String>::None);

    let has_avatar = move || {
        auth.user
            .get()
            .and_then(|user| user.avatar_url)
            .is_some()
    };

    let on_file_change = move |#[allow(unused_variables)] event: leptos::ev::Event| {
        if busy.get_untracked() {
            return;
        }
        set_error_msg.set(None);
        set_success_msg.set(None);
        #[cfg(target_arch = "wasm32")]
        {
            use wasm_bindgen::JsCast;
            let js_event: wasm_bindgen::JsValue = event.unchecked_into();
            set_busy.set(true);
            leptos::task::spawn_local(async move {
                match upload_avatar_from_js_event(js_event).await {
                    Ok(updated) => {
                        auth.user.set(Some(updated));
                        set_success_msg
                            .set(Some("Zdjęcie profilowe zostało zapisane.".to_string()));
                    }
                    Err(message) => set_error_msg.set(Some(message)),
                }
                set_busy.set(false);
            });
        }
    };

    let on_remove = move |_| {
        if busy.get_untracked() {
            return;
        }
        set_error_msg.set(None);
        set_success_msg.set(None);
        set_busy.set(true);
        #[cfg(target_arch = "wasm32")]
        {
            leptos::task::spawn_local(async move {
                match delete_json::<AuthUserResponse>("/api/v1/account/avatar").await {
                    Ok(updated) => {
                        auth.user.set(Some(updated));
                        set_success_msg
                            .set(Some("Zdjęcie profilowe zostało usunięte.".to_string()));
                    }
                    Err(message) => set_error_msg.set(Some(message)),
                }
                set_busy.set(false);
            });
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            set_busy.set(false);
        }
    };

    view! {
        <div class="flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex items-center gap-4">
                {move || match auth.user.get().and_then(|user| user.avatar_url) {
                    Some(src) => view! {
                        <img
                            src=src
                            alt="Zdjęcie profilowe"
                            class="h-20 w-20 shrink-0 rounded-full object-cover"
                        />
                    }
                        .into_any(),
                    None => view! {
                        <div class="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-brand-100 font-display text-2xl font-bold text-brand-700">
                            {move || {
                                auth.user
                                    .get()
                                    .map(|user| initial_of(&user.display_name))
                                    .unwrap_or_default()
                            }}
                        </div>
                    }
                        .into_any(),
                }}
                <div class="min-w-0">
                    <p class="text-sm font-semibold text-ink">"Zdjęcie profilowe"</p>
                    <p class="mt-1 text-xs leading-relaxed text-ink-secondary">
                        "JPG, PNG, WebP lub GIF, maks. 5 MB."
                    </p>
                    {move || error_msg.get().map(|message| view! {
                        <p role="alert" class="mt-1.5 text-xs font-medium text-danger-600">
                            {message}
                        </p>
                    })}
                    {move || success_msg.get().map(|message| view! {
                        <p role="status" class="mt-1.5 text-xs font-medium text-success-600">
                            {message}
                        </p>
                    })}
                </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
                <label
                    for="account-avatar-file"
                    class=move || {
                        compose_button_classes(
                            ButtonVariant::Secondary,
                            ButtonSize::Sm,
                            false,
                            if busy.get() { "pointer-events-none opacity-50" } else { "cursor-pointer" },
                        )
                    }
                >
                    {move || if busy.get() {
                        "Przesyłanie..."
                    } else if has_avatar() {
                        "Zmień zdjęcie"
                    } else {
                        "Dodaj zdjęcie"
                    }}
                </label>
                <input
                    id="account-avatar-file"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    class="sr-only"
                    disabled=move || busy.get()
                    on:change=on_file_change
                />
                <Show when=has_avatar>
                    <button
                        type="button"
                        disabled=move || busy.get()
                        on:click=on_remove
                        class="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] px-3.5 text-sm font-medium text-ink-secondary transition-colors hover:bg-danger-50 hover:text-danger-600 focus-ring disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
                    >
                        "Usuń zdjęcie"
                    </button>
                </Show>
            </div>
        </div>
    }
}

#[component]
fn CreateOrganizerAction(
    auth: AuthState,
    #[prop(optional)] variant: Option<ButtonVariant>,
    #[prop(optional)] size: Option<ButtonSize>,
    #[prop(optional, into)] class: String,
    #[prop(optional, into)] label: String,
) -> impl IntoView {
    let navigate = StoredValue::new(use_navigate());
    let (error_msg, set_error_msg) = signal(Option::<String>::None);
    let variant = variant.unwrap_or(ButtonVariant::Primary);
    let size = size.unwrap_or(ButtonSize::Md);
    let idle_label = if label.is_empty() {
        "Utwórz konto organizatora".to_string()
    } else {
        label
    };

    let on_create = move |_| {
        set_error_msg.set(None);
        switch_account_mode(auth, AccountMode::Organizer, move |result| match result {
            Ok(()) => navigate.with_value(|nav| nav("/organizer", Default::default())),
            Err(message) => set_error_msg.set(Some(message)),
        });
    };

    view! {
        <div class="inline-flex flex-col items-start gap-1.5">
            <button
                type="button"
                disabled=move || auth.switching_mode.get()
                on:click=on_create
                class=compose_button_classes(variant, size, false, &class)
            >
                {move || {
                    if auth.switching_mode.get() {
                        "Tworzenie konta organizatora...".to_string()
                    } else {
                        idle_label.clone()
                    }
                }}
            </button>
            {move || error_msg.get().map(|message| view! {
                <p role="alert" class="text-xs font-medium text-danger-600">{message}</p>
            })}
        </div>
    }
}

#[component]
fn ProfileHeader(auth: AuthState) -> impl IntoView {
    let navigate = StoredValue::new(use_navigate());
    let (logging_out, set_logging_out) = signal(false);
    let is_organizer = move || {
        auth.user
            .get()
            .is_some_and(|user| user_has_organizer_access(&user))
    };

    let on_logout = move |_| {
        #[cfg(target_arch = "wasm32")]
        {
            set_logging_out.set(true);
            leptos::task::spawn_local(async move {
                let _ = gloo_net::http::Request::post("/api/v1/auth/logout")
                    .send()
                    .await;
                auth.clear_session();
                set_logging_out.set(false);
                navigate.with_value(|nav| nav("/", Default::default()));
            });
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (navigate, set_logging_out);
            auth.clear_session();
        }
    };

    view! {
        <Card padding=CardPadding::Lg>
            <div class="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                <div class="flex min-w-0 items-start gap-4">
                    <div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-100 font-display text-xl font-bold text-brand-700">
                        {move || auth.user.get().map(|user| initial_of(&user.display_name)).unwrap_or_default()}
                    </div>
                    <div class="min-w-0">
                        <div class="flex flex-wrap items-center gap-2">
                            <h1 class="font-display text-xl font-bold tracking-[-0.02em] text-ink sm:text-2xl">
                                {move || auth.user.get().map(|user| user.display_name).unwrap_or_default()}
                            </h1>
                            <Badge tone=BadgeTone::Success>"Aktywna sesja"</Badge>
                        </div>
                        <p class="mt-1 truncate text-sm text-ink-secondary">
                            {move || auth.user.get().map(|user| user.email).unwrap_or_default()}
                        </p>
                        <div class="mt-3 flex flex-wrap items-center gap-1.5">
                            {move || {
                                auth.user
                                    .get()
                                    .map(|user| {
                                        user.roles
                                            .into_iter()
                                            .map(|role| {
                                                view! { <Badge tone=BadgeTone::Brand>{role_label_pl(role)}</Badge> }
                                            })
                                            .collect_view()
                                            .into_any()
                                    })
                                    .unwrap_or_else(|| ().into_any())
                            }}
                        </div>
                    </div>
                </div>

                <div class="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                    <Show when=move || !is_organizer()>
                        <CreateOrganizerAction
                            auth=auth
                            variant=ButtonVariant::Soft
                            size=ButtonSize::Sm
                            class="w-full sm:w-auto"
                            label="Załóż konto organizatora"
                        />
                    </Show>
                    <button
                        type="button"
                        disabled=move || logging_out.get()
                        on:click=on_logout
                        class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "w-full shrink-0 sm:w-auto")
                    >
                        {move || if logging_out.get() { "Wylogowywanie..." } else { "Wyloguj się" }}
                    </button>
                </div>
            </div>
        </Card>
    }
}

#[component]
fn OrganizerCta(auth: AuthState) -> impl IntoView {
    let navigate = StoredValue::new(use_navigate());
    let (error_msg, set_error_msg) = signal(Option::<String>::None);

    let on_switch = move |_| {
        set_error_msg.set(None);
        let target = if auth.is_organizer_mode() {
            AccountMode::Customer
        } else {
            AccountMode::Organizer
        };
        switch_account_mode(auth, target, move |result| match result {
            Ok(()) => {
                if target == AccountMode::Organizer {
                    navigate.with_value(|nav| nav("/organizer", Default::default()));
                }
            }
            Err(message) => set_error_msg.set(Some(message)),
        });
    };

    view! {
        <Card
            padding=CardPadding::None
            class="overflow-hidden border-brand-200 bg-gradient-to-br from-brand-50 via-surface to-surface"
        >
            <div class="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                <div class="flex items-start gap-3">
                    <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white">
                        <IconSwitchHorizontal class="h-5 w-5"/>
                    </div>
                    <div>
                        <div class="flex flex-wrap items-center gap-2">
                            <p class="font-display text-base font-semibold text-ink">
                                {move || if auth.is_organizer_mode() {
                                    "Aktywny tryb: Organizator"
                                } else {
                                    "Aktywny tryb: Klient"
                                }}
                            </p>
                            <Badge tone=BadgeTone::Brand>
                                {move || if auth.is_organizer_mode() { "Organizator" } else { "Klient" }}
                            </Badge>
                        </div>
                        <p class="mt-1 text-sm leading-relaxed text-ink-secondary">
                            {move || if auth.is_organizer_mode() {
                                "Możesz zarządzać swoimi zajęciami w panelu organizatora albo wrócić do trybu klienta."
                            } else {
                                "Przełącz się na tryb organizatora, aby zarządzać ofertą, terminami i zapisami."
                            }}
                        </p>
                        {move || error_msg.get().map(|message| view! {
                            <p role="alert" class="mt-2 text-xs font-medium text-danger-600">{message}</p>
                        })}
                    </div>
                </div>
                <div class="flex flex-wrap items-center gap-2 shrink-0">
                    <Show when=move || auth.is_organizer_mode()>
                        <LinkButton href="/organizer" variant=ButtonVariant::Primary size=ButtonSize::Md>
                            "Panel organizatora"
                        </LinkButton>
                    </Show>
                    <button
                        type="button"
                        disabled=move || auth.switching_mode.get()
                        on:click=on_switch
                        class=move || {
                            let variant = if auth.is_organizer_mode() {
                                ButtonVariant::Secondary
                            } else {
                                ButtonVariant::Primary
                            };
                            compose_button_classes(variant, ButtonSize::Md, false, "shrink-0")
                        }
                    >
                        <IconSwitchHorizontal class="h-4 w-4"/>
                        {move || {
                            if auth.switching_mode.get() {
                                "Przełączanie..."
                            } else if auth.is_organizer_mode() {
                                "Przełącz na klienta"
                            } else {
                                "Przełącz na organizatora"
                            }
                        }}
                    </button>
                </div>
            </div>
        </Card>
    }
}

#[component]
fn AnchorNav() -> impl IntoView {
    let links = [
        ("rezerwacje", "Rezerwacje"),
        ("uczestnicy", "Uczestnicy"),
        ("profil", "Profil"),
    ];

    view! {
        <nav
            aria-label="Sekcje konta"
            class="sticky top-16 z-20 overflow-x-auto rounded-[var(--radius-control)] border border-line bg-surface/90 px-1.5 py-1.5 shadow-xs backdrop-blur-md"
        >
            <div class="flex min-w-max items-center gap-1">
                {links
                    .into_iter()
                    .map(|(id, label)| {
                        view! {
                            <a
                                href=format!("#{id}")
                                class="rounded-[0.45rem] px-3.5 py-2 text-sm font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink focus-ring"
                            >
                                {label}
                            </a>
                        }
                    })
                    .collect_view()}
            </div>
        </nav>
    }
}

#[component]
fn SectionTitle(
    #[prop(into)] title: String,
    #[prop(into)] subtitle: String,
) -> impl IntoView {
    view! {
        <div class="mb-4">
            <h2 class="font-display text-xl font-semibold tracking-[-0.02em] text-ink sm:text-2xl">
                {title}
            </h2>
            <p class="mt-1 text-sm leading-relaxed text-ink-secondary">{subtitle}</p>
        </div>
    }
}

#[component]
fn AlertMessage(#[prop(into)] message: String) -> impl IntoView {
    view! {
        <div
            role="alert"
            class="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
        >
            {message}
        </div>
    }
}

#[component]
fn BookingsSection() -> impl IntoView {
    let (items, _set_items) = signal(None::<Vec<BookingSummary>>);
    let (load_error, set_load_error) = signal(None::<String>);
    let (action_error, set_action_error) = signal(None::<String>);
    let (_reload, set_reload) = signal(0u32);
    let (pending_cancel, set_pending_cancel) = signal(None::<BookingSummary>);
    let (cancelling, set_cancelling) = signal(false);

    #[cfg(target_arch = "wasm32")]
    Effect::new(move |_| {
        let _ = _reload.get();
        set_load_error.set(None);
        _set_items.set(None);
        leptos::task::spawn_local(async move {
            match get_json::<BookingListResponse>("/api/v1/bookings").await {
                Ok(payload) => {
                    let mut list = payload.items;
                    sort_bookings(&mut list);
                    _set_items.set(Some(list));
                }
                Err(message) => set_load_error.set(Some(message)),
            }
        });
    });

    view! {
        <section id="rezerwacje" class="scroll-mt-28">
            <SectionTitle
                title="Rezerwacje"
                subtitle="Twoje zapisy na zajęcia — nadchodzące terminy i historia."
            />

            {move || action_error.get().map(|message| view! {
                <div class="mb-3">
                    <AlertMessage message=message/>
                </div>
            })}

            {move || {
                if let Some(message) = load_error.get() {
                    return view! {
                        <Card padding=CardPadding::Lg class="text-center">
                            <p class="text-sm font-medium text-ink">"Nie udało się wczytać rezerwacji."</p>
                            <p class="mt-1 text-xs text-ink-secondary">{message}</p>
                            <button
                                type="button"
                                on:click=move |_| {
                                    set_load_error.set(None);
                                    set_reload.update(|value| *value += 1);
                                }
                                class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "mt-4")
                            >
                                "Spróbuj ponownie"
                            </button>
                        </Card>
                    }
                        .into_any();
                }

                match items.get() {
                    None => view! {
                        <Card padding=CardPadding::Lg>
                            <div class="space-y-3">
                                <div class="h-4 w-1/3 animate-pulse rounded bg-surface-subtle"></div>
                                <div class="h-4 w-2/3 animate-pulse rounded bg-surface-subtle"></div>
                                <div class="h-4 w-1/2 animate-pulse rounded bg-surface-subtle"></div>
                            </div>
                            <p class="mt-4 text-sm text-ink-secondary">"Ładowanie rezerwacji..."</p>
                        </Card>
                    }
                        .into_any(),
                    Some(list) if list.is_empty() => view! {
                        <Card padding=CardPadding::Lg class="text-center">
                            <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                                <IconCalendar class="h-6 w-6"/>
                            </div>
                            <p class="mt-4 font-display text-lg font-semibold text-ink">
                                "Nie masz jeszcze żadnych rezerwacji"
                            </p>
                            <p class="mt-1 text-sm text-ink-secondary">
                                "Znajdź zajęcia dla siebie lub swojego dziecka i zarezerwuj miejsce."
                            </p>
                            <LinkButton
                                href="/szukaj"
                                variant=ButtonVariant::Primary
                                size=ButtonSize::Md
                                class="mt-5"
                            >
                                "Przeglądaj zajęcia"
                            </LinkButton>
                        </Card>
                    }
                        .into_any(),
                    Some(list) => view! {
                        <div class="space-y-3">
                            <For
                                each=move || list.clone()
                                key=|booking| booking.id.clone()
                                children=move |booking| {
                                    let title = booking.activity_title.clone();
                                    let href = format!("/zajecia/{}", booking.activity_slug);
                                    let organizer = booking.organizer_name.clone();
                                    let group = booking.group_name.clone();
                                    let participant = booking.participant_name.clone();
                                    let session_label = format_datetime_local_pl(&booking.session_starts_at);
                                    let created_label = format_date_local_pl(&booking.created_at);
                                    let price = format_price_minor(booking.price_minor, &booking.currency);
                                    let status = booking.status;
                                    let cancellable = booking.cancellable;
                                    let cover = booking.cover_image_url.clone();
                                    let general_chat_href = booking
                                        .chat_thread_id
                                        .clone()
                                        .map(|thread_id| format!("/wiadomosci?watek={thread_id}"));
                                    let group_chat_href = booking
                                        .group_chat_thread_id
                                        .clone()
                                        .map(|thread_id| format!("/wiadomosci?watek={thread_id}"));
                                    let cancel_target = booking.clone();

                                    view! {
                                        <Card padding=CardPadding::Sm>
                                            <div class="flex gap-4">
                                                <div class="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-brand-100 via-surface-subtle to-brand-50">
                                                    {match cover {
                                                        Some(src) => view! {
                                                            <img
                                                                src=src
                                                                alt=title.clone()
                                                                loading="lazy"
                                                                class="h-full w-full object-cover"
                                                            />
                                                        }
                                                            .into_any(),
                                                        None => view! {
                                                            <div class="flex h-full w-full items-center justify-center text-brand-500">
                                                                <IconSparkles class="h-6 w-6"/>
                                                            </div>
                                                        }
                                                            .into_any(),
                                                    }}
                                                </div>

                                                <div class="min-w-0 flex-1">
                                                    <div class="flex flex-wrap items-start justify-between gap-2">
                                                        <div class="min-w-0">
                                                            <a
                                                                href=href
                                                                class="line-clamp-1 font-display text-base font-semibold text-ink transition-colors hover:text-brand-600"
                                                            >
                                                                {title}
                                                            </a>
                                                            <p class="mt-0.5 truncate text-xs text-ink-secondary">
                                                                {format!("{organizer} · {group}")}
                                                            </p>
                                                        </div>
                                                        {status_badge(status)}
                                                    </div>

                                                    <div class="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-secondary">
                                                        <span class="inline-flex items-center gap-1.5">
                                                            <IconUsers class="h-3.5 w-3.5 text-ink-muted"/>
                                                            <span class="truncate">
                                                                {format!("Uczestnik: {participant}")}
                                                            </span>
                                                        </span>
                                                        <span class="inline-flex items-center gap-1.5">
                                                            <IconCalendar class="h-3.5 w-3.5 text-ink-muted"/>
                                                            <span class="truncate">{session_label}</span>
                                                        </span>
                                                    </div>

                                                    <div class="mt-3 flex flex-wrap items-end justify-between gap-3 border-t border-line pt-3">
                                                        <div>
                                                            <p class="font-display text-base font-bold leading-none tabular-nums text-ink">
                                                                {price}
                                                            </p>
                                                            <p class="mt-1 text-[11px] text-ink-muted">
                                                                {format!("Zarezerwowano: {created_label}")}
                                                            </p>
                                                        </div>

                                                        <div class="flex flex-wrap items-center gap-3">
                                                            {group_chat_href.map(|href| view! {
                                                                <a
                                                                    href=href
                                                                    class="text-xs font-medium text-brand-600 hover:text-brand-700"
                                                                >
                                                                    "Czat grupy"
                                                                </a>
                                                            })}
                                                            {general_chat_href.map(|href| view! {
                                                                <a
                                                                    href=href
                                                                    class="text-xs font-medium text-ink-secondary hover:text-brand-600"
                                                                >
                                                                    "Czat ogólny"
                                                                </a>
                                                            })}
                                                            {cancellable.then(|| {
                                                                let target = cancel_target.clone();
                                                                view! {
                                                                    <button
                                                                        type="button"
                                                                        disabled=move || cancelling.get()
                                                                        on:click=move |_| {
                                                                            set_action_error.set(None);
                                                                            set_pending_cancel.set(Some(target.clone()));
                                                                        }
                                                                        class=outline_danger_button_classes()
                                                                    >
                                                                        "Anuluj rezerwację"
                                                                    </button>
                                                                }
                                                            })}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        </Card>
                                    }
                                }
                            />
                        </div>
                    }
                        .into_any(),
                }
            }}

            {move || {
                pending_cancel
                    .get()
                    .map(|booking| {
                        let title = booking.activity_title.clone();
                        let id = booking.id.clone();
                        view! {
                            <div
                                class="fixed inset-0 z-50 flex items-center justify-center px-4"
                                role="dialog"
                                aria-modal="true"
                                aria-labelledby="cancel-booking-title"
                            >
                                <div
                                    class="fixed inset-0 bg-[#0b0a14]/45 dark:bg-black/70 backdrop-blur-sm"
                                    on:click=move |_| set_pending_cancel.set(None)
                                ></div>
                                <div class="relative w-full max-w-sm rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-card-hover">
                                    <h2
                                        id="cancel-booking-title"
                                        class="font-display text-lg font-semibold text-ink"
                                    >
                                        "Anulować rezerwację?"
                                    </h2>
                                    <p class="mt-2 text-sm leading-relaxed text-ink-secondary">
                                        {format!("Rezerwacja na „{title}” zostanie anulowana. Miejsce wróci do puli wolnych miejsc.")}
                                    </p>
                                    <div class="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
                                        <button
                                            type="button"
                                            disabled=move || cancelling.get()
                                            on:click=move |_| {
                                                set_pending_cancel.set(None);
                                                set_action_error.set(None);
                                                set_cancelling.set(true);
                                                let booking_id = id.clone();
                                                #[cfg(target_arch = "wasm32")]
                                                {
                                                    leptos::task::spawn_local(async move {
                                                        let url = format!("/api/v1/bookings/{booking_id}/cancel");
                                                        match post_json::<(), BookingSummary>(&url, &()).await {
                                                            Ok(_) => set_reload.update(|value| *value += 1),
                                                            Err(message) => set_action_error.set(Some(message)),
                                                        }
                                                        set_cancelling.set(false);
                                                    });
                                                }
                                                #[cfg(not(target_arch = "wasm32"))]
                                                {
                                                    let _ = booking_id;
                                                    set_cancelling.set(false);
                                                }
                                            }
                                            class=danger_button_classes()
                                        >
                                            {move || if cancelling.get() { "Anulowanie..." } else { "Tak, anuluj" }}
                                        </button>
                                        <button
                                            type="button"
                                            on:click=move |_| set_pending_cancel.set(None)
                                            class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "flex-1 sm:flex-none")
                                        >
                                            "Zostaw rezerwację"
                                        </button>
                                    </div>
                                </div>
                            </div>
                        }
                            .into_any()
                    })
                    .unwrap_or_else(|| ().into_any())
            }}
        </section>
    }
}

#[component]
fn ParticipantsSection() -> impl IntoView {
    let (items, _set_items) = signal(None::<Vec<ParticipantDto>>);
    let (load_error, set_load_error) = signal(None::<String>);
    let (action_error, set_action_error) = signal(None::<String>);
    let (_reload, set_reload) = signal(0u32);

    let (form_open, set_form_open) = signal(false);
    let (editing_id, set_editing_id) = signal(None::<String>);
    let (first_name, set_first_name) = signal(String::new());
    let (last_name, set_last_name) = signal(String::new());
    let (birth_year, set_birth_year) = signal(String::new());
    let (notes, set_notes) = signal(String::new());
    let (form_error, set_form_error) = signal(None::<String>);
    let (saving, set_saving) = signal(false);
    let (pending_delete, set_pending_delete) = signal(None::<ParticipantDto>);
    let (deleting, set_deleting) = signal(false);

    let year_now = current_year();

    #[cfg(target_arch = "wasm32")]
    Effect::new(move |_| {
        let _ = _reload.get();
        set_load_error.set(None);
        _set_items.set(None);
        leptos::task::spawn_local(async move {
            match get_json::<ParticipantListResponse>("/api/v1/participants").await {
                Ok(payload) => _set_items.set(Some(payload.items)),
                Err(message) => set_load_error.set(Some(message)),
            }
        });
    });

    let open_add = move |_| {
        set_editing_id.set(None);
        set_first_name.set(String::new());
        set_last_name.set(String::new());
        set_birth_year.set(String::new());
        set_notes.set(String::new());
        set_form_error.set(None);
        set_form_open.set(true);
    };

    let close_form = move |_| {
        set_form_open.set(false);
        set_editing_id.set(None);
        set_form_error.set(None);
    };

    let on_submit = move |event: leptos::ev::SubmitEvent| {
        event.prevent_default();
        set_form_error.set(None);

        let raw_year = birth_year.get_untracked().trim().to_string();
        let parsed_year = if raw_year.is_empty() {
            None
        } else {
            match raw_year.parse::<i16>() {
                Ok(year) => Some(year),
                Err(_) => {
                    set_form_error
                        .set(Some("Podaj poprawny rok urodzenia, np. 2015.".to_string()));
                    return;
                }
            }
        };

        let input = kurs_shared::participants::ParticipantInput {
            first_name: first_name.get_untracked(),
            last_name: Some(last_name.get_untracked()),
            birth_year: parsed_year,
            notes: Some(notes.get_untracked()),
        };

        let normalized = match input.clone().normalize(year_now) {
            Ok(value) => value,
            Err(message) => {
                set_form_error.set(Some(message.to_string()));
                return;
            }
        };

        let payload = kurs_shared::participants::ParticipantInput {
            first_name: normalized.first_name,
            last_name: normalized.last_name,
            birth_year: normalized.birth_year,
            notes: normalized.notes,
        };
        let edit_id = editing_id.get_untracked();

        set_saving.set(true);

        #[cfg(target_arch = "wasm32")]
        {
            leptos::task::spawn_local(async move {
                let result = match edit_id {
                    Some(id) => {
                        put_json::<kurs_shared::participants::ParticipantInput, ParticipantDto>(
                            &format!("/api/v1/participants/{id}"),
                            &payload,
                        )
                        .await
                        .map(|_| ())
                    }
                    None => {
                        post_json::<kurs_shared::participants::ParticipantInput, ParticipantDto>(
                            "/api/v1/participants",
                            &payload,
                        )
                        .await
                        .map(|_| ())
                    }
                };

                match result {
                    Ok(()) => {
                        set_form_open.set(false);
                        set_editing_id.set(None);
                        set_form_error.set(None);
                        set_reload.update(|value| *value += 1);
                    }
                    Err(message) => set_form_error.set(Some(message)),
                }
                set_saving.set(false);
            });
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (edit_id, payload);
            set_saving.set(false);
        }
    };

    view! {
        <section id="uczestnicy" class="scroll-mt-28">
            <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
                <SectionTitle
                    title="Uczestnicy"
                    subtitle="Profile osób, dla których rezerwujesz zajęcia — siebie i dzieci."
                />
                <button
                    type="button"
                    on:click=open_add
                    class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Sm, false, "shrink-0")
                >
                    "Dodaj uczestnika"
                </button>
            </div>

            {move || action_error.get().map(|message| view! {
                <div class="mb-3">
                    <AlertMessage message=message/>
                </div>
            })}

            <Show when=move || form_open.get()>
                <Card padding=CardPadding::Lg class="mb-4">
                    <h3 class="font-display text-base font-semibold text-ink">
                        {move || if editing_id.get().is_some() {
                            "Edytuj uczestnika"
                        } else {
                            "Nowy uczestnik"
                        }}
                    </h3>
                    <form novalidate=true on:submit=on_submit class="mt-4 space-y-4">
                        <div class="grid gap-4 sm:grid-cols-2">
                            <div class="flex flex-col gap-1.5">
                                <label for="participant-first-name" class="text-xs font-medium text-ink-secondary">
                                    "Imię"
                                    <span class="text-danger-600">" *"</span>
                                </label>
                                <input
                                    id="participant-first-name"
                                    name="first_name"
                                    type="text"
                                    required=true
                                    maxlength=MAX_PARTICIPANT_NAME_LEN.to_string()
                                    autocomplete="off"
                                    placeholder="np. Zofia"
                                    prop:value=move || first_name.get()
                                    on:input=move |event| set_first_name.set(event_target_value(&event))
                                    class="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors hover:border-brand-300 focus:border-brand-500 focus-ring"
                                />
                            </div>

                            <div class="flex flex-col gap-1.5">
                                <label for="participant-last-name" class="text-xs font-medium text-ink-secondary">
                                    "Nazwisko"
                                </label>
                                <input
                                    id="participant-last-name"
                                    name="last_name"
                                    type="text"
                                    maxlength=MAX_PARTICIPANT_NAME_LEN.to_string()
                                    autocomplete="off"
                                    placeholder="np. Kowalska"
                                    prop:value=move || last_name.get()
                                    on:input=move |event| set_last_name.set(event_target_value(&event))
                                    class="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors hover:border-brand-300 focus:border-brand-500 focus-ring"
                                />
                            </div>
                        </div>

                        <div class="flex flex-col gap-1.5">
                            <label for="participant-birth-year" class="text-xs font-medium text-ink-secondary">
                                "Rok urodzenia"
                            </label>
                            <input
                                id="participant-birth-year"
                                name="birth_year"
                                type="number"
                                inputmode="numeric"
                                min=MIN_BIRTH_YEAR.to_string()
                                max=year_now.to_string()
                                placeholder="np. 2015"
                                prop:value=move || birth_year.get()
                                on:input=move |event| set_birth_year.set(event_target_value(&event))
                                class="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors hover:border-brand-300 focus:border-brand-500 focus-ring sm:max-w-[14rem]"
                            />
                            <span class="text-[11px] text-ink-muted">
                                "Wiek uczestnika wyliczymy automatycznie."
                            </span>
                        </div>

                        <div class="flex flex-col gap-1.5">
                            <label for="participant-notes" class="text-xs font-medium text-ink-secondary">
                                "Notatki"
                            </label>
                            <textarea
                                id="participant-notes"
                                name="notes"
                                rows="3"
                                maxlength=MAX_PARTICIPANT_NOTES_LEN.to_string()
                                placeholder="np. alergie, potrzeby specjalne, ulubione zajęcia"
                                prop:value=move || notes.get()
                                on:input=move |event| set_notes.set(event_target_value(&event))
                                class="w-full resize-y rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors hover:border-brand-300 focus:border-brand-500 focus-ring"
                            ></textarea>
                        </div>

                        {move || form_error.get().map(|message| view! { <AlertMessage message=message/> })}

                        <div class="flex flex-col gap-2 sm:flex-row-reverse">
                            <button
                                type="submit"
                                disabled=move || saving.get()
                                class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Sm, false, "sm:min-w-32")
                            >
                                {move || if saving.get() { "Zapisywanie..." } else { "Zapisz" }}
                            </button>
                            <button
                                type="button"
                                on:click=close_form
                                class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "")
                            >
                                "Anuluj"
                            </button>
                        </div>
                    </form>
                </Card>
            </Show>

            {move || {
                if let Some(message) = load_error.get() {
                    return view! {
                        <Card padding=CardPadding::Lg class="text-center">
                            <p class="text-sm font-medium text-ink">"Nie udało się wczytać uczestników."</p>
                            <p class="mt-1 text-xs text-ink-secondary">{message}</p>
                            <button
                                type="button"
                                on:click=move |_| {
                                    set_load_error.set(None);
                                    set_reload.update(|value| *value += 1);
                                }
                                class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "mt-4")
                            >
                                "Spróbuj ponownie"
                            </button>
                        </Card>
                    }
                        .into_any();
                }

                match items.get() {
                    None => view! {
                        <Card padding=CardPadding::Lg>
                            <div class="space-y-3">
                                <div class="h-4 w-1/3 animate-pulse rounded bg-surface-subtle"></div>
                                <div class="h-4 w-2/3 animate-pulse rounded bg-surface-subtle"></div>
                            </div>
                            <p class="mt-4 text-sm text-ink-secondary">"Ładowanie uczestników..."</p>
                        </Card>
                    }
                        .into_any(),
                    Some(list) if list.is_empty() => view! {
                        <Card padding=CardPadding::Lg class="text-center">
                            <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                                <IconUsers class="h-6 w-6"/>
                            </div>
                            <p class="mt-4 font-display text-lg font-semibold text-ink">
                                "Brak profili uczestników"
                            </p>
                            <p class="mt-1 text-sm text-ink-secondary">
                                "Dodaj siebie lub dziecko, aby móc rezerwować miejsca na zajęciach."
                            </p>
                        </Card>
                    }
                        .into_any(),
                    Some(list) => view! {
                        <div class="grid gap-3 sm:grid-cols-2">
                            <For
                                each=move || list.clone()
                                key=|participant| participant.id.clone()
                                children=move |participant| {
                                    let display_name = participant_display_name(
                                        &participant.first_name,
                                        participant.last_name.as_deref(),
                                    );
                                    let birth_info = birth_info_label_pl(participant.birth_year, year_now);
                                    let notes = participant.notes.clone();
                                    let is_self = participant.is_self;
                                    let id_for_edit = participant.id.clone();
                                    let edit_source = participant.clone();
                                    let delete_source = participant.clone();

                                    view! {
                                        <Card padding=CardPadding::Sm class="flex flex-col">
                                            <div class="flex items-start gap-3">
                                                <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                                                    <IconUsers class="h-5 w-5"/>
                                                </div>
                                                <div class="min-w-0 flex-1">
                                                    <div class="flex flex-wrap items-center gap-2">
                                                        <p class="truncate font-semibold text-ink">
                                                            {display_name}
                                                        </p>
                                                        {is_self.then(|| view! {
                                                            <Badge tone=BadgeTone::Brand>"Ty"</Badge>
                                                        })}
                                                    </div>
                                                    <p class="mt-1 text-xs text-ink-secondary">
                                                        {birth_info}
                                                    </p>
                                                </div>
                                            </div>

                                            {notes.map(|text| view! {
                                                <p class="mt-3 rounded-lg bg-surface-subtle px-3 py-2 text-xs leading-relaxed text-ink-secondary">
                                                    {text}
                                                </p>
                                            })}

                                            <div class="mt-auto flex items-center justify-between gap-2 border-t border-line pt-3">
                                                <button
                                                    type="button"
                                                    on:click=move |_| {
                                                        set_editing_id.set(Some(id_for_edit.clone()));
                                                        set_first_name.set(edit_source.first_name.clone());
                                                        set_last_name.set(
                                                            edit_source.last_name.clone().unwrap_or_default(),
                                                        );
                                                        set_birth_year.set(
                                                            edit_source
                                                                .birth_year
                                                                .map(|year| year.to_string())
                                                                .unwrap_or_default(),
                                                        );
                                                        set_notes.set(
                                                            edit_source.notes.clone().unwrap_or_default(),
                                                        );
                                                        set_form_error.set(None);
                                                        set_form_open.set(true);
                                                    }
                                                    class=compose_button_classes(ButtonVariant::Ghost, ButtonSize::Sm, false, "")
                                                >
                                                    "Edytuj"
                                                </button>

                                                <button
                                                    type="button"
                                                    disabled=is_self
                                                    title=if is_self { "Profilu właściciela konta nie można usunąć." } else { "" }
                                                    on:click=move |_| {
                                                        set_action_error.set(None);
                                                        set_pending_delete.set(Some(delete_source.clone()));
                                                    }
                                                    class="inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--radius-control)] px-3 text-sm font-medium text-ink-secondary transition-colors hover:bg-danger-50 hover:text-danger-600 focus-ring disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
                                                >
                                                    "Usuń"
                                                </button>
                                            </div>
                                        </Card>
                                    }
                                }
                            />
                        </div>
                    }
                        .into_any(),
                }
            }}

            {move || {
                pending_delete
                    .get()
                    .map(|participant| {
                        let name = participant_display_name(
                            &participant.first_name,
                            participant.last_name.as_deref(),
                        );
                        let id = participant.id.clone();
                        view! {
                            <div
                                class="fixed inset-0 z-50 flex items-center justify-center px-4"
                                role="dialog"
                                aria-modal="true"
                                aria-labelledby="delete-participant-title"
                            >
                                <div
                                    class="fixed inset-0 bg-[#0b0a14]/45 dark:bg-black/70 backdrop-blur-sm"
                                    on:click=move |_| set_pending_delete.set(None)
                                ></div>
                                <div class="relative w-full max-w-sm rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-card-hover">
                                    <h2
                                        id="delete-participant-title"
                                        class="font-display text-lg font-semibold text-ink"
                                    >
                                        "Usunąć profil uczestnika?"
                                    </h2>
                                    <p class="mt-2 text-sm leading-relaxed text-ink-secondary">
                                        {format!("Profil „{name}” zostanie trwale usunięty. Tej operacji nie można cofnąć.")}
                                    </p>
                                    <div class="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
                                        <button
                                            type="button"
                                            disabled=move || deleting.get()
                                            on:click=move |_| {
                                                set_pending_delete.set(None);
                                                set_action_error.set(None);
                                                set_deleting.set(true);
                                                let participant_id = id.clone();
                                                #[cfg(target_arch = "wasm32")]
                                                {
                                                    leptos::task::spawn_local(async move {
                                                        let url = format!("/api/v1/participants/{participant_id}");
                                                        match delete(&url).await {
                                                            Ok(()) => set_reload.update(|value| *value += 1),
                                                            Err(message) => set_action_error.set(Some(message)),
                                                        }
                                                        set_deleting.set(false);
                                                    });
                                                }
                                                #[cfg(not(target_arch = "wasm32"))]
                                                {
                                                    let _ = participant_id;
                                                    set_deleting.set(false);
                                                }
                                            }
                                            class=danger_button_classes()
                                        >
                                            {move || if deleting.get() { "Usuwanie..." } else { "Tak, usuń" }}
                                        </button>
                                        <button
                                            type="button"
                                            on:click=move |_| set_pending_delete.set(None)
                                            class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "flex-1 sm:flex-none")
                                        >
                                            "Anuluj"
                                        </button>
                                    </div>
                                </div>
                            </div>
                        }
                            .into_any()
                    })
                    .unwrap_or_else(|| ().into_any())
            }}
        </section>
    }
}

#[component]
fn ProfileDetails(auth: AuthState) -> impl IntoView {
    let is_organizer = move || {
        auth.user
            .get()
            .is_some_and(|user| user_has_organizer_access(&user))
    };

    view! {
        <section id="profil" class="scroll-mt-28">
            <SectionTitle
                title="Profil"
                subtitle="Dane Twojego konta i aktywna sesja."
            />

            <Card padding=CardPadding::Lg>
                <AvatarEditor auth=auth/>
                <dl class="mt-6 grid gap-5 sm:grid-cols-2">
                    <div>
                        <dt class="text-xs font-medium uppercase tracking-[0.06em] text-ink-muted">
                            "Imię i nazwisko"
                        </dt>
                        <dd class="mt-1 text-sm font-medium text-ink">
                            {move || auth.user.get().map(|user| user.display_name).unwrap_or_default()}
                        </dd>
                    </div>
                    <div>
                        <dt class="text-xs font-medium uppercase tracking-[0.06em] text-ink-muted">
                            "Adres e-mail"
                        </dt>
                        <dd class="mt-1 truncate text-sm font-medium text-ink">
                            {move || auth.user.get().map(|user| user.email).unwrap_or_default()}
                        </dd>
                    </div>
                    <div>
                        <dt class="text-xs font-medium uppercase tracking-[0.06em] text-ink-muted">
                            "Typ konta"
                        </dt>
                        <dd class="mt-1.5 flex flex-wrap gap-1.5">
                            {move || {
                                auth.user
                                    .get()
                                    .map(|user| {
                                        user.roles
                                            .into_iter()
                                            .map(|role| {
                                                view! { <Badge tone=BadgeTone::Brand>{role_label_pl(role)}</Badge> }
                                            })
                                            .collect_view()
                                            .into_any()
                                    })
                                    .unwrap_or_else(|| ().into_any())
                            }}
                        </dd>
                    </div>
                    <div>
                        <dt class="text-xs font-medium uppercase tracking-[0.06em] text-ink-muted">
                            "Sesja"
                        </dt>
                        <dd class="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-success-600">
                            <IconShieldCheck class="h-4 w-4"/>
                            "Aktywna i zabezpieczona"
                        </dd>
                    </div>
                </dl>

                <Show when=move || !is_organizer()>
                    <div class="mt-6 rounded-[var(--radius-card)] border border-brand-200 bg-gradient-to-br from-brand-50 via-surface to-surface p-4 sm:p-5">
                        <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                            <div class="min-w-0">
                                <p class="font-display text-base font-semibold text-ink">
                                    "Konto organizatora"
                                </p>
                                <p class="mt-1 text-sm leading-relaxed text-ink-secondary">
                                    "Masz obecnie konto klienta. Chcesz dodawać własne zajęcia i zarządzać grupami? Utwórz konto organizatora w dowolnym momencie."
                                </p>
                            </div>
                            <CreateOrganizerAction
                                auth=auth
                                variant=ButtonVariant::Primary
                                size=ButtonSize::Md
                                class="shrink-0"
                                label="Utwórz konto organizatora"
                            />
                        </div>
                    </div>
                </Show>

                <div class="mt-6 flex flex-wrap gap-2 border-t border-line pt-5">
                    <LinkButton href="/szukaj" variant=ButtonVariant::Secondary size=ButtonSize::Sm>
                        "Przeglądaj zajęcia"
                    </LinkButton>
                    {move || is_organizer().then(|| view! {
                        <LinkButton href="/organizer" variant=ButtonVariant::Soft size=ButtonSize::Sm>
                            "Panel organizatora"
                        </LinkButton>
                    })}
                </div>
            </Card>
        </section>
    }
}

#[component]
pub fn AccountPage() -> impl IntoView {
    let auth = use_auth();

    view! {
        <Title text="Moje konto — Kursingo"/>
        <div class="min-h-screen flex flex-col bg-canvas">
            <Navbar/>
            <main class="flex-1 py-8 sm:py-12">
                <Container>
                    {move || {
                        if !auth.loaded.get() {
                            return view! {
                                <Card padding=CardPadding::Lg class="mx-auto max-w-xl">
                                    <div class="space-y-3">
                                        <div class="h-5 w-40 animate-pulse rounded bg-surface-subtle"></div>
                                        <div class="h-4 w-64 animate-pulse rounded bg-surface-subtle"></div>
                                    </div>
                                    <p class="mt-4 text-sm text-ink-secondary">"Sprawdzanie sesji..."</p>
                                </Card>
                            }
                                .into_any();
                        }

                        match auth.user.get() {
                            None => view! { <GuestPanel/> }.into_any(),
                            Some(_user) => account_dashboard(auth).into_any(),
                        }
                    }}
                </Container>
            </main>
            <Footer/>
        </div>
    }
}

fn account_dashboard(auth: AuthState) -> impl IntoView {
    let is_organizer = move || {
        auth.user
            .get()
            .is_some_and(|user| user_has_organizer_access(&user))
    };

    view! {
        <div class="space-y-6">
            <ProfileHeader auth=auth/>

            <Show when=is_organizer>
                <OrganizerCta auth=auth/>
            </Show>

            <AnchorNav/>

            <div class="space-y-12">
                <BookingsSection/>
                <ParticipantsSection/>
                <ProfileDetails auth=auth/>
            </div>
        </div>
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_age_in_polish() {
        assert_eq!(age_label_pl(2026, 2026).as_deref(), Some("0 lat"));
        assert_eq!(age_label_pl(2025, 2026).as_deref(), Some("1 rok"));
        assert_eq!(age_label_pl(2022, 2026).as_deref(), Some("4 lata"));
        assert_eq!(age_label_pl(2015, 2026).as_deref(), Some("11 lat"));
        assert_eq!(age_label_pl(2030, 2026), None);
    }

    #[test]
    fn derives_calendar_year_from_unix_days() {
        assert_eq!(civil_year_from_unix_days(0), 1970);
        assert_eq!(civil_year_from_unix_days(20_454), 2026);
    }
}
