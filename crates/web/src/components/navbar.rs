//! Responsive sticky navigation bar with mobile menu drawer.

use leptos::prelude::*;
use leptos_router::hooks::{use_location, use_navigate};

use crate::auth::use_auth;
use crate::components::chat_badge::ChatBadge;
use crate::components::theme_toggle::ThemeToggle;
use crate::design_system::{
    BrandMark, ButtonSize, ButtonVariant, IconMenu, IconX, LinkButton,
    button::compose_button_classes,
};

fn initial_of(name: &str) -> String {
    name.chars()
        .next()
        .map(|first| first.to_uppercase().to_string())
        .unwrap_or_else(|| "?".to_string())
}

/// Round profile thumbnail shown next to the account link in the header.
#[component]
fn NavAvatar() -> impl IntoView {
    let auth = use_auth();

    view! {
        {move || {
            match auth.user.get() {
                Some(user) => {
                    match user.avatar_url {
                        Some(src) => view! {
                            <img
                                src=src
                                alt=user.display_name
                                loading="lazy"
                                class="h-8 w-8 shrink-0 rounded-full object-cover"
                            />
                        }
                            .into_any(),
                        None => view! {
                            <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                                {initial_of(&user.display_name)}
                            </span>
                        }
                            .into_any(),
                    }
                }
                None => ().into_any(),
            }
        }}
    }
}

#[component]
pub fn Navbar() -> impl IntoView {
    let auth = use_auth();
    let navigate = StoredValue::new(use_navigate());
    let location = use_location();
    let (menu_open, set_menu_open) = signal(false);

    let on_logout = move |_| {
        let current_path = location.pathname.get_untracked();
        #[cfg(target_arch = "wasm32")]
        {
            leptos::task::spawn_local(async move {
                let _ = gloo_net::http::Request::post("/api/v1/auth/logout")
                    .send()
                    .await;
                auth.clear_session();
                if current_path.starts_with("/organizer") {
                    navigate.with_value(|nav| nav("/", Default::default()));
                }
            });
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (&navigate, current_path);
            auth.clear_session();
        }
        set_menu_open.set(false);
    };

    view! {
        <header class="sticky top-0 z-30 border-b border-line/80 bg-surface/85 backdrop-blur-md">
            <div class="flex h-16 w-full items-center justify-between gap-4 px-4 sm:px-6 lg:px-10 xl:px-12">
                <a href="/" class="flex items-center gap-2.5 focus-ring rounded-lg">
                    <BrandMark class="h-8 w-8 shrink-0"/>
                    <span class="font-display text-lg font-bold tracking-[-0.02em] text-ink">
                        "Kursingo"
                    </span>
                </a>

                <nav aria-label="Nawigacja główna" class="hidden md:flex items-center gap-7 text-sm font-medium text-ink-secondary">
                    <a href="/#kategorie" class="transition-colors hover:text-ink">"Kategorie"</a>
                    <a href="/szukaj" class="transition-colors hover:text-ink">"Zajęcia"</a>
                    <a href="/#jak-to-dziala" class="transition-colors hover:text-ink">"Jak to działa"</a>
                    <a href="/#dla-organizatorow" class="transition-colors hover:text-ink">"Dla organizatorów"</a>
                </nav>

                <div class="hidden md:flex items-center gap-2.5">
                    <ChatBadge/>
                    <ThemeToggle/>
                    <Show
                        when=move || auth.is_logged_in()
                        fallback=|| view! {
                            <LinkButton href="/logowanie" variant=ButtonVariant::Ghost size=ButtonSize::Sm>
                                "Zaloguj się"
                            </LinkButton>
                            <LinkButton href="/rejestracja" variant=ButtonVariant::Primary size=ButtonSize::Sm>
                                "Załóż konto"
                            </LinkButton>
                        }
                    >
                        <a
                            href="/konto"
                            class="flex items-center gap-2 rounded-lg px-2 py-1 text-sm font-medium text-ink transition-colors hover:bg-surface-subtle hover:text-brand-600 focus-ring"
                        >
                            <NavAvatar/>
                            <span class="max-w-[9rem] truncate">
                                {move || auth.user.get().map(|u| u.display_name).unwrap_or_default()}
                            </span>
                        </a>
                        <button
                            type="button"
                            on:click=on_logout
                            class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Sm, false, "")
                        >
                            "Wyloguj"
                        </button>
                    </Show>
                </div>

                <div class="flex items-center gap-2 md:hidden">
                    <ChatBadge/>
                    <ThemeToggle class="h-10 w-10"/>
                    <button
                        type="button"
                        aria-label=move || if menu_open.get() { "Zamknij menu" } else { "Otwórz menu" }
                        aria-expanded=move || menu_open.get().to_string()
                        on:click=move |_| set_menu_open.update(|open| *open = !*open)
                        class="inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-control)] border border-line text-ink transition-colors hover:bg-surface-subtle focus-ring"
                    >
                        <Show when=move || menu_open.get() fallback=|| view! { <IconMenu class="h-5 w-5"/> }>
                            <IconX class="h-5 w-5"/>
                        </Show>
                    </button>
                </div>
            </div>

            <Show when=move || menu_open.get()>
                <div class="border-t border-line bg-surface md:hidden">
                    <div class="flex flex-col gap-1 px-4 py-4 sm:px-6">
                        <a
                            href="/#kategorie"
                            on:click=move |_| set_menu_open.set(false)
                            class="rounded-[var(--radius-control)] px-3 py-2.5 text-sm font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink"
                        >
                            "Kategorie"
                        </a>
                        <a
                            href="/szukaj"
                            on:click=move |_| set_menu_open.set(false)
                            class="rounded-[var(--radius-control)] px-3 py-2.5 text-sm font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink"
                        >
                            "Zajęcia"
                        </a>
                        <a
                            href="/#jak-to-dziala"
                            on:click=move |_| set_menu_open.set(false)
                            class="rounded-[var(--radius-control)] px-3 py-2.5 text-sm font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink"
                        >
                            "Jak to działa"
                        </a>
                        <a
                            href="/#dla-organizatorow"
                            on:click=move |_| set_menu_open.set(false)
                            class="rounded-[var(--radius-control)] px-3 py-2.5 text-sm font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink"
                        >
                            "Dla organizatorów"
                        </a>
                        <div class="mt-3 grid grid-cols-2 gap-2.5 border-t border-line pt-4">
                            <Show
                                when=move || auth.is_logged_in()
                                fallback=|| view! {
                                    <LinkButton href="/logowanie" variant=ButtonVariant::Secondary size=ButtonSize::Md full_width=true>
                                        "Zaloguj się"
                                    </LinkButton>
                                    <LinkButton href="/rejestracja" variant=ButtonVariant::Primary size=ButtonSize::Md full_width=true>
                                        "Załóż konto"
                                    </LinkButton>
                                }
                            >
                                <a
                                    href="/konto"
                                    on:click=move |_| set_menu_open.set(false)
                                    class="flex items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-sm font-medium text-ink hover:bg-surface-subtle hover:text-brand-600"
                                >
                                    <NavAvatar/>
                                    <span class="truncate">
                                        {move || auth.user.get().map(|u| u.display_name).unwrap_or_default()}
                                    </span>
                                </a>
                                <button
                                    type="button"
                                    on:click=on_logout
                                    class=compose_button_classes(ButtonVariant::Secondary, ButtonSize::Md, true, "")
                                >
                                    "Wyloguj"
                                </button>
                            </Show>
                        </div>
                    </div>
                </div>
            </Show>
        </header>
    }
    .into_any()
}
