//! Group chat inbox (`/wiadomosci`): thread list plus conversation pane.
//!
//! Threads and messages are loaded after hydration (SSR renders skeletons). The selected
//! thread comes from the `watek` query parameter, so booking confirmations can deep-link
//! straight into a group conversation (`/wiadomosci?watek={id}`).

use kurs_shared::chat::{
    ChatMessageDto, ChatThreadDetailResponse, ChatThreadKind, ChatThreadSummary,
    MAX_CHAT_MESSAGE_CHARS,
};
use leptos::prelude::*;
use leptos_meta::Title;
use leptos_router::hooks::{use_location, use_navigate};

#[cfg(target_arch = "wasm32")]
use kurs_shared::chat::{
    ChatMessageListResponse, ChatThreadListResponse, ChatUnreadResponse, SendChatMessageRequest,
    StartDirectChatRequest,
};

use crate::auth::use_auth;
use crate::components::footer::Footer;
use crate::components::navbar::Navbar;
use crate::data::format::format_datetime_local_pl;
use crate::design_system::{
    ButtonSize, ButtonVariant, Card, CardPadding, Container, IconArrowLeft, IconArrowRight,
    IconMessage, IconSend, IconSparkles, LinkButton, button::compose_button_classes,
};

#[cfg(target_arch = "wasm32")]
use crate::data::api::{get_json, post_json};

fn initial_of(name: &str) -> String {
    name.chars()
        .next()
        .map(|first| first.to_uppercase().to_string())
        .unwrap_or_else(|| "?".to_string())
}

/// `1 uczestnik` / `2 uczestników` / `12 uczestników`.
fn members_label(count: i64) -> String {
    if count == 1 {
        "1 uczestnik".to_string()
    } else {
        format!("{} uczestników", count.max(0))
    }
}

/// Caps unread pills inside the thread list.
fn unread_label(count: i64) -> String {
    if count > 99 {
        "99+".to_string()
    } else {
        count.to_string()
    }
}

fn thread_time_label(thread: &ChatThreadSummary) -> String {
    thread
        .last_message_at
        .as_deref()
        .map(format_datetime_local_pl)
        .unwrap_or_else(|| format_datetime_local_pl(&thread.created_at))
}

fn thread_cover(thread: &ChatThreadSummary) -> AnyView {
    if thread.kind == ChatThreadKind::Direct {
        let name = thread
            .direct_peer_name
            .clone()
            .unwrap_or_else(|| thread.organizer_name.clone());
        return match thread.direct_peer_avatar_url.clone() {
            Some(src) => view! {
                <img
                    src=src
                    alt=name
                    loading="lazy"
                    class="h-11 w-11 shrink-0 rounded-full object-cover"
                />
            }
            .into_any(),
            None => view! {
                <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-100 font-display text-sm font-bold text-brand-700">
                    {initial_of(&name)}
                </span>
            }
            .into_any(),
        };
    }

    let title = thread.activity_title.clone();
    match thread.cover_image_url.clone() {
        Some(src) => view! {
            <img
                src=src
                alt=title
                loading="lazy"
                class="h-11 w-11 shrink-0 rounded-xl object-cover"
            />
        }
        .into_any(),
        None => view! {
            <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-100 font-display text-sm font-bold text-brand-700">
                {initial_of(&title)}
            </span>
        }
        .into_any(),
    }
}

fn thread_display_title(thread: &ChatThreadSummary) -> String {
    match thread.kind {
        ChatThreadKind::ActivityGeneral => thread.activity_title.clone(),
        ChatThreadKind::Group => thread
            .group_name
            .clone()
            .unwrap_or_else(|| thread.activity_title.clone()),
        ChatThreadKind::Direct => thread
            .direct_peer_name
            .clone()
            .unwrap_or_else(|| thread.organizer_name.clone()),
    }
}

fn thread_display_subtitle(thread: &ChatThreadSummary) -> String {
    match thread.kind {
        ChatThreadKind::ActivityGeneral => format!("Czat ogólny · {}", thread.organizer_name),
        ChatThreadKind::Group => format!("{} · {}", thread.activity_title, thread.organizer_name),
        ChatThreadKind::Direct => format!("Wiadomość prywatna · {}", thread.activity_title),
    }
}

fn thread_kind_badge_class(kind: ChatThreadKind) -> &'static str {
    match kind {
        ChatThreadKind::ActivityGeneral => "inline-flex shrink-0 items-center rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-semibold text-ink-secondary",
        ChatThreadKind::Group => "inline-flex shrink-0 items-center rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-semibold text-brand-700 dark:bg-brand-500/20 dark:text-brand-300",
        ChatThreadKind::Direct => "inline-flex shrink-0 items-center rounded-full bg-success-50 px-2 py-0.5 text-[10px] font-semibold text-success-600",
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ThreadFilter {
    All,
    Group,
    General,
    Direct,
}

impl ThreadFilter {
    fn matches(self, kind: ChatThreadKind) -> bool {
        match self {
            Self::All => true,
            Self::Group => kind == ChatThreadKind::Group,
            Self::General => kind == ChatThreadKind::ActivityGeneral,
            Self::Direct => kind == ChatThreadKind::Direct,
        }
    }
}

fn message_row(message: ChatMessageDto, own_id: Option<&str>) -> AnyView {
    let body = message.body.clone();
    let time = format_datetime_local_pl(&message.created_at);

    if message.is_system || message.author_user_id.is_none() {
        return view! {
            <div class="flex justify-center py-1">
                <p class="max-w-[85%] whitespace-pre-wrap break-words rounded-full bg-surface-subtle px-3 py-1 text-center text-[11px] leading-relaxed text-ink-muted">
                    {body}
                </p>
            </div>
        }
        .into_any();
    }

    let is_own = own_id.is_some()
        && message.author_user_id.as_deref() == own_id
        && !message.is_system;

    if is_own {
        return view! {
            <div class="flex flex-col items-end">
                <div class="max-w-[85%] whitespace-pre-wrap break-words rounded-[var(--radius-panel)] rounded-br-md bg-brand-500 px-3.5 py-2 text-sm leading-relaxed text-white">
                    {body}
                </div>
                <span class="mt-1 text-[10px] text-ink-muted">{time}</span>
            </div>
        }
        .into_any();
    }

    let author = message.author_name.clone();
    let avatar = message.author_avatar_url.clone();

    view! {
        <div class="flex items-end gap-2">
            {match avatar {
                Some(src) => view! {
                    <img
                        src=src
                        alt=author.clone()
                        loading="lazy"
                        class="h-7 w-7 shrink-0 rounded-full object-cover"
                    />
                }
                .into_any(),
                None => view! {
                    <span class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[11px] font-bold text-brand-700">
                        {initial_of(&author)}
                    </span>
                }
                .into_any(),
            }}
            <div class="min-w-0">
                <p class="mb-0.5 text-[11px] font-medium text-ink-secondary">{author}</p>
                <div class="max-w-full whitespace-pre-wrap break-words rounded-[var(--radius-panel)] rounded-bl-md border border-line bg-surface px-3.5 py-2 text-sm leading-relaxed text-ink">
                    {body}
                </div>
                <span class="mt-1 block text-[10px] text-ink-muted">{time}</span>
            </div>
        </div>
    }
    .into_any()
}

#[component]
pub fn ChatPage() -> impl IntoView {
    let auth = use_auth();

    view! {
        <Title text="Wiadomości — Kursingo"/>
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

                        if auth.user.get().is_none() {
                            return view! {
                                <Card padding=CardPadding::Lg class="mx-auto max-w-xl text-center">
                                    <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                                        <IconMessage class="h-6 w-6"/>
                                    </div>
                                    <h1 class="mt-4 font-display text-2xl font-bold tracking-[-0.02em] text-ink">
                                        "Wiadomości"
                                    </h1>
                                    <p class="mt-2 text-sm leading-relaxed text-ink-secondary">
                                        "Zaloguj się, aby pisać do organizatorów i uczestników swoich zajęć."
                                    </p>
                                    <div class="mt-6 flex flex-col gap-2.5">
                                        <LinkButton
                                            href="/logowanie"
                                            variant=ButtonVariant::Primary
                                            size=ButtonSize::Lg
                                            full_width=true
                                        >
                                            "Zaloguj się"
                                        </LinkButton>
                                        <LinkButton
                                            href="/rejestracja"
                                            variant=ButtonVariant::Secondary
                                            size=ButtonSize::Md
                                            full_width=true
                                        >
                                            "Załóż darmowe konto"
                                        </LinkButton>
                                    </div>
                                </Card>
                            }
                                .into_any();
                        }

                        view! { <ChatWorkspace/> }.into_any()
                    }}
                </Container>
            </main>
            <Footer/>
        </div>
    }
}

#[component]
fn ChatWorkspace() -> impl IntoView {
    let location = use_location();
    let query = location.query;

    let selected = Memo::new(move |_| {
        query
            .get()
            .get("watek")
            .filter(|id| !id.trim().is_empty())
    });

    let threads = RwSignal::new(Option::<Vec<ChatThreadSummary>>::None);
    let threads_error = RwSignal::new(Option::<String>::None);
    let threads_token = RwSignal::new(0u32);
    let filter = RwSignal::new(ThreadFilter::All);

    #[cfg(target_arch = "wasm32")]
    {
        Effect::new(move |_| {
            let _ = threads_token.get();
            threads.set(None);
            threads_error.set(None);
            leptos::task::spawn_local(async move {
                match get_json::<ChatThreadListResponse>("/api/v1/chat/threads").await {
                    Ok(payload) => threads.set(Some(payload.items)),
                    Err(message) => threads_error.set(Some(message)),
                }
            });
        });

        let refresh_threads = move || {
            leptos::task::spawn_local(async move {
                if let Ok(payload) =
                    get_json::<ChatThreadListResponse>("/api/v1/chat/threads").await
                {
                    threads.update(|current| {
                        if current.as_ref() != Some(&payload.items) {
                            *current = Some(payload.items);
                        }
                    });
                }
            });
        };

        if let Ok(handle) = leptos::leptos_dom::helpers::set_interval_with_handle(
            move || {
                if threads_error.get_untracked().is_none() {
                    refresh_threads();
                }
            },
            std::time::Duration::from_secs(4),
        ) {
            on_cleanup(move || handle.clear());
        }
    }

    let on_refresh_threads = Callback::new(move |_: ()| {
        #[cfg(target_arch = "wasm32")]
        leptos::task::spawn_local(async move {
            if let Ok(payload) = get_json::<ChatThreadListResponse>("/api/v1/chat/threads").await {
                threads.update(|current| {
                    if current.as_ref() != Some(&payload.items) {
                        *current = Some(payload.items);
                    }
                });
            }
        });
        #[cfg(not(target_arch = "wasm32"))]
        let _ = threads;
    });

    view! {
        <div class="grid gap-4 md:grid-cols-[22rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)] md:items-start">
            <div class=move || {
                if selected.get().is_some() {
                    "hidden min-w-0 md:block"
                } else {
                    "block min-w-0"
                }
            }>
                <Card padding=CardPadding::None class="overflow-hidden">
                    <div class="border-b border-line px-4 py-3">
                        <h1 class="font-display text-lg font-semibold tracking-[-0.02em] text-ink">
                            "Wiadomości"
                        </h1>
                        <p class="mt-0.5 text-xs text-ink-secondary">
                            "Grupy, czaty ogólne i wiadomości prywatne"
                        </p>
                        <div class="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Filtr rozmów">
                            {[
                                (ThreadFilter::All, "Wszystkie"),
                                (ThreadFilter::Group, "Grupy"),
                                (ThreadFilter::General, "Ogólne"),
                                (ThreadFilter::Direct, "Prywatne"),
                            ]
                            .into_iter()
                            .map(|(value, label)| {
                                let is_active = move || filter.get() == value;
                                view! {
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected=move || is_active().to_string()
                                        on:click=move |_| filter.set(value)
                                        class=move || {
                                            if is_active() {
                                                "rounded-full bg-brand-500 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors cursor-pointer focus-ring"
                                            } else {
                                                "rounded-full border border-line bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:text-ink cursor-pointer focus-ring"
                                            }
                                        }
                                    >
                                        {label}
                                    </button>
                                }
                            })
                            .collect_view()}
                        </div>
                    </div>

                    {move || {
                        if let Some(message) = threads_error.get() {
                            return view! {
                                <div class="space-y-3 p-4 text-center">
                                    <p class="text-sm font-medium text-ink">
                                        "Nie udało się wczytać czatów."
                                    </p>
                                    <p class="text-xs text-ink-secondary">{message}</p>
                                    <button
                                        type="button"
                                        on:click=move |_| threads_token.update(|value| *value += 1)
                                        class=compose_button_classes(
                                            ButtonVariant::Secondary,
                                            ButtonSize::Sm,
                                            false,
                                            "",
                                        )
                                    >
                                        "Spróbuj ponownie"
                                    </button>
                                </div>
                            }
                                .into_any();
                        }

                        match threads.get() {
                            None => view! {
                                <div class="space-y-2 p-4">
                                    <div class="flex gap-3">
                                        <div class="h-11 w-11 shrink-0 animate-pulse rounded-xl bg-surface-subtle"></div>
                                        <div class="min-w-0 flex-1 space-y-2">
                                            <div class="h-3 w-2/3 animate-pulse rounded bg-surface-subtle"></div>
                                            <div class="h-3 w-full animate-pulse rounded bg-surface-subtle"></div>
                                        </div>
                                    </div>
                                    <p class="pt-2 text-xs text-ink-secondary">"Ładowanie czatów..."</p>
                                </div>
                            }
                                .into_any(),
                            Some(items) if items.is_empty() => view! {
                                <div class="px-4 py-8 text-center">
                                    <div class="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                                        <IconMessage class="h-5 w-5"/>
                                    </div>
                                    <p class="mt-3 text-sm leading-relaxed text-ink-secondary">
                                        "Brak czatów. Zapisz się na zajęcia, aby dołączyć do czatu grupy."
                                    </p>
                                    <LinkButton
                                        href="/szukaj"
                                        variant=ButtonVariant::Primary
                                        size=ButtonSize::Sm
                                        class="mt-4"
                                    >
                                        "Przeglądaj zajęcia"
                                    </LinkButton>
                                </div>
                            }
                                .into_any(),
                            Some(items) => {
                                let current_filter = filter.get();
                                let filtered: Vec<ChatThreadSummary> = items
                                    .into_iter()
                                    .filter(|thread| current_filter.matches(thread.kind))
                                    .collect();
                                if filtered.is_empty() {
                                    return view! {
                                        <div class="px-4 py-8 text-center">
                                            <p class="text-sm text-ink-secondary">
                                                "Brak rozmów w tej kategorii."
                                            </p>
                                        </div>
                                    }
                                    .into_any();
                                }
                                view! {
                                <ul class="divide-y divide-line">
                                    {filtered
                                        .into_iter()
                                        .map(|thread| {
                                            let active = selected.get().as_deref() == Some(thread.id.as_str());
                                            let href = format!("/wiadomosci?watek={}", thread.id);
                                            let item_class = if active {
                                                "flex gap-3 border-l-2 border-brand-500 bg-brand-50 px-4 py-3 transition-colors dark:bg-brand-500/10"
                                            } else {
                                                "flex gap-3 border-l-2 border-transparent px-4 py-3 transition-colors hover:bg-surface-subtle"
                                            };
                                            let title = thread_display_title(&thread);
                                            let subtitle = thread_display_subtitle(&thread);
                                            let kind_label = thread.kind.label_pl();
                                            let kind_class = thread_kind_badge_class(thread.kind);
                                            let preview = thread
                                                .last_message
                                                .as_ref()
                                                .map(|message| message.body.clone())
                                                .unwrap_or_else(|| "Brak wiadomości".to_string());
                                            let time = thread_time_label(&thread);
                                            let unread = thread.unread_count;
                                            let cover = thread_cover(&thread);

                                            view! {
                                                <li>
                                                    <a href=href class=item_class>
                                                        {cover}
                                                        <div class="min-w-0 flex-1">
                                                            <div class="flex items-center justify-between gap-2">
                                                                <p class="truncate text-sm font-semibold text-ink">
                                                                    {title}
                                                                </p>
                                                                <span class="shrink-0 text-[10px] text-ink-muted">
                                                                    {time}
                                                                </span>
                                                            </div>
                                                            <div class="mt-0.5 flex items-center gap-1.5">
                                                                <span class=kind_class>{kind_label}</span>
                                                                <p class="truncate text-[11px] text-ink-secondary">
                                                                    {subtitle}
                                                                </p>
                                                            </div>
                                                            <div class="mt-0.5 flex items-center justify-between gap-2">
                                                                <p class="truncate text-xs text-ink-secondary">
                                                                    {preview}
                                                                </p>
                                                                {(unread > 0)
                                                                    .then(|| {
                                                                        view! {
                                                                            <span class="inline-flex min-w-[1.125rem] shrink-0 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-bold leading-[1.125rem] text-white">
                                                                                {unread_label(unread)}
                                                                            </span>
                                                                        }
                                                                    })}
                                                            </div>
                                                        </div>
                                                    </a>
                                                </li>
                                            }
                                        })
                                        .collect_view()}
                                </ul>
                            }
                                .into_any()
                            }
                        }
                    }}
                </Card>
            </div>

            <div class=move || {
                if selected.get().is_some() {
                    "min-w-0"
                } else {
                    "hidden min-w-0 md:block"
                }
            }>
                {move || match selected.get() {
                    Some(thread_id) => view! {
                        <Conversation thread_id=thread_id on_refresh_threads=on_refresh_threads/>
                    }
                        .into_any(),
                    None => view! {
                        <Card padding=CardPadding::Lg class="flex min-h-[30rem] flex-col items-center justify-center text-center">
                            <div class="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                                <IconMessage class="h-6 w-6"/>
                            </div>
                            <p class="mt-4 font-display text-lg font-semibold text-ink">
                                "Wybierz rozmowę"
                            </p>
                            <p class="mt-1 max-w-xs text-sm leading-relaxed text-ink-secondary">
                                "Wybierz czat z listy, aby zobaczyć wiadomości i napisać do grupy."
                            </p>
                        </Card>
                    }
                        .into_any(),
                }}
            </div>
        </div>
    }
}

#[component]
fn Conversation(
    #[prop(into)] thread_id: String,
    on_refresh_threads: Callback<()>,
) -> impl IntoView {
    let auth = use_auth();
    let navigate = StoredValue::new(use_navigate());
    let thread = StoredValue::new(thread_id);
    let dm_busy = RwSignal::new(false);

    let detail = RwSignal::new(Option::<ChatThreadDetailResponse>::None);
    let messages = RwSignal::new(Option::<Vec<ChatMessageDto>>::None);
    let load_error = RwSignal::new(Option::<String>::None);
    let reload = RwSignal::new(0u32);

    let draft = RwSignal::new(String::new());
    let sending = RwSignal::new(false);
    let send_error = RwSignal::new(Option::<String>::None);

    #[cfg(not(target_arch = "wasm32"))]
    let _ = (&thread, &on_refresh_threads, &navigate, dm_busy);

    #[cfg(target_arch = "wasm32")]
    Effect::new(move |_| {
        let _ = reload.get();
        let id = thread.get_value();
        detail.set(None);
        messages.set(None);
        load_error.set(None);
        send_error.set(None);

        leptos::task::spawn_local(async move {
            let detail_url = format!("/api/v1/chat/threads/{id}");
            match get_json::<ChatThreadDetailResponse>(&detail_url).await {
                Ok(payload) => detail.set(Some(payload)),
                Err(message) => {
                    load_error.set(Some(message));
                    return;
                }
            }

            let messages_url = format!("/api/v1/chat/threads/{id}/messages");
            match get_json::<ChatMessageListResponse>(&messages_url).await {
                Ok(payload) => messages.set(Some(payload.items)),
                Err(message) => load_error.set(Some(message)),
            }

            let read_url = format!("/api/v1/chat/threads/{id}/read");
            let _ = post_json::<(), ChatUnreadResponse>(&read_url, &()).await;
            on_refresh_threads.run(());
        });
    });

    #[cfg(target_arch = "wasm32")]
    {
        if let Ok(handle) = leptos::leptos_dom::helpers::set_interval_with_handle(
            move || {
                if load_error.get_untracked().is_some() {
                    return;
                }
                let id = thread.get_value();
                leptos::task::spawn_local(async move {
                    let url = format!("/api/v1/chat/threads/{id}/messages");
                    if let Ok(payload) = get_json::<ChatMessageListResponse>(&url).await {
                        let mut changed = false;
                        messages.update(|current| {
                            if let Some(existing) = current.as_mut()
                                && *existing != payload.items
                            {
                                *existing = payload.items;
                                changed = true;
                            }
                        });
                        if changed {
                            let read_url = format!("/api/v1/chat/threads/{id}/read");
                            let _ = post_json::<(), ChatUnreadResponse>(&read_url, &()).await;
                            on_refresh_threads.run(());
                        }
                    }
                });
            },
            std::time::Duration::from_secs(4),
        ) {
            on_cleanup(move || handle.clear());
        }
    }

    let send = Callback::new(move |_: ()| {
        if sending.get_untracked() {
            return;
        }
        let body = draft.get_untracked().trim().to_string();
        if body.is_empty() || body.chars().count() > MAX_CHAT_MESSAGE_CHARS {
            return;
        }

        sending.set(true);
        send_error.set(None);

        #[cfg(target_arch = "wasm32")]
        {
            let id = thread.get_value();
            leptos::task::spawn_local(async move {
                let url = format!("/api/v1/chat/threads/{id}/messages");
                let payload = SendChatMessageRequest { body };
                match post_json::<_, ChatMessageDto>(&url, &payload).await {
                    Ok(message) => {
                        draft.set(String::new());
                        messages.update(|current| {
                            if let Some(items) = current {
                                if !items.iter().any(|existing| existing.id == message.id) {
                                    items.push(message);
                                }
                            }
                        });
                        on_refresh_threads.run(());
                    }
                    Err(message) => send_error.set(Some(message)),
                }
                sending.set(false);
            });
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = &body;
            sending.set(false);
        }
    });

    let can_send = move || {
        let draft = draft.get();
        !sending.get() && !draft.trim().is_empty() && draft.chars().count() <= MAX_CHAT_MESSAGE_CHARS
    };

    view! {
        <Card padding=CardPadding::None class="flex h-[calc(100vh-11rem)] min-h-[34rem] flex-col overflow-hidden">
            {move || {
                if let Some(message) = load_error.get() {
                    return view! {
                        <div class="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
                            <p class="font-display text-base font-semibold text-ink">
                                "Nie udało się wczytać rozmowy."
                            </p>
                            <p role="alert" class="text-xs text-danger-600">{message}</p>
                            <div class="flex flex-wrap items-center justify-center gap-2">
                                <button
                                    type="button"
                                    on:click=move |_| reload.update(|value| *value += 1)
                                    class=compose_button_classes(
                                        ButtonVariant::Primary,
                                        ButtonSize::Sm,
                                        false,
                                        "",
                                    )
                                >
                                    "Spróbuj ponownie"
                                </button>
                                <a
                                    href="/wiadomosci"
                                    class=compose_button_classes(
                                        ButtonVariant::Secondary,
                                        ButtonSize::Sm,
                                        false,
                                        "",
                                    )
                                >
                                    "Wróć do listy czatów"
                                </a>
                            </div>
                        </div>
                    }
                        .into_any();
                }

                view! {
                    <div class="flex min-h-0 flex-1 flex-col">
                        {move || match detail.get() {
                            None => view! {
                                <div class="border-b border-line px-4 py-3">
                                    <p class="text-sm text-ink-secondary">"Wczytywanie rozmowy..."</p>
                                </div>
                            }
                                .into_any(),
                            Some(detail) => {
                                let thread = detail.thread;
                                let title = thread_display_title(&thread);
                                let subtitle = thread_display_subtitle(&thread);
                                let kind_label = thread.kind.label_pl();
                                let kind_class = thread_kind_badge_class(thread.kind);
                                let is_direct = thread.kind == ChatThreadKind::Direct;
                                let slug = thread.activity_slug.clone();
                                let dm_slug = slug.clone();
                                let members = members_label(thread.member_count);
                                let cover = thread_cover(&thread);
                                let current_user_id = auth.user.get().map(|u| u.id);
                                let is_organizer_here = detail.members.iter().any(|m| {
                                    m.is_organizer && current_user_id.as_deref() == Some(m.user_id.as_str())
                                });
                                let show_dm_button = !is_direct && !is_organizer_here;

                                let on_open_dm = move |_| {
                                    if dm_busy.get_untracked() {
                                        return;
                                    }
                                    dm_busy.set(true);
                                    #[cfg(target_arch = "wasm32")]
                                    {
                                        let slug = dm_slug.clone();
                                        leptos::task::spawn_local(async move {
                                            let url = format!("/api/v1/chat/activities/{slug}/direct");
                                            let payload = StartDirectChatRequest { initial_message: None };
                                            if let Ok(dm_thread) =
                                                post_json::<StartDirectChatRequest, ChatThreadSummary>(&url, &payload).await
                                            {
                                                let href = format!("/wiadomosci?watek={}", dm_thread.id);
                                                navigate.with_value(|nav| nav(&href, Default::default()));
                                            }
                                            dm_busy.set(false);
                                        });
                                    }
                                    #[cfg(not(target_arch = "wasm32"))]
                                    {
                                        let _ = &dm_slug;
                                        dm_busy.set(false);
                                    }
                                };

                                view! {
                                    <div class="border-b border-line bg-surface px-4 py-3">
                                        <a
                                            href="/wiadomosci"
                                            class="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 transition-colors hover:text-brand-700 md:hidden"
                                        >
                                            <IconArrowLeft class="h-3.5 w-3.5"/>
                                            "Wszystkie czaty"
                                        </a>
                                        <div class="flex items-center gap-3">
                                            {cover}
                                            <div class="min-w-0 flex-1">
                                                <div class="flex items-center gap-2">
                                                    <h2 class="truncate font-display text-base font-semibold text-ink">
                                                        {title}
                                                    </h2>
                                                    <span class=kind_class>{kind_label}</span>
                                                </div>
                                                <p class="truncate text-xs text-ink-secondary">
                                                    {if is_direct { subtitle } else { format!("{subtitle} · {members}") }}
                                                </p>
                                            </div>
                                            <div class="flex shrink-0 items-center gap-2">
                                                {show_dm_button.then(|| view! {
                                                    <button
                                                        type="button"
                                                        disabled=move || dm_busy.get()
                                                        on:click=on_open_dm
                                                        class="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-control)] border border-brand-200 bg-brand-50 px-2.5 py-1 text-[11px] font-medium text-brand-700 transition-colors hover:bg-brand-100 cursor-pointer focus-ring disabled:opacity-50"
                                                    >
                                                        <IconMessage class="h-3 w-3"/>
                                                        "Napisz prywatnie"
                                                    </button>
                                                })}
                                                <a
                                                    href=format!("/zajecia/{slug}")
                                                    class="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-control)] border border-line px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:text-brand-600"
                                                >
                                                    "Zajęcia"
                                                    <IconArrowRight class="h-3 w-3"/>
                                                </a>
                                            </div>
                                        </div>
                                    </div>
                                }
                                    .into_any()
                            }
                        }}

                        <div class="flex-1 overflow-y-auto bg-canvas px-4 py-4">
                            {move || match messages.get() {
                                None => view! {
                                    <div class="space-y-2">
                                        <div class="h-3 w-1/2 animate-pulse rounded bg-surface-subtle"></div>
                                        <div class="h-3 w-2/3 animate-pulse rounded bg-surface-subtle"></div>
                                        <p class="pt-2 text-xs text-ink-secondary">
                                            "Ładowanie wiadomości..."
                                        </p>
                                    </div>
                                }
                                    .into_any(),
                                Some(items) if items.is_empty() => view! {
                                    <div class="flex h-full flex-col items-center justify-center gap-2 py-10 text-center">
                                        <span class="flex h-11 w-11 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                                            <IconSparkles class="h-5 w-5"/>
                                        </span>
                                        <p class="text-sm font-medium text-ink">"Brak wiadomości"</p>
                                        <p class="max-w-xs text-xs leading-relaxed text-ink-secondary">
                                            "Napisz pierwszą wiadomość do organizatora."
                                        </p>
                                    </div>
                                }
                                    .into_any(),
                                Some(items) => {
                                    let own_id = auth.user.get().map(|user| user.id);
                                    view! {
                                        <div class="space-y-3">
                                            {items
                                                .into_iter()
                                                .map(|message| message_row(message, own_id.as_deref()))
                                                .collect_view()}
                                        </div>
                                    }
                                        .into_any()
                                }
                            }}
                        </div>

                        <div class="border-t border-line bg-surface px-4 py-3">
                            {move || {
                                send_error
                                    .get()
                                    .map(|message| {
                                        view! {
                                            <p
                                                role="alert"
                                                class="mb-2 rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-600"
                                            >
                                                {message}
                                            </p>
                                        }
                                    })
                            }}
                            <div class="flex items-end gap-2">
                                <textarea
                                    prop:value=move || draft.get()
                                    on:input=move |event| draft.set(event_target_value(&event))
                                    on:keydown=move |event: leptos::ev::KeyboardEvent| {
                                        if event.key() == "Enter" && !event.shift_key() {
                                            event.prevent_default();
                                            send.run(());
                                        }
                                    }
                                    maxlength=MAX_CHAT_MESSAGE_CHARS.to_string()
                                    rows="2"
                                    placeholder="Napisz wiadomość..."
                                    aria-label="Treść wiadomości"
                                    class="min-h-[2.75rem] flex-1 resize-none rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus-ring"
                                ></textarea>
                                <button
                                    type="button"
                                    aria-label="Wyślij wiadomość"
                                    title="Wyślij wiadomość"
                                    disabled=move || !can_send()
                                    on:click=move |_| send.run(())
                                    class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-brand-500 text-white shadow-xs transition-colors hover:bg-brand-600 focus-ring disabled:pointer-events-none disabled:opacity-40"
                                >
                                    <IconSend class="h-4 w-4"/>
                                </button>
                            </div>
                            <div class="mt-1 flex items-center justify-between gap-2">
                                <p class="text-[10px] text-ink-muted">
                                    "Enter wysyła · Shift+Enter nowa linia"
                                </p>
                                {move || {
                                    let count = draft.get().chars().count();
                                    (count > 1800)
                                        .then(|| {
                                            let counter_class = if count > MAX_CHAT_MESSAGE_CHARS {
                                                "text-[10px] font-semibold tabular-nums text-danger-600"
                                            } else {
                                                "text-[10px] tabular-nums text-ink-muted"
                                            };
                                            view! {
                                                <span class=counter_class>
                                                    {format!("{}/{}", count, MAX_CHAT_MESSAGE_CHARS)}
                                                </span>
                                            }
                                        })
                                }}
                            </div>
                        </div>
                    </div>
                }
                    .into_any()
            }}
        </Card>
    }
}
