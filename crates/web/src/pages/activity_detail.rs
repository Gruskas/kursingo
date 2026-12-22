//! Public activity detail page (`/zajecia/{slug}`) with a booking widget.
//!
//! The activity is fetched from `GET /api/v1/activities/{slug}` after hydration
//! (SSR renders a loading state). Signed-in visitors can reserve a seat for one of
//! their participants via `POST /api/v1/bookings`; a guest sees a login CTA.

use kurs_shared::booking::BookingSummary;
#[cfg(target_arch = "wasm32")]
use kurs_shared::booking::CreateBookingRequest;
#[cfg(target_arch = "wasm32")]
use kurs_shared::chat::{ChatThreadSummary, StartDirectChatRequest};
#[cfg(target_arch = "wasm32")]
use kurs_shared::marketplace::is_valid_slug;
use kurs_shared::marketplace::{
    ActivityDetail, ActivityGroupDto, ActivitySessionDto, DeliveryModeDto, format_price_minor,
};
use kurs_shared::participants::ParticipantDto;
#[cfg(target_arch = "wasm32")]
use kurs_shared::participants::ParticipantListResponse;
use leptos::prelude::*;
use leptos_meta::Title;
#[cfg(target_arch = "wasm32")]
use leptos_router::hooks::{use_navigate, use_params_map};

use crate::auth::{AuthState, use_auth};
use crate::components::footer::Footer;
use crate::components::navbar::Navbar;
#[cfg(target_arch = "wasm32")]
use crate::data::api::{get_json, post_json};
use crate::data::format::{
    format_age_range_or, format_datetime_local_pl, format_iso_date_pl, format_time_local_pl,
    participant_display_name,
};
use crate::design_system::{
    Badge, BadgeTone, ButtonSize, ButtonVariant, Card, CardPadding, Container, IconArrowRight,
    IconCalendar, IconCheckCircle, IconMapPin, IconMessage, IconShieldCheck, IconSparkles, IconStar,
    IconUsers,
    LinkButton, button::compose_button_classes,
};

fn location_text(city: Option<&str>, district: Option<&str>, mode: DeliveryModeDto) -> String {
    if matches!(mode, DeliveryModeDto::Online) {
        return "Online".to_string();
    }

    match (city, district) {
        (Some(city), Some(district)) => format!("{city} · {district}"),
        (Some(city), None) => city.to_string(),
        (None, Some(district)) => district.to_string(),
        (None, None) => "Do ustalenia z organizatorem".to_string(),
    }
}

fn group_dates(group: &ActivityGroupDto) -> String {
    match (group.starts_on.as_deref(), group.ends_on.as_deref()) {
        (Some(start), Some(end)) => format!(
            "{} – {}",
            format_iso_date_pl(start),
            format_iso_date_pl(end)
        ),
        (Some(start), None) => format!("od {}", format_iso_date_pl(start)),
        (None, Some(end)) => format!("do {}", format_iso_date_pl(end)),
        (None, None) => "Termin ustalany z organizatorem".to_string(),
    }
}

fn group_card(group: &ActivityGroupDto) -> AnyView {
    let name = group.name.clone();
    let schedule = group
        .schedule_label
        .clone()
        .unwrap_or_else(|| "Elastyczny grafik".to_string());
    let capacity = format!("Maks. {} osób", group.capacity);
    let dates = group_dates(group);
    let has_sessions = !group.upcoming_sessions.is_empty();

    let sessions = group
        .upcoming_sessions
        .iter()
        .map(|session| {
            let full = session.seats_left <= 0;
            let seats = if full {
                "Brak wolnych miejsc".to_string()
            } else {
                format!("{} / {} miejsc wolnych", session.seats_left, session.capacity)
            };
            let seats_class = if full {
                "text-xs font-medium text-ink-muted"
            } else {
                "text-xs font-medium text-success-600"
            };
            let when = format_datetime_local_pl(&session.starts_at);

            view! {
                <div class="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-line bg-canvas px-3 py-2">
                    <span class="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
                        <IconCalendar class="h-3.5 w-3.5 text-ink-muted"/>
                        {when}
                    </span>
                    <span class=seats_class>{seats}</span>
                </div>
            }
        })
        .collect_view();

    view! {
        <Card padding=CardPadding::Md>
            <div class="min-w-0">
                <h3 class="font-display text-base font-semibold text-ink">{name}</h3>
                <p class="mt-1 inline-flex items-center gap-1.5 text-xs text-ink-secondary">
                    <IconCalendar class="h-3.5 w-3.5 text-ink-muted"/>
                    {schedule}
                </p>
                <p class="mt-1 inline-flex items-center gap-1.5 text-xs text-ink-secondary">
                    <IconUsers class="h-3.5 w-3.5 text-ink-muted"/>
                    {capacity}
                </p>
                <p class="mt-1 text-xs text-ink-muted">{dates}</p>
            </div>

            {if has_sessions {
                view! { <div class="mt-3 space-y-2">{sessions}</div> }.into_any()
            } else {
                view! {
                    <p class="mt-3 text-xs text-ink-muted">
                        "Brak zaplanowanych sesji — organizator poda terminy wkrótce."
                    </p>
                }
                .into_any()
            }}
        </Card>
    }
    .into_any()
}

fn booking_session_choice(
    session: &ActivitySessionDto,
    selected: RwSignal<String>,
) -> AnyView {
    let full = session.seats_left <= 0;
    let input_id = format!("booking-session-{}", session.id);
    let label_for = input_id.clone();
    let value = session.id.clone();
    let checked_id = session.id.clone();
    let change_id = session.id.clone();
    let when = format!(
        "{} – {}",
        format_datetime_local_pl(&session.starts_at),
        format_time_local_pl(&session.ends_at)
    );
    let seats = if full {
        "Brak wolnych miejsc".to_string()
    } else {
        format!("{} / {} miejsc wolnych", session.seats_left, session.capacity)
    };
    let label_class = if full {
        "flex cursor-not-allowed items-start gap-2.5 rounded-[var(--radius-control)] border border-line bg-canvas px-3 py-2.5 opacity-60"
    } else {
        "flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-control)] border border-line bg-canvas px-3 py-2.5 transition-colors hover:border-brand-300 hover:bg-brand-50"
    };

    view! {
        <label for=label_for class=label_class>
            <input
                id=input_id
                type="radio"
                name="booking-session"
                value=value
                disabled=full
                prop:checked=move || selected.get() == checked_id
                on:change=move |_| selected.set(change_id.clone())
                class="mt-0.5 h-4 w-4 shrink-0"
            />
            <span class="min-w-0">
                <span class="block text-xs font-medium text-ink">{when}</span>
                <span class="mt-0.5 block text-[11px] text-ink-muted">{seats}</span>
            </span>
        </label>
    }
    .into_any()
}

#[component]
fn BookingSection(
    auth: AuthState,
    groups: Vec<ActivityGroupDto>,
    participants: RwSignal<Option<Vec<ParticipantDto>>>,
    participants_loading: RwSignal<bool>,
    participants_error: RwSignal<Option<String>>,
    selected_participant: RwSignal<String>,
    selected_session: RwSignal<String>,
    booking_busy: RwSignal<bool>,
    booking_error: RwSignal<Option<String>>,
    booking_success: RwSignal<Option<BookingSummary>>,
    on_book: Callback<()>,
) -> impl IntoView {
    let has_sessions = groups
        .iter()
        .any(|group| !group.upcoming_sessions.is_empty());
    let has_open_session = groups.iter().any(|group| {
        group
            .upcoming_sessions
            .iter()
            .any(|session| session.seats_left > 0)
    });

    view! {
        <Card padding=CardPadding::Lg>
            <h2 class="font-display text-lg font-semibold text-ink">"Zarezerwuj miejsce"</h2>

            {move || {
                if !auth.loaded.get() {
                    return view! {
                        <p class="mt-3 text-sm text-ink-secondary">"Sprawdzanie sesji..."</p>
                    }
                    .into_any();
                }

                if !auth.is_logged_in() {
                    return view! {
                        <div class="mt-3 space-y-3">
                            <p class="text-sm leading-relaxed text-ink-secondary">
                                "Zaloguj się, aby zapisać siebie lub dziecko na wybrane zajęcia."
                            </p>
                            <LinkButton
                                href="/logowanie"
                                variant=ButtonVariant::Primary
                                size=ButtonSize::Md
                                full_width=true
                            >
                                "Zaloguj się, aby zarezerwować"
                            </LinkButton>
                            <LinkButton
                                href="/rejestracja"
                                variant=ButtonVariant::Secondary
                                size=ButtonSize::Sm
                                full_width=true
                            >
                                "Nie masz konta? Zarejestruj się"
                            </LinkButton>
                        </div>
                    }
                    .into_any();
                }

                if let Some(summary) = booking_success.get() {
                    return view! {
                        <div class="mt-3 space-y-3">
                            <div class="rounded-[var(--radius-control)] border border-success-600/20 bg-success-50 p-4">
                                <p class="inline-flex items-center gap-1.5 text-sm font-semibold text-success-600">
                                    <IconCheckCircle class="h-4 w-4"/>
                                    "Rezerwacja potwierdzona"
                                </p>
                                <p class="mt-2 text-sm font-semibold text-ink">
                                    {summary.activity_title.clone()}
                                </p>
                                <p class="mt-1 text-xs text-ink-secondary">
                                    {format_datetime_local_pl(&summary.session_starts_at)}
                                </p>
                                <p class="mt-1 text-xs text-ink-secondary">
                                    {format!("Uczestnik: {}", summary.participant_name)}
                                </p>
                            </div>
                            {(summary.group_chat_thread_id.is_some() || summary.chat_thread_id.is_some()).then(|| {
                                let group_thread = summary.group_chat_thread_id.clone();
                                let general_thread = summary.chat_thread_id.clone();
                                view! {
                                    <div class="rounded-[var(--radius-control)] border border-brand-500/20 bg-brand-50 p-4 space-y-2">
                                        <p class="text-xs leading-relaxed text-ink-secondary">
                                            "Dołączono Cię automatycznie do czatu Twojej grupy oraz czatu ogólnego zajęć."
                                        </p>
                                        {group_thread.map(|thread_id| view! {
                                            <LinkButton
                                                href=format!("/wiadomosci?watek={thread_id}")
                                                variant=ButtonVariant::Primary
                                                size=ButtonSize::Sm
                                                full_width=true
                                            >
                                                <IconMessage class="h-4 w-4"/>
                                                "Otwórz czat grupy"
                                            </LinkButton>
                                        })}
                                        {general_thread.map(|thread_id| view! {
                                            <LinkButton
                                                href=format!("/wiadomosci?watek={thread_id}")
                                                variant=ButtonVariant::Secondary
                                                size=ButtonSize::Sm
                                                full_width=true
                                            >
                                                <IconMessage class="h-4 w-4"/>
                                                "Czat ogólny zajęć"
                                            </LinkButton>
                                        })}
                                    </div>
                                }
                            })}
                            <button
                                type="button"
                                on:click=move |_| booking_success.set(None)
                                class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, true, "")
                            >
                                "Zarezerwuj kolejne miejsce"
                            </button>
                            <a
                                href="/konto"
                                class="block text-center text-xs font-medium text-brand-600 hover:text-brand-700"
                            >
                                "Przejdź do mojego konta"
                            </a>
                        </div>
                    }
                    .into_any();
                }

                if participants_loading.get() {
                    return view! {
                        <p class="mt-3 text-sm text-ink-secondary">"Pobieranie listy uczestników..."</p>
                    }
                    .into_any();
                }

                if let Some(message) = participants_error.get() {
                    return view! {
                        <div class="mt-3 space-y-3">
                            <p role="alert" class="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-600">
                                {message}
                            </p>
                            <LinkButton
                                href="/konto"
                                variant=ButtonVariant::Secondary
                                size=ButtonSize::Sm
                                full_width=true
                            >
                                "Przejdź do konta"
                            </LinkButton>
                        </div>
                    }
                    .into_any();
                }

                let Some(list) = participants.get() else {
                    return view! {
                        <p class="mt-3 text-sm text-ink-secondary">"Pobieranie listy uczestników..."</p>
                    }
                    .into_any();
                };

                if list.is_empty() {
                    return view! {
                        <div class="mt-3 space-y-3">
                            <p class="text-sm leading-relaxed text-ink-secondary">
                                "Aby zarezerwować miejsce, dodaj najpierw uczestnika w swoim koncie."
                            </p>
                            <LinkButton
                                href="/konto"
                                variant=ButtonVariant::Primary
                                size=ButtonSize::Md
                                full_width=true
                            >
                                "Dodaj uczestnika"
                            </LinkButton>
                        </div>
                    }
                    .into_any();
                }

                let participant_options = list
                    .iter()
                    .map(|participant| {
                        let name = participant_display_name(
                            &participant.first_name,
                            participant.last_name.as_deref(),
                        );
                        let value = participant.id.clone();
                        view! { <option value=value>{name}</option> }
                    })
                    .collect_view();

                let session_groups = groups
                    .iter()
                    .filter(|group| !group.upcoming_sessions.is_empty())
                    .map(|group| {
                        let group_name = group.name.clone();
                        let sessions = group
                            .upcoming_sessions
                            .iter()
                            .map(|session| booking_session_choice(session, selected_session))
                            .collect_view();
                        view! {
                            <div>
                                <p class="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                                    {group_name}
                                </p>
                                <div class="mt-1.5 space-y-2">{sessions}</div>
                            </div>
                        }
                    })
                    .collect_view();

                view! {
                    <div class="mt-3 space-y-4">
                        <div>
                            <div class="flex items-center justify-between gap-2">
                                <label for="booking-participant" class="text-xs font-medium text-ink-secondary">
                                    "Uczestnik"
                                </label>
                                <a
                                    href="/konto"
                                    class="text-xs font-medium text-brand-600 hover:text-brand-700"
                                >
                                    "Dodaj uczestnika"
                                </a>
                            </div>
                            <select
                                id="booking-participant"
                                prop:value=move || selected_participant.get()
                                on:change=move |ev| selected_participant.set(event_target_value(&ev))
                                class="mt-1.5 h-10 w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm text-ink focus:border-brand-500 focus-ring"
                            >
                                {participant_options}
                            </select>
                        </div>

                        <div>
                            <p class="text-xs font-medium text-ink-secondary">"Termin"</p>
                            {if has_sessions {
                                view! { <div class="mt-1.5 space-y-3">{session_groups}</div> }.into_any()
                            } else {
                                view! {
                                    <p class="mt-1.5 text-xs text-ink-muted">
                                        "Organizator nie ogłosił jeszcze terminów."
                                    </p>
                                }
                                .into_any()
                            }}
                        </div>

                        {booking_error.get().map(|message| view! {
                            <p role="alert" class="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-600">
                                {message}
                            </p>
                        })}

                        <button
                            type="button"
                            disabled=move || {
                                booking_busy.get()
                                    || !has_open_session
                                    || selected_session.get().is_empty()
                                    || selected_participant.get().is_empty()
                            }
                            on:click=move |_| on_book.run(())
                            class=compose_button_classes(ButtonVariant::Primary, ButtonSize::Md, true, "")
                        >
                            {move || if booking_busy.get() { "Rezerwowanie..." } else { "Zarezerwuj miejsce" }}
                        </button>

                        <p class="text-[11px] leading-relaxed text-ink-muted">
                            "Rezerwacja jest bezpłatna — płatność ustalasz bezpośrednio z organizatorem."
                        </p>
                    </div>
                }
                .into_any()
            }}
        </Card>
    }
}

#[component]
pub fn ActivityDetailPage() -> impl IntoView {
    let auth = use_auth();
    #[cfg(target_arch = "wasm32")]
    let params = use_params_map();
    #[cfg(target_arch = "wasm32")]
    let navigate = StoredValue::new(use_navigate());

    let detail = RwSignal::new(Option::<ActivityDetail>::None);
    let loading = RwSignal::new(true);
    let load_error = RwSignal::new(Option::<String>::None);
    #[cfg(target_arch = "wasm32")]
    let reload_token = RwSignal::new(0u32);

    let dm_busy = RwSignal::new(false);
    let dm_error = RwSignal::new(Option::<String>::None);

    let participants = RwSignal::new(Option::<Vec<ParticipantDto>>::None);
    let participants_loading = RwSignal::new(false);
    let participants_error = RwSignal::new(Option::<String>::None);
    let selected_participant = RwSignal::new(String::new());
    let selected_session = RwSignal::new(String::new());
    let booking_busy = RwSignal::new(false);
    let booking_error = RwSignal::new(Option::<String>::None);
    let booking_success = RwSignal::new(Option::<BookingSummary>::None);

    #[cfg(target_arch = "wasm32")]
    Effect::new(move |_| {
        let slug = params.get().get("slug").unwrap_or_default();
        let _ = reload_token.get();

        if !is_valid_slug(&slug) {
            load_error.set(Some("Nie znaleziono takich zajęć.".to_string()));
            loading.set(false);
            return;
        }

        loading.set(true);
        load_error.set(None);

        leptos::task::spawn_local(async move {
            let url = format!("/api/v1/activities/{slug}");
            match get_json::<ActivityDetail>(&url).await {
                Ok(payload) => {
                    detail.set(Some(payload));
                    load_error.set(None);
                }
                Err(message) => {
                    if detail.get_untracked().is_none() {
                        load_error.set(Some(message));
                    }
                }
            }
            loading.set(false);
        });
    });

    // Participants are only needed for the booking widget of a signed-in visitor.
    #[cfg(target_arch = "wasm32")]
    Effect::new(move |_| {
        if auth.user.get().is_none() {
            participants.set(None);
            participants_error.set(None);
            participants_loading.set(false);
            selected_participant.set(String::new());
            return;
        }

        if participants.get_untracked().is_some() {
            return;
        }

        participants_loading.set(true);
        leptos::task::spawn_local(async move {
            match get_json::<ParticipantListResponse>("/api/v1/participants").await {
                Ok(payload) => {
                    participants.set(Some(payload.items));
                    participants_error.set(None);
                }
                Err(message) => participants_error.set(Some(message)),
            }
            participants_loading.set(false);
        });
    });

    // Keep a valid participant selected.
    Effect::new(move |_| {
        let Some(list) = participants.get() else {
            return;
        };
        let current = selected_participant.get_untracked();
        if !list.iter().any(|participant| participant.id == current) {
            selected_participant.set(
                list.first()
                    .map(|participant| participant.id.clone())
                    .unwrap_or_default(),
            );
        }
    });

    // Keep a bookable session selected.
    Effect::new(move |_| {
        let Some(activity) = detail.get() else {
            return;
        };
        let current = selected_session.get_untracked();
        let still_available = activity
            .groups
            .iter()
            .flat_map(|group| group.upcoming_sessions.iter())
            .any(|session| session.id == current && session.seats_left > 0);

        if !still_available {
            let next = activity
                .groups
                .iter()
                .flat_map(|group| group.upcoming_sessions.iter())
                .find(|session| session.seats_left > 0)
                .map(|session| session.id.clone())
                .unwrap_or_default();
            selected_session.set(next);
        }
    });

    let on_book = Callback::new(move |_: ()| {
        booking_error.set(None);

        let session_id = selected_session.get_untracked();
        let participant_id = selected_participant.get_untracked();

        if session_id.is_empty() {
            booking_error.set(Some("Wybierz termin zajęć.".to_string()));
            return;
        }
        if participant_id.is_empty() {
            booking_error.set(Some("Wybierz uczestnika.".to_string()));
            return;
        }

        booking_busy.set(true);

        #[cfg(target_arch = "wasm32")]
        {
            let payload = CreateBookingRequest {
                session_id,
                participant_id,
            };
            leptos::task::spawn_local(async move {
                match post_json::<_, BookingSummary>("/api/v1/bookings", &payload).await {
                    Ok(summary) => {
                        booking_success.set(Some(summary));
                        reload_token.update(|token| *token += 1);
                    }
                    Err(message) => booking_error.set(Some(message)),
                }
                booking_busy.set(false);
            });
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            booking_busy.set(false);
        }
    });

    let content = move || {
        let Some(activity) = detail.get() else {
            if let Some(message) = load_error.get() {
                return view! {
                    <Card padding=CardPadding::Lg class="mt-6 text-center">
                        <p class="font-display text-lg font-semibold text-ink">
                            "Nie znaleziono zajęć"
                        </p>
                        <p class="mt-2 text-sm text-ink-secondary">{message}</p>
                        <div class="mt-5 flex justify-center">
                            <LinkButton
                                href="/szukaj"
                                variant=ButtonVariant::Primary
                                size=ButtonSize::Md
                            >
                                "Wróć do wyszukiwania"
                            </LinkButton>
                        </div>
                    </Card>
                }
                .into_any();
            }

            let _ = loading.get();
            return view! {
                <div class="mt-6 space-y-6">
                    <div class="aspect-[16/9] w-full animate-pulse rounded-[var(--radius-panel)] border border-line bg-surface-subtle"></div>
                    <div class="space-y-3">
                        <div class="h-4 w-32 animate-pulse rounded-full bg-surface-subtle"></div>
                        <div class="h-8 w-2/3 animate-pulse rounded-full bg-surface-subtle"></div>
                        <div class="h-4 w-full animate-pulse rounded-full bg-surface-subtle"></div>
                        <div class="h-4 w-5/6 animate-pulse rounded-full bg-surface-subtle"></div>
                    </div>
                </div>
            }
            .into_any();
        };

        let title = activity.title.clone();
        let summary = activity.summary.clone();
        let description = activity.description.clone();
        let category_cover = activity.category_name.clone();
        let category_badge = activity.category_name.clone();
        let category_meta = activity.category_name.clone();
        let delivery_label = activity.delivery_mode.label_pl();
        let price = format_price_minor(activity.price_minor, &activity.currency);
        let price_suffix = activity.price_unit.suffix_pl();
        let age = format_age_range_or(activity.min_age_years, activity.max_age_years);
        let location = location_text(
            activity.city.as_deref(),
            activity.district.as_deref(),
            activity.delivery_mode,
        );
        let address = activity.address_line.clone();
        let cover = activity.cover_image_url.clone();
        let is_featured = activity.is_featured;
        let groups = activity.groups.clone();
        let organizer = activity.organizer.clone();
        let organizer_user_id = organizer.user_id.clone();
        let activity_slug_for_dm = activity.slug.clone();
        let organizer_initial = organizer
            .display_name
            .chars()
            .next()
            .map(|character| character.to_string())
            .unwrap_or_default();

        let on_message_organizer = move |_| {
            if dm_busy.get_untracked() {
                return;
            }
            dm_error.set(None);
            dm_busy.set(true);

            #[cfg(target_arch = "wasm32")]
            {
                let slug = activity_slug_for_dm.clone();
                leptos::task::spawn_local(async move {
                    let url = format!("/api/v1/chat/activities/{slug}/direct");
                    let payload = StartDirectChatRequest {
                        initial_message: None,
                    };
                    match post_json::<StartDirectChatRequest, ChatThreadSummary>(&url, &payload)
                        .await
                    {
                        Ok(thread) => {
                            let target = format!("/wiadomosci?watek={}", thread.id);
                            navigate.with_value(|nav| nav(&target, Default::default()));
                        }
                        Err(message) => dm_error.set(Some(message)),
                    }
                    dm_busy.set(false);
                });
            }

            #[cfg(not(target_arch = "wasm32"))]
            {
                let _ = &activity_slug_for_dm;
                dm_busy.set(false);
            }
        };

        view! {
            <div class="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem] xl:grid-cols-[minmax(0,1fr)_27rem] lg:items-start">
                <div class="min-w-0 space-y-7">
                    <div class="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface shadow-card">
                        <div class="relative aspect-[16/9] w-full overflow-hidden bg-gradient-to-br from-brand-100 via-surface-subtle to-brand-50">
                            {match cover {
                                Some(src) => view! {
                                    <img
                                        src=src
                                        alt=title.clone()
                                        class="h-full w-full object-cover"
                                    />
                                }
                                .into_any(),
                                None => view! {
                                    <div class="flex h-full w-full flex-col items-center justify-center gap-3">
                                        <span class="flex h-14 w-14 items-center justify-center rounded-full bg-surface/80 text-brand-600 shadow-xs">
                                            <IconSparkles class="h-6 w-6"/>
                                        </span>
                                        <span class="text-xs font-semibold uppercase tracking-[0.08em] text-brand-700">
                                            {category_cover}
                                        </span>
                                    </div>
                                }
                                .into_any(),
                            }}
                        </div>
                    </div>

                    <div>
                        <div class="flex flex-wrap items-center gap-2">
                            <Badge tone=BadgeTone::Brand>{category_badge}</Badge>
                            <Badge tone=BadgeTone::Neutral>{delivery_label}</Badge>
                            {is_featured.then(|| view! {
                                <Badge tone=BadgeTone::Brand class="border-brand-500 bg-brand-500 text-white">
                                    <IconStar class="h-3 w-3"/>
                                    "Wyróżnione"
                                </Badge>
                            })}
                        </div>
                        <h1 class="mt-3 font-display text-2xl font-bold leading-tight tracking-[-0.02em] text-ink sm:text-3xl lg:text-[2.25rem]">
                            {title.clone()}
                        </h1>
                        <p class="mt-3 text-base leading-relaxed text-ink-secondary">
                            {summary.clone()}
                        </p>
                    </div>

                    <Card padding=CardPadding::Md>
                        <div class="flex items-start gap-3">
                            <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-100 font-display text-base font-bold text-brand-700">
                                {organizer_initial}
                            </span>
                            <div class="min-w-0">
                                <div class="flex flex-wrap items-center gap-2">
                                    <p class="font-display text-base font-semibold text-ink">
                                        {organizer.display_name.clone()}
                                    </p>
                                    {organizer.verified.then(|| view! {
                                        <Badge tone=BadgeTone::Success>
                                            <IconShieldCheck class="h-3 w-3"/>
                                            "Zweryfikowany"
                                        </Badge>
                                    })}
                                </div>
                                {organizer.city.clone().map(|city| view! {
                                    <p class="mt-1 inline-flex items-center gap-1.5 text-xs text-ink-secondary">
                                        <IconMapPin class="h-3.5 w-3.5 text-ink-muted"/>
                                        {city}
                                    </p>
                                })}
                                {organizer.bio.clone().map(|bio| view! {
                                    <div class="mt-2 space-y-2">
                                        {bio
                                            .split('\n')
                                            .filter(|line| !line.trim().is_empty())
                                            .map(|line| view! {
                                                <p class="text-sm leading-relaxed text-ink-secondary">
                                                    {line.to_string()}
                                                </p>
                                            })
                                            .collect_view()}
                                    </div>
                                })}
                                {organizer.website_url.clone().map(|url| view! {
                                    <a
                                        href=url
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        class="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 hover:text-brand-700"
                                    >
                                        "Strona organizatora"
                                        <IconArrowRight class="h-3.5 w-3.5"/>
                                    </a>
                                })}
                            </div>
                        </div>
                        <div class="mt-4 border-t border-line pt-3">
                            {move || {
                                if !auth.is_logged_in() {
                                    return view! {
                                        <a
                                            href="/logowanie"
                                            class="inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 transition-colors hover:text-brand-700"
                                        >
                                            <IconMessage class="h-3.5 w-3.5"/>
                                            "Zaloguj się, aby napisać do organizatora"
                                        </a>
                                    }
                                    .into_any();
                                }

                                let is_self = auth
                                    .user
                                    .get()
                                    .zip(organizer_user_id.as_deref())
                                    .is_some_and(|(u, org_uid)| u.id == org_uid);

                                if is_self {
                                    return view! {
                                        <a
                                            href="/wiadomosci"
                                            class="inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 transition-colors hover:text-brand-700"
                                        >
                                            <IconMessage class="h-3.5 w-3.5"/>
                                            "Otwórz wiadomości do tych zajęć"
                                        </a>
                                    }
                                    .into_any();
                                }

                                let on_click = on_message_organizer.clone();
                                view! {
                                    <div class="flex flex-col items-start gap-2">
                                        <button
                                            type="button"
                                            disabled=move || dm_busy.get()
                                            on:click=on_click
                                            class=compose_button_classes(ButtonVariant::Soft, ButtonSize::Sm, false, "")
                                        >
                                            <IconMessage class="h-4 w-4"/>
                                            {move || if dm_busy.get() { "Otwieranie rozmowy..." } else { "Napisz wiadomość prywatną" }}
                                        </button>
                                        {move || dm_error.get().map(|message| view! {
                                            <p role="alert" class="text-xs font-medium text-danger-600">
                                                {message}
                                            </p>
                                        })}
                                    </div>
                                }
                                .into_any()
                            }}
                        </div>
                    </Card>

                    <section class="rounded-[var(--radius-panel)] border border-line bg-surface p-6 shadow-card sm:p-7">
                        <h2 class="font-display text-lg font-semibold text-ink">"O zajęciach"</h2>
                        <div class="mt-2 space-y-3">
                            {description
                                .split('\n')
                                .filter(|line| !line.trim().is_empty())
                                .map(|line| view! {
                                    <p class="text-sm leading-relaxed text-ink-secondary">
                                        {line.to_string()}
                                    </p>
                                })
                                .collect_view()}
                        </div>
                    </section>

                    <section>
                        <h2 class="font-display text-lg font-semibold text-ink">"Grupy i terminy"</h2>
                        {if groups.is_empty() {
                            view! {
                                <Card padding=CardPadding::Md class="mt-4">
                                    <p class="text-sm leading-relaxed text-ink-secondary">
                                        "Organizator nie ma obecnie aktywnych grup. Skontaktuj się z nim, aby poznać planowane terminy."
                                    </p>
                                </Card>
                            }
                            .into_any()
                        } else {
                            view! {
                                <div class="mt-4 space-y-4">
                                    {groups.iter().map(group_card).collect_view()}
                                </div>
                            }
                            .into_any()
                        }}
                    </section>
                </div>

                <aside class="space-y-5 lg:sticky lg:top-20">
                    <Card padding=CardPadding::Md>
                        <div class="flex items-baseline gap-2">
                            <span class="font-display text-3xl font-bold tracking-tight text-ink tabular-nums">
                                {price}
                            </span>
                            <span class="text-xs text-ink-muted">{price_suffix}</span>
                        </div>
                        <dl class="mt-5 space-y-2.5 border-t border-line pt-4 text-sm">
                            <div class="flex items-start justify-between gap-3">
                                <dt class="text-ink-muted">"Forma"</dt>
                                <dd class="text-right font-medium text-ink">{delivery_label}</dd>
                            </div>
                            <div class="flex items-start justify-between gap-3">
                                <dt class="text-ink-muted">"Lokalizacja"</dt>
                                <dd class="text-right font-medium text-ink">{location}</dd>
                            </div>
                            <div class="flex items-start justify-between gap-3">
                                <dt class="text-ink-muted">"Wiek"</dt>
                                <dd class="text-right font-medium text-ink">{age}</dd>
                            </div>
                            <div class="flex items-start justify-between gap-3">
                                <dt class="text-ink-muted">"Kategoria"</dt>
                                <dd class="text-right font-medium text-ink">{category_meta}</dd>
                            </div>
                            {address.map(|address| view! {
                                <div class="flex items-start justify-between gap-3">
                                    <dt class="text-ink-muted">"Adres"</dt>
                                    <dd class="text-right font-medium text-ink">{address}</dd>
                                </div>
                            })}
                        </dl>
                    </Card>

                    <BookingSection
                        auth=auth
                        groups=groups.clone()
                        participants=participants
                        participants_loading=participants_loading
                        participants_error=participants_error
                        selected_participant=selected_participant
                        selected_session=selected_session
                        booking_busy=booking_busy
                        booking_error=booking_error
                        booking_success=booking_success
                        on_book=on_book
                    />
                </aside>
            </div>
        }
        .into_any()
    };

    view! {
        <Title text="Zajęcia — Kursingo"/>
        {move || detail.get().map(|activity| view! {
            <Title text=format!("{} — Kursingo", activity.title)/>
        })}
        <div class="min-h-screen flex flex-col bg-canvas">
            <Navbar/>
            <main class="flex-1">
                <Container class="py-8 sm:py-10">
                    <nav
                        aria-label="Ścieżka nawigacji"
                        class="flex flex-wrap items-center gap-2 text-xs text-ink-muted"
                    >
                        <a href="/" class="transition-colors hover:text-ink">"Strona główna"</a>
                        <span aria-hidden="true">"/"</span>
                        <a href="/szukaj" class="transition-colors hover:text-ink">"Zajęcia"</a>
                        {move || detail.get().map(|activity| view! {
                            <span class="inline-flex items-center gap-2">
                                <span aria-hidden="true">"/"</span>
                                <span class="max-w-[16rem] truncate text-ink-secondary">
                                    {activity.title}
                                </span>
                            </span>
                        })}
                    </nav>

                    <a
                        href="/szukaj"
                        class="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 transition-colors hover:text-brand-700"
                    >
                        <IconArrowRight class="h-4 w-4 rotate-180"/>
                        "Wróć do wyszukiwania"
                    </a>

                    {content}
                </Container>
            </main>
            <Footer/>
        </div>
    }
}
